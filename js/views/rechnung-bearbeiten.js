// Rechnungsentwurf bearbeiten und stellen.

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, $$, mitSperre, meldung, bestaetigen, fehler } from '../ui.js';
import { esc, euro, centZuText, textZuCent, textZuZahl, zahl, positionBetrag, summePositionen, kopie, datum, plusTage } from '../util.js';
import { titel, abfrage } from '../app.js';
import { kundeTreffer } from './kunden.js';

let speicherTimer = null;

export async function rechnungBearbeitenAnsicht(el, entwurfId) {
  const s = await store.lesen('stammdaten');
  let e;
  if (entwurfId) {
    e = kopie(s.entwuerfe.find((x) => x.id === entwurfId) || null);
    if (!e) {
      meldung('Entwurf nicht gefunden (evtl. bereits gestellt).', 'fehler');
      location.hash = '#/rechnungen';
      return;
    }
    // Rückkehr nach "Neuer Kunde": Kunde übernehmen
    const neuerKunde = s.kunden.find((k) => k.id === abfrage().get('kunde'));
    if (neuerKunde) {
      e.kunde = kopie(neuerKunde);
      history.replaceState(null, '', '#/entwurf/' + e.id);
      await d.entwurfSpeichern(e);
    }
  } else {
    const q = abfrage();
    const kunde = s.kunden.find((k) => k.id === q.get('kunde')) || null;
    const vorlage = sessionStorage.getItem('duplikat');
    sessionStorage.removeItem('duplikat');
    e = vorlage ? JSON.parse(vorlage) : d.neuerEntwurf(kunde);
    // Sofort als Entwurf speichern und auf Entwurfs-URL wechseln
    history.replaceState(null, '', '#/entwurf/' + e.id);
  }
  titel('Rechnungsentwurf', '#/rechnungen');
  let geaendert = !entwurfId;
  const einheiten = s.einstellungen.einheiten || [];

  function speichernVormerken() {
    geaendert = true;
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(() => speichern().catch(fehler), 2000);
  }
  async function speichern() {
    clearTimeout(speicherTimer);
    if (!geaendert) return;
    geaendert = false;
    await d.entwurfSpeichern(e);
    $('#speicherstand', el) && ($('#speicherstand', el).textContent = 'Gespeichert');
  }

  function positionHtml(p, i) {
    return `
      <div class="position" data-i="${i}">
        <div class="pos-kopf"><span class="pos-nr">${i + 1}</span>
          <button type="button" class="mini gefahr" data-aktion="pos-weg" aria-label="Position entfernen">✕</button></div>
        <label class="feld"><span>Beschreibung</span><textarea rows="2" data-p="beschreibung">${esc(p.beschreibung)}</textarea></label>
        <div class="reihe drei">
          <label class="feld"><span>Menge</span><input inputmode="decimal" data-p="menge" value="${esc(zahl(p.menge))}"></label>
          <label class="feld"><span>Einheit</span><input data-p="einheit" list="einheiten" value="${esc(p.einheit)}"></label>
          <label class="feld"><span>Einzelpreis €</span><input inputmode="decimal" data-p="preis" value="${esc(centZuText(p.preis))}"></label>
        </div>
        <div class="pos-summe">${euro(positionBetrag(p))}</div>
      </div>`;
  }

  function zeichnen() {
    const k = e.kunde;
    el.innerHTML = `
      <datalist id="einheiten">${einheiten.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <section class="karte">
        <h3>Kunde</h3>
        <button type="button" class="kunde-wahl ${k ? '' : 'leer'}" data-aktion="kunde">
          ${k ? `<strong>${esc(k.name)}</strong><span class="klein">${esc([k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</span>` : '+ Kunde wählen'}
        </button>
      </section>
      <section class="karte">
        <h3>Daten</h3>
        <div class="reihe">
          <label class="feld"><span>Rechnungsdatum</span><input type="date" data-e="rechnungsdatum" value="${e.rechnungsdatum}"></label>
          <label class="feld"><span>Zahlungsziel (Tage)</span><input inputmode="numeric" data-e="zahlungszielTage" value="${e.zahlungszielTage}"></label>
        </div>
        <div class="reihe">
          <label class="feld"><span>Leistungsdatum (von)</span><input type="date" data-e="leistungVon" value="${e.leistungVon}"></label>
          <label class="feld"><span>bis (optional)</span><input type="date" data-e="leistungBis" value="${e.leistungBis || ''}"></label>
        </div>
        <p class="klein" id="faellig"></p>
      </section>
      <section class="karte">
        <h3>Positionen</h3>
        <div id="positionen">${e.positionen.map(positionHtml).join('')}</div>
        <div class="knopf-reihe">
          <button type="button" class="knopf" data-aktion="pos-neu">+ Position</button>
          ${s.vorlagen.length ? `<button type="button" class="knopf" data-aktion="vorlage">+ Aus Vorlage</button>` : ''}
        </div>
      </section>
      <details class="karte">
        <summary><h3>Texte</h3></summary>
        <label class="feld"><span>Einleitung</span><textarea rows="4" data-e="einleitung">${esc(e.einleitung)}</textarea></label>
        <label class="feld"><span>Schlusstext ({FAELLIG} = Fälligkeitsdatum)</span><textarea rows="3" data-e="schluss">${esc(e.schluss)}</textarea></label>
        <label class="feld"><span>Hinweis Kleinunternehmer</span><input data-e="hinweis19" value="${esc(e.hinweis19)}"></label>
      </details>
      <div class="summenleiste">
        <div><span class="klein" id="speicherstand">${geaendert ? '' : 'Gespeichert'}</span><strong id="summe">${euro(summePositionen(e.positionen))}</strong></div>
        <button type="button" class="knopf" data-aktion="vorschau">Vorschau</button>
        <button type="button" class="knopf primaer" data-aktion="stellen">Stellen</button>
      </div>
      <button type="button" class="knopf gefahr breit" data-aktion="verwerfen">Entwurf löschen</button>`;
    faelligkeit();
  }

  function faelligkeit() {
    const t = Number(e.zahlungszielTage) || 0;
    $('#faellig', el).textContent = e.rechnungsdatum ? `Fällig am ${datum(plusTage(e.rechnungsdatum, t))}` : '';
  }

  function summeAktualisieren() {
    $('#summe', el).textContent = euro(summePositionen(e.positionen));
    $$('.position', el).forEach((div) => {
      const p = e.positionen[Number(div.dataset.i)];
      $('.pos-summe', div).textContent = euro(positionBetrag(p));
    });
  }

  el.oninput = (ev) => {
    const t = ev.target;
    if (t.dataset.e) {
      e[t.dataset.e] = t.dataset.e === 'zahlungszielTage' ? Number(t.value) || 0 : t.value;
      faelligkeit();
    } else if (t.dataset.p) {
      const p = e.positionen[Number(t.closest('.position').dataset.i)];
      const f = t.dataset.p;
      if (f === 'menge') p.menge = textZuZahl(t.value) ?? 0;
      else if (f === 'preis') p.preis = textZuCent(t.value) ?? 0;
      else p[f] = t.value;
      summeAktualisieren();
    } else return;
    $('#speicherstand', el).textContent = '';
    speichernVormerken();
  };
  // Preis beim Verlassen schön formatieren
  el.onchange = (ev) => {
    const t = ev.target;
    if (t.dataset.p === 'preis') t.value = centZuText(e.positionen[Number(t.closest('.position').dataset.i)].preis);
    if (t.dataset.e === 'leistungVon' && e.leistungBis && e.leistungBis < e.leistungVon) {
      e.leistungBis = '';
      zeichnen();
    }
  };

  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (!b) return;
    const a = b.dataset.aktion;
    if (a === 'pos-neu') {
      e.positionen.push({ beschreibung: '', menge: 1, einheit: einheiten[0] || '', preis: 0 });
      zeichnen();
      speichernVormerken();
      $$('.position textarea', el).pop()?.focus();
    } else if (a === 'pos-weg') {
      const i = Number(b.closest('.position').dataset.i);
      e.positionen.splice(i, 1);
      zeichnen();
      speichernVormerken();
    } else if (a === 'vorlage') {
      const v = await vorlageWaehlen(s.vorlagen);
      if (!v) return;
      const leer = e.positionen.length === 1 && !e.positionen[0].beschreibung && !e.positionen[0].preis;
      const pos = { beschreibung: v.beschreibung, menge: 1, einheit: v.einheit, preis: v.preis };
      if (leer) e.positionen[0] = pos;
      else e.positionen.push(pos);
      zeichnen();
      speichernVormerken();
    } else if (a === 'kunde') {
      const k = await kundeWaehlen(store.aktuell('stammdaten').kunden, e.id);
      if (!k) return;
      e.kunde = kopie(k);
      zeichnen();
      speichernVormerken();
    } else if (a === 'vorschau') {
      const blob = d.pdfErzeugen({ ...e, firma: store.aktuell('stammdaten').firma });
      d.pdfOeffnen(blob);
    } else if (a === 'stellen') {
      if (!e.kunde) return meldung('Bitte zuerst einen Kunden wählen.', 'fehler');
      const ok = await bestaetigen(
        'Rechnung stellen',
        `Rechnung über ${euro(summePositionen(e.positionen))} an ${e.kunde.name} stellen? Die Rechnung erhält eine feste Nummer und kann danach nicht mehr geändert oder gelöscht werden – nur noch storniert.`,
        'Jetzt stellen'
      );
      if (!ok) return;
      mitSperre(b, async () => {
        await speichern();
        const r = await d.rechnungStellen(e);
        meldung(`Rechnung ${r.nummer} gestellt`);
        location.hash = '#/rechnung/' + r.id;
      });
    } else if (a === 'verwerfen') {
      if (!(await bestaetigen('Entwurf löschen', 'Diesen Entwurf wirklich löschen?', 'Löschen', 'gefahr'))) return;
      clearTimeout(speicherTimer);
      mitSperre(b, async () => {
        geaendert = false;
        await store.aendern('stammdaten', 'entwurfLoeschen', { id: e.id });
        location.hash = '#/rechnungen';
      });
    }
  };

  zeichnen();
  if (geaendert) speichern().catch(fehler);
  // Beim Verlassen der Seite ungespeicherte Änderungen sichern
  const beimVerlassen = () => {
    window.removeEventListener('hashchange', beimVerlassen);
    if (geaendert) speichern().catch(fehler);
  };
  window.addEventListener('hashchange', beimVerlassen);
}

/** Auswahlliste als Bottom-Sheet (Kunden, Vorlagen). */
function auswahlSheet(titelText, zeilenHtml, filter, extraHtml = '') {
  return new Promise((resolve) => {
    const h = document.createElement('div');
    h.className = 'dialog-hinter';
    h.innerHTML = `
      <div class="dialog">
        <h2>${esc(titelText)}</h2>
        <input type="search" class="sheet-suche" placeholder="Suchen …" autocomplete="off">
        <ul class="liste sheet-liste"></ul>
        <div class="dialog-knoepfe">${extraHtml}<button type="button" class="knopf" data-x>Abbrechen</button></div>
      </div>`;
    document.body.appendChild(h);
    const ul = $('.sheet-liste', h);
    const fuellen = (q) => (ul.innerHTML = zeilenHtml(filter(q)) || '<li class="leer">Keine Treffer.</li>');
    fuellen('');
    $('.sheet-suche', h).addEventListener('input', (ev) => fuellen(ev.target.value));
    const zu = (wert) => {
      h.classList.add('weg');
      setTimeout(() => h.remove(), 180);
      resolve(wert);
    };
    h.addEventListener('click', (ev) => {
      if (ev.target === h || ev.target.closest('[data-x]')) return zu(null);
      const li = ev.target.closest('[data-wahl]');
      if (li) zu(li.dataset.wahl);
      const extra = ev.target.closest('[data-extra]');
      if (extra) zu('__' + extra.dataset.extra);
    });
    requestAnimationFrame(() => h.classList.add('offen'));
  });
}

async function kundeWaehlen(kunden, entwurfId) {
  const sortiert = [...kunden].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const wahl = await auswahlSheet(
    'Kunde wählen',
    (liste) =>
      liste
        .map((k) => `<li><button type="button" data-wahl="${k.id}"><strong>${esc(k.name)}</strong><span class="klein">${esc([k.plz, k.ort].filter(Boolean).join(' '))}</span></button></li>`)
        .join(''),
    (q) => sortiert.filter((k) => kundeTreffer(k, q)),
    `<button type="button" class="knopf primaer" data-extra="neu">+ Neuer Kunde</button>`
  );
  if (wahl === '__neu') {
    // Nach dem Anlegen zurück zum Entwurf und Kunde übernehmen
    sessionStorage.setItem('nachKunde', `#/entwurf/${entwurfId}?kunde={ID}`);
    location.hash = '#/kunde/neu';
    return null;
  }
  return kunden.find((k) => k.id === wahl) || null;
}

async function vorlageWaehlen(vorlagen) {
  const wahl = await auswahlSheet(
    'Vorlage wählen',
    (liste) =>
      liste
        .map((v) => `<li><button type="button" data-wahl="${v.id}"><strong>${esc(v.beschreibung)}</strong><span class="klein">${euro(v.preis)} / ${esc(v.einheit)}</span></button></li>`)
        .join(''),
    (q) => vorlagen.filter((v) => v.beschreibung.toLowerCase().includes(q.toLowerCase()))
  );
  return vorlagen.find((v) => v.id === wahl) || null;
}
