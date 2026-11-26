// Startseite: Schnellaktionen, offene/überfällige Rechnungen, Umsatzgrenzen.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { esc, euro, datum, heute, jahrVon } from '../util.js';
import { meldung, statusBadge } from '../ui.js';
import { titel } from '../app.js';
import { faelligAm } from '../pdf-rechnung.js';

/** Einnahmen eines Jahres (Zuflussprinzip, nur Betriebseinnahmen) */
export function einnahmenJahr(jahr) {
  const doc = store.aktuell(d.jahrDoc(jahr));
  if (!doc) return 0;
  return doc.buchungen.filter((b) => b.art === 'einnahme' && b.kategorie === 'ein_betrieb').reduce((s, b) => s + b.betrag, 0);
}

function grenzBalken(label, wert, grenze, warn) {
  const p = grenze ? Math.min(100, (wert / grenze) * 100) : 0;
  const klasse = p >= 100 ? 'ueber' : p >= warn ? 'warn' : '';
  return `
    <div class="grenze ${klasse}">
      <div class="zeile-split"><span>${esc(label)}</span><span>${euro(wert)} von ${euro(grenze)}</span></div>
      <div class="balken"><div style="width:${p.toFixed(1)}%"></div></div>
      <div class="klein">${p >= 100 ? 'Grenze überschritten!' : `Noch ${euro(grenze - wert)} bis zur Grenze (${p.toFixed(0)} %)`}</div>
    </div>`;
}

export async function startAnsicht(el) {
  titel('Übersicht');
  const s = await store.lesen('stammdaten');
  await d.alleJahreLaden();
  const jahr = jahrVon(heute());
  const e = s.einstellungen;
  const f = s.firma;

  const offen = d.alleRechnungen().filter((r) => r.status === 'gestellt' && r.summe > 0);
  const ueber = offen.filter(d.istUeberfaellig);
  const einJahr = einnahmenJahr(jahr);
  const einVorjahr = einnahmenJahr(jahr - 1);
  const warnLaufend = einJahr >= (e.grenzeLaufend * e.warnProzent) / 100;

  el.innerHTML = `
    ${!f.name || !f.steuernummer ? `<a class="hinweis warnung block" href="#/einstellungen/firma">Bitte zuerst deine Firmendaten eintragen (Name, Anschrift, Steuernummer) – sie sind Pflichtangaben auf jeder Rechnung. ›</a>` : ''}
    ${warnLaufend ? `<div class="hinweis ${einJahr >= e.grenzeLaufend ? 'fehler' : 'warnung'}">Achtung: Deine Einnahmen ${jahr} nähern sich der Kleinunternehmer-Grenze.</div>` : ''}
    <div class="schnell">
      <a class="kachel primaer" href="#/rechnung/neu"><span class="i">＋</span>Neue Rechnung</a>
      <button class="kachel" data-aktion="euer-pdf"><span class="i">⎙</span>EÜR Vorjahr als PDF</button>
    </div>

    <section class="karte">
      <h3>${jahr} bisher</h3>
      <div class="kennzahlen">
        <div><span class="klein">Einnahmen</span><strong>${euro(einJahr)}</strong></div>
        <div><span class="klein">Offene Rechnungen</span><strong>${euro(offen.reduce((x, r) => x + r.summe, 0))}</strong></div>
      </div>
    </section>

    ${ueber.length ? `
    <section class="karte">
      <h3 class="rot">Überfällig (${ueber.length})</h3>
      <ul class="liste kompakt">
        ${ueber.map((r) => `<li><a href="#/rechnung/${r.id}"><div class="zeile-haupt"><strong>${esc(r.kunde?.name)}</strong><span class="klein">${esc(r.nummer)} · fällig ${datum(faelligAm(r))}</span></div><div class="zeile-rechts"><strong>${euro(r.summe)}</strong>${statusBadge(r, true)}</div></a></li>`).join('')}
      </ul>
    </section>` : ''}

    <section class="karte">
      <h3>Kleinunternehmer-Grenzen</h3>
      ${grenzBalken(`Vorjahr ${jahr - 1}`, einVorjahr, e.grenzeVorjahr, e.warnProzent)}
      ${grenzBalken(`Laufendes Jahr ${jahr}`, einJahr, e.grenzeLaufend, e.warnProzent)}
    </section>`;

  el.onclick = (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (b?.dataset.aktion === 'euer-pdf') meldung('Der Jahresabschluss kommt im nächsten Ausbauschritt (EÜR).', 'info');
  };
}
