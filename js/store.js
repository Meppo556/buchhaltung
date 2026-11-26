// Datenhaltung und Synchronisation.
//
// Prinzip:
//  - Es gibt "Dokumente" (JSON-Dateien): "stammdaten" und je Jahr "jahr:2026" usw.
//  - Jede Änderung ist eine benannte Operation (siehe ops.js), z. B. "rechnungStellen".
//  - Vor jeder Änderung wird die aktuelle Datei aus Dropbox geladen, die Operation darauf
//    angewendet und mit der Revision gespeichert. Hat ein anderes Gerät die Datei inzwischen
//    geändert, lehnt Dropbox das Speichern ab (Konflikt) -> neu laden, Operation erneut
//    anwenden, erneut speichern. So wird z. B. eine Rechnungsnummer immer aus dem neuesten
//    Zählerstand vergeben und kann nie doppelt entstehen.
//  - Lokaler Cache in IndexedDB für schnellen Start und Offline-Nutzung.
//  - Offline: einfache Änderungen (z. B. Entwürfe, Kunden) werden lokal angewendet und in
//    einer Warteschlange gemerkt; sie werden beim nächsten Online-Kontakt nachgespielt.
//    Kritische Operationen (Rechnung stellen, Jahr abschließen) gehen nur online.
//  - Sicherungskopien: täglich (erste Änderung des Tages) und vor kritischen Operationen
//    nach /Backups.

import { idb } from './idb.js';
import { KonfliktFehler, OfflineFehler } from './dropbox.js';
import { OPS, leeresDokument, ValidierungsFehler } from './ops.js';
import { heute, jetzt, kopie } from './util.js';

const MAX_VERSUCHE = 6;

const zustand = {
  backend: null,
  docs: {}, // name -> { data, rev }
  queue: [], // [{ doc, op, args, id }]
  status: 'bereit', // 'bereit' | 'sync' | 'offline' | 'fehler'
  meldung: '',
  hoerer: new Set(),
  backupTag: {}, // doc -> 'YYYY-MM-DD' der letzten Tagessicherung
};

export function dokPfad(name) {
  if (name === 'stammdaten') return '/daten/stammdaten.json';
  const m = /^jahr:(\d{4})$/.exec(name);
  if (m) return `/daten/${m[1]}.json`;
  throw new Error('Unbekanntes Dokument: ' + name);
}

function benachrichtigen() {
  zustand.hoerer.forEach((fn) => {
    try { fn(); } catch (e) { console.error(e); }
  });
}

export function abonnieren(fn) {
  zustand.hoerer.add(fn);
  return () => zustand.hoerer.delete(fn);
}

export function status() {
  return { status: zustand.status, meldung: zustand.meldung, wartend: zustand.queue.length, backend: zustand.backend?.name };
}

function setzeStatus(s, meldung = '') {
  zustand.status = s;
  zustand.meldung = meldung;
  benachrichtigen();
}

export function backend() {
  return zustand.backend;
}

export async function initialisieren(be) {
  zustand.backend = be;
  zustand.docs = {};
  zustand.queue = (await idb.get(`queue:${be.name}`)) || [];
  zustand.backupTag = (await idb.get(`backuptag:${be.name}`)) || {};
}

async function cacheSchreiben(name) {
  await idb.set(`doc:${zustand.backend.name}:${name}`, zustand.docs[name]);
}

/** Dokument lesen (aus Speicher bzw. Cache). Lädt aus Dropbox, wenn noch nichts da ist. */
export async function lesen(name) {
  if (zustand.docs[name]) return zustand.docs[name].data;
  const cache = await idb.get(`doc:${zustand.backend.name}:${name}`);
  if (cache) {
    zustand.docs[name] = cache;
    return cache.data;
  }
  try {
    await synchronisieren(name);
  } catch (e) {
    if (!(e instanceof OfflineFehler)) throw e;
    zustand.docs[name] = { data: leeresDokument(name), rev: undefined };
  }
  return zustand.docs[name].data;
}

/** Nur aus dem Speicher (synchron), für die Darstellung. */
export function aktuell(name) {
  return zustand.docs[name]?.data || null;
}

async function remoteLaden(name) {
  const r = await zustand.backend.download(dokPfad(name));
  if (!r) return { data: null, rev: null };
  return { data: JSON.parse(await r.blob.text()), rev: r.rev };
}

/** Dokument aus Dropbox aktualisieren. */
export async function synchronisieren(name) {
  if (zustand.queue.length) await warteschlangeAbarbeiten();
  const r = await remoteLaden(name);
  const alt = zustand.docs[name];
  if (!alt || alt.rev !== r.rev) {
    zustand.docs[name] = { data: r.data || leeresDokument(name), rev: r.rev };
    await cacheSchreiben(name);
    benachrichtigen();
  }
  return zustand.docs[name].data;
}

/** Alle bekannten Dokumente aktualisieren (beim Start, beim Zurückkehren in die App). */
export async function allesSynchronisieren() {
  setzeStatus('sync');
  try {
    await warteschlangeAbarbeiten();
    const namen = new Set(['stammdaten', ...Object.keys(zustand.docs)]);
    for (const n of namen) await synchronisieren(n);
    setzeStatus('bereit');
  } catch (e) {
    if (e instanceof OfflineFehler) setzeStatus('offline', 'Offline – Änderungen werden später übertragen.');
    else {
      console.error(e);
      setzeStatus('fehler', e.message);
    }
    throw e;
  }
}

function blobAus(data) {
  return new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
}

