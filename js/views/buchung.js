// Einnahme/Ausgabe erfassen, ansehen, ändern, stornieren, korrigieren. Beleg per Kamera oder Datei.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$, mitSperre, meldung, bestaetigen, dialog, formWerte } from '../ui.js';
import { esc, euro, centZuText, textZuCent, heute, jahrVon, neueId, datum, zeitstempelLesbar } from '../util.js';
import { ZAHLUNGSARTEN, ValidierungsFehler } from '../ops.js';
import { kategorieVorschlag } from '../csv-import.js';
import { titel, abfrage } from '../app.js';
import { katName } from './euer.js';

function kategorienFuer(art) {
  return store.aktuell('stammdaten').kategorien.filter((k) => k.typ === art && !k.system && k.aktiv !== false);
}

/** Beschreibungen früherer Buchungen (für Vorschläge) inkl. zuletzt genutzter Kategorie */
function fruehereBeschreibungen(art) {
  const map = new Map();
  for (const j of d.bekannteJahre()) {
    const doc = store.aktuell(d.jahrDoc(j));
    doc?.buchungen
      .filter((b) => b.art === art && !b.rechnungId && !b.korrekturVon)
      .sort((a, b) => a.datum.localeCompare(b.datum))
      .forEach((b) => map.set(b.beschreibung.toLowerCase(), { text: b.beschreibung, kategorie: b.kategorie }));
  }
  return map;
}

