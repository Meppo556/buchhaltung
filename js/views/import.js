// CSV-Import mit Vorschau: Kategorien prüfen/ändern, Warnungen ansehen, Zeilen abwählen.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$, mitSperre, meldung, auswahl } from '../ui.js';
import { esc, euro, datum } from '../util.js';
import { ZAHLUNGSARTEN, ValidierungsFehler } from '../ops.js';
import { dateiLesen, analysieren } from '../csv-import.js';
import { titel } from '../app.js';

let ergebnis = null;
let nurWarnungen = false;

export async function importAnsicht(el) {
  titel('CSV importieren', '#/einstellungen');
  await store.lesen('stammdaten');
  if (!ergebnis) return auswahlZeigen(el);
  vorschau(el);
}

function auswahlZeigen(el) {
  el.innerHTML = `
    <section class="karte">
      <p>Übernimmt bisherige EÜR-Listen (z. B. aus Excel). Erwartete Spalten:<br><code>Datum; Beschreibung; Einnahmen; Ausgaben</code> (weitere Spalten wie „Pos.“ oder „Gewinn“ sind erlaubt).</p>
      <ul class="klein">
        <li>Ein <strong>*</strong> in der Beschreibung bedeutet Barzahlung.</li>
        <li>Jede Datei = ein Jahr. Tippfehler im Jahr werden erkannt und korrigiert.</li>
        <li>Mehrfach importieren ist unschädlich – bereits übernommene Zeilen werden übersprungen.</li>
      </ul>
      ${auswahl('Zahlungsart für Zeilen ohne *', 'za', ZAHLUNGSARTEN.filter((z) => z.id !== 'bar'), 'ueberweisung')}
      <label class="knopf primaer gross">CSV-Datei wählen<input type="file" accept=".csv,text/csv,text/plain" id="csvdatei" hidden></label>
    </section>`;
  $('#csvdatei', el).onchange = async (ev) => {
    const datei = ev.target.files[0];
    if (!datei) return;
    const text = await dateiLesen(datei);
    ergebnis = analysieren(text, datei.name, $('[name=za]', el).value);
    if (ergebnis.fehler.length) {
      meldung(ergebnis.fehler.join(' '), 'fehler');
      ergebnis = null;
      return;
    }
    await store.lesen(d.jahrDoc(ergebnis.jahr)); // um bereits importierte Zeilen zu erkennen
    vorschau(el);
  };
}

