// UI-Hilfen: Meldungen, Dialoge, Formular-Auslesen.

import { esc } from './util.js';
import { ValidierungsFehler } from './ops.js';
import { OfflineFehler, AnmeldeFehler } from './dropbox.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function meldung(text, typ = 'ok') {
  const el = $('#toast');
  el.textContent = text;
  el.className = 'toast sichtbar ' + typ;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), typ === 'fehler' ? 6000 : 2800);
}

export function fehler(e) {
  console.error(e);
  if (e instanceof ValidierungsFehler) return meldung(e.message, 'fehler');
  if (e instanceof OfflineFehler) return meldung('Keine Verbindung. Diese Aktion geht nur online.', 'fehler');
  if (e instanceof AnmeldeFehler) {
    meldung(e.message, 'fehler');
    location.hash = '#/anmelden';
    return;
  }
  meldung('Fehler: ' + (e.message || e), 'fehler');
}

/** Button während einer asynchronen Aktion sperren und Fehler anzeigen. */
export async function mitSperre(button, fn) {
  if (button?.disabled) return;
  const text = button?.innerHTML;
  if (button) {
    button.disabled = true;
    button.classList.add('laedt');
  }
  try {
    return await fn();
  } catch (e) {
    fehler(e);
  } finally {
    if (button && button.isConnected) {
      button.disabled = false;
      button.classList.remove('laedt');
      button.innerHTML = text;
    }
  }
}

/**
 * Dialog als Bottom-Sheet.
 * @param inhaltHtml  Formular-HTML
 * @param knoepfe     [{ text, wert, klasse }]
 * @returns Promise<{ wert, form }> – wert = null bei Abbruch
 */
export function dialog(titel, inhaltHtml, knoepfe = [{ text: 'OK', wert: true, klasse: 'primaer' }]) {
  return new Promise((resolve) => {
    const hinter = document.createElement('div');
    hinter.className = 'dialog-hinter';
    hinter.innerHTML = `
      <form class="dialog" method="dialog" novalidate>
        <h2>${esc(titel)}</h2>
        <div class="dialog-inhalt">${inhaltHtml}</div>
        <div class="dialog-knoepfe">
          <button type="button" class="knopf" data-wert="">Abbrechen</button>
          ${knoepfe.map((k, i) => `<button type="submit" class="knopf ${k.klasse || ''}" data-i="${i}">${esc(k.text)}</button>`).join('')}
        </div>
      </form>`;
    document.body.appendChild(hinter);
    const form = $('form', hinter);
    let gewaehlt = null;
    const schliessen = (wert) => {
      hinter.classList.add('weg');
      setTimeout(() => hinter.remove(), 180);
      resolve({ wert, form });
    };
    form.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.wert === '') return schliessen(null);
      gewaehlt = knoepfe[Number(b.dataset.i)].wert;
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!form.reportValidity()) return;
      schliessen(gewaehlt ?? knoepfe[knoepfe.length - 1].wert); // Enter = letzter (Haupt-)Knopf
    });
    hinter.addEventListener('click', (ev) => {
      if (ev.target === hinter) schliessen(null);
    });
    requestAnimationFrame(() => {
      hinter.classList.add('offen');
      const erstes = $('input:not([type=hidden]),select,textarea', form);
      if (erstes && !matchMedia('(pointer: coarse)').matches) erstes.focus();
    });
  });
}

export async function bestaetigen(titel, text, jaText = 'Ja', klasse = 'primaer') {
  const { wert } = await dialog(titel, `<p>${esc(text)}</p>`, [{ text: jaText, wert: true, klasse }]);
  return !!wert;
}

/** Formularwerte als Objekt (name -> value) */
export function formWerte(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return o;
}

export function feld(label, name, wert = '', attrs = '') {
  return `<label class="feld"><span>${esc(label)}</span><input name="${name}" value="${esc(wert)}" ${attrs}></label>`;
}

export function auswahl(label, name, optionen, wert) {
  return `<label class="feld"><span>${esc(label)}</span><select name="${name}">${optionen
    .map((o) => `<option value="${esc(o.id)}" ${o.id === wert ? 'selected' : ''}>${esc(o.name)}</option>`)
    .join('')}</select></label>`;
}

export function statusBadge(r, ueberfaellig) {
  const texte = {
    entwurf: 'Entwurf',
    gestellt: r.summe < 0 ? 'Erstattung offen' : 'Offen',
    bezahlt: 'Bezahlt',
    erstattet: 'Erstattet',
    storniert: 'Storniert',
    erledigt: 'Storno',
  };
  const klasse = ueberfaellig ? 'ueberfaellig' : r.status;
  return `<span class="badge ${klasse}">${ueberfaellig ? 'Überfällig' : texte[r.status] || r.status}</span>`;
}

/** Bild verkleinern (für Logo), liefert { daten, b, h } */
export function bildVerkleinern(datei, maxPx = 600, qualitaet = 0.9) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const f = Math.min(1, maxPx / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * f);
      c.height = Math.round(img.height * f);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve({ daten: c.toDataURL('image/jpeg', qualitaet), b: c.width, h: c.height });
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(datei);
  });
}
