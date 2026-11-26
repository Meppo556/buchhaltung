// Einstellungen: Firmendaten, Rechnungseinstellungen, Vorlagen, Konto.

import * as store from '../store.js';
import { abmelden } from '../dropbox.js';
import { $, feld, formWerte, mitSperre, meldung, bestaetigen, dialog, bildVerkleinern } from '../ui.js';
import { esc, euro, centZuText, textZuCent, neueId, formatNummer, jahrVon, heute } from '../util.js';
import { titel, abgemeldet } from '../app.js';
import { APP_VERSION } from '../config.js';

export async function einstellungenAnsicht(el) {
  titel('Mehr');
  const s = await store.lesen('stammdaten');
  const st = store.status();
  const f = s.firma;
  const fehlt = !f.name || !f.strasse || !f.ort || !f.steuernummer;
  el.innerHTML = `
    <ul class="liste menue">
      <li><a href="#/einstellungen/firma"><div class="zeile-haupt"><strong>Meine Firmendaten</strong>
        <span class="klein">${fehlt ? '<span class="rot">Bitte ausfüllen (Pflichtangaben)</span>' : esc(f.name)}</span></div><span class="pfeil">›</span></a></li>
      <li><a href="#/einstellungen/rechnung"><div class="zeile-haupt"><strong>Rechnungen & Grenzen</strong>
        <span class="klein">Nummernformat, Zahlungsziel, Texte, Umsatzgrenzen</span></div><span class="pfeil">›</span></a></li>
      <li><a href="#/einstellungen/vorlagen"><div class="zeile-haupt"><strong>Leistungsvorlagen</strong>
        <span class="klein">${s.vorlagen.length} Vorlage(n)</span></div><span class="pfeil">›</span></a></li>
      <li><a href="#/einstellungen/kategorien"><div class="zeile-haupt"><strong>EÜR-Kategorien</strong>
        <span class="klein">Umbenennen, eigene anlegen, ausblenden</span></div><span class="pfeil">›</span></a></li>
    </ul>
    <ul class="liste menue">
      <li><a href="#/import"><div class="zeile-haupt"><strong>CSV importieren</strong>
        <span class="klein">Bisherige EÜR-Listen (Excel) übernehmen</span></div><span class="pfeil">›</span></a></li>
      <li><a href="#/jahresabschluss"><div class="zeile-haupt"><strong>Jahresabschluss & Export</strong>
        <span class="klein">EÜR-PDF, CSV, ZIP mit Belegen, Jahr abschließen</span></div><span class="pfeil">›</span></a></li>
      <li><a href="#/anlagen"><div class="zeile-haupt"><strong>Anlagegüter / AfA</strong>
        <span class="klein">Abschreibungen verwalten</span></div><span class="pfeil">›</span></a></li>
    </ul>
    <section class="karte">
      <h3>Speicherort</h3>
      <p>${st.backend === 'demo' ? 'Demo-Modus – Daten nur auf diesem Gerät.' : 'Dropbox: <span id="konto">…</span>'}</p>
      <p class="klein">Sicherungskopien werden täglich und vor jeder Rechnung/Stornierung im Ordner /Backups abgelegt.</p>
      <button class="knopf" id="abmelden">${st.backend === 'demo' ? 'Demo beenden' : 'Von Dropbox abmelden'}</button>
    </section>
    <p class="klein mittig">Version ${APP_VERSION}</p>`;

  if (st.backend !== 'demo') {
    store.backend().kontoName().then((n) => ($('#konto', el) && ($('#konto', el).textContent = n))).catch(() => {});
  }
  $('#abmelden', el).onclick = async () => {
    const demo = st.backend === 'demo';
    if (!(await bestaetigen('Abmelden', demo ? 'Demo beenden? Die Demo-Daten bleiben auf diesem Gerät erhalten.' : 'Von Dropbox abmelden? Deine Daten bleiben in der Dropbox; der lokale Zwischenspeicher wird gelöscht.', 'Abmelden'))) return;
    if (!demo) {
      await abmelden();
      await store.cacheLeeren('dropbox');
    }
    abgemeldet();
  };
}

