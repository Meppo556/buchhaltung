// Rechnungs-PDF nach DIN 5008 (Form B) für Fensterumschlag DL/C6-lang, erzeugt im Browser mit jsPDF.
// Maße in mm. Anschriftfeld: 20 mm von links, 45 mm von oben, 85 x 45 mm.

import { datum, euro, zahl, plusTage, positionBetrag, dateiname } from './util.js';

const L = 25; // linker Rand
const R = 190; // rechter Rand (210 - 20)
const UNTEN = 262; // letzte Zeile für Inhalt vor der Fußzeile

export function rechnungDateiname(r) {
  return `${r.nummer}_${dateiname(r.kunde?.name)}.pdf`;
}

export function faelligAm(r) {
  return plusTage(r.rechnungsdatum, r.zahlungszielTage || 0);
}

function adresszeilen(k) {
  return [k.name, k.zusatz, k.strasse, [k.plz, k.ort].filter(Boolean).join(' '), k.land && k.land !== 'Deutschland' ? k.land : '']
    .map((s) => (s || '').trim())
    .filter(Boolean);
}

/**
 * @param r      Rechnung (gestellt) oder Entwurf (dann Vorschau mit Wasserzeichen)
 * @param logo   { daten, b, h } oder null
 * @returns Blob (application/pdf)
 */
