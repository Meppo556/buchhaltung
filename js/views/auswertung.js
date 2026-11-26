// Übersicht: Jahresvergleich, laufendes Jahr vs. Vorjahr, Monate/Quartale, Ausgaben nach Kategorie.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$ } from '../ui.js';
import { esc, euro, heute, jahrVon, datum } from '../util.js';
import { titel } from '../app.js';
import { auswertung, stichtagVorjahr } from '../euer-rechnen.js';
import { saeulen, linien, balkenListe } from '../diagramm.js';
import { katName } from './euer.js';

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MON_LANG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
let ansicht = null; // 'alle' | Jahr
let zeitraum = 'monate';

function delta(jetzt, vorher, umgekehrt = false) {
  if (!vorher) return '';
  const p = ((jetzt - vorher) / Math.abs(vorher)) * 100;
  const gut = umgekehrt ? p <= 0 : p >= 0;
  return `<span class="delta ${gut ? 'gut' : 'schlecht'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)} %</span>`;
}

function kennzahl(label, wert, vergleich, umgekehrt) {
  return `<div><span class="klein">${label}</span><strong>${euro(wert)}</strong>${vergleich !== undefined ? delta(wert, vergleich, umgekehrt) : ''}</div>`;
}

export async function auswertungAnsicht(el) {
  titel('Übersicht', '#/euer');
  await store.lesen('stammdaten');
  const jahre = await d.alleJahreLaden();
  const aktJahr = jahrVon(heute());
  if (ansicht === null) ansicht = aktJahr;

  el.innerHTML = `
    <div class="chips">
      <button data-ansicht="alle" class="${ansicht === 'alle' ? 'aktiv' : ''}">Alle Jahre</button>
      ${jahre.slice().reverse().map((j) => `<button data-ansicht="${j}" class="${ansicht === j ? 'aktiv' : ''}">${j}</button>`).join('')}
    </div>
    <div id="ausw"></div>`;
  $$('[data-ansicht]', el).forEach((b) => (b.onclick = () => {
    ansicht = b.dataset.ansicht === 'alle' ? 'alle' : Number(b.dataset.ansicht);
    auswertungAnsicht(el);
  }));
  const ziel = $('#ausw', el);
  if (ansicht === 'alle') alleJahre(ziel, jahre);
  else einJahr(ziel, ansicht, jahre);
}

function alleJahre(el, jahre) {
  const aktJahr = jahrVon(heute());
  const daten = jahre.map((j) => auswertung(j, jahre));
  // Laufendes Jahr bis heute vs. Vorjahr bis zum gleichen Tag
  const bisHeute = auswertung(aktJahr, jahre, heute());
  const vjBisHeute = jahre.includes(aktJahr - 1) ? auswertung(aktJahr - 1, jahre, stichtagVorjahr()) : null;

  el.innerHTML = `
    ${vjBisHeute ? `
    <section class="karte">
      <h3>${aktJahr} bis heute vs. ${aktJahr - 1} bis ${datum(stichtagVorjahr()).slice(0, 6)}</h3>
      <div class="kennzahlen drei">
        ${kennzahl('Einnahmen', bisHeute.einnahmen, vjBisHeute.einnahmen)}
        ${kennzahl('Ausgaben', bisHeute.ausgaben, vjBisHeute.ausgaben, true)}
        ${kennzahl('Gewinn', bisHeute.gewinn, vjBisHeute.gewinn)}
      </div>
    </section>` : ''}
    <section class="karte">
      <h3>Einnahmen und Ausgaben je Jahr</h3>
      <div id="d-jahre"></div>
    </section>
    <section class="karte">
      <h3>Jahre im Vergleich</h3>
      <table class="tabelle">
        <thead><tr><th>Jahr</th><th>Einnahmen</th><th>Ausgaben</th><th>Gewinn</th></tr></thead>
        <tbody>${daten.map((a) => `<tr><td>${a.jahr}${a.jahr === aktJahr ? '*' : ''}</td><td>${euro(a.einnahmen)}</td><td>${euro(a.ausgaben)}</td><td><strong>${euro(a.gewinn)}</strong></td></tr>`).join('')}</tbody>
      </table>
      <p class="klein">${jahre[0] ? `Beginn der Aufzeichnungen: ${firstDatum(jahre[0])}. ` : ''}* laufendes Jahr</p>
    </section>`;
  saeulen($('#d-jahre', el), {
    labels: daten.map((a) => String(a.jahr)),
    serien: [
      { name: 'Einnahmen', werte: daten.map((a) => a.einnahmen) },
      { name: 'Ausgaben', werte: daten.map((a) => a.ausgaben) },
    ],
    extra: (i) => [[null, 'Gewinn', `<strong>${euro(daten[i].gewinn)}</strong>`]],
  });
}

function firstDatum(jahr) {
  const bs = store.aktuell(d.jahrDoc(jahr))?.buchungen || [];
  const min = bs.reduce((m, b) => (!m || b.datum < m ? b.datum : m), '');
  return min ? datum(min) : String(jahr);
}

