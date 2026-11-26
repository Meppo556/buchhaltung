// Anmeldeseite: Dropbox (mit Weiterleitung oder per Code) oder Demo-Modus.

import { anmeldungStarten, codeEinloesen, appKeyGesetzt } from '../dropbox.js';
import { $, mitSperre, meldung } from '../ui.js';
import { titel } from '../app.js';

const istStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export async function anmeldenAnsicht(el, { starten }) {
  titel('Buchhaltung');
  const keyFehlt = !appKeyGesetzt();
  el.innerHTML = `
    <section class="karte mittig">
      <div class="logo-gross">€</div>
      <h2>Willkommen</h2>
      <p>Deine Daten werden in deiner Dropbox gespeichert (eigener App-Ordner).</p>
      ${keyFehlt ? `<p class="hinweis warnung">Noch kein Dropbox-App-Key eingetragen (Datei <code>js/config.js</code>). Siehe README. Bis dahin kannst du den Demo-Modus nutzen.</p>` : ''}
      <button class="knopf primaer gross" id="login" ${keyFehlt ? 'disabled' : ''}>Mit Dropbox anmelden</button>
      <details class="code-login" ${istStandalone() ? 'open' : ''}>
        <summary>Anmeldung per Code (für die App auf dem Homescreen)</summary>
        <p class="klein">1. „Code anfordern“ tippen, bei Dropbox anmelden und „Zulassen“ wählen.<br>2. Den angezeigten Code kopieren, hierher zurückwechseln und einfügen.</p>
        <button class="knopf" id="code-holen" ${keyFehlt ? 'disabled' : ''}>Code anfordern</button>
        <label class="feld"><span>Code</span><input id="code" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <button class="knopf primaer" id="code-ok" ${keyFehlt ? 'disabled' : ''}>Anmelden</button>
      </details>
      <hr>
      <button class="knopf" id="demo">Ohne Dropbox ausprobieren (Demo)</button>
      <p class="klein">Im Demo-Modus bleiben die Daten nur auf diesem Gerät.</p>
    </section>`;

  $('#login', el).onclick = () => anmeldungStarten(true);
  $('#code-holen', el).onclick = () => anmeldungStarten(false);
  $('#code-ok', el).onclick = (ev) =>
    mitSperre(ev.currentTarget, async () => {
      const code = $('#code', el).value;
      if (!code.trim()) return meldung('Bitte Code einfügen.', 'fehler');
      await codeEinloesen(code, false);
      await starten('dropbox');
    });
  $('#demo', el).onclick = (ev) => mitSperre(ev.currentTarget, () => starten('demo'));
}
