// Rechnungsliste und Rechnungsdetail (gestellte Rechnungen: nur ansehen, teilen, bezahlt, stornieren).

import * as store from '../store.js';
import * as d from '../dienste.js';
import { $, dialog, formWerte, mitSperre, meldung, statusBadge, auswahl, fehler } from '../ui.js';
import { esc, euro, datum, heute, zahl, positionBetrag, summePositionen, zeitstempelLesbar } from '../util.js';
import { ZAHLUNGSARTEN } from '../ops.js';
import { rechnungDateiname, faelligAm } from '../pdf-rechnung.js';
import { titel } from '../app.js';

let filter = 'alle';

const FILTER = [
  ['alle', 'Alle'],
  ['offen', 'Offen'],
  ['entwurf', 'Entwürfe'],
  ['bezahlt', 'Bezahlt'],
];

export async function rechnungenAnsicht(el) {
  titel('Rechnungen');
  const s = await store.lesen('stammdaten');
  await d.alleJahreLaden();
  const rechnungen = d.alleRechnungen();
  const entwuerfe = [...s.entwuerfe].sort((a, b) => (b.erstelltAm || '').localeCompare(a.erstelltAm || ''));

  const offen = rechnungen.filter((r) => r.status === 'gestellt');
  const offenSumme = offen.filter((r) => r.summe > 0).reduce((x, r) => x + r.summe, 0);
  const ueberfaellig = offen.filter(d.istUeberfaellig).length;

  let zeilen = [];
  if (filter === 'alle' || filter === 'entwurf') zeilen.push(...entwuerfe.map((e) => ({ ...e, status: 'entwurf' })));
  if (filter === 'alle') zeilen.push(...rechnungen);
  if (filter === 'offen') zeilen.push(...offen);
  if (filter === 'bezahlt') zeilen.push(...rechnungen.filter((r) => ['bezahlt', 'erstattet'].includes(r.status)));

  el.innerHTML = `
    <a class="knopf primaer gross breit" href="#/rechnung/neu">+ Neue Rechnung</a>
    ${offen.length ? `<p class="zusammenfassung">${offen.length} offen · ${euro(offenSumme)}${ueberfaellig ? ` · <span class="rot">${ueberfaellig} überfällig</span>` : ''}</p>` : ''}
    <div class="segment">${FILTER.map(([k, t]) => `<button data-filter="${k}" class="${filter === k ? 'aktiv' : ''}">${t}</button>`).join('')}</div>
    <ul class="liste">
      ${zeilen.length ? zeilen.map(zeile).join('') : '<li class="leer">Keine Rechnungen.</li>'}
    </ul>`;

  el.onclick = (ev) => {
    const f = ev.target.closest('[data-filter]');
    if (f) {
      filter = f.dataset.filter;
      rechnungenAnsicht(el);
    }
  };
}

function zeile(r) {
  const entwurf = r.status === 'entwurf';
  const href = entwurf ? `#/entwurf/${r.id}` : `#/rechnung/${r.id}`;
  const betrag = entwurf ? summePositionen(r.positionen) : r.summe;
  return `<li><a href="${href}">
    <div class="zeile-haupt">
      <strong>${esc(r.kunde?.name || '(ohne Kunde)')}</strong>
      <span class="klein">${entwurf ? 'Entwurf' : esc(r.nummer)} · ${datum(r.rechnungsdatum)}</span>
    </div>
    <div class="zeile-rechts"><strong>${euro(betrag)}</strong>${statusBadge(r, !entwurf && d.istUeberfaellig(r))}</div>
  </a></li>`;
}