async function sicherung(name, data, grund) {
  const datei = dokPfad(name).split('/').pop().replace('.json', '');
  const tag = heute();
  if (grund === 'täglich') {
    if (zustand.backupTag[name] === tag) return;
    try {
      await zustand.backend.upload(`/Backups/${tag}_${datei}.json`, blobAus(data), null);
    } catch (e) {
      if (!(e instanceof KonfliktFehler)) throw e; // existiert schon -> ok
    }
    zustand.backupTag[name] = tag;
    await idb.set(`backuptag:${zustand.backend.name}`, zustand.backupTag);
  } else {
    const zeit = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
    await zustand.backend.upload(`/Backups/${tag}_${zeit}_${datei}_${grund}.json`, blobAus(data), 'overwrite');
  }
}

/** Operation mit Konfliktbehandlung direkt gegen Dropbox ausführen. */
async function ausfuehren(name, opName, args) {
  const op = OPS[opName];
  if (!op) throw new Error('Unbekannte Operation: ' + opName);
  for (let versuch = 0; versuch < MAX_VERSUCHE; versuch++) {
    const remote = await remoteLaden(name);
    const basis = remote.data || leeresDokument(name);
    if (remote.data) {
      await sicherung(name, remote.data, 'täglich');
      if (op.sicherung) await sicherung(name, remote.data, op.sicherung);
    }
    const neu = kopie(basis);
    const ergebnis = op.fn(neu, kopie(args ?? {}), { heute: heute(), jetzt: jetzt() });
    neu.geaendertAm = jetzt();
    try {
      const r = await zustand.backend.upload(dokPfad(name), blobAus(neu), remote.rev);
      zustand.docs[name] = { data: neu, rev: r.rev };
      await cacheSchreiben(name);
      return ergebnis;
    } catch (e) {
      if (e instanceof KonfliktFehler) {
        console.info('Konflikt beim Speichern – lade neu und wende Änderung erneut an', name, opName);
        continue;
      }
      throw e;
    }
  }
  throw new Error('Speichern ist nach mehreren Versuchen fehlgeschlagen. Bitte erneut versuchen.');
}

/**
 * Änderung durchführen.
 * Wirft ValidierungsFehler (fachlicher Fehler, z. B. "Rechnung ist schon gestellt")
 * oder OfflineFehler (nur bei Operationen, die online sein müssen).
 */
export async function aendern(name, opName, args) {
  const op = OPS[opName];
  setzeStatus('sync');
  try {
    if (zustand.queue.length) await warteschlangeAbarbeiten();
    const ergebnis = await ausfuehren(name, opName, args);
    setzeStatus('bereit');
    return ergebnis;
  } catch (e) {
    if (e instanceof OfflineFehler && !op.nurOnline) {
      // Lokal anwenden und merken
      await lesen(name);
      const neu = kopie(zustand.docs[name].data);
      const ergebnis = op.fn(neu, kopie(args ?? {}), { heute: heute(), jetzt: jetzt() });
      zustand.docs[name] = { ...zustand.docs[name], data: neu };
      await cacheSchreiben(name);
      zustand.queue.push({ doc: name, op: opName, args });
      await idb.set(`queue:${zustand.backend.name}`, zustand.queue);
      setzeStatus('offline', 'Offline gespeichert – wird übertragen, sobald Verbindung besteht.');
      return ergebnis;
    }
    if (e instanceof OfflineFehler) {
      setzeStatus('offline', 'Offline');
      throw new OfflineFehler();
    }
    setzeStatus(e instanceof ValidierungsFehler ? 'bereit' : 'fehler', e instanceof ValidierungsFehler ? '' : e.message);
    throw e;
  } finally {
    benachrichtigen();
  }
}

let abarbeitungLaeuft = null;
async function warteschlangeAbarbeiten() {
  if (abarbeitungLaeuft) return abarbeitungLaeuft;
  abarbeitungLaeuft = (async () => {
    const fehler = [];
    while (zustand.queue.length) {
      const eintrag = zustand.queue[0];
      try {
        await ausfuehren(eintrag.doc, eintrag.op, eintrag.args);
      } catch (e) {
        if (e instanceof OfflineFehler) throw e;
        // Fachlicher Fehler (z. B. Datensatz wurde auf anderem Gerät geändert) -> verwerfen, melden
        fehler.push(`${eintrag.op}: ${e.message}`);
      }
      zustand.queue.shift();
      await idb.set(`queue:${zustand.backend.name}`, zustand.queue);
    }
    if (fehler.length) {
      setzeStatus('fehler', 'Einige Offline-Änderungen konnten nicht übernommen werden: ' + fehler.join('; '));
    }
  })();
  try {
    await abarbeitungLaeuft;
  } finally {
    abarbeitungLaeuft = null;
  }
}

/** Beliebige Datei (PDF, Beleg) ablegen. rev: null = nur neu anlegen, 'overwrite' = überschreiben */
export async function dateiSpeichern(pfad, blob, rev = null) {
  try {
    return await zustand.backend.upload(pfad, blob, rev);
  } catch (e) {
    if (e instanceof KonfliktFehler && rev === null) return { existiert: true };
    throw e;
  }
}

export async function dateiLaden(pfad) {
  return zustand.backend.download(pfad);
}

/** Lokalen Cache eines Backends löschen (beim Abmelden) */
export async function cacheLeeren(beName) {
  const keys = await idb.keys();
  for (const k of keys) {
    const s = String(k);
    if (s.startsWith(`doc:${beName}:`) || s === `queue:${beName}` || s === `backuptag:${beName}`) await idb.del(k);
  }
  zustand.docs = {};
  zustand.queue = [];
}
