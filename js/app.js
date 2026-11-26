// Einstieg: Anmeldung, Routing, Synchronisation beim Start und beim Zurückkehren in die App.

import * as store from './store.js';
import { dropboxBackend, redirectVerarbeiten, istAngemeldet } from './dropbox.js';
import { demoBackend } from './backend-demo.js';
import { persistenzAnfordern } from './idb.js';
import { $, $$, fehler } from './ui.js';
import { alleJahreLaden, belegeNachreichen } from './dienste.js';
import { STANDARD_KATEGORIEN } from './ops.js';

import { anmeldenAnsicht } from './views/anmelden.js';
import { startAnsicht } from './views/start.js';
import { rechnungenAnsicht, rechnungAnsicht } from './views/rechnungen.js';
import { rechnungBearbeitenAnsicht } from './views/rechnung-bearbeiten.js';
import { kundenAnsicht, kundeBearbeitenAnsicht } from './views/kunden.js';
import { einstellungenAnsicht, firmaAnsicht, rechnungsEinstellungenAnsicht, vorlagenAnsicht, kategorienAnsicht } from './views/einstellungen.js';
import { euerAnsicht } from './views/euer.js';
import { buchungAnsicht } from './views/buchung.js';
import { importAnsicht } from './views/import.js';
import { auswertungAnsicht } from './views/auswertung.js';
import { anlagenAnsicht, anlageAnsicht } from './views/anlagen.js';
import { jahresabschlussAnsicht } from './views/jahresabschluss.js';

const ROUTEN = [
  [/^\/buchung\/(neu)$/, buchungAnsicht, 'euer'],
  [/^\/buchung\/(\d{4})\/([\w-]+)$/, buchungAnsicht, 'euer'],
  [/^\/auswertung$/, auswertungAnsicht, 'euer', true],
  [/^\/anlagen$/, anlagenAnsicht, 'euer', true],
  [/^\/anlage\/(neu)$/, anlageAnsicht, 'euer'],
  [/^\/anlage\/(\d{4})\/([\w-]+)$/, anlageAnsicht, 'euer'],
  [/^\/jahresabschluss$/, jahresabschlussAnsicht, 'euer'],
  [/^\/import$/, importAnsicht, 'einstellungen'],
  [/^\/einstellungen\/kategorien$/, kategorienAnsicht, 'einstellungen', true],
  [/^\/$/, startAnsicht, 'start', true],
  [/^\/rechnungen$/, rechnungenAnsicht, 'rechnungen', true],
  [/^\/rechnung\/neu$/, rechnungBearbeitenAnsicht, 'rechnungen'],
  [/^\/entwurf\/([\w-]+)$/, rechnungBearbeitenAnsicht, 'rechnungen'],
  [/^\/rechnung\/([\w-]+)$/, rechnungAnsicht, 'rechnungen', true],
  [/^\/kunden$/, kundenAnsicht, 'kunden', true],
  [/^\/kunde\/([\w-]+)$/, kundeBearbeitenAnsicht, 'kunden'],
  [/^\/euer$/, euerAnsicht, 'euer', true],
  [/^\/einstellungen$/, einstellungenAnsicht, 'einstellungen', true],
  [/^\/einstellungen\/firma$/, firmaAnsicht, 'einstellungen'],
  [/^\/einstellungen\/rechnung$/, rechnungsEinstellungenAnsicht, 'einstellungen'],
  [/^\/einstellungen\/vorlagen$/, vorlagenAnsicht, 'einstellungen', true],
];

let aktuelleRoute = null;

/** Query-Parameter aus dem Hash, z. B. #/rechnung/neu?kunde=123 */
export function abfrage() {
  return new URLSearchParams(location.hash.split('?')[1] || '');
}
let bereit = false;

export function titel(text, zurueck = null) {
  $('#titel').textContent = text;
  const z = $('#zurueck');
  z.hidden = !zurueck;
  z.onclick = () => (history.length > 1 && zurueck === 'zurueck' ? history.back() : (location.hash = zurueck));
}

