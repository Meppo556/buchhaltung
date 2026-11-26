// EÜR – in dieser ersten Version: Liste der (automatischen) Buchungen.
// Erfassung, Belege, AfA und Auswertungen folgen im nächsten Ausbauschritt.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { esc, euro, datum, heute, jahrVon } from '../util.js';
import { titel } from '../app.js';

export async function euerAnsicht(el) {
  titel('EÜR');
  await store.lesen('stammdaten');
  const jahr = jahrVon(heute());
  const doc = await d.jahrLaden(jahr);
  const kat = Object.fromEntries(store.aktuell('stammdaten').kategorien.map((k) => [k.id, k.name]));
  const buchungen = [...doc.buchungen].sort((a, b) => b.datum.localeCompare(a.datum));
  const summe = buchungen.reduce((s, b) => s + (b.art === 'einnahme' ? b.betrag : -b.betrag), 0);
  el.innerHTML = `
    <div class="hinweis info">Erfassung von Ausgaben, Belegen, AfA und der Jahresabschluss folgen im nächsten Ausbauschritt. Bezahlte Rechnungen werden bereits automatisch gebucht.</div>
    <section class="karte"><h3>Buchungen ${jahr}</h3><div class="betrag-gross">${euro(summe)}</div></section>
    <ul class="liste">
      ${buchungen.length
        ? buchungen
            .map(
              (b) => `<li><div class="li-innen"><div class="zeile-haupt"><strong>${esc(b.beschreibung)}</strong>
                <span class="klein">${datum(b.datum)} · ${esc(kat[b.kategorie] || b.kategorie)} · Beleg ${esc(b.belegnr)}</span></div>
                <strong class="${b.art === 'ausgabe' || b.betrag < 0 ? 'rot' : 'gruen'}">${euro(b.art === 'einnahme' ? b.betrag : -b.betrag)}</strong></div></li>`
            )
            .join('')
        : '<li class="leer">Noch keine Buchungen.</li>'}
    </ul>`;
}
