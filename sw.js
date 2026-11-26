// Service Worker: speichert die App-Dateien für schnellen Start und Offline-Nutzung.
// Daten (Dropbox) werden NICHT hier gecacht, sondern in IndexedDB (siehe js/store.js).
// Bei jeder Änderung an App-Dateien VERSION erhöhen.

const VERSION = 'v0.2.0';
const DATEIEN = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'lib/jspdf.umd.min.js',
  'lib/jszip.min.js',
  'js/app.js',
  'js/config.js',
  'js/util.js',
  'js/idb.js',
  'js/dropbox.js',
  'js/backend-demo.js',
  'js/store.js',
  'js/ops.js',
  'js/dienste.js',
  'js/ui.js',
  'js/pdf-rechnung.js',
  'js/pdf-euer.js',
  'js/euer-rechnen.js',
  'js/csv-import.js',
  'js/diagramm.js',
  'js/views/anmelden.js',
  'js/views/start.js',
  'js/views/rechnungen.js',
  'js/views/rechnung-bearbeiten.js',
  'js/views/kunden.js',
  'js/views/einstellungen.js',
  'js/views/euer.js',
  'js/views/buchung.js',
  'js/views/import.js',
  'js/views/auswertung.js',
  'js/views/anlagen.js',
  'js/views/jahresabschluss.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return; // Dropbox-API nie cachen
  // Netz zuerst (damit Updates sofort ankommen), Cache als Rückfall bei Offline
  ev.respondWith(
    fetch(ev.request)
      .then((res) => {
        if (res.ok && !url.search) {
          const kopie = res.clone();
          caches.open(VERSION).then((c) => c.put(ev.request, kopie));
        }
        return res;
      })
      .catch(() => caches.match(ev.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
