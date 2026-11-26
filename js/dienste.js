// Fachliche Abläufe, die mehrere Operationen/Dokumente verbinden
// (z. B. Rechnung stellen = Nummer vergeben + Entwurf entfernen + PDF ablegen).

import * as store from './store.js';
import { ValidierungsFehler } from './ops.js';
import { rechnungPdf, rechnungDateiname, faelligAm } from './pdf-rechnung.js';
import { heute, jahrVon, neueId, kopie, dateiname } from './util.js';
import { OfflineFehler } from './dropbox.js';
import { idb } from './idb.js';
import { bildVerkleinern } from './ui.js';

export const stamm = () => store.aktuell('stammdaten');

export function jahrDoc(jahr) {
  return `jahr:${jahr}`;
}

/** Sicherstellen, dass ein Jahresdokument bekannt und geladen ist. */
export async function jahrLaden(jahr) {
  const s = await store.lesen('stammdaten');
  await store.lesen(jahrDoc(jahr));
  if (!s.jahre.includes(jahr)) await store.aendern('stammdaten', 'jahrRegistrieren', { jahr });
  return store.aktuell(jahrDoc(jahr));
}

/** Alle bekannten Jahre (mind. das aktuelle) laden. */
export async function alleJahreLaden() {
  const s = await store.lesen('stammdaten');
  const jahre = new Set([...(s.jahre || []), jahrVon(heute())]);
  for (const j of jahre) await store.lesen(jahrDoc(j));
  return [...jahre].sort();
}

export function bekannteJahre() {
  const s = stamm();
  return [...new Set([...(s?.jahre || []), jahrVon(heute())])].sort();
}

/** Alle Rechnungen aller geladenen Jahre, neueste zuerst. Mit Jahr-Referenz. */
export function alleRechnungen() {
  const liste = [];
  for (const j of bekannteJahre()) {
    const d = store.aktuell(jahrDoc(j));
    if (d) d.rechnungen.forEach((r) => liste.push({ ...r, _jahr: j }));
  }
  return liste.sort((a, b) => (b.rechnungsdatum + b.nummer).localeCompare(a.rechnungsdatum + a.nummer));
}

export function findeRechnung(id) {
  return alleRechnungen().find((r) => r.id === id) || null;
}

export function istUeberfaellig(r) {
  return r.status === 'gestellt' && r.summe > 0 && faelligAm(r) < heute();
}

export function logoVon(firma) {
  return firma?.logo ? { daten: firma.logo, b: firma.logoB || 1, h: firma.logoH || 1 } : null;
}

// ---------------- Entwürfe ----------------

export function neuerEntwurf(kunde = null) {
  const s = stamm();
  const e = s.einstellungen;
  return {
    id: neueId(),
    kunde: kunde ? kopie(kunde) : null,
    rechnungsdatum: heute(),
    leistungVon: heute(),
    leistungBis: '',
    zahlungszielTage: e.zahlungszielTage,
    positionen: [{ beschreibung: '', menge: 1, einheit: e.einheiten?.[0] || 'Stk.', preis: 0 }],
    einleitung: e.einleitung,
    schluss: e.schluss,
    hinweis19: e.hinweis19,
    erstelltAm: new Date().toISOString(),
  };
}

/** Rechnung als Vorlage duplizieren (neue ID, heutiges Datum). */
export function duplizieren(r) {
  const e = neuerEntwurf(r.kunde);
  e.positionen = kopie(r.positionen).map((p) => ({ ...p, preis: Math.abs(p.preis) }));
  e.zahlungszielTage = r.zahlungszielTage || e.zahlungszielTage;
  return e;
}

export async function entwurfSpeichern(entwurf) {
  await store.aendern('stammdaten', 'entwurfSpeichern', { entwurf });
}

// ---------------- Rechnung stellen ----------------

function firmaOhneLogo(f) {
  const { logo, logoB, logoH, ...rest } = f;
  return rest;
}

export async function rechnungStellen(entwurf) {
  const s = await store.synchronisieren('stammdaten');
  const f = s.firma;
  if (!f.name || !f.strasse || !f.ort || !f.steuernummer) {
    throw new ValidierungsFehler('Bitte zuerst unter „Einstellungen“ Firmenname, Anschrift und Steuernummer eintragen (Pflichtangaben).');
  }
  // Kundendaten aus der Kundenliste aktualisieren (falls dort geändert)
  const aktKunde = s.kunden.find((k) => k.id === entwurf.kunde?.id);
  const e = { ...entwurf, kunde: aktKunde ? kopie(aktKunde) : entwurf.kunde };
  const jahr = jahrVon(e.rechnungsdatum);
  await jahrLaden(jahr);
  const r = await store.aendern(jahrDoc(jahr), 'rechnungStellen', {
    entwurf: e,
    format: s.einstellungen.nummernFormat,
    firma: firmaOhneLogo(f),
  });
  await store.aendern('stammdaten', 'entwurfLoeschen', { id: entwurf.id });
  await pdfAblegen(r, jahr).catch((err) => console.warn('PDF-Ablage fehlgeschlagen', err));
  return r;
}

