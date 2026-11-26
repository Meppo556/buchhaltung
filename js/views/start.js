// Startseite: Schnellaktionen, aktuelles Jahr, offene/überfällige Rechnungen, Umsatzgrenzen.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { esc, euro, datum, heute, jahrVon } from '../util.js';
import { statusBadge } from '../ui.js';
import { titel } from '../app.js';
import { faelligAm } from '../pdf-rechnung.js';
import { auswertung, stichtagVorjahr } from '../euer-rechnen.js';

function grenzBalken(label, wert, grenze, warn) {
  const p = grenze ? Math.min(100, (wert / grenze) * 100) : 0;
  const klasse = p >= 100 ? 'ueber' : p >= warn ? 'warn' : '';
  return `
    <div class="grenze ${klasse}">
      <div class="zeile-split"><span>${esc(label)}</span><span>${euro(wert)} von ${euro(grenze)}</span></div>
      <div class="balken" role="img" aria-label="${p.toFixed(0)} Prozent der Grenze"><div style="width:${Math.max(p, 0.5).toFixed(1)}%"></div></div>
      <div class="klein">${p >= 100 ? '⚠ Grenze überschritten!' : `Noch ${euro(grenze - wert)} bis zur Grenze (${p.toFixed(p < 1 ? 1 : 0).replace('.', ',')} %)`}</div>
    </div>`;
}

export async function startAnsicht(el) {
  titel('Übersicht');
  const s = await store.lesen('stammdaten');
  const jahre = await d.alleJahreLaden();
  const jahr = jahrVon(heute());
  const e = s.einstellungen;
  const f = s.firma;

  const offen = d.alleRechnungen().filter((r) => r.status === 'gestellt' && r.summe > 0);
  const ueber = offen.filter(d.istUeberfaellig);
  const a = auswertung(jahr, jahre);
  const vj = jahre.includes(jahr - 1) ? auswertung(jahr - 1, jahre) : null;
  const vjBis = vj ? auswertung(jahr - 1, jahre, stichtagVorjahr()) : null;
  const warnLaufend = a.umsatz >= (e.grenzeLaufend * e.warnProzent) / 100;
  const warnVorjahr = vj && vj.umsatz > e.grenzeVorjahr;
  const wartend = await d.wartendeBelege().catch(() => 0);

  el.innerHTML = `
    ${!f.name || !f.steuernummer ? `<a class="hinweis warnung block" href="#/einstellungen/firma">Bitte zuerst deine Firmendaten eintragen (Name, Anschrift, Steuernummer) – sie sind Pflichtangaben auf jeder Rechnung. ›</a>` : ''}
    ${warnLaufend ? `<div class="hinweis ${a.umsatz >= e.grenzeLaufend ? 'fehler' : 'warnung'}">⚠ Achtung: Dein Umsatz ${jahr} nähert sich der Kleinunternehmer-Grenze.</div>` : ''}
    ${warnVorjahr ? `<div class="hinweis fehler">⚠ Der Umsatz ${jahr - 1} lag über ${euro(e.grenzeVorjahr)} – die Kleinunternehmerregelung gilt ${jahr} nicht mehr. Bitte mit dem Steuerberater klären.</div>` : ''}
    ${wartend ? `<div class="hinweis info">${wartend} Beleg(e) warten auf Upload (offline aufgenommen).</div>` : ''}
    <div class="schnell vier">
      <a class="kachel gruen-kachel" href="#/buchung/neu?art=einnahme"><span class="i">＋</span>Einnahme</a>
      <a class="kachel rot-kachel" href="#/buchung/neu?art=ausgabe"><span class="i">－</span>Ausgabe</a>
      <a class="kachel primaer" href="#/rechnung/neu"><span class="i">▤</span>Neue Rechnung</a>
      <a class="kachel" href="#/jahresabschluss?jahr=${jahr - 1}&auto=1"><span class="i">⎙</span>EÜR ${jahr - 1} als PDF</a>
    </div>

    <a class="karte block-link" href="#/auswertung">
      <h3>${jahr} bisher <span class="pfeil">›</span></h3>
      <div class="kennzahlen drei">
        <div><span class="klein">Einnahmen</span><strong>${euro(a.einnahmen)}</strong></div>
        <div><span class="klein">Ausgaben</span><strong>${euro(a.ausgaben)}</strong></div>
        <div><span class="klein">Gewinn</span><strong>${euro(a.gewinn)}</strong></div>
      </div>
      ${vjBis ? `<p class="klein">Vorjahr bis ${datum(stichtagVorjahr()).slice(0, 6)}: Gewinn ${euro(vjBis.gewinn)} · ganzes Jahr ${jahr - 1}: ${euro(vj.gewinn)}</p>` : ''}
      ${offen.length ? `<p class="klein">Offene Rechnungen: ${euro(offen.reduce((x, r) => x + r.summe, 0))}</p>` : ''}
    </a>

    ${ueber.length ? `
    <section class="karte">
      <h3>⚠ Überfällig (${ueber.length})</h3>
      <ul class="liste kompakt">
        ${ueber.map((r) => `<li><a href="#/rechnung/${r.id}"><div class="zeile-haupt"><strong>${esc(r.kunde?.name)}</strong><span class="klein">${esc(r.nummer)} · fällig ${datum(faelligAm(r))}</span></div><div class="zeile-rechts"><strong>${euro(r.summe)}</strong>${statusBadge(r, true)}</div></a></li>`).join('')}
      </ul>
    </section>` : ''}

    <section class="karte">
      <h3>Kleinunternehmer-Grenzen (Umsatz)</h3>
      ${grenzBalken(`Vorjahr ${jahr - 1}`, vj?.umsatz || 0, e.grenzeVorjahr, e.warnProzent)}
      ${grenzBalken(`Laufendes Jahr ${jahr}`, a.umsatz, e.grenzeLaufend, e.warnProzent)}
    </section>`;
}