export async function buchungAnsicht(el, jahrOderNeu, id) {
  await store.lesen('stammdaten');
  await d.alleJahreLaden();
  const q = abfrage();
  const neu = jahrOderNeu === 'neu';
  let b, jahr, doc;
  if (neu) {
    const art = q.get('art') === 'einnahme' ? 'einnahme' : 'ausgabe';
    const vorgabeJahr = Number(q.get('jahr')) || jahrVon(heute());
    const dat = vorgabeJahr === jahrVon(heute()) ? heute() : `${vorgabeJahr}-12-31`;
    b = {
      id: neueId(),
      art,
      datum: dat,
      betrag: 0,
      beschreibung: '',
      kategorie: art === 'einnahme' ? 'ein_betrieb' : localStorage.getItem('letzteKategorie:ausgabe') || 'aus_waren',
      zahlungsart: localStorage.getItem('letzteZahlungsart:' + art) || (art === 'einnahme' ? 'bar' : 'ueberweisung'),
    };
  } else {
    jahr = Number(jahrOderNeu);
    doc = await d.jahrLaden(jahr);
    b = doc.buchungen.find((x) => x.id === id);
    if (!b) {
      meldung('Buchung nicht gefunden.', 'fehler');
      location.hash = '#/euer';
      return;
    }
  }

  const korrekturModus = q.get('korrektur') === '1';
  const nurLesen = !neu && !korrekturModus && (b.rechnungId || b.storniert || b.gegenbuchung || doc.abschluss);

  if (nurLesen) return detail(el, b, jahr, doc);

  titel(neu ? (b.art === 'einnahme' ? 'Neue Einnahme' : 'Neue Ausgabe') : korrekturModus ? 'Korrekturbuchung' : `Buchung ${b.belegnr}`, neu ? 'zurueck' : `#/euer?jahr=${jahr}`);
  let kategorieManuell = !neu;
  let belegDatei = null;
  let vorschlaege = fruehereBeschreibungen(b.art);

  el.innerHTML = `
    ${korrekturModus ? `<div class="hinweis info">Das Jahr ist abgeschlossen. Beim Speichern wird die ursprüngliche Buchung ${esc(b.belegnr)} per Gegenbuchung aufgehoben und diese korrigierte Buchung neu angelegt.</div>` : ''}
    <form id="bform" novalidate>
      <div class="segment art-wahl">
        <button type="button" data-art="einnahme" class="${b.art === 'einnahme' ? 'aktiv' : ''}">Einnahme</button>
        <button type="button" data-art="ausgabe" class="${b.art === 'ausgabe' ? 'aktiv' : ''}">Ausgabe</button>
        ${neu ? '<button type="button" data-art="anlage">Anlagegut</button>' : ''}
      </div>
      <section class="karte">
        <label class="feld betrag-feld"><span>Betrag</span>
          <div class="mit-einheit"><input name="betrag" inputmode="decimal" placeholder="0,00" value="${b.betrag ? esc(centZuText(Math.abs(b.betrag))) : ''}" required autocomplete="off"><span>€</span></div>
        </label>
        <label class="feld"><span>Beschreibung</span><input name="beschreibung" list="bvorschlaege" value="${esc(b.beschreibung)}" required autocomplete="off"></label>
        <datalist id="bvorschlaege">${[...vorschlaege.values()].slice(-300).map((v) => `<option value="${esc(v.text)}">`).join('')}</datalist>
        <label class="feld"><span>Datum (Zahlungsdatum)</span><input type="date" name="datum" value="${b.datum}" required></label>
        <label class="feld"><span>Kategorie</span><select name="kategorie">${kategorienFuer(b.art).map((k) => `<option value="${k.id}" ${k.id === b.kategorie ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label>
        <div class="feld"><span>Zahlungsart</span>
          <div class="segment zahlart">${ZAHLUNGSARTEN.map((z) => `<button type="button" data-za="${z.id}" class="${z.id === b.zahlungsart ? 'aktiv' : ''}">${z.name}</button>`).join('')}</div>
        </div>
        <p class="hinweis warnung" id="anlage-hinweis" hidden>Ausgaben über 952 € (800 € netto) für Geräte, Möbel o. Ä. sind Anlagegüter und werden abgeschrieben. Dann bitte oben „Anlagegut“ wählen.</p>
      </section>
      <section class="karte">
        <h3>Beleg</h3>
        ${b.belegPfad ? `<p class="klein">Vorhanden: ${esc(b.belegPfad.split('/').pop())} <button type="button" class="link" data-aktion="beleg-ansehen">ansehen</button></p>` : ''}
        <div class="knopf-reihe">
          <label class="knopf">📷 Foto<input type="file" accept="image/*" capture="environment" hidden data-beleg></label>
          <label class="knopf">📄 Datei<input type="file" accept="image/*,application/pdf" hidden data-beleg></label>
        </div>
        <p class="klein" id="beleg-name"></p>
      </section>
      <button class="knopf primaer gross" type="submit">${korrekturModus ? 'Korrektur buchen' : 'Speichern'}</button>
    </form>
    ${!neu && !korrekturModus ? `<button class="knopf gefahr breit abstand" data-aktion="stornieren">Buchung stornieren</button>
      <p class="klein mittig">Belegnummer ${esc(b.belegnr)} · erfasst ${zeitstempelLesbar(b.erstelltAm)}</p>` : ''}`;

  const form = $('#bform', el);
  const betragInput = $('[name=betrag]', form);
  if (neu && !matchMedia('(pointer: coarse)').matches) betragInput.focus();

  const anlageHinweis = () => {
    const c = textZuCent(betragInput.value) || 0;
    $('#anlage-hinweis', el).hidden = !(b.art === 'ausgabe' && c > 95200 && $('[name=kategorie]', form).value !== 'aus_waren');
  };
  betragInput.addEventListener('input', anlageHinweis);
  betragInput.addEventListener('change', () => {
    const c = textZuCent(betragInput.value);
    if (c) betragInput.value = centZuText(Math.abs(c));
  });

  $('[name=beschreibung]', form).addEventListener('input', (ev) => {
    if (kategorieManuell) return;
    const v = vorschlaege.get(ev.target.value.toLowerCase());
    const kat = v?.kategorie || kategorieVorschlag(b.art, ev.target.value);
    if (kategorienFuer(b.art).some((k) => k.id === kat)) $('[name=kategorie]', form).value = kat;
  });
  $('[name=kategorie]', form).addEventListener('change', () => {
    kategorieManuell = true;
    anlageHinweis();
  });

  $$('[data-art]', form).forEach((btn) => (btn.onclick = () => {
    if (btn.dataset.art === 'anlage') {
      location.hash = '#/anlage/neu';
      return;
    }
    if (btn.dataset.art === b.art) return;
    b.art = btn.dataset.art;
    $$('[data-art]', form).forEach((x) => x.classList.toggle('aktiv', x === btn));
    const kats = kategorienFuer(b.art);
    const vorschlag = kategorieVorschlag(b.art, $('[name=beschreibung]', form).value);
    $('[name=kategorie]', form).innerHTML = kats.map((k) => `<option value="${k.id}" ${k.id === vorschlag ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
    kategorieManuell = false;
    vorschlaege = fruehereBeschreibungen(b.art);
    $('#bvorschlaege', el).innerHTML = [...vorschlaege.values()].slice(-300).map((v) => `<option value="${esc(v.text)}">`).join('');
    if (neu) {
      titel(b.art === 'einnahme' ? 'Neue Einnahme' : 'Neue Ausgabe', 'zurueck');
      history.replaceState(null, '', `#/buchung/neu?art=${b.art}`);
    }
    anlageHinweis();
  }));
  $$('[data-za]', form).forEach((btn) => (btn.onclick = () => {
    $$('[data-za]', form).forEach((x) => x.classList.toggle('aktiv', x === btn));
  }));
  $$('[data-beleg]', form).forEach((inp) => (inp.onchange = () => {
    belegDatei = inp.files[0] || null;
    $('#beleg-name', el).textContent = belegDatei ? `Neu: ${belegDatei.name || 'Foto'} (${Math.round(belegDatei.size / 1024)} KB) – wird beim Speichern hochgeladen` : '';
  }));

  form.onsubmit = (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    mitSperre($('button[type=submit]', form), async () => {
      const w = formWerte(form);
      const betrag = textZuCent(w.betrag);
      if (!betrag) throw new ValidierungsFehler('Bitte einen Betrag eingeben.');
      const daten = {
        ...b,
        art: b.art,
        betrag: Math.abs(betrag),
        beschreibung: w.beschreibung.trim(),
        datum: w.datum,
        kategorie: w.kategorie,
        zahlungsart: $('.zahlart .aktiv', form)?.dataset.za || 'ueberweisung',
      };
      localStorage.setItem('letzteZahlungsart:' + daten.art, daten.zahlungsart);
      if (daten.art === 'ausgabe') localStorage.setItem('letzteKategorie:ausgabe', daten.kategorie);
      if (korrekturModus) {
        const { belegnr, erstelltAm, storniert, ...rest } = daten;
        if (jahrVon(daten.datum) !== jahr) throw new ValidierungsFehler(`Die Korrektur muss im Jahr ${jahr} liegen.`);
        await store.aendern(d.jahrDoc(jahr), 'buchungKorrigieren', { id: b.id, neu: { ...rest, id: neueId() } });
        meldung('Korrektur gebucht');
        location.hash = `#/euer?jahr=${jahr}`;
        return;
      }
      if (!neu && jahrVon(daten.datum) !== jahr) throw new ValidierungsFehler('Das Jahr einer Buchung kann nicht geändert werden. Bitte stornieren und neu erfassen.');
      const { belegnr, erstelltAm, ...ohneNr } = daten;
      const gespeichert = await d.buchungSpeichern(neu ? ohneNr : daten, belegDatei);
      meldung(neu ? `Gebucht (${gespeichert.belegnr})` : 'Gespeichert');
      if (neu && q.get('weiter') !== '0') location.hash = `#/euer?jahr=${jahrVon(daten.datum)}`;
      else history.back();
    });
  };

  el.onclick = (ev) => {
    const a = ev.target.closest('[data-aktion]')?.dataset.aktion;
    if (a === 'beleg-ansehen') mitSperre(null, () => d.belegOeffnen(b.belegPfad));
    if (a === 'stornieren') stornieren(ev.target, b, jahr);
  };
  anlageHinweis();
}