export function pdfErzeugen(r) {
  return rechnungPdf(r, logoVon(stamm()?.firma));
}

/** PDF der gestellten Rechnung in /Rechnungen/<Jahr>/ ablegen. */
export async function pdfAblegen(r, jahr = jahrVon(r.rechnungsdatum)) {
  const pfad = `/Rechnungen/${jahr}/${rechnungDateiname(r)}`;
  await store.dateiSpeichern(pfad, pdfErzeugen(r), null);
  await store.aendern(jahrDoc(jahr), 'rechnungPdfVermerken', { id: r.id, pfad });
  return pfad;
}

// ---------------- Zahlung ----------------

export async function alsBezahltMarkieren(r, datum, zahlungsart) {
  const rJahr = jahrVon(r.rechnungsdatum);
  const zJahr = jahrVon(datum);
  if (zJahr < rJahr) throw new ValidierungsFehler('Das Zahlungsdatum liegt vor dem Rechnungsjahr.');
  if (datum > heute()) throw new ValidierungsFehler('Das Zahlungsdatum liegt in der Zukunft.');
  const gleichesJahr = rJahr === zJahr;
  if (!gleichesJahr) {
    const zd = await jahrLaden(zJahr);
    if (zd.abschluss) throw new ValidierungsFehler(`Das Jahr ${zJahr} ist bereits abgeschlossen.`);
  }
  const neu = await store.aendern(jahrDoc(rJahr), 'rechnungBezahlt', { id: r.id, datum, zahlungsart, mitBuchung: gleichesJahr });
  if (!gleichesJahr) {
    // Zuflussprinzip: Einnahme gehört ins Jahr der Zahlung
    await store.aendern(jahrDoc(zJahr), 'einnahmeAusRechnung', { rechnung: neu, datum, zahlungsart });
  }
  return neu;
}

// ---------------- Storno ----------------

export async function stornieren(r, grund = '') {
  if (r.stornoVon) throw new ValidierungsFehler('Eine Stornorechnung kann nicht storniert werden.');
  if (!['gestellt', 'bezahlt'].includes(r.status)) throw new ValidierungsFehler('Diese Rechnung kann nicht storniert werden.');
  const s = await store.synchronisieren('stammdaten');
  const datum = heute();
  const sJahr = jahrVon(datum);
  const oJahr = jahrVon(r.rechnungsdatum);
  await jahrLaden(sJahr);
  // Aktuellen Stand des Originals holen
  const od = await store.synchronisieren(jahrDoc(oJahr));
  const original = od.rechnungen.find((x) => x.id === r.id);
  const storno = await store.aendern(jahrDoc(sJahr), 'stornoErstellen', {
    original,
    datum,
    grund,
    format: s.einstellungen.nummernFormat,
  });
  await store.aendern(jahrDoc(oJahr), 'rechnungStorniertMarkieren', { id: r.id, stornoId: storno.id, stornoNummer: storno.nummer });
  await pdfAblegen(storno, sJahr).catch((err) => console.warn('PDF-Ablage fehlgeschlagen', err));
  return storno;
}

// ---------------- Buchungen & Belege ----------------

/** Foto verkleinern (Belege brauchen keine 12 Megapixel) – PDFs bleiben unverändert. */
async function belegVorbereiten(datei) {
  if (datei.type === 'application/pdf' || !datei.type.startsWith('image/')) {
    return { blob: datei, endung: (datei.name.split('.').pop() || 'pdf').toLowerCase() };
  }
  try {
    const bild = await bildVerkleinern(datei, 2000, 0.82);
    const blob = await (await fetch(bild.daten)).blob();
    return { blob, endung: 'jpg' };
  } catch {
    return { blob: datei, endung: (datei.name.split('.').pop() || 'jpg').toLowerCase() };
  }
}

function belegPfad(jahr, belegnr, beschreibung, endung) {
  return `/Belege/${jahr}/${belegnr}_${dateiname(beschreibung).slice(0, 40)}.${endung}`;
}

/**
 * Beleg zu einer Buchung/Anlage ablegen. Offline: wird gemerkt und beim nächsten Sync hochgeladen.
 * @param eintrag  gespeicherte Buchung/Anlage (mit belegnr)
 */