export async function firmaAnsicht(el) {
  titel('Firmendaten', '#/einstellungen');
  const s = await store.lesen('stammdaten');
  const f = { ...s.firma };
  el.innerHTML = `
    <form class="karte" id="fform" novalidate>
      ${feld('Firmenname *', 'name', f.name, 'required')}
      ${feld('Inhaber/in (vollständiger Name)', 'inhaber', f.inhaber)}
      ${feld('Straße und Hausnr. *', 'strasse', f.strasse, 'required')}
      <div class="reihe">${feld('PLZ *', 'plz', f.plz, 'required inputmode="numeric" class="kurz"')}${feld('Ort *', 'ort', f.ort, 'required')}</div>
      ${feld('Steuernummer *', 'steuernummer', f.steuernummer, 'required')}
      ${feld('Telefon', 'telefon', f.telefon, 'type="tel"')}
      ${feld('E-Mail', 'email', f.email, 'type="email" autocapitalize="off"')}
      ${feld('Webseite', 'web', f.web, 'autocapitalize="off"')}
      <h3>Bankverbindung</h3>
      ${feld('Bank', 'bank', f.bank)}
      ${feld('IBAN', 'iban', f.iban, 'autocapitalize="characters" spellcheck="false"')}
      ${feld('BIC', 'bic', f.bic, 'autocapitalize="characters" spellcheck="false"')}
      <h3>Logo (optional)</h3>
      <div class="logo-vorschau">${f.logo ? `<img src="${f.logo}" alt="Logo">` : '<span class="klein">Kein Logo</span>'}</div>
      <div class="knopf-reihe">
        <label class="knopf">Logo wählen<input type="file" accept="image/*" id="logo" hidden></label>
        ${f.logo ? '<button type="button" class="knopf gefahr" id="logo-weg">Logo entfernen</button>' : ''}
      </div>
      <button class="knopf primaer gross" type="submit">Speichern</button>
    </form>`;

  $('#logo', el).onchange = async (ev) => {
    const datei = ev.target.files[0];
    if (!datei) return;
    const bild = await bildVerkleinern(datei, 600);
    f.logo = bild.daten;
    f.logoB = bild.b;
    f.logoH = bild.h;
    $('.logo-vorschau', el).innerHTML = `<img src="${f.logo}" alt="Logo">`;
  };
  $('#logo-weg', el)?.addEventListener('click', () => {
    f.logo = '';
    $('.logo-vorschau', el).innerHTML = '<span class="klein">Kein Logo (nach Speichern)</span>';
  });
  $('#fform', el).onsubmit = (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    if (!form.reportValidity()) return;
    mitSperre($('button[type=submit]', form), async () => {
      const w = formWerte(form);
      w.iban = (w.iban || '').replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim().toUpperCase();
      await store.aendern('stammdaten', 'firmaSpeichern', { firma: { ...w, logo: f.logo, logoB: f.logoB, logoH: f.logoH } });
      meldung('Firmendaten gespeichert');
      location.hash = '#/einstellungen';
    });
  };
}

