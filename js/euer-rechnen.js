// EÜR-Berechnungen: Summen je Kategorie, Monat, Quartal; AfA je Jahr; Umsatz für die Kleinunternehmergrenze.
// Reine Rechenfunktionen auf den geladenen Dokumenten (keine Speicherzugriffe außer store.aktuell).

import * as store from './store.js';
import { jahrVon, heute } from './util.js';

const jahrDoc = (j) => `jahr:${j}`;

/** Wirksamer Betrag einer Buchung (Einnahme +, Ausgabe −) */
export function wirkung(b) {
  return b.art === 'einnahme' ? b.betrag : -b.betrag;
}

/** Zählt die Buchung (nicht storniert)? */
export function aktiv(b) {
  return !b.storniert;
}

export function buchungenJahr(jahr) {
  return store.aktuell(jahrDoc(jahr))?.buchungen || [];
}

/** Alle Anlagegüter aller geladenen Jahre */
export function alleAnlagen(jahre) {
  const liste = [];
  for (const j of jahre) {
    const d = store.aktuell(jahrDoc(j));
    d?.anlagen?.forEach((a) => liste.push(a));
  }
  return liste.sort((a, b) => a.datum.localeCompare(b.datum));
}

/**
 * AfA eines Anlageguts für ein Jahr.
 * GWG: voll im Anschaffungsjahr. Linear: monatsgenau (pro rata temporis), Rest im letzten Jahr.
 * Abgang: im Abgangsjahr wird der verbleibende Restwert vollständig abgeschrieben.
 * @returns { betrag, restAnfang, restEnde, monate: [12 Beträge] }
 */
export function afaFuerJahr(a, jahr) {
  const leer = { betrag: 0, restAnfang: 0, restEnde: 0, monate: new Array(12).fill(0) };
  const j0 = jahrVon(a.datum);
  if (jahr < j0) return leer;
  const m0 = Number(a.datum.slice(5, 7)); // 1..12
  const K = a.kosten;
  const ergebnis = { ...leer, monate: new Array(12).fill(0) };

  // GWG und Nutzungsdauer 1 Jahr (Computer/Software, BMF-Schreiben 22.02.2022): voll im Anschaffungsjahr
  if (a.methode === 'gwg' || Number(a.nutzungsdauer) === 1) {
    ergebnis.restAnfang = jahr === j0 ? K : 0;
    if (jahr === j0) {
      ergebnis.betrag = K;
      ergebnis.monate[m0 - 1] = K;
    }
    return ergebnis;
  }

  const gesamtMonate = Math.max(1, Math.round(Number(a.nutzungsdauer) * 12));
  const monatlich = K / gesamtMonate;
  // abgeschriebene Monate bis Jahresbeginn
  const monateVorher = jahr === j0 ? 0 : 12 - m0 + 1 + (jahr - j0 - 1) * 12;
  const bisher = Math.min(K, Math.round(monatlich * monateVorher));
  ergebnis.restAnfang = K - bisher;
  if (a.abgang && jahrVon(a.abgang) < jahr) return { ...leer };
  if (ergebnis.restAnfang <= 0) return ergebnis;

  const ersterMonat = jahr === j0 ? m0 : 1;
  let betrag;
  if (a.abgang && jahrVon(a.abgang) === jahr) {
    betrag = ergebnis.restAnfang; // Restwert bei Abgang
  } else {
    const monateBisEnde = monateVorher + (12 - ersterMonat + 1);
    betrag = Math.min(K, Math.round(monatlich * monateBisEnde)) - bisher;
  }
  ergebnis.betrag = betrag;
  ergebnis.restEnde = ergebnis.restAnfang - betrag;
  // auf Monate verteilen (für Monatsübersicht)
  const letzterMonat = a.abgang && jahrVon(a.abgang) === jahr ? Number(a.abgang.slice(5, 7)) : 12;
  const anzahl = Math.max(1, letzterMonat - ersterMonat + 1);
  const proMonat = Math.floor(betrag / anzahl);
  for (let m = ersterMonat; m <= letzterMonat; m++) ergebnis.monate[m - 1] = proMonat;
  ergebnis.monate[letzterMonat - 1] += betrag - proMonat * anzahl;
  return ergebnis;
}