function einJahr(el, jahr, jahre) {
  const a = auswertung(jahr, jahre);
  const hatVj = jahre.includes(jahr - 1);
  const vj = hatVj ? auswertung(jahr - 1, jahre) : null;
  const aktJahr = jahrVon(heute());
  const laufend = jahr === aktJahr;
  const vjVergleich = hatVj ? (laufend ? auswertung(jahr - 1, jahre, stichtagVorjahr()) : vj) : null;

  // kumulierter Gewinn
  const kum = (aw, bisMonat = 12) => {
    let s = 0;
    return aw.monate.map((m, i) => (i < bisMonat ? (s += m.gewinn) : null));
  };
  const bisMonat = laufend ? Number(heute().slice(5, 7)) : 12;

  // Ausgaben nach Kategorie
  const kats = store.aktuell('stammdaten').kategorien;
  const ausgabenKat = Object.entries(a.proKategorie)
    .filter(([id]) => kats.find((k) => k.id === id)?.typ === 'ausgabe')
    .map(([id, wert]) => ({ name: katName(id), wert }))
    .filter((e) => e.wert > 0)
    .sort((x, y) => y.wert - x.wert);
  const einnahmenKat = Object.entries(a.proKategorie)
    .filter(([id]) => kats.find((k) => k.id === id)?.typ === 'einnahme')
    .map(([id, wert]) => ({ name: katName(id), wert }))
    .filter((e) => e.wert !== 0)
    .sort((x, y) => y.wert - x.wert);

  const perioden = zeitraum === 'monate' ? a.monate : a.quartale;
  const plabels = zeitraum === 'monate' ? MON : ['Q1', 'Q2', 'Q3', 'Q4'];
  const plang = zeitraum === 'monate' ? MON_LANG.map((m) => `${m} ${jahr}`) : ['1. Quartal', '2. Quartal', '3. Quartal', '4. Quartal'].map((q) => `${q} ${jahr}`);
  const vjPerioden = vj ? (zeitraum === 'monate' ? vj.monate : vj.quartale) : null;

  el.innerHTML = `
    <section class="karte">
      <h3>${jahr}${laufend ? ' bis heute' : ''}${vjVergleich ? ` <span class="klein">(Vergleich ${jahr - 1}${laufend ? ' gleicher Zeitraum' : ''})</span>` : ''}</h3>
      <div class="kennzahlen drei">
        ${kennzahl('Einnahmen', a.einnahmen, vjVergleich?.einnahmen)}
        ${kennzahl('Ausgaben', a.ausgaben, vjVergleich?.ausgaben, true)}
        ${kennzahl('Gewinn', a.gewinn, vjVergleich?.gewinn)}
      </div>
      ${a.einnahmen ? `<p class="klein">Davon bar eingenommen: ${euro(a.barEin)} (${Math.round((a.barEin / a.einnahmen) * 100)} %)</p>` : ''}
    </section>

    <section class="karte">
      <h3>Gewinn kumuliert${hatVj ? ` – ${jahr} vs. ${jahr - 1}` : ''}</h3>
      <div id="d-kum"></div>
    </section>

    <section class="karte">
      <div class="zeile-split"><h3>Einnahmen und Ausgaben</h3>
        <div class="segment klein-segment">
          <button data-zr="monate" class="${zeitraum === 'monate' ? 'aktiv' : ''}">Monate</button>
          <button data-zr="quartale" class="${zeitraum === 'quartale' ? 'aktiv' : ''}">Quartale</button>
        </div>
      </div>
      <div id="d-perioden"></div>
      <details class="tabelle-details"><summary>Als Tabelle</summary>
        <table class="tabelle">
          <thead><tr><th></th><th>Einnahmen</th><th>Ausgaben</th><th>Gewinn</th>${vjPerioden ? `<th>Gewinn ${jahr - 1}</th>` : ''}</tr></thead>
          <tbody>${perioden.map((p, i) => `<tr><td>${plabels[i]}</td><td>${euro(p.ein)}</td><td>${euro(p.aus)}</td><td><strong>${euro(p.gewinn)}</strong></td>${vjPerioden ? `<td>${euro(vjPerioden[i].gewinn)}</td>` : ''}</tr>`).join('')}</tbody>
          <tfoot><tr><td>Summe</td><td>${euro(a.einnahmen)}</td><td>${euro(a.ausgaben)}</td><td><strong>${euro(a.gewinn)}</strong></td>${vj ? `<td>${euro(vj.gewinn)}</td>` : ''}</tr></tfoot>
        </table>
      </details>
    </section>

    ${einnahmenKat.length > 1 ? `<section class="karte"><h3>Einnahmen nach Art</h3><div id="d-ein"></div></section>` : ''}
    <section class="karte">
      <h3>Ausgaben nach Kategorie</h3>
      <div id="d-kat">${ausgabenKat.length ? '' : '<p class="klein">Keine Ausgaben.</p>'}</div>
    </section>`;

  linien($('#d-kum', el), {
    labels: MON,
    langLabels: MON_LANG.map((m) => `Ende ${m}`),
    serien: [{ name: String(jahr), werte: kum(a, bisMonat) }, ...(vj ? [{ name: String(jahr - 1), werte: kum(vj) }] : [])],
  });
  saeulen($('#d-perioden', el), {
    labels: plabels,
    langLabels: plang,
    serien: [
      { name: 'Einnahmen', werte: perioden.map((p) => p.ein) },
      { name: 'Ausgaben', werte: perioden.map((p) => p.aus) },
    ],
    extra: (i) => [[null, 'Gewinn', `<strong>${euro(perioden[i].gewinn)}</strong>`], ...(vjPerioden ? [[null, `Gewinn ${jahr - 1}`, euro(vjPerioden[i].gewinn)]] : [])],
  });
  if (ausgabenKat.length) balkenListe($('#d-kat', el), ausgabenKat);
  if (einnahmenKat.length > 1) balkenListe($('#d-ein', el), einnahmenKat, 1);
  $$('[data-zr]', el).forEach((b) => (b.onclick = () => {
    zeitraum = b.dataset.zr;
    einJahr(el, jahr, jahre);
  }));
}
