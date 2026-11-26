// Jahresabschluss: EÜR-PDF (automatisch in Dropbox), CSV-Export, ZIP mit Belegen, Jahr abschließen.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$, mitSperre, meldung, bestaetigen } from '../ui.js';
import { esc, euro, heute, jahrVon, datum, zeitstempelLesbar } from '../util.js';
import { titel, abfrage } from '../app.js';
import { auswertung } from '../euer-rechnen.js';
import { euerPdf } from '../pdf-euer.js';
import { ZAHLUNGSARTEN } from '../ops.js';

let ergebnisse = {}; // jahr -> { pdf, csv, zip } (Blobs der letzten Erstellung)

function zahlCsv(cent) {
  return (cent / 100).toFixed(2).replace('.', ',');
}
function csvFeld(v) {
  const s = String(v ?? '');
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function csvText(zeilen) {
  return '﻿' + zeilen.map((z) => z.map(csvFeld).join(';')).join('\r\n') + '\r\n';
}

function daten(jahr, jahre) {
  const s = store.aktuell('stammdaten');
  const doc = store.aktuell(d.jahrDoc(jahr));
  return { s, doc, a: auswertung(jahr, jahre) };
}

export function buchungenCsv(jahr, jahre) {
  const { s, doc, a } = daten(jahr, jahre);
  const kName = Object.fromEntries(s.kategorien.map((k) => [k.id, k.name]));
  const za = Object.fromEntries(ZAHLUNGSARTEN.map((z) => [z.id, z.name]));
  const zeilen = [['Datum', 'Belegnummer', 'Art', 'Kategorie', 'Beschreibung', 'Zahlungsart', 'Betrag (EUR)', 'Status', 'Belegdatei']];
  [...doc.buchungen]
    .sort((x, y) => (x.datum + x.belegnr).localeCompare(y.datum + y.belegnr))
    .forEach((b) =>
      zeilen.push([
        datum(b.datum),
        b.belegnr,
        b.art === 'einnahme' ? 'Einnahme' : 'Ausgabe',
        kName[b.kategorie] || b.kategorie,
        b.beschreibung,
        za[b.zahlungsart] || '',
        zahlCsv(b.art === 'einnahme' ? b.betrag : -b.betrag),
        b.storniert ? 'storniert' : b.gegenbuchung ? 'Korrektur' : '',
        b.belegPfad ? b.belegPfad.split('/').pop() : '',
      ])
    );
  a.afaPosten.forEach((p) =>
    zeilen.push([`31.12.${jahr}`, p.anlage.belegnr || '', 'Abschreibung', kName[p.anlage.methode === 'gwg' ? 'aus_gwg' : 'aus_afa'], p.anlage.bezeichnung, '', zahlCsv(-p.betrag), '', ''])
  );
  return csvText(zeilen);
}

export function uebersichtCsv(jahr, jahre) {
  const { s, a } = daten(jahr, jahre);
  const zeilen = [['Bereich', 'Kategorie', 'Betrag (EUR)']];
  for (const typ of ['einnahme', 'ausgabe']) {
    s.kategorien.filter((k) => k.typ === typ && a.proKategorie[k.id]).forEach((k) => zeilen.push([typ === 'einnahme' ? 'Betriebseinnahmen' : 'Betriebsausgaben', k.name, zahlCsv(a.proKategorie[k.id])]));
  }
  zeilen.push(['Summe', 'Betriebseinnahmen', zahlCsv(a.einnahmen)]);
  zeilen.push(['Summe', 'Betriebsausgaben', zahlCsv(a.ausgaben)]);
  zeilen.push(['Ergebnis', a.gewinn >= 0 ? 'Gewinn' : 'Verlust', zahlCsv(a.gewinn)]);
  return csvText(zeilen);
}

function pdfErstellen(jahr, jahre) {
  const { s, doc, a } = daten(jahr, jahre);
  return euerPdf({ jahr, firma: s.firma, kategorien: s.kategorien, auswertung: a, buchungen: doc.buchungen });
}

export async function jahresabschlussAnsicht(el) {
  await store.lesen('stammdaten');
  const jahre = await d.alleJahreLaden();
  const q = abfrage();
  const aktJahr = jahrVon(heute());
  let jahr = Number(q.get('jahr')) || aktJahr - 1;
  if (!jahre.includes(jahr)) jahr = jahre.includes(aktJahr - 1) ? aktJahr - 1 : aktJahr;
  titel(`Jahresabschluss ${jahr}`, 'zurueck');
  const { doc, a } = daten(jahr, jahre);
  const pdfExporte = (doc.exporte || []).filter((e) => e.art === 'pdf');
  const letzter = pdfExporte[pdfExporte.length - 1];
  const erg = ergebnisse[jahr] || {};
  const ohneBeleg = doc.buchungen.filter((b) => !b.storniert && !b.belegPfad && !b.rechnungId && b.art === 'ausgabe').length;
  const kannAbschliessen = !doc.abschluss && jahr < aktJahr;

  el.innerHTML = `
    <div class="chips">${jahre.slice().reverse().map((j) => `<a href="#/jahresabschluss?jahr=${j}" class="${j === jahr ? 'aktiv' : ''}">${j}</a>`).join('')}</div>
    <section class="karte">
      <h3>Ergebnis ${jahr}${jahr === aktJahr ? ' (vorläufig – Jahr läuft noch)' : ''}</h3>
      <div class="kennzahlen drei">
        <div><span class="klein">Einnahmen</span><strong>${euro(a.einnahmen)}</strong></div>
        <div><span class="klein">Ausgaben</span><strong>${euro(a.ausgaben)}</strong></div>
        <div><span class="klein">${a.gewinn >= 0 ? 'Gewinn' : 'Verlust'}</span><strong>${euro(a.gewinn)}</strong></div>
      </div>
      <p class="klein">${doc.buchungen.filter((b) => !b.storniert).length} Buchungen · ${a.afaPosten.length} Anlagegüter${ohneBeleg ? ` · <span class="rot">${ohneBeleg} Ausgaben ohne Beleg</span>` : ''}</p>
      <p class="klein">Status: ${doc.abschluss ? `<strong>abgeschlossen</strong> am ${zeitstempelLesbar(doc.abschluss.am)}` : 'offen'}${letzter ? ` · PDF zuletzt erstellt ${zeitstempelLesbar(letzter.am)}` : ''}</p>
      ${doc.abschluss?.nachtraeglichGeaendert ? '<p class="hinweis warnung">Nach dem Abschluss wurden Korrekturen gebucht – bitte das PDF neu erstellen.</p>' : ''}
    </section>

    <section class="karte">
      <h3>1. EÜR als PDF</h3>
      <p class="klein">Deckblatt, Ergebnis nach Kategorien (wie Anlage EÜR), Monatsübersicht, AfA, vollständige Buchungsliste. Wird in Dropbox unter /Jahresabschluss/${jahr}/ abgelegt.</p>
      <button class="knopf primaer gross" data-aktion="pdf">${erg.pdf ? 'PDF neu erstellen' : 'PDF erstellen'}</button>
      ${erg.pdf ? `<div class="knopf-reihe">
        <button class="knopf" data-aktion="pdf-ansehen">Ansehen</button>
        <button class="knopf" data-aktion="pdf-teilen">Teilen</button>
        <button class="knopf" data-aktion="pdf-laden">Herunterladen</button>
      </div>` : ''}
    </section>

    <section class="karte">
      <h3>2. Für den Steuerberater</h3>
      <div class="knopf-reihe">
        <button class="knopf" data-aktion="csv">CSV-Export</button>
        <button class="knopf" data-aktion="zip">ZIP mit allen Belegen</button>
      </div>
      <p class="klein" id="fortschritt"></p>
    </section>

    <section class="karte">
      <h3>3. Jahr abschließen</h3>
      ${doc.abschluss
        ? '<p>Dieses Jahr ist abgeschlossen. Buchungen können nur noch per Korrekturbuchung geändert werden.</p>'
        : `<p class="klein">Nach dem Abschluss sind Buchungen dieses Jahres nur noch per Korrekturbuchung änderbar. ${jahr >= aktJahr ? 'Möglich ab 01.01.' + (jahr + 1) + '.' : pdfExporte.length ? '' : 'Bitte zuerst das PDF erstellen.'}</p>
           <button class="knopf gross" data-aktion="abschliessen" ${kannAbschliessen && pdfExporte.length ? '' : 'disabled'}>Jahr ${jahr} abschließen</button>`}
    </section>`;

  const fortschritt = (t) => ($('#fortschritt', el).textContent = t);

  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (!b) return;
    const aktion = b.dataset.aktion;
    const name = `EUER_${jahr}`;
    if (aktion === 'pdf-ansehen') return d.pdfOeffnen(erg.pdf);
    if (aktion === 'pdf-teilen') return d.pdfTeilen(erg.pdf, `${name}.pdf`, `EÜR ${jahr}`).catch(() => {});
    if (aktion === 'pdf-laden') return d.pdfHerunterladen(erg.pdf, `${name}.pdf`);
    if (aktion === 'pdf') {
      return mitSperre(b, async () => {
        await pdfErzeugenUndAblegen(jahr, jahre);
        meldung('PDF erstellt und in Dropbox abgelegt');
        jahresabschlussAnsicht(el);
      });
    }
    if (aktion === 'csv') {
      return mitSperre(b, async () => {
        const b1 = new Blob([buchungenCsv(jahr, jahre)], { type: 'text/csv;charset=utf-8' });
        const b2 = new Blob([uebersichtCsv(jahr, jahre)], { type: 'text/csv;charset=utf-8' });
        await store.dateiSpeichern(`/Jahresabschluss/${jahr}/${name}_Buchungen.csv`, b1, 'overwrite');
        await store.dateiSpeichern(`/Jahresabschluss/${jahr}/${name}_Uebersicht.csv`, b2, 'overwrite');
        await store.aendern(d.jahrDoc(jahr), 'exportVermerken', { art: 'csv', pfad: `/Jahresabschluss/${jahr}/` });
        d.pdfHerunterladen(b1, `${name}_Buchungen.csv`);
        meldung('CSV erstellt und in Dropbox abgelegt');
      });
    }
    if (aktion === 'zip') {
      return mitSperre(b, async () => {
        const zip = await zipErstellen(jahr, jahre, fortschritt);
        ergebnisse[jahr] = { ...(ergebnisse[jahr] || {}), zip };
        fortschritt(`ZIP fertig (${Math.round(zip.size / 1024)} KB).`);
        const datei = new File([zip], `${name}_Steuerberater.zip`, { type: 'application/zip' });
        // Teilen braucht eine frische Nutzeraktion -> eigener Knopf
        $('#fortschritt', el).insertAdjacentHTML('afterend', `<div class="knopf-reihe"><button class="knopf primaer" id="zip-teilen">ZIP teilen / speichern</button></div>`);
        $('#zip-teilen', el).onclick = async () => {
          if (navigator.canShare?.({ files: [datei] })) {
            try { await navigator.share({ files: [datei], title: `EÜR ${jahr}` }); } catch { /* abgebrochen */ }
          } else d.pdfHerunterladen(zip, datei.name);
        };
      });
    }
    if (aktion === 'abschliessen') {
      const ok = await bestaetigen('Jahr abschließen', `Jahr ${jahr} jetzt abschließen? Danach sind Buchungen dieses Jahres nur noch per Korrekturbuchung änderbar. Das lässt sich nicht rückgängig machen.`, 'Abschließen', 'gefahr');
      if (!ok) return;
      return mitSperre(b, async () => {
        await store.aendern(d.jahrDoc(jahr), 'jahrAbschliessen', {});
        meldung(`Jahr ${jahr} abgeschlossen`);
        jahresabschlussAnsicht(el);
      });
    }
  };

  if (q.get('auto') === '1' && !erg.pdf) {
    history.replaceState(null, '', `#/jahresabschluss?jahr=${jahr}`);
    $('[data-aktion=pdf]', el).click();
  }
}