export async function rechnungAnsicht(el, id) {
  await d.alleJahreLaden();
  const r = d.findeRechnung(id);
  if (!r) {
    el.innerHTML = '<p class="leer">Rechnung nicht gefunden.</p>';
    return;
  }
  const istStorno = !!r.stornoVon;
  titel(`${istStorno ? 'Storno' : 'Rechnung'} ${r.nummer}`, '#/rechnungen');
  const ueber = d.istUeberfaellig(r);
  const k = r.kunde || {};

  el.innerHTML = `
    <section class="karte">
      <div class="zeile-split">
        <div>
          <strong class="gross-text">${esc(k.name)}</strong>
          <div class="klein">${esc([k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '))}</div>
        </div>
        ${statusBadge(r, ueber)}
      </div>
      <div class="betrag-gross ${r.summe < 0 ? 'rot' : ''}">${euro(r.summe)}</div>
      <dl class="daten">
        <dt>Rechnungsdatum</dt><dd>${datum(r.rechnungsdatum)}</dd>
        <dt>${r.leistungBis && r.leistungBis !== r.leistungVon ? 'Leistungszeitraum' : 'Leistungsdatum'}</dt>
        <dd>${datum(r.leistungVon)}${r.leistungBis && r.leistungBis !== r.leistungVon ? ' – ' + datum(r.leistungBis) : ''}</dd>
        ${r.summe > 0 ? `<dt>Fällig am</dt><dd class="${ueber ? 'rot' : ''}">${datum(faelligAm(r))}</dd>` : ''}
        ${r.bezahltAm ? `<dt>${r.summe < 0 ? 'Erstattet am' : 'Bezahlt am'}</dt><dd>${datum(r.bezahltAm)} (${esc(ZAHLUNGSARTEN.find((z) => z.id === r.zahlungsart)?.name || '')})</dd>` : ''}
        ${istStorno ? `<dt>Storno zu</dt><dd><a href="#/rechnung/${r.stornoVon}">${esc(r.stornoVonNummer)}</a></dd>` : ''}
        ${r.stornoDurch ? `<dt>Storniert durch</dt><dd><a href="#/rechnung/${r.stornoDurch}">${esc(r.stornoNummer)}</a></dd>` : ''}
      </dl>
    </section>

    <div class="aktionen">
      <button class="knopf primaer gross" data-aktion="teilen">Teilen / Senden</button>
      <div class="knopf-reihe">
        <button class="knopf" data-aktion="ansehen">PDF ansehen</button>
        <button class="knopf" data-aktion="drucken">Drucken</button>
        <button class="knopf" data-aktion="laden">Herunterladen</button>
      </div>
      ${r.status === 'gestellt' ? `<button class="knopf erfolg gross" data-aktion="bezahlt">${r.summe < 0 ? 'Erstattung erfolgt' : 'Als bezahlt markieren'}</button>` : ''}
      <div class="knopf-reihe">
        ${!istStorno ? `<button class="knopf" data-aktion="duplizieren">Duplizieren</button>` : ''}
        ${!istStorno && ['gestellt', 'bezahlt'].includes(r.status) ? `<button class="knopf gefahr" data-aktion="storno">Stornieren</button>` : ''}
      </div>
    </div>

    <section class="karte">
      <h3>Positionen</h3>
      <ul class="positionen-liste">
        ${r.positionen
          .map(
            (p) => `<li><div>${esc(p.beschreibung)}<div class="klein">${zahl(p.menge)} ${esc(p.einheit)} × ${euro(p.preis)}</div></div><strong>${euro(positionBetrag(p))}</strong></li>`
          )
          .join('')}
      </ul>
    </section>
    <p class="klein mittig">
      Gestellt am ${zeitstempelLesbar(r.gestelltAm)} ·
      ${r.pdfPfad ? `PDF in Dropbox: ${esc(r.pdfPfad)}` : `<button class="link" data-aktion="ablegen">PDF in Dropbox ablegen</button>`}
    </p>`;

  const name = rechnungDateiname(r);
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-aktion]');
    if (!b) return;
    const a = b.dataset.aktion;
    try {
      if (a === 'teilen') await d.pdfTeilen(d.pdfErzeugen(r), name, `Rechnung ${r.nummer}`);
      else if (a === 'ansehen') d.pdfOeffnen(d.pdfErzeugen(r));
      else if (a === 'drucken') d.pdfDrucken(d.pdfErzeugen(r));
      else if (a === 'laden') d.pdfHerunterladen(d.pdfErzeugen(r), name);
      else if (a === 'duplizieren') {
        sessionStorage.setItem('duplikat', JSON.stringify(d.duplizieren(r)));
        location.hash = '#/rechnung/neu';
      } else if (a === 'ablegen') {
        mitSperre(b, async () => {
          await d.pdfAblegen(r);
          meldung('PDF abgelegt');
          rechnungAnsicht(el, id);
        });
      } else if (a === 'bezahlt') {
        const { wert, form } = await dialog(
          r.summe < 0 ? 'Erstattung erfasst' : 'Zahlung erfassen',
          `<label class="feld"><span>${r.summe < 0 ? 'Erstattet am' : 'Zahlungseingang am'}</span><input type="date" name="datum" value="${heute()}" max="${heute()}" required></label>
           ${auswahl('Zahlungsart', 'zahlungsart', ZAHLUNGSARTEN, 'ueberweisung')}
           <p class="klein">Wird automatisch als ${r.summe < 0 ? 'negative ' : ''}Einnahme in der EÜR gebucht (Zahlungsdatum zählt).</p>`,
          [{ text: 'Speichern', wert: true, klasse: 'erfolg' }]
        );
        if (!wert) return;
        const w = formWerte(form);
        mitSperre(b, async () => {
          await d.alsBezahltMarkieren(r, w.datum, w.zahlungsart);
          meldung(r.summe < 0 ? 'Erstattung gebucht' : 'Als bezahlt gebucht');
          rechnungAnsicht(el, id);
        });
      } else if (a === 'storno') {
        const { wert, form } = await dialog(
          'Rechnung stornieren',
          `<p>Es wird eine Stornorechnung mit neuer Nummer und negativem Betrag erstellt. Die Originalrechnung bleibt erhalten und wird als storniert markiert.</p>
           ${r.status === 'bezahlt' ? '<p class="hinweis warnung">Die Rechnung ist bereits bezahlt. Nach der Rückzahlung bitte bei der Stornorechnung „Erstattung erfolgt“ wählen.</p>' : ''}
           <label class="feld"><span>Grund (intern, optional)</span><input name="grund"></label>`,
          [{ text: 'Stornorechnung erstellen', wert: true, klasse: 'gefahr' }]
        );
        if (!wert) return;
        const w = formWerte(form);
        mitSperre(b, async () => {
          const st = await d.stornieren(r, w.grund);
          meldung(`Stornorechnung ${st.nummer} erstellt`);
          location.hash = '#/rechnung/' + st.id;
        });
      }
    } catch (e) {
      fehler(e);
    }
  };
}