export async function rechnungsEinstellungenAnsicht(el) {
  titel('Rechnungen & Grenzen', '#/einstellungen');
  const s = await store.lesen('stammdaten');
  const e = s.einstellungen;
  el.innerHTML = `
    <form class="karte" id="eform" novalidate>
      <h3>Rechnungsnummer</h3>
      ${feld('Format', 'nummernFormat', e.nummernFormat, 'required autocapitalize="off" spellcheck="false"')}
      <p class="klein">Platzhalter: {JJJJ} = Jahr, {JJ} = Jahr zweistellig, {NNN} = laufende Nummer (Anzahl N = Stellen). Beispiel: <strong id="nr-bsp"></strong>. Die Nummer beginnt jedes Jahr bei 1.</p>
      ${feld('Zahlungsziel (Tage)', 'zahlungszielTage', e.zahlungszielTage, 'inputmode="numeric"')}
      ${feld('Einheiten (mit Komma getrennt)', 'einheiten', (e.einheiten || []).join(', '))}
      <h3>Standardtexte</h3>
      <label class="feld"><span>Einleitung</span><textarea name="einleitung" rows="4">${esc(e.einleitung)}</textarea></label>
      <label class="feld"><span>Schlusstext ({FAELLIG} = Fälligkeitsdatum)</span><textarea name="schluss" rows="3">${esc(e.schluss)}</textarea></label>
      ${feld('Hinweis Kleinunternehmer', 'hinweis19', e.hinweis19)}
      <h3>Umsatzgrenzen Kleinunternehmer</h3>
      ${feld('Grenze Vorjahr (€)', 'grenzeVorjahr', centZuText(e.grenzeVorjahr), 'inputmode="decimal"')}
      ${feld('Grenze laufendes Jahr (€)', 'grenzeLaufend', centZuText(e.grenzeLaufend), 'inputmode="decimal"')}
      ${feld('Warnung ab (% der Grenze)', 'warnProzent', e.warnProzent, 'inputmode="numeric"')}
      <p class="klein">Stand 2025: 25.000 € im Vorjahr und 100.000 € im laufenden Jahr. Wird die Grenze für das laufende Jahr überschritten, entfällt die Kleinunternehmerregelung ab diesem Umsatz.</p>
      <button class="knopf primaer gross" type="submit">Speichern</button>
    </form>`;
  const bsp = () => ($('#nr-bsp', el).textContent = formatNummer($('[name=nummernFormat]', el).value, jahrVon(heute()), 1));
  bsp();
  $('[name=nummernFormat]', el).oninput = bsp;
  $('#eform', el).onsubmit = (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    if (!form.reportValidity()) return;
    mitSperre($('button[type=submit]', form), async () => {
      const w = formWerte(form);
      if (!/\{N+\}/.test(w.nummernFormat)) throw new Error('Das Nummernformat braucht den Platzhalter {NNN}.');
      await store.aendern('stammdaten', 'einstellungenSpeichern', {
        einstellungen: {
          nummernFormat: w.nummernFormat.trim(),
          zahlungszielTage: Number(w.zahlungszielTage) || 0,
          einheiten: w.einheiten.split(',').map((x) => x.trim()).filter(Boolean),
          einleitung: w.einleitung,
          schluss: w.schluss,
          hinweis19: w.hinweis19,
          grenzeVorjahr: textZuCent(w.grenzeVorjahr) ?? e.grenzeVorjahr,
          grenzeLaufend: textZuCent(w.grenzeLaufend) ?? e.grenzeLaufend,
          warnProzent: Number(w.warnProzent) || 80,
        },
      });
      meldung('Einstellungen gespeichert');
      location.hash = '#/einstellungen';
    });
  };
}

