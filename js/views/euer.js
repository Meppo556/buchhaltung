// EÜR: Buchungsliste eines Jahres mit Monatsfilter und Suche, Schnellerfassung.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$ } from '../ui.js';
import { esc, euro, datum, heute, jahrVon } from '../util.js';
import { titel, abfrage } from '../app.js';
import { auswertung, wirkung } from '../euer-rechnen.js';
import { ZAHLUNGSARTEN } from '../ops.js';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
let gewaehltesJahr = null;
let monatFilter = '';
let suche = '';

export function katName(id) {
  const k = store.aktuell('stammdaten')?.kategorien.find((x) => x.id === id);
  return k ? k.name : id;
}

export function buchungZeile(b, jahr) {
  const betrag = wirkung(b);
  const za = ZAHLUNGSARTEN.find((z) => z.id === b.zahlungsart)?.name || '';
  return `<li class="${b.storniert ? 'storniert' : ''}"><a href="#/buchung/${jahr}/${b.id}">
    <div class="zeile-haupt">
      <strong>${esc(b.beschreibung)}</strong>
      <span class="klein">${datum(b.datum)} · ${esc(katName(b.kategorie))}${za ? ' · ' + esc(za) : ''}${b.belegPfad ? ' · 📎' : ''}</span>
    </div>
    <div class="zeile-rechts"><strong class="${betrag < 0 ? 'rot' : 'gruen'}">${euro(betrag)}</strong><span class="klein">${esc(b.belegnr)}</span></div>
  </a></li>`;
}

export async function euerAnsicht(el) {
  await store.lesen('stammdaten');
  const jahre = await d.alleJahreLaden();
  const q = abfrage();
  if (q.get('jahr')) gewaehltesJahr = Number(q.get('jahr'));
  if (!gewaehltesJahr || !jahre.includes(gewaehltesJahr)) gewaehltesJahr = jahrVon(heute());
  const jahr = gewaehltesJahr;
  titel(`EÜR ${jahr}`);
  const doc = store.aktuell(d.jahrDoc(jahr));
  const a = auswertung(jahr, jahre);

  el.innerHTML = `
    <div class="chips">${jahre.slice().reverse().map((j) => `<button data-jahr="${j}" class="${j === jahr ? 'aktiv' : ''}">${j}</button>`).join('')}</div>
    ${doc.abschluss ? `<div class="hinweis info">Das Jahr ${jahr} ist abgeschlossen. Änderungen nur noch per Korrekturbuchung.${doc.abschluss.nachtraeglichGeaendert ? ' <strong>Nach dem Abschluss geändert – bitte Jahresabschluss neu erstellen.</strong>' : ''}</div>` : ''}
    <div class="schnell zwei">
      <a class="kachel gruen-kachel" href="#/buchung/neu?art=einnahme&jahr=${jahr}"><span class="i">＋</span>Einnahme</a>
      <a class="kachel rot-kachel" href="#/buchung/neu?art=ausgabe&jahr=${jahr}"><span class="i">－</span>Ausgabe</a>
    </div>
    <section class="karte">
      <div class="kennzahlen drei">
        <div><span class="klein">Einnahmen</span><strong class="gruen">${euro(a.einnahmen)}</strong></div>
        <div><span class="klein">Ausgaben</span><strong class="rot">${euro(a.ausgaben)}</strong></div>
        <div><span class="klein">Gewinn</span><strong>${euro(a.gewinn)}</strong></div>
      </div>
      ${a.afaPosten.length ? `<p class="klein">inkl. Abschreibungen (AfA/GWG) ${euro(a.afaPosten.reduce((s, x) => s + x.betrag, 0))}</p>` : ''}
    </section>
    <div class="knopf-reihe">
      <a class="knopf" href="#/auswertung">Übersicht</a>
      <a class="knopf" href="#/anlagen?jahr=${jahr}">Anlagen / AfA</a>
      <a class="knopf" href="#/jahresabschluss?jahr=${jahr}">Jahresabschluss</a>
    </div>
    <div class="suchleiste">
      <input type="search" id="bsuche" placeholder="Buchungen suchen …" value="${esc(suche)}" autocomplete="off">
      <select id="bmonat" class="monat-wahl">
        <option value="">Alle Monate</option>
        ${MONATE.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}" ${monatFilter === String(i + 1).padStart(2, '0') ? 'selected' : ''}>${m}</option>`).join('')}
      </select>
    </div>
    <div id="bliste"></div>`;

  function liste() {
    const w = suche.toLowerCase().split(/\s+/).filter(Boolean);
    const buchungen = doc.buchungen
      .filter((b) => !monatFilter || b.datum.slice(5, 7) === monatFilter)
      .filter((b) => w.every((x) => [b.beschreibung, b.belegnr, katName(b.kategorie), (b.betrag / 100).toFixed(2).replace('.', ',')].join(' ').toLowerCase().includes(x)))
      .sort((x, y) => (y.datum + y.belegnr).localeCompare(x.datum + x.belegnr));
    if (!buchungen.length) {
      $('#bliste', el).innerHTML = `<ul class="liste"><li class="leer">${doc.buchungen.length ? 'Keine Treffer.' : 'Noch keine Buchungen. Bisherige Listen kannst du unter Mehr → CSV importieren übernehmen.'}</li></ul>`;
      return;
    }
    // nach Monat gruppieren
    const gruppen = {};
    buchungen.forEach((b) => (gruppen[b.datum.slice(5, 7)] ||= []).push(b));
    $('#bliste', el).innerHTML = Object.entries(gruppen)
      .sort((x, y) => y[0].localeCompare(x[0]))
      .map(([m, bs]) => {
        const summe = bs.filter((b) => !b.storniert).reduce((s, b) => s + wirkung(b), 0);
        return `<h3 class="gruppe"><span>${MONATE[Number(m) - 1]}</span><span>${euro(summe)}</span></h3><ul class="liste">${bs.map((b) => buchungZeile(b, jahr)).join('')}</ul>`;
      })
      .join('');
  }
  liste();

  $('#bsuche', el).oninput = (ev) => {
    suche = ev.target.value;
    liste();
  };
  $('#bmonat', el).onchange = (ev) => {
    monatFilter = ev.target.value;
    liste();
  };
  $$('[data-jahr]', el).forEach((b) => (b.onclick = () => {
    gewaehltesJahr = Number(b.dataset.jahr);
    history.replaceState(null, '', '#/euer');
    euerAnsicht(el);
  }));
}
