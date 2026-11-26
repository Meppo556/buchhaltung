// Kundenverwaltung mit Suche.

import * as store from '../store.js';
import { $, feld, formWerte, mitSperre, meldung, bestaetigen } from '../ui.js';
import { esc, neueId } from '../util.js';
import { titel } from '../app.js';

let suchbegriff = '';
let kunden = [];

export function kundeTreffer(k, q) {
  if (!q) return true;
  const t = [k.name, k.zusatz, k.ort, k.email, k.nr].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => t.includes(w));
}

export async function kundenAnsicht(el) {
  titel('Kunden');
  const s = await store.lesen('stammdaten');
  kunden = [...s.kunden].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const vorhanden = $('#kundensuche', el);
  if (!vorhanden) {
    el.innerHTML = `
      <div class="suchleiste">
        <input type="search" id="kundensuche" placeholder="Kunden suchen …" value="${esc(suchbegriff)}" autocomplete="off">
        <a class="knopf primaer" href="#/kunde/neu">+ Neu</a>
      </div>
      <ul class="liste" id="kundenliste"></ul>`;
    $('#kundensuche', el).addEventListener('input', (ev) => {
      suchbegriff = ev.target.value;
      liste();
    });
  }
  function liste() {
    const treffer = kunden.filter((k) => kundeTreffer(k, suchbegriff));
    $('#kundenliste', el).innerHTML = treffer.length
      ? treffer
          .map(
            (k) => `<li><a href="#/kunde/${k.id}">
              <div class="zeile-haupt"><strong>${esc(k.name)}</strong><span class="klein">${esc([k.plz, k.ort].filter(Boolean).join(' '))}</span></div>
              <span class="pfeil">›</span></a></li>`
          )
          .join('')
      : `<li class="leer">${kunden.length ? 'Keine Treffer.' : 'Noch keine Kunden angelegt.'}</li>`;
  }
  liste();
}

export function kundenFormular(k) {
  return `
    ${feld('Name / Firma *', 'name', k.name, 'required autocomplete="off"')}
    ${feld('Zusatz (z. B. Ansprechpartner)', 'zusatz', k.zusatz)}
    ${feld('Straße und Hausnr.', 'strasse', k.strasse)}
    <div class="reihe">
      ${feld('PLZ', 'plz', k.plz, 'inputmode="numeric" class="kurz"')}
      ${feld('Ort', 'ort', k.ort)}
    </div>
    ${feld('Land', 'land', k.land || 'Deutschland')}
    ${feld('E-Mail', 'email', k.email, 'type="email" autocapitalize="off"')}
    ${feld('Kundennummer (optional)', 'nr', k.nr)}`;
}

export async function kundeBearbeitenAnsicht(el, id) {
  const s = await store.lesen('stammdaten');
  const neu = id === 'neu';
  const k = neu ? { id: neueId() } : s.kunden.find((x) => x.id === id);
  if (!k) {
    location.hash = '#/kunden';
    return;
  }
  titel(neu ? 'Neuer Kunde' : 'Kunde', '#/kunden');
  el.innerHTML = `
    <form class="karte" id="kform" novalidate>
      ${kundenFormular(k)}
      <button class="knopf primaer gross" type="submit">Speichern</button>
    </form>
    ${neu ? '' : `
      <div class="knopf-reihe">
        <a class="knopf" href="#/rechnung/neu?kunde=${k.id}">Neue Rechnung für diesen Kunden</a>
        <button class="knopf gefahr" id="loeschen">Kunde löschen</button>
      </div>
      <p class="klein">Gestellte Rechnungen behalten ihre Kundendaten, auch wenn der Kunde geändert oder gelöscht wird.</p>`}`;

  $('#kform', el).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    if (!form.reportValidity()) return;
    mitSperre($('button[type=submit]', form), async () => {
      const kunde = { ...k, ...formWerte(form) };
      await store.aendern('stammdaten', 'kundeSpeichern', { kunde });
      meldung('Kunde gespeichert');
      const zurueck = sessionStorage.getItem('nachKunde');
      sessionStorage.removeItem('nachKunde');
      location.hash = zurueck ? zurueck.replace('{ID}', kunde.id) : '#/kunden';
    });
  });
  $('#loeschen', el)?.addEventListener('click', async (ev) => {
    if (!(await bestaetigen('Kunde löschen', `„${k.name}“ wirklich löschen?`, 'Löschen', 'gefahr'))) return;
    mitSperre(ev.target, async () => {
      await store.aendern('stammdaten', 'kundeLoeschen', { id: k.id });
      meldung('Kunde gelöscht');
      location.hash = '#/kunden';
    });
  });
}