function vorschau(el) {
  const s = store.aktuell('stammdaten');
  const { jahr, zeilen } = ergebnis;
  const doc = store.aktuell(d.jahrDoc(jahr));
  const vorhanden = new Set((doc?.buchungen || []).map((b) => b.importRef).filter(Boolean));
  zeilen.forEach((z) => (z.schonDa = vorhanden.has(z.importRef)));
  const aktiv = zeilen.filter((z) => z.uebernehmen && !z.schonDa);
  const ein = aktiv.filter((z) => z.art === 'einnahme').reduce((x, z) => x + z.betrag, 0);
  const aus = aktiv.filter((z) => z.art === 'ausgabe').reduce((x, z) => x + z.betrag, 0);
  const mitWarnung = zeilen.filter((z) => z.warnungen.length).length;
  const katOpt = (art, wert) =>
    s.kategorien.filter((k) => k.typ === art && !k.system && k.aktiv !== false).map((k) => `<option value="${k.id}" ${k.id === wert ? 'selected' : ''}>${esc(k.name)}</option>`).join('');

  el.innerHTML = `
    <section class="karte">
      <h3>${esc(ergebnis.datei)} → Jahr ${jahr}</h3>
      ${doc?.abschluss ? `<p class="hinweis fehler">Das Jahr ${jahr} ist abgeschlossen – Import nicht möglich.</p>` : ''}
      <div class="kennzahlen drei">
        <div><span class="klein">Einnahmen</span><strong class="gruen">${euro(ein)}</strong></div>
        <div><span class="klein">Ausgaben</span><strong class="rot">${euro(aus)}</strong></div>
        <div><span class="klein">Gewinn</span><strong>${euro(ein - aus)}</strong></div>
      </div>
      <p class="klein">${aktiv.length} von ${zeilen.length} Zeilen werden übernommen${zeilen.some((z) => z.schonDa) ? ` · ${zeilen.filter((z) => z.schonDa).length} bereits importiert` : ''} · ${zeilen.filter((z) => z.bar).length} bar</p>
      ${mitWarnung ? `<p class="hinweis warnung">${mitWarnung} Zeile(n) mit Hinweis – bitte prüfen (gelb markiert).</p>` : ''}
      <label class="schalter"><input type="checkbox" id="nurw" ${nurWarnungen ? 'checked' : ''}> Nur Zeilen mit Hinweis zeigen</label>
    </section>
    <ul class="liste import-liste">
      ${zeilen
        .map((z, i) => (nurWarnungen && !z.warnungen.length ? '' : `
        <li class="${z.warnungen.length ? 'warn' : ''} ${z.schonDa ? 'schon' : ''}" data-i="${i}">
          <div class="imp-kopf">
            <label class="haken"><input type="checkbox" data-f="uebernehmen" ${z.uebernehmen && !z.schonDa ? 'checked' : ''} ${z.schonDa || !z.art ? 'disabled' : ''}></label>
            <div class="zeile-haupt"><strong>${esc(z.beschreibung)}</strong><span class="klein">Zeile ${z.nr} · ${z.datum ? datum(z.datum) : esc(z.datumOriginal)}${z.bar ? ' · bar' : ''}${z.schonDa ? ' · bereits importiert' : ''}</span></div>
            <strong class="${z.art === 'einnahme' ? 'gruen' : 'rot'}">${z.art ? euro(z.art === 'einnahme' ? z.betrag : -z.betrag) : '–'}</strong>
          </div>
          ${z.warnungen.map((w) => `<div class="imp-warn">⚠ ${esc(w)}</div>`).join('')}
          ${z.korrigiert || !z.datum ? `<label class="feld kompakt"><span>Datum</span><input type="date" data-f="datum" value="${z.datum || ''}"></label>` : ''}
          ${z.art ? `<select data-f="kategorie" class="kompakt">${katOpt(z.art, z.kategorie)}</select>` : ''}
        </li>`))
        .join('')}
    </ul>
    <div class="summenleiste">
      <div><span class="klein">${aktiv.length} Buchungen</span><strong>${euro(ein - aus)}</strong></div>
      <button class="knopf" data-aktion="abbrechen">Abbrechen</button>
      <button class="knopf primaer" data-aktion="import" ${doc?.abschluss || !aktiv.length ? 'disabled' : ''}>Importieren</button>
    </div>`;

  el.onchange = (ev) => {
    const t = ev.target;
    if (t.id === 'nurw') {
      nurWarnungen = t.checked;
      return vorschau(el);
    }
    const li = t.closest('[data-i]');
    if (!li) return;
    const z = zeilen[Number(li.dataset.i)];
    const f = t.dataset.f;
    if (f === 'uebernehmen') z.uebernehmen = t.checked;
    if (f === 'kategorie') z.kategorie = t.value;
    if (f === 'datum') {
      if (Number(t.value.slice(0, 4)) !== jahr) {
        meldung(`Das Datum muss im Jahr ${jahr} liegen.`, 'fehler');
        t.value = z.datum || '';
        return;
      }
      z.datum = t.value;
    }
    if (f === 'uebernehmen' || f === 'datum') {
      const y = window.scrollY;
      vorschau(el);
      window.scrollTo(0, y);
    }
  };
  el.onclick = (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (!b) return;
    if (b.dataset.aktion === 'abbrechen') {
      ergebnis = null;
      return auswahlZeigen(el);
    }
    mitSperre(b, async () => {
      const liste = zeilen
        .filter((z) => z.uebernehmen && !z.schonDa)
        .map((z) => {
          if (!z.datum) throw new ValidierungsFehler(`Zeile ${z.nr}: Datum fehlt.`);
          return {
            id: 'imp-' + Math.random().toString(36).slice(2, 10) + z.nr,
            art: z.art,
            datum: z.datum,
            betrag: z.betrag,
            beschreibung: z.beschreibung,
            kategorie: z.kategorie,
            zahlungsart: z.zahlungsart,
            importRef: z.importRef,
            importHinweis: z.warnungen.join(' | ') || undefined,
          };
        });
      await d.jahrLaden(jahr);
      const r = await store.aendern(d.jahrDoc(jahr), 'buchungenImportieren', { buchungen: liste, datei: ergebnis.datei });
      meldung(`${r.neu} Buchungen importiert${r.uebersprungen ? `, ${r.uebersprungen} übersprungen` : ''}`);
      ergebnis = null;
      location.hash = `#/euer?jahr=${jahr}`;
    });
  };
}
