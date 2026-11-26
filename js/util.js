// Allgemeine Hilfsfunktionen: Formatierung (de-DE), Parsing, IDs, Datum.
// Beträge werden intern immer als ganze Cent (Integer) gespeichert.

const euroFmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const zahlFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

/** 123456 -> "1.234,56 €" */
export function euro(cent) {
  return euroFmt.format((cent || 0) / 100);
}

/** 123456 -> "1.234,56" (ohne Währungszeichen, für Eingabefelder) */
export function centZuText(cent) {
  if (cent === null || cent === undefined || cent === '') return '';
  return new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cent / 100);
}

/** "1.234,56" / "1234.56" / "12" -> Cent (Integer) oder null */
export function textZuCent(text) {
  if (text === null || text === undefined) return null;
  let s = String(text).trim().replace(/\s|€/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  if (!isFinite(n)) return null;
  return Math.round(n * 100);
}

/** "1,5" -> 1.5 */
export function textZuZahl(text) {
  let s = String(text ?? '').trim().replace(/\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isFinite(n) ? n : null;
}

export function zahl(n) {
  return zahlFmt.format(n || 0);
}

/** ISO "2026-03-05" -> "05.03.2026" */
export function datum(iso) {
  if (!iso) return '';
  const [j, m, t] = iso.slice(0, 10).split('-');
  return `${t}.${m}.${j}`;
}

/** Heutiges Datum als ISO (lokale Zeit) */
export function heute() {
  return isoAus(new Date());
}

export function isoAus(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function plusTage(iso, tage) {
  const [j, m, t] = iso.split('-').map(Number);
  const d = new Date(j, m - 1, t);
  d.setDate(d.getDate() + Number(tage || 0));
  return isoAus(d);
}

export function jahrVon(iso) {
  return Number(String(iso).slice(0, 4));
}

/** Zeitstempel für Protokolle */
export function jetzt() {
  return new Date().toISOString();
}

export function zeitstempelLesbar(isoTs) {
  const d = new Date(isoTs);
  return d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

/** Zufällige, kollisionsarme ID */
export function neueId() {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return Date.now().toString(36) + '-' + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

/** HTML-Escaping für Template-Strings */
export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Tiefe Kopie (nur JSON-Daten) */
export function kopie(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/** Dateinamen-tauglich machen (Umlaute bleiben erhalten, Sonderzeichen raus) */
export function dateiname(s) {
  return String(s || '')
    .replace(/[\\/:*?"<>|#%&{}$!'@+`=]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60);
}

/** Rechnungsnummer aus Format erzeugen. Platzhalter: {JJJJ}, {JJ}, {NNN} (Anzahl N = Stellen) */
export function formatNummer(format, jahr, laufnr) {
  return String(format || '{JJJJ}-{NNN}')
    .replace(/\{JJJJ\}/g, String(jahr))
    .replace(/\{JJ\}/g, String(jahr).slice(2))
    .replace(/\{(N+)\}/g, (_, n) => String(laufnr).padStart(n.length, '0'));
}

export function summePositionen(positionen) {
  return (positionen || []).reduce((s, p) => s + positionBetrag(p), 0);
}

export function positionBetrag(p) {
  return Math.round((Number(p.menge) || 0) * (p.preis || 0));
}

export function istOnline() {
  return navigator.onLine !== false;
}