export function rechnungPdf(r, logo = null) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const f = r.firma || {};
  const istEntwurf = !r.nummer;
  const istStorno = !!r.stornoVon;
  pdf.setProperties({ title: `${istStorno ? 'Stornorechnung' : 'Rechnung'} ${r.nummer || 'Entwurf'}`, author: f.name || '', creator: 'Buchhaltung' });

  const schrift = (groesse, stil = 'normal') => {
    pdf.setFont('helvetica', stil);
    pdf.setFontSize(groesse);
  };

  function seitenrahmen() {
    // Falz- und Lochmarken
    pdf.setDrawColor(150);
    pdf.setLineWidth(0.2);
    pdf.line(0, 105, 5, 105);
    pdf.line(0, 148.5, 7, 148.5);
    pdf.line(0, 210, 5, 210);
    // Fußzeile
    pdf.setDrawColor(180);
    pdf.line(L, 272, R, 272);
    schrift(7.5);
    pdf.setTextColor(90);
    const sp1 = [f.name, f.inhaber && f.inhaber !== f.name ? f.inhaber : '', f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean);
    const sp2 = [f.telefon && 'Tel. ' + f.telefon, f.email, f.web, f.steuernummer && 'Steuernummer: ' + f.steuernummer].filter(Boolean);
    const sp3 = [f.bank, f.iban && 'IBAN: ' + f.iban, f.bic && 'BIC: ' + f.bic].filter(Boolean);
    pdf.text(sp1, L, 276);
    pdf.text(sp2, 85, 276);
    pdf.text(sp3, 140, 276);
    pdf.setTextColor(0);
    if (istEntwurf) {
      schrift(60, 'bold');
      pdf.setTextColor(235);
      pdf.text('ENTWURF', 105, 180, { align: 'center', angle: 30 });
      pdf.setTextColor(0);
    }
  }

  // ---------- Seite 1: Kopf ----------
  seitenrahmen();
  let kopfY = 22;
  if (logo?.daten) {
    const maxB = 55, maxH = 22;
    const fak = Math.min(maxB / logo.b, maxH / logo.h);
    const b = logo.b * fak, h = logo.h * fak;
    try {
      pdf.addImage(logo.daten, R - b, 12, b, h);
    } catch (e) {
      console.warn('Logo konnte nicht eingefügt werden', e);
    }
  }
  schrift(15, 'bold');
  pdf.text(f.name || '', L, kopfY);
  schrift(9);
  pdf.setTextColor(80);
  const kopfZeile = [f.strasse, [f.plz, f.ort].filter(Boolean).join(' '), f.telefon, f.email].filter(Boolean).join('  ·  ');
  pdf.text(kopfZeile, L, kopfY + 5.5, { maxWidth: logo?.daten ? 105 : R - L });
  pdf.setTextColor(0);

  // Rücksendeangabe (Zusatzzone, unterste Zeile) – 20 mm von links wie Fensterposition
  const absender = [f.name, f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  schrift(7);
  pdf.setTextColor(90);
  pdf.text(absender, 25, 59.5, { maxWidth: 80 });
  pdf.setDrawColor(160);
  pdf.line(25, 60.5, 25 + Math.min(80, pdf.getTextWidth(absender)), 60.5);
  pdf.setTextColor(0);

  // Anschrift (Anschriftzone ab 62,7 mm)
  schrift(10.5);
  pdf.text(adresszeilen(r.kunde || {}), 25, 67.5, { lineHeightFactor: 1.25 });

  // Informationsblock rechts
  const info = [];
  info.push([istStorno ? 'Stornorechnung Nr.' : 'Rechnung Nr.', r.nummer || '— (Entwurf)']);
  if (istStorno) info.push(['zu Rechnung Nr.', r.stornoVonNummer]);
  info.push(['Rechnungsdatum', datum(r.rechnungsdatum)]);
  if (r.leistungBis && r.leistungBis !== r.leistungVon) {
    info.push(['Leistungszeitraum', `${datum(r.leistungVon)} –`]);
    info.push(['', datum(r.leistungBis)]);
  } else {
    info.push(['Leistungsdatum', datum(r.leistungVon)]);
  }
  if (r.kunde?.nr) info.push(['Kundennummer', r.kunde.nr]);
  if (f.steuernummer) info.push(['Steuernummer', f.steuernummer]);
  schrift(9);
  let iy = 52;
  for (const [k, v] of info) {
    pdf.setTextColor(90);
    pdf.text(k, 125, iy);
    pdf.setTextColor(0);
    pdf.text(String(v || ''), R, iy, { align: 'right' });
    iy += 4.8;
  }

  // ---------- Betreff & Einleitung ----------
  let y = 103;
  schrift(14, 'bold');
  pdf.text(`${istStorno ? 'Stornorechnung' : 'Rechnung'} ${r.nummer || ''}`.trim(), L, y);
  y += 9;
  schrift(10);
  if (r.einleitung) {
    const zeilen = pdf.splitTextToSize(r.einleitung, R - L);
    pdf.text(zeilen, L, y, { lineHeightFactor: 1.35 });
    y += zeilen.length * 4.8 + 4;
  }

  // ---------- Positionen ----------
  const sp = { pos: L, besch: L + 9, menge: 128, einheit: 130, preis: 163, gesamt: R };
  const beschBreite = sp.menge - sp.besch - 14;

  function tabellenkopf() {
    schrift(8.5, 'bold');
    pdf.setFillColor(242, 242, 242);
    pdf.rect(L - 1.5, y - 4.2, R - L + 3, 6.2, 'F');
    pdf.text('Pos.', sp.pos, y);
    pdf.text('Beschreibung', sp.besch, y);
    pdf.text('Menge', sp.menge, y, { align: 'right' });
    pdf.text('Einheit', sp.einheit, y);
    pdf.text('Einzelpreis', sp.preis, y, { align: 'right' });
    pdf.text('Gesamt', sp.gesamt, y, { align: 'right' });
    y += 7;
  }

  function neueSeite() {
    pdf.addPage();
    seitenrahmen();
    y = 25;
    schrift(9);
    pdf.setTextColor(90);
    pdf.text(`${istStorno ? 'Stornorechnung' : 'Rechnung'} ${r.nummer || '(Entwurf)'} – Fortsetzung`, L, y);
    pdf.setTextColor(0);
    y += 9;
    tabellenkopf();
  }

  tabellenkopf();
  (r.positionen || []).forEach((p, i) => {
    schrift(9.5);
    const zeilen = pdf.splitTextToSize(p.beschreibung || '', beschBreite);
    const hoehe = zeilen.length * 4.4;
    if (y + hoehe > UNTEN) neueSeite();
    schrift(9.5);
    pdf.text(String(i + 1), sp.pos, y);
    pdf.text(zeilen, sp.besch, y, { lineHeightFactor: 1.3 });
    pdf.text(zahl(p.menge), sp.menge, y, { align: 'right' });
    pdf.text(p.einheit || '', sp.einheit, y);
    pdf.text(euro(p.preis), sp.preis, y, { align: 'right' });
    pdf.text(euro(positionBetrag(p)), sp.gesamt, y, { align: 'right' });
    y += hoehe + 2.6;
  });

  // ---------- Summe ----------
  if (y + 40 > UNTEN) neueSeite();
  pdf.setDrawColor(0);
  pdf.setLineWidth(0.3);
  pdf.line(120, y - 1, R, y - 1);
  y += 5;
  schrift(11, 'bold');
  pdf.text(istStorno ? 'Gutschriftsbetrag' : 'Rechnungsbetrag', 120, y);
  pdf.text(euro(r.summe), R, y, { align: 'right' });
  y += 10;

  // ---------- Hinweise ----------
  schrift(9.5);
  const absaetze = [];
  if (r.hinweis19) absaetze.push(r.hinweis19);
  if (r.schluss) absaetze.push(r.schluss.replace(/\{FAELLIG\}/g, datum(faelligAm(r))));
  absaetze.push('Mit freundlichen Grüßen');
  absaetze.push(f.inhaber || f.name || '');
  for (const a of absaetze) {
    const zeilen = pdf.splitTextToSize(a, R - L);
    if (y + zeilen.length * 4.5 > UNTEN) neueSeite();
    pdf.text(zeilen, L, y, { lineHeightFactor: 1.35 });
    y += zeilen.length * 4.6 + 2.5;
  }

  // ---------- Seitenzahlen ----------
  const n = pdf.getNumberOfPages();
  if (n > 1) {
    for (let s = 1; s <= n; s++) {
      pdf.setPage(s);
      schrift(8);
      pdf.setTextColor(90);
      pdf.text(`Seite ${s} von ${n}`, R, 268, { align: 'right' });
      pdf.setTextColor(0);
    }
  }

  return pdf.output('blob');
}