/**
 * Vollständige Jahresauswertung.
 * @param jahr
 * @param jahre  alle bekannten Jahre (für Anlagegüter aus Vorjahren)
 * @param bisDatum optional: nur Buchungen bis zu diesem Datum (für Vorjahresvergleich)
 */
export function auswertung(jahr, jahre, bisDatum = null) {
  const kategorien = store.aktuell('stammdaten')?.kategorien || [];
  const umsatzKat = new Set(kategorien.filter((k) => k.umsatz).map((k) => k.id));
  const proKategorie = {};
  const monate = Array.from({ length: 12 }, () => ({ ein: 0, aus: 0, bar: 0 }));
  let einnahmen = 0, ausgaben = 0, umsatz = 0, barEin = 0;

  for (const b of buchungenJahr(jahr)) {
    if (!aktiv(b)) continue;
    if (bisDatum && b.datum > bisDatum) continue;
    const m = Number(b.datum.slice(5, 7)) - 1;
    proKategorie[b.kategorie] = (proKategorie[b.kategorie] || 0) + b.betrag;
    if (b.art === 'einnahme') {
      einnahmen += b.betrag;
      monate[m].ein += b.betrag;
      if (umsatzKat.has(b.kategorie)) umsatz += b.betrag;
      if (b.zahlungsart === 'bar') barEin += b.betrag;
    } else {
      ausgaben += b.betrag;
      monate[m].aus += b.betrag;
    }
  }

  // AfA
  const afaPosten = [];
  for (const a of alleAnlagen(jahre)) {
    const afa = afaFuerJahr(a, jahr);
    if (!afa.betrag && !afa.restAnfang) continue;
    let betrag = afa.betrag;
    if (bisDatum) {
      const bisMonat = jahrVon(bisDatum) > jahr ? 12 : Number(bisDatum.slice(5, 7));
      betrag = afa.monate.slice(0, bisMonat).reduce((s, x) => s + x, 0);
    }
    afaPosten.push({ anlage: a, ...afa });
    const kat = a.methode === 'gwg' ? 'aus_gwg' : 'aus_afa';
    proKategorie[kat] = (proKategorie[kat] || 0) + betrag;
    ausgaben += betrag;
    afa.monate.forEach((x, i) => {
      if (!bisDatum || i < (jahrVon(bisDatum) > jahr ? 12 : Number(bisDatum.slice(5, 7)))) monate[i].aus += x;
    });
  }

  const quartale = [0, 1, 2, 3].map((q) => {
    const ms = monate.slice(q * 3, q * 3 + 3);
    const ein = ms.reduce((s, x) => s + x.ein, 0);
    const aus = ms.reduce((s, x) => s + x.aus, 0);
    return { ein, aus, gewinn: ein - aus };
  });

  return {
    jahr,
    einnahmen,
    ausgaben,
    gewinn: einnahmen - ausgaben,
    umsatz,
    barEin,
    proKategorie,
    afaPosten,
    monate: monate.map((x) => ({ ...x, gewinn: x.ein - x.aus })),
    quartale,
  };
}

/** Umsatz eines Jahres für die Kleinunternehmergrenze */
export function umsatzJahr(jahr) {
  return auswertung(jahr, [jahr]).umsatz;
}

/** Gleicher Stichtag im Vorjahr (für "bis heute"-Vergleich) */
export function stichtagVorjahr(datum = heute()) {
  const j = jahrVon(datum) - 1;
  const md = datum.slice(5);
  return `${j}-${md === '02-29' ? '02-28' : md}`;
}