async function zeigen() {
  const pfad = location.hash.replace(/^#/, '').split('?')[0] || '/';
  if (pfad === '/anmelden' || !bereit) {
    $('#tabs').hidden = true;
    aktuelleRoute = null;
    return anmeldenAnsicht($('#inhalt'), { starten });
  }
  for (const [re, ansicht, tab, live] of ROUTEN) {
    const m = re.exec(pfad);
    if (!m) continue;
    aktuelleRoute = { ansicht, params: m.slice(1), live, pfad };
    $('#tabs').hidden = false;
    $$('#tabs a').forEach((a) => a.classList.toggle('aktiv', a.dataset.tab === tab));
    const el = $('#inhalt');
    try {
      await ansicht(el, ...m.slice(1));
    } catch (e) {
      fehler(e);
    }
    window.scrollTo(0, 0);
    return;
  }
  location.hash = '#/';
}

/** Ansicht neu zeichnen, wenn neue Daten da sind – aber nicht mitten in einem Formular. */
function neuZeichnen() {
  syncAnzeige();
  if (aktuelleRoute?.live && !document.querySelector('.dialog-hinter')) {
    const y = window.scrollY;
    aktuelleRoute.ansicht($('#inhalt'), ...aktuelleRoute.params).then(() => window.scrollTo(0, y)).catch(() => {});
  }
}

function syncAnzeige() {
  const s = store.status();
  const b = $('#sync');
  b.dataset.status = s.status;
  const texte = { sync: 'Sync …', offline: 'Offline', fehler: 'Fehler', bereit: s.backend === 'demo' ? 'Demo' : '' };
  $('#sync-text').textContent = texte[s.status] + (s.wartend ? ` (${s.wartend})` : '');
  b.title = s.meldung || 'Mit Dropbox synchronisieren';
}

let syncLaeuft = false;
async function sync(zeigeFehler = false) {
  if (!bereit || syncLaeuft) return;
  syncLaeuft = true;
  try {
    await store.allesSynchronisieren();
    await belegeNachreichen();
  } catch (e) {
    if (zeigeFehler) fehler(e);
  } finally {
    syncLaeuft = false;
  }
}

/** Nach erfolgreicher Anmeldung bzw. Demo-Start */
async function starten(beName) {
  localStorage.setItem('backend', beName);
  await store.initialisieren(beName === 'demo' ? demoBackend : dropboxBackend);
  const s = await store.lesen('stammdaten');
  // Nach App-Updates: neue Standardkategorien ergänzen
  if (STANDARD_KATEGORIEN.some((k) => !s.kategorien.some((x) => x.id === k.id && (!k.umsatz || x.umsatz)))) {
    await store.aendern('stammdaten', 'kategorienErgaenzen', {}).catch((e) => console.warn(e));
  }
  bereit = true;
  store.abonnieren(neuZeichnen);
  if (location.hash === '#/anmelden' || !location.hash) location.hash = '#/';
  await zeigen();
  // Im Hintergrund alles aktualisieren
  alleJahreLaden().catch(() => {});
  sync();
}

export async function abgemeldet() {
  bereit = false;
  localStorage.removeItem('backend');
  location.hash = '#/anmelden';
  location.reload();
}

async function boot() {
  persistenzAnfordern();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
  $('#sync').addEventListener('click', () => sync(true));
  window.addEventListener('hashchange', zeigen);
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync();
  });

  try {
    if (await redirectVerarbeiten()) localStorage.setItem('backend', 'dropbox');
  } catch (e) {
    fehler(e);
  }
  const be = localStorage.getItem('backend');
  if (be === 'demo' || (be === 'dropbox' && (await istAngemeldet()))) {
    try {
      await starten(be);
      return;
    } catch (e) {
      fehler(e);
    }
  }
  location.hash = '#/anmelden';
  zeigen();
}

boot();