async function stornieren(btn, b, jahr) {
  const { wert, form } = await dialog(
    'Buchung stornieren',
    `<p>Die Buchung ${esc(b.belegnr)} bleibt sichtbar, zählt aber nicht mehr.</p><label class="feld"><span>Grund (optional)</span><input name="grund"></label>`,
    [{ text: 'Stornieren', wert: true, klasse: 'gefahr' }]
  );
  if (!wert) return;
  await mitSperre(btn, async () => {
    await store.aendern(d.jahrDoc(jahr), 'buchungStornieren', { id: b.id, grund: formWerte(form).grund });
    meldung('Buchung storniert');
    location.hash = `#/euer?jahr=${jahr}`;
  });
}

/** Nur-Lese-Ansicht (Rechnungsbuchung, storniert, Gegenbuchung oder abgeschlossenes Jahr) */
function detail(el, b, jahr, doc) {
  titel(`Buchung ${b.belegnr}`, `#/euer?jahr=${jahr}`);
  const za = ZAHLUNGSARTEN.find((z) => z.id === b.zahlungsart)?.name || '';
  const betrag = b.art === 'einnahme' ? b.betrag : -b.betrag;
  el.innerHTML = `
    <section class="karte">
      <strong class="gross-text">${esc(b.beschreibung)}</strong>
      <div class="betrag-gross ${betrag < 0 ? 'rot' : 'gruen'}">${euro(betrag)}</div>
      <dl class="daten">
        <dt>Art</dt><dd>${b.art === 'einnahme' ? 'Einnahme' : 'Ausgabe'}</dd>
        <dt>Datum</dt><dd>${datum(b.datum)}</dd>
        <dt>Kategorie</dt><dd>${esc(katName(b.kategorie))}</dd>
        <dt>Zahlungsart</dt><dd>${esc(za)}</dd>
        <dt>Beleg-Nr.</dt><dd>${esc(b.belegnr)}</dd>
        ${b.storniert ? `<dt>Storniert</dt><dd>${zeitstempelLesbar(b.storniert)}${b.stornoGrund ? ' – ' + esc(b.stornoGrund) : ''}</dd>` : ''}
      </dl>
    </section>
    ${b.rechnungId ? `<a class="knopf breit" href="#/rechnung/${b.rechnungId}">Zur Rechnung</a>` : ''}
    ${b.belegPfad ? `<button class="knopf breit" data-aktion="beleg">Beleg ansehen</button>` : ''}
    ${doc.abschluss && !b.storniert && !b.gegenbuchung && !doc.buchungen.some((x) => x.korrekturVon === b.id) ? `<a class="knopf breit" href="#/buchung/${jahr}/${b.id}?korrektur=1">Korrekturbuchung erstellen</a>` : ''}
    <p class="klein mittig">${b.rechnungId ? 'Automatisch aus der Rechnung gebucht. ' : ''}${doc.abschluss ? 'Jahr abgeschlossen. ' : ''}Erfasst ${zeitstempelLesbar(b.erstelltAm)}</p>`;
  el.onclick = (ev) => {
    if (ev.target.closest('[data-aktion=beleg]')) mitSperre(null, () => d.belegOeffnen(b.belegPfad));
  };
}