export async function belegAnhaengen(jahr, eintrag, datei, anlage = false) {
  const { blob, endung } = await belegVorbereiten(datei);
  try {
    const pfad = belegPfad(jahr, eintrag.belegnr, eintrag.beschreibung || eintrag.bezeichnung, endung);
    await store.dateiSpeichern(pfad, blob, 'overwrite');
    await store.aendern(jahrDoc(jahr), 'belegVermerken', { id: eintrag.id, pfad, anlage });
    return pfad;
  } catch (e) {
    if (!(e instanceof OfflineFehler)) throw e;
    const key = `belege-wartend:${store.backend().name}`;
    const liste = (await idb.get(key)) || [];
    liste.push({ jahr, id: eintrag.id, anlage, blob, endung });
    await idb.set(key, liste);
    return null;
  }
}

/** Offline aufgenommene Belege nachträglich hochladen (wird nach jedem Sync aufgerufen). */
export async function belegeNachreichen() {
  const key = `belege-wartend:${store.backend().name}`;
  const liste = (await idb.get(key)) || [];
  if (!liste.length) return;
  const rest = [];
  for (let i = 0; i < liste.length; i++) {
    const w = liste[i];
    try {
      const doc = await store.synchronisieren(jahrDoc(w.jahr));
      const e = (w.anlage ? doc.anlagen : doc.buchungen).find((x) => x.id === w.id);
      if (!e) continue; // Buchung existiert nicht (mehr)
      const pfad = belegPfad(w.jahr, e.belegnr, e.beschreibung || e.bezeichnung, w.endung);
      await store.dateiSpeichern(pfad, w.blob, 'overwrite');
      await store.aendern(jahrDoc(w.jahr), 'belegVermerken', { id: w.id, pfad, anlage: w.anlage });
    } catch (e) {
      if (e instanceof OfflineFehler) {
        rest.push(...liste.slice(i));
        break;
      }
      console.warn('Beleg konnte nicht nachgereicht werden', e);
      rest.push(w);
    }
  }
  await idb.set(key, rest);
}

export async function wartendeBelege() {
  return ((await idb.get(`belege-wartend:${store.backend().name}`)) || []).length;
}

export async function buchungSpeichern(buchung, belegDatei = null) {
  const jahr = jahrVon(buchung.datum);
  await jahrLaden(jahr);
  const neu = !(store.aktuell(jahrDoc(jahr)).buchungen.some((b) => b.id === buchung.id));
  const b = await store.aendern(jahrDoc(jahr), neu ? 'buchungAnlegen' : 'buchungAendern', { buchung });
  if (belegDatei && b) await belegAnhaengen(jahr, b, belegDatei);
  return b;
}

export async function anlageSpeichern(anlage, belegDatei = null) {
  const jahr = jahrVon(anlage.datum);
  await jahrLaden(jahr);
  const neu = !(store.aktuell(jahrDoc(jahr)).anlagen.some((a) => a.id === anlage.id));
  const a = await store.aendern(jahrDoc(jahr), neu ? 'anlageAnlegen' : 'anlageAendern', { anlage });
  const gespeichert = a || store.aktuell(jahrDoc(jahr)).anlagen.find((x) => x.id === anlage.id);
  if (belegDatei && gespeichert) await belegAnhaengen(jahr, gespeichert, belegDatei, true);
  return gespeichert;
}

/** Beleg aus Dropbox laden und anzeigen */
export async function belegOeffnen(pfad) {
  const r = await store.dateiLaden(pfad);
  if (!r) throw new ValidierungsFehler('Beleg nicht gefunden.');
  const typ = pfad.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
  const url = URL.createObjectURL(new Blob([r.blob], { type: typ }));
  const w = window.open(url, '_blank');
  if (!w) location.assign(url);
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

// ---------------- PDF teilen / drucken / herunterladen ----------------

export async function pdfTeilen(blob, dateiname, titel) {
  const datei = new File([blob], dateiname, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei], title: titel });
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return true;
      throw e;
    }
  }
  pdfHerunterladen(blob, dateiname);
  return false;
}

export function pdfHerunterladen(blob, dateiname) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = dateiname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function pdfOeffnen(blob) {
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  if (!w) location.assign(url);
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

export function pdfDrucken(blob) {
  // Desktop: unsichtbares iframe + print(); iOS: PDF öffnen, dort über Teilen > Drucken
  const istIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (istIOS) return pdfOeffnen(blob);
  const url = URL.createObjectURL(blob);
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.src = url;
  f.onload = () => {
    try {
      f.contentWindow.focus();
      f.contentWindow.print();
    } catch {
      pdfOeffnen(blob);
    }
  };
  document.body.appendChild(f);
  setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 120000);
}
