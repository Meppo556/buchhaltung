// CSV-Import bisheriger EÜR-Listen (z. B. aus Excel/Numbers).
// Erwartet Spalten: Datum; Beschreibung; Einnahmen; Ausgaben  (optional: Pos.; Gewinn/Saldo; Betrag)
// - Zeichensatz UTF-8 oder Windows-1252 (Excel) wird automatisch erkannt
// - "*" in der Beschreibung = Barzahlung (wird entfernt)
// - offensichtliche Tippfehler im Jahr werden auf das Jahr der Datei korrigiert (mit Hinweis)
// - laufender Saldo (Spalte "Gewinn") wird geprüft, um fehlende/doppelte Zeilen zu erkennen

import { textZuCent, datum as datumText } from './util.js';

export async function dateiLesen(datei) {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function zeilenTrennen(text) {
  const trenner = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const zeilen = [];
  for (const roh of text.split(/\r?\n/)) {
    if (!roh.trim()) continue;
    // einfache CSV-Zerlegung mit Anführungszeichen
    const felder = [];
    let feld = '', inQ = false;
    for (let i = 0; i < roh.length; i++) {
      const c = roh[i];
      if (c === '"') {
        if (inQ && roh[i + 1] === '"') { feld += '"'; i++; } else inQ = !inQ;
      } else if (c === trenner && !inQ) { felder.push(feld); feld = ''; }
      else feld += c;
    }
    felder.push(feld);
    zeilen.push(felder.map((f) => f.trim()));
  }
  return zeilen;
}

function spalte(kopf, ...muster) {
  return kopf.findIndex((k) => muster.some((m) => m.test(k)));
}

function datumParsen(s) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(s.trim());
  if (m) {
    let j = Number(m[3]);
    if (j < 100) j += 2000;
    return `${j}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s.trim())) return s.trim();
  return null;
}

function betragParsen(s) {
  if (!s || !s.replace(/[€\s]/g, '')) return null;
  return textZuCent(s.replace(/[€\s]/g, '').replace(/ /g, ''));
}

// Kategorie-Vorschläge anhand der Beschreibung (Reihenfolge = Priorität)
const REGELN_AUSGABE = [
  [/regal|stand\b|\(stand|veranstalt|markt|messe/i, 'aus_markt'],
  [/schreibwaren|büro|buero|briefmarke|porto|druckerpa|papier/i, 'aus_buero'],
  [/sc?ent?sy|scenty|candle\s?wa|duftkerze|carbars?|worldtour|kit\b/i, 'aus_waren'],
  [/geschenk|bastel|gewürz|duschbad|kneipp|verpackung|tüte|box/i, 'aus_waren'],
  [/werbung|flyer|visitenkarte|anzeige/i, 'aus_werbung'],
  [/telefon|handy|internet/i, 'aus_telefon'],
  [/software|abo|app\b|hosting|domain/i, 'aus_edv'],
];

export function kategorieVorschlag(art, beschreibung) {
  if (art === 'einnahme') {
    if (/provision/i.test(beschreibung)) return 'ein_provision';
    return 'ein_betrieb';
  }
  for (const [re, kat] of REGELN_AUSGABE) if (re.test(beschreibung)) return kat;
  return 'aus_sonst';
}

/**
 * CSV analysieren.
 * @returns { jahr, zeilen: [{ nr, datum, datumOriginal, art, betrag, beschreibung, kategorie, zahlungsart, warnungen[], importRef, uebernehmen }], fehler[] }
 */
export function analysieren(text, dateiname, standardZahlungsart = 'ueberweisung') {
  const roh = zeilenTrennen(text);
  if (roh.length < 2) return { fehler: ['Die Datei enthält keine Daten.'], zeilen: [] };
  const kopf = roh[0].map((k) => k.toLowerCase());
  const iDatum = spalte(kopf, /datum/);
  const iBeschr = spalte(kopf, /beschreib|text|verwendung/);
  const iEin = spalte(kopf, /einnahme/);
  const iAus = spalte(kopf, /ausgabe/);
  const iBetrag = spalte(kopf, /^betrag/);
  const iSaldo = spalte(kopf, /gewinn|saldo/);
  const fehler = [];
  if (iDatum < 0 || iBeschr < 0 || (iEin < 0 && iAus < 0 && iBetrag < 0)) {
    return { fehler: ['Spalten nicht erkannt. Erwartet: Datum; Beschreibung; Einnahmen; Ausgaben'], zeilen: [] };
  }

  const zeilen = [];
  roh.slice(1).forEach((f, idx) => {
    const nr = idx + 2; // Zeilennummer in der Datei
    const datumRoh = f[iDatum] || '';
    const d = datumParsen(datumRoh);
    const ein = iEin >= 0 ? betragParsen(f[iEin]) : null;
    const aus = iAus >= 0 ? betragParsen(f[iAus]) : null;
    const betr = iBetrag >= 0 ? betragParsen(f[iBetrag]) : null;
    let beschreibung = (f[iBeschr] || '').replace(/\s+/g, ' ').trim();
    if (!d && !beschreibung && ein === null && aus === null) return; // Leerzeile
    const warnungen = [];
    let art, betrag;
    if (ein) { art = 'einnahme'; betrag = Math.abs(ein); }
    else if (aus) { art = 'ausgabe'; betrag = Math.abs(aus); }
    else if (betr) { art = betr > 0 ? 'einnahme' : 'ausgabe'; betrag = Math.abs(betr); }
    else warnungen.push('Kein Betrag');
    if (!d) warnungen.push(`Datum nicht lesbar: „${datumRoh}“`);
    const bar = beschreibung.includes('*');
    if (bar) beschreibung = beschreibung.replace(/\s*\*\s*/g, ' ').trim();
    const saldo = iSaldo >= 0 ? betragParsen(f[iSaldo]) : undefined;
    zeilen.push({
      nr,
      datum: d,
      datumOriginal: datumRoh,
      art,
      betrag,
      beschreibung,
      kategorie: art ? kategorieVorschlag(art, beschreibung) : '',
      zahlungsart: bar ? 'bar' : standardZahlungsart,
      bar,
      saldo,
      warnungen,
    });
  });

  // Jahr der Datei = häufigstes Jahr
  const zaehl = {};
  zeilen.forEach((z) => z.datum && (zaehl[z.datum.slice(0, 4)] = (zaehl[z.datum.slice(0, 4)] || 0) + 1));
  const jahr = Number(Object.entries(zaehl).sort((a, b) => b[1] - a[1])[0]?.[0]);
  zeilen.forEach((z) => {
    if (z.datum && Number(z.datum.slice(0, 4)) !== jahr) {
      z.warnungen.push(`Jahr korrigiert: ${z.datumOriginal} → ${datumText(jahr + z.datum.slice(4))}`);
      z.datum = jahr + z.datum.slice(4);
      z.korrigiert = true;
    }
  });

  // Saldo-Prüfung (laufender Gewinn)
  if (iSaldo >= 0) {
    let vorher = 0;
    zeilen.forEach((z) => {
      if (!z.art) return;
      const erwartet = vorher + (z.art === 'einnahme' ? z.betrag : -z.betrag);
      if (z.saldo === null || z.saldo === undefined) {
        z.warnungen.push('Ohne laufenden Saldo in der Liste – bitte prüfen, ob die Zeile echt ist (oder doppelt).');
        z.saldoFehlt = true;
        return; // Saldo nicht fortschreiben, da die Liste sie offenbar nicht mitzählt
      }
      if (Math.abs(z.saldo - erwartet) > 1) z.warnungen.push(`Saldo passt nicht (erwartet ${(erwartet / 100).toFixed(2)}, in Datei ${(z.saldo / 100).toFixed(2)}).`);
      vorher = z.saldo;
    });
  }

  // Eindeutige Import-Referenz: gleicher Inhalt mehrfach -> laufender Zähler
  const gesehen = {};
  zeilen.forEach((z) => {
    const schluessel = `${z.datum}|${z.art}|${z.betrag}|${z.beschreibung.toLowerCase()}`;
    gesehen[schluessel] = (gesehen[schluessel] || 0) + 1;
    z.importRef = `csv:${schluessel}|${gesehen[schluessel]}`;
    z.uebernehmen = !!(z.datum && z.art && z.betrag && z.beschreibung);
  });

  if (!jahr) fehler.push('Kein gültiges Datum gefunden.');
  return { jahr, zeilen, fehler, datei: dateiname };
}