export async function kategorienAnsicht(el) {
  titel('EÜR-Kategorien', '#/einstellungen');
  const s = await store.lesen('stammdaten');
  const gruppe = (typ, ueber) => `
    <h3 class="gruppe"><span>${ueber}</span></h3>
    <ul class="liste">${s.kategorien
      .filter((k) => k.typ === typ)
      .map((k) => `<li><button data-id="${k.id}" ${k.system ? 'disabled' : ''}><div class="zeile-haupt"><strong class="${k.aktiv === false ? 'durch' : ''}">${esc(k.name)}</strong>
        <span class="klein">${k.system ? 'automatisch (aus Anlagegütern)' : k.aktiv === false ? 'ausgeblendet' : k.eigene ? 'eigene Kategorie' : ''}${k.umsatz ? ' · zählt zum Umsatz (§ 19)' : ''}</span></div>${k.system ? '' : '<span class="pfeil">›</span>'}</button></li>`)
      .join('')}</ul>
    <button class="knopf breit" data-neu="${typ}">+ Eigene ${typ === 'einnahme' ? 'Einnahme' : 'Ausgaben'}-Kategorie</button>`;
  el.innerHTML = `
    <p class="klein">Reihenfolge und Bezeichnungen orientieren sich an der Anlage EÜR. Eigene Kategorien erscheinen vor „Sonstige/Übrige“.</p>
    ${gruppe('einnahme', 'Einnahmen')}
    ${gruppe('ausgabe', 'Ausgaben')}`;
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-id],[data-neu]');
    if (!b) return;
    const k = b.dataset.id ? s.kategorien.find((x) => x.id === b.dataset.id) : { id: 'eig_' + neueId(), typ: b.dataset.neu, name: '' };
    const { wert, form } = await dialog(
      b.dataset.id ? 'Kategorie bearbeiten' : 'Neue Kategorie',
      `${feld('Bezeichnung', 'name', k.name, 'required')}
       ${b.dataset.id ? `<label class="schalter"><input type="checkbox" name="aktiv" ${k.aktiv === false ? '' : 'checked'}> Bei neuen Buchungen anbieten</label>` : ''}`,
      [{ text: 'Speichern', wert: true, klasse: 'primaer' }]
    );
    if (!wert) return;
    const w = formWerte(form);
    await mitSperre(null, async () => {
      await store.aendern('stammdaten', 'kategorieSpeichern', { kategorie: { ...k, name: w.name, aktiv: b.dataset.id ? w.aktiv : true } });
      kategorienAnsicht(el);
    });
  };
}

export async function vorlagenAnsicht(el) {
  titel('Leistungsvorlagen', '#/einstellungen');
  const s = await store.lesen('stammdaten');
  el.innerHTML = `
    <button class="knopf primaer gross breit" data-neu>+ Neue Vorlage</button>
    <ul class="liste">
      ${s.vorlagen.length
        ? s.vorlagen
            .map((v) => `<li><button data-id="${v.id}"><div class="zeile-haupt"><strong>${esc(v.beschreibung)}</strong><span class="klein">${euro(v.preis)} / ${esc(v.einheit)}</span></div><span class="pfeil">›</span></button></li>`)
            .join('')
        : '<li class="leer">Noch keine Vorlagen. Vorlagen sparen Tipparbeit bei wiederkehrenden Leistungen.</li>'}
    </ul>`;
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-id],[data-neu]');
    if (!b) return;
    const v = b.dataset.id ? s.vorlagen.find((x) => x.id === b.dataset.id) : { id: neueId(), beschreibung: '', einheit: s.einstellungen.einheiten?.[0] || '', preis: 0 };
    const { wert, form } = await dialog(
      b.dataset.id ? 'Vorlage bearbeiten' : 'Neue Vorlage',
      `<label class="feld"><span>Beschreibung</span><textarea name="beschreibung" rows="2" required>${esc(v.beschreibung)}</textarea></label>
       <div class="reihe">${feld('Einheit', 'einheit', v.einheit)}${feld('Preis €', 'preis', centZuText(v.preis), 'inputmode="decimal"')}</div>`,
      [
        ...(b.dataset.id ? [{ text: 'Löschen', wert: 'loeschen', klasse: 'gefahr' }] : []),
        { text: 'Speichern', wert: 'speichern', klasse: 'primaer' },
      ]
    );
    if (!wert) return;
    const w = formWerte(form);
    await mitSperre(null, async () => {
      if (wert === 'loeschen') await store.aendern('stammdaten', 'vorlageLoeschen', { id: v.id });
      else await store.aendern('stammdaten', 'vorlageSpeichern', { vorlage: { ...v, beschreibung: w.beschreibung, einheit: w.einheit, preis: textZuCent(w.preis) ?? 0 } });
      vorlagenAnsicht(el);
    });
  };
}
