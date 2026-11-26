// Jahresabschluss-PDF: Deckblatt, Ergebnis, Einnahmen/Ausgaben nach Kategorien (Reihenfolge Anlage EÜR),
// Monatsübersicht, AfA-Übersicht, Anhang mit vollständiger Buchungsliste. Erstellungsdatum + Seitenzahlen.

import { euro, datum, heute } from './util.js';
import { ZAHLUNGSARTEN, KATEGORIE_KURZ } from './ops.js';

const L = 20, R = 190, OBEN = 22, UNTEN = 280;
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * @param p { jahr, firma, kategorien, auswertung, buchungen, abschluss }
 */
export function euerPdf({ jahr, firma: f, kategorien, auswertung: a, buchungen }) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: `Einnahmenüberschussrechnung ${jahr}`, author: f.name || '', creator: 'Buchhaltung' });
  const schrift = (g, s = 'normal') => {
    pdf.setFont('helvetica', s);
    pdf.setFontSize(g);
  };
  const grau = (v = 90) => pdf.setTextColor(v);
  const schwarz = () => pdf.setTextColor(0);
  let y = OBEN;

  function neueSeite() {
    pdf.addPage();
    y = OBEN;
    schrift(8);
    grau();
    pdf.text(`${f.name || ''} – Einnahmenüberschussrechnung ${jahr}`, L, 12);
    pdf.setDrawColor(200);
    pdf.line(L, 14, R, 14);
    schwarz();
  }
  function platz(h) {
    if (y + h > UNTEN) neueSeite();
  }
  function ueberschrift(t) {
    platz(16);
    schrift(13, 'bold');
    pdf.text(t, L, y);
    y += 8;
  }

  /** Tabelle mit Kopfzeile, Umbruch und wiederholtem Kopf. spalten: [{ titel, breite, rechts }] */
  function tabelle(spalten, zeilen, { groesse = 9, fett = () => false, fuss = null } = {}) {
    const zeilenH = groesse * 0.45;
    const xs = [];
    let x = L;
    spalten.forEach((s) => { xs.push(x); x += s.breite; });
    const kopf = () => {
      platz(10);
      schrift(groesse - 0.5, 'bold');
      pdf.setFillColor(240, 240, 240);
      pdf.rect(L - 1, y - zeilenH - 0.6, R - L + 2, zeilenH + 2.4, 'F');
      spalten.forEach((s, i) => pdf.text(s.titel, s.rechts ? xs[i] + s.breite - 1 : xs[i], y, { align: s.rechts ? 'right' : 'left' }));
      y += zeilenH + 2.2;
    };
    kopf();
    const zeile = (werte, istFett) => {
      schrift(groesse, istFett ? 'bold' : 'normal');
      const teile = werte.map((w, i) => (spalten[i].rechts ? [String(w ?? '')] : pdf.splitTextToSize(String(w ?? ''), spalten[i].breite - 2)));
      const n = Math.max(...teile.map((t) => t.length));
      if (y + n * zeilenH > UNTEN) {
        neueSeite();
        kopf();
        schrift(groesse, istFett ? 'bold' : 'normal');
      }
      teile.forEach((t, i) => pdf.text(t, spalten[i].rechts ? xs[i] + spalten[i].breite - 1 : xs[i], y, { align: spalten[i].rechts ? 'right' : 'left', lineHeightFactor: 1.15 }));
      y += n * zeilenH + 1;
    };
    zeilen.forEach((w, i) => zeile(w, fett(i)));
    if (fuss) {
      pdf.setDrawColor(0);
      pdf.setLineWidth(0.3);
      pdf.line(L, y - zeilenH + 0.2, R, y - zeilenH + 0.2);
      y += 1;
      zeile(fuss, true);
    }
    y += 4;
  }

  // ---------- Deckblatt ----------
  y = 60;
  schrift(24, 'bold');
  pdf.text('Einnahmenüberschussrechnung', L, y);
  y += 11;
  schrift(16);
  pdf.text(`Wirtschaftsjahr ${jahr}`, L, y);
  y += 8;
  schrift(11);
  grau();
  pdf.text(`Zeitraum: 01.01.${jahr} – 31.12.${jahr}`, L, y);
  schwarz();
  y += 22;
  schrift(11);
  const firma = [f.name, f.inhaber && f.inhaber !== f.name ? `Inhaber/in: ${f.inhaber}` : '', f.strasse, [f.plz, f.ort].filter(Boolean).join(' '), '', f.steuernummer ? `Steuernummer: ${f.steuernummer}` : '', 'Kleinunternehmer gemäß § 19 UStG', 'Gewinnermittlung nach § 4 Abs. 3 EStG (Zufluss-/Abflussprinzip)'].filter((z, i, arr) => z !== '' || (i > 0 && arr[i - 1] !== ''));
  pdf.text(firma, L, y, { lineHeightFactor: 1.45 });
  y += firma.length * 6.2 + 14;

  // Ergebnis-Kasten
  pdf.setDrawColor(0);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(L, y, R - L, 38, 2, 2);
  schrift(11);
  const zeileK = (t, w, fettig) => {
    schrift(fettig ? 13 : 11, fettig ? 'bold' : 'normal');
    pdf.text(t, L + 6, y);
    pdf.text(euro(w), R - 6, y, { align: 'right' });
  };
  y += 10;
  zeileK('Summe der Betriebseinnahmen', a.einnahmen);
  y += 8;
  zeileK('Summe der Betriebsausgaben', a.ausgaben);
  pdf.setLineWidth(0.2);
  pdf.line(L + 6, y + 3.5, R - 6, y + 3.5);
  y += 11;
  zeileK(a.gewinn >= 0 ? 'Gewinn' : 'Verlust', a.gewinn, true);

  // ---------- Ergebnis nach Kategorien ----------
  neueSeite();
  ueberschrift('1. Ergebnisrechnung');
  schrift(8.5);
  grau();
  pdf.text('Gliederung und Bezeichnungen orientieren sich an der Anlage EÜR. Beträge nach Zahlungsdatum (§ 11 EStG).', L, y);
  schwarz();
  y += 7;
  const zeilenFuer = (typ) =>
    kategorien.filter((k) => k.typ === typ && (a.proKategorie[k.id] || 0) !== 0).map((k) => [k.name, euro(a.proKategorie[k.id])]);
  schrift(11, 'bold');
  pdf.text('Betriebseinnahmen', L, y);
  y += 6;
  tabelle([{ titel: 'Kategorie', breite: 130 }, { titel: 'Betrag', breite: 40, rechts: true }], zeilenFuer('einnahme'), { fuss: ['Summe Betriebseinnahmen', euro(a.einnahmen)] });
  schrift(11, 'bold');
  platz(14);
  pdf.text('Betriebsausgaben', L, y);
  y += 6;
  tabelle([{ titel: 'Kategorie', breite: 130 }, { titel: 'Betrag', breite: 40, rechts: true }], zeilenFuer('ausgabe'), { fuss: ['Summe Betriebsausgaben', euro(a.ausgaben)] });
  platz(14);
  schrift(12, 'bold');
  pdf.text(a.gewinn >= 0 ? 'Gewinn' : 'Verlust', L, y);
  pdf.text(euro(a.gewinn), R - 1, y, { align: 'right' });
  y += 12;

  // ---------- Monatsübersicht ----------
  ueberschrift('2. Monatsübersicht');
  tabelle(
    [{ titel: 'Monat', breite: 50 }, { titel: 'Einnahmen', breite: 40, rechts: true }, { titel: 'Ausgaben', breite: 40, rechts: true }, { titel: 'Ergebnis', breite: 40, rechts: true }],
    a.monate.map((m, i) => [MONATE[i], euro(m.ein), euro(m.aus), euro(m.gewinn)]),
    { fuss: ['Summe', euro(a.einnahmen), euro(a.ausgaben), euro(a.gewinn)] }
  );

  // ---------- AfA ----------
  ueberschrift('3. Anlagegüter und Abschreibungen (AfA)');
  if (a.afaPosten.length) {
    tabelle(
      [
        { titel: 'Anlagegut', breite: 44 },
        { titel: 'Anschaffung', breite: 21 },
        { titel: 'Kosten', breite: 22, rechts: true },
        { titel: 'Methode', breite: 21 },
        { titel: 'Wert 01.01.', breite: 21, rechts: true },
        { titel: 'AfA ' + jahr, breite: 21, rechts: true },
        { titel: 'Wert 31.12.', breite: 20, rechts: true },
      ],
      a.afaPosten.map((p) => [
        `${p.anlage.bezeichnung}${p.anlage.belegnr ? ` (${p.anlage.belegnr})` : ''}${p.anlage.abgang ? `, Abgang ${datum(p.anlage.abgang)}` : ''}`,
        datum(p.anlage.datum),
        euro(p.anlage.kosten),
        p.anlage.methode === 'gwg' ? 'GWG sofort' : `linear ${p.anlage.nutzungsdauer} J.`,
        euro(p.restAnfang),
        euro(p.betrag),
        euro(p.restEnde),
      ]),
      { groesse: 8.5, fuss: ['Summe', '', '', '', '', euro(a.afaPosten.reduce((s, p) => s + p.betrag, 0)), ''] }
    );
  } else {
    schrift(9.5);
    pdf.text('Keine Anlagegüter im Wirtschaftsjahr.', L, y);
    y += 10;
  }

  // ---------- Anhang: Buchungsliste ----------
  neueSeite();
  ueberschrift(`Anhang: Buchungsliste ${jahr}`);
  const kName = Object.fromEntries(kategorien.map((k) => [k.id, KATEGORIE_KURZ[k.id] || k.name]));
  const za = Object.fromEntries(ZAHLUNGSARTEN.map((z) => [z.id, z.name]));
  const sortiert = [...buchungen].sort((x, z) => (x.datum + x.belegnr).localeCompare(z.datum + z.belegnr));
  tabelle(
    [
      { titel: 'Datum', breite: 18 },
      { titel: 'Beleg', breite: 21 },
      { titel: 'Beschreibung', breite: 70 },
      { titel: 'Kategorie', breite: 28 },
      { titel: 'Zahlung', breite: 15 },
      { titel: 'Betrag', breite: 18, rechts: true },
    ],
    sortiert.map((b) => [
      datum(b.datum),
      b.belegnr,
      (b.storniert ? '[storniert] ' : '') + b.beschreibung,
      kName[b.kategorie] || b.kategorie,
      za[b.zahlungsart] || '',
      b.storniert ? `(${euro(b.art === 'einnahme' ? b.betrag : -b.betrag)})` : euro(b.art === 'einnahme' ? b.betrag : -b.betrag),
    ]),
    { groesse: 7.5 }
  );
  schrift(8);
  grau();
  platz(10);
  pdf.text(`${sortiert.filter((b) => !b.storniert).length} Buchungen${sortiert.some((b) => b.storniert) ? `, ${sortiert.filter((b) => b.storniert).length} storniert (in Klammern, nicht in den Summen enthalten)` : ''}. Abschreibungen (AfA/GWG) siehe Abschnitt 3.`, L, y);
  schwarz();

  // ---------- Fußzeilen ----------
  const n = pdf.getNumberOfPages();
  for (let s = 1; s <= n; s++) {
    pdf.setPage(s);
    schrift(8);
    grau();
    pdf.text(`Erstellt am ${datum(heute())}`, L, 290);
    pdf.text(`Seite ${s} von ${n}`, R, 290, { align: 'right' });
    schwarz();
  }
  return pdf.output('blob');
}