async function pdfErzeugenUndAblegen(jahr, jahre) {
  const pdf = pdfErstellen(jahr, jahre);
  const pfad = `/Jahresabschluss/${jahr}/EUER_${jahr}.pdf`;
  ergebnisse[jahr] = { ...(ergebnisse[jahr] || {}), pdf };
  await store.dateiSpeichern(pfad, pdf, 'overwrite');
  await store.aendern(d.jahrDoc(jahr), 'exportVermerken', { art: 'pdf', pfad });
  return pdf;
}

async function zipErstellen(jahr, jahre, fortschritt) {
  if (!window.JSZip) {
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'lib/jszip.min.js';
      s.onload = res;
      s.onerror = () => rej(new Error('ZIP-Bibliothek konnte nicht geladen werden.'));
      document.head.appendChild(s);
    });
  }
  const zip = new window.JSZip();
  const name = `EUER_${jahr}`;
  zip.file(`${name}.pdf`, ergebnisse[jahr]?.pdf || pdfErstellen(jahr, jahre));
  zip.file(`${name}_Buchungen.csv`, buchungenCsv(jahr, jahre));
  zip.file(`${name}_Uebersicht.csv`, uebersichtCsv(jahr, jahre));
  const doc = store.aktuell(d.jahrDoc(jahr));
  const pfade = [...doc.buchungen, ...doc.anlagen].map((x) => x.belegPfad).filter(Boolean);
  const rechnungen = doc.rechnungen.map((r) => r.pdfPfad).filter(Boolean);
  const alle = [...new Set([...pfade.map((p) => ['Belege', p]), ...rechnungen.map((p) => ['Rechnungen', p])].map(JSON.stringify))].map(JSON.parse);
  let i = 0, fehlt = 0;
  for (const [ordner, pfad] of alle) {
    fortschritt(`Lade Belege … ${++i} / ${alle.length}`);
    try {
      const r = await store.dateiLaden(pfad);
      if (r) zip.file(`${ordner}/${pfad.split('/').pop()}`, r.blob);
      else fehlt++;
    } catch (e) {
      fehlt++;
      console.warn('Beleg fehlt', pfad, e);
    }
  }
  fortschritt('Packe ZIP …');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  if (fehlt) meldung(`${fehlt} Beleg(e) konnten nicht geladen werden.`, 'fehler');
  return blob;
}
