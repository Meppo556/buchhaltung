// Anlagegüter: GWG-Sofortabschreibung und lineare AfA über mehrere Jahre.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$, mitSperre, meldung, dialog, formWerte, feld } from '../ui.js';
import { esc, euro, centZuText, textZuCent, heute, jahrVon, neueId, datum } from '../util.js';
import { ZAHLUNGSARTEN, ValidierungsFehler } from '../ops.js';
import { titel, abfrage } from '../app.js';
import { afaFuerJahr, alleAnlagen } from '../euer-rechnen.js';

const GWG_GRENZE_BRUTTO = 95200; // 800 € netto + 19 % USt (Kleinunternehmer: Vorsteuer nicht abziehbar, Grenze gilt netto)

const NUTZUNGSDAUERN = [
  ['Computer, Laptop, Tablet, Drucker, Software', 1],
  ['Handy / Smartphone', 5],
  ['Büromöbel, Regale', 13],
  ['Kamera, Beamer, Werkzeug', 7],
  ['Pkw', 6],
];

export function afaPlan(a) {
  const plan = [];
  const j0 = jahrVon(a.datum);
  for (let j = j0; j < j0 + 60; j++) {
    const x = afaFuerJahr(a, j);
    if (!x.betrag && !x.restAnfang) break;
    plan.push({ jahr: j, ...x });
    if (x.restEnde <= 0) break;
  }
  return plan;
}

export async function anlagenAnsicht(el) {
  await store.lesen('stammdaten');
  const jahre = await d.alleJahreLaden();
  const jahr = Number(abfrage().get('jahr')) || jahrVon(heute());
  titel(`Anlagen / AfA ${jahr}`, `#/euer?jahr=${jahr}`);
  const anlagen = alleAnlagen(jahre).map((a) => ({ a, x: afaFuerJahr(a, jahr) })).filter(({ a, x }) => jahrVon(a.datum) <= jahr && (x.betrag || x.restAnfang || jahrVon(a.datum) === jahr));
  const summe = anlagen.reduce((s, { x }) => s + x.betrag, 0);
  el.innerHTML = `
    <a class="knopf primaer gross breit" href="#/anlage/neu">+ Anlagegut erfassen</a>
    <div class="hinweis info">Anschaffungen bis 952 € (800 € netto) können sofort voll abgesetzt werden (GWG). Teurere Gegenstände werden über die Nutzungsdauer abgeschrieben – Computer & Software über 1 Jahr.</div>
    <section class="karte"><div class="kennzahlen"><div><span class="klein">Abschreibung ${jahr}</span><strong>${euro(summe)}</strong></div><div><span class="klein">Anlagegüter</span><strong>${anlagen.length}</strong></div></div></section>
    <ul class="liste">
      ${anlagen.length
        ? anlagen.map(({ a, x }) => `<li><a href="#/anlage/${jahrVon(a.datum)}/${a.id}">
            <div class="zeile-haupt"><strong>${esc(a.bezeichnung)}</strong><span class="klein">${datum(a.datum)} · ${a.methode === 'gwg' ? 'GWG' : `${a.nutzungsdauer} J. linear`} · ${euro(a.kosten)}${a.abgang ? ' · Abgang ' + datum(a.abgang) : ''}</span></div>
            <div class="zeile-rechts"><strong>${euro(x.betrag)}</strong><span class="klein">Rest ${euro(x.restEnde)}</span></div></a></li>`).join('')
        : '<li class="leer">Keine Anlagegüter in diesem Jahr.</li>'}
    </ul>`;
}

export async function anlageAnsicht(el, jahrOderNeu, id) {
  await store.lesen('stammdaten');
  await d.alleJahreLaden();
  const neu = jahrOderNeu === 'neu';
  let a, doc;
  if (neu) {
    a = { id: neueId(), bezeichnung: '', datum: heute(), kosten: 0, methode: 'gwg', nutzungsdauer: 3, zahlungsart: 'ueberweisung' };
  } else {
    doc = await d.jahrLaden(Number(jahrOderNeu));
    a = doc.anlagen.find((x) => x.id === id);
    if (!a) return (location.hash = '#/anlagen');
  }
  const gesperrt = !neu && !!doc.abschluss;
  titel(neu ? 'Neues Anlagegut' : a.bezeichnung, 'zurueck');
  let belegDatei = null;

  el.innerHTML = `
    ${gesperrt ? '<div class="hinweis info">Das Jahr der Anschaffung ist abgeschlossen – Angaben können nicht mehr geändert werden.</div>' : ''}
    <form id="aform" class="karte" novalidate>
      ${feld('Bezeichnung', 'bezeichnung', a.bezeichnung, 'required placeholder="z. B. Laptop, Verkaufsregal"')}
      <div class="reihe">
        ${feld('Anschaffungsdatum', 'datum', a.datum, 'type="date" required')}
        ${feld('Kosten (brutto) €', 'kosten', a.kosten ? centZuText(a.kosten) : '', 'inputmode="decimal" required')}
      </div>
      <div class="feld"><span>Abschreibung</span>
        <div class="segment">
          <button type="button" data-m="gwg" class="${a.methode === 'gwg' ? 'aktiv' : ''}">Sofort (GWG)</button>
          <button type="button" data-m="linear" class="${a.methode === 'linear' ? 'aktiv' : ''}">Über Jahre (linear)</button>
        </div>
      </div>
      <div id="nd-feld" ${a.methode === 'gwg' ? 'hidden' : ''}>
        ${feld('Nutzungsdauer (Jahre)', 'nutzungsdauer', a.nutzungsdauer, 'inputmode="numeric"')}
        <p class="klein">Übliche Werte: ${NUTZUNGSDAUERN.map(([t, j]) => `<button type="button" class="link" data-nd="${j}">${esc(t)}: ${j}</button>`).join(' · ')}</p>
      </div>
      <p class="hinweis warnung" id="gwg-warn" hidden>Über 952 € ist die Sofortabschreibung als GWG nicht zulässig – bitte „Über Jahre“ wählen (Computer/Software: 1 Jahr).</p>
      <label class="feld"><span>Zahlungsart</span><select name="zahlungsart">${ZAHLUNGSARTEN.map((z) => `<option value="${z.id}" ${z.id === a.zahlungsart ? 'selected' : ''}>${z.name}</option>`).join('')}</select></label>
      <h3>Beleg</h3>
      ${a.belegPfad ? `<p class="klein">Vorhanden: ${esc(a.belegPfad.split('/').pop())} <button type="button" class="link" data-aktion="beleg">ansehen</button></p>` : ''}
      <div class="knopf-reihe">
        <label class="knopf">📷 Foto<input type="file" accept="image/*" capture="environment" hidden data-beleg></label>
        <label class="knopf">📄 Datei<input type="file" accept="image/*,application/pdf" hidden data-beleg></label>
      </div>
      <p class="klein" id="beleg-name"></p>
      <h3>Abschreibungsplan</h3>
      <div id="plan"></div>
      ${gesperrt ? '' : '<button type="submit" class="knopf primaer gross">Speichern</button>'}
    </form>
    ${!neu && !a.abgang ? '<button class="knopf breit abstand" data-aktion="abgang">Verkauft / entsorgt …</button>' : ''}
    ${a.belegnr ? `<p class="klein mittig">Belegnummer ${esc(a.belegnr)}</p>` : ''}`;

  const form = $('#aform', el);
  if (gesperrt) $$('input,select', form).forEach((x) => (x.disabled = true));
  let methode = a.methode;

  function aktuell() {
    const w = formWerte(form);
    return { ...a, bezeichnung: w.bezeichnung?.trim(), datum: w.datum, kosten: textZuCent(w.kosten) || 0, methode, nutzungsdauer: Number(w.nutzungsdauer) || 0, zahlungsart: w.zahlungsart };
  }
  function aktualisieren() {
    const x = aktuell();
    $('#gwg-warn', el).hidden = !(methode === 'gwg' && x.kosten > GWG_GRENZE_BRUTTO);
    $('#nd-feld', el).hidden = methode === 'gwg';
    const plan = x.kosten && x.datum && (methode === 'gwg' || x.nutzungsdauer >= 1) ? afaPlan(x) : [];
    $('#plan', el).innerHTML = plan.length
      ? `<table class="tabelle"><thead><tr><th>Jahr</th><th>Abschreibung</th><th>Restwert</th></tr></thead><tbody>${plan.map((p) => `<tr><td>${p.jahr}</td><td>${euro(p.betrag)}</td><td>${euro(p.restEnde)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="klein">Kosten und Datum eingeben.</p>';
  }
  form.addEventListener('input', aktualisieren);
  $$('[data-m]', form).forEach((b) => (b.onclick = () => {
    if (gesperrt) return;
    methode = b.dataset.m;
    $$('[data-m]', form).forEach((x) => x.classList.toggle('aktiv', x === b));
    aktualisieren();
  }));
  $$('[data-nd]', form).forEach((b) => (b.onclick = () => {
    $('[name=nutzungsdauer]', form).value = b.dataset.nd;
    aktualisieren();
  }));
  $$('[data-beleg]', form).forEach((inp) => (inp.onchange = () => {
    belegDatei = inp.files[0] || null;
    $('#beleg-name', el).textContent = belegDatei ? `Neu: ${belegDatei.name || 'Foto'} – wird beim Speichern hochgeladen` : '';
  }));
  aktualisieren();

  form.onsubmit = (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    mitSperre($('button[type=submit]', form), async () => {
      const x = aktuell();
      if (methode === 'gwg' && x.kosten > GWG_GRENZE_BRUTTO) throw new ValidierungsFehler('Über 952 € bitte linear abschreiben.');
      if (!neu && jahrVon(x.datum) !== jahrVon(a.datum)) throw new ValidierungsFehler('Das Anschaffungsjahr kann nicht geändert werden.');
      const { belegnr, erstelltAm, ...ohne } = x;
      const g = await d.anlageSpeichern(neu ? ohne : x, belegDatei);
      meldung(neu ? `Anlagegut erfasst (${g.belegnr})` : 'Gespeichert');
      location.hash = `#/anlagen?jahr=${jahrVon(x.datum)}`;
    });
  };
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (!b) return;
    if (b.dataset.aktion === 'beleg') return mitSperre(null, () => d.belegOeffnen(a.belegPfad));
    if (b.dataset.aktion === 'abgang') {
      const { wert, form: f } = await dialog('Anlagegut ausbuchen', `<p>Der verbleibende Restwert wird im Jahr des Abgangs vollständig abgeschrieben. Ein Verkaufserlös bitte zusätzlich als Einnahme „Veräußerung von Anlagevermögen“ buchen.</p>${feld('Datum des Abgangs', 'datum', heute(), 'type="date" required')}`, [{ text: 'Ausbuchen', wert: true, klasse: 'primaer' }]);
      if (!wert) return;
      const dat = formWerte(f).datum;
      await mitSperre(b, async () => {
        await store.aendern(d.jahrDoc(jahrVon(a.datum)), 'anlageAbgang', { id: a.id, datum: dat });
        meldung('Ausgebucht');
        anlageAnsicht(el, jahrOderNeu, id);
      });
    }
  };
}
