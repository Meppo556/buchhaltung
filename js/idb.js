// Minimaler IndexedDB-Schlüssel/Wert-Speicher.
// Ein einziger Object Store "kv"; Schlüssel werden mit Präfixen getrennt
// (z. B. "doc:stammdaten", "queue", "auth", "demo:/daten/2026.json").

const DB_NAME = 'buchhaltung';
const STORE = 'kv';
let dbPromise = null;

function oeffnen() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        const db = req.result;
        // Andere Tabs/Updates nicht blockieren: Verbindung freigeben, beim nächsten Zugriff neu öffnen
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => console.warn('IndexedDB: Öffnen wartet auf einen anderen Tab dieser App.');
    });
  }
  return dbPromise;
}

async function tx(modus, fn) {
  const db = await oeffnen();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, modus);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const idb = {
  get: (key) => tx('readonly', (s) => s.get(key)),
  set: (key, value) => tx('readwrite', (s) => s.put(value, key)),
  del: (key) => tx('readwrite', (s) => s.delete(key)),
  keys: () => tx('readonly', (s) => s.getAllKeys()),
};

// Persistenten Speicher anfordern (verhindert, dass der Browser den Cache räumt)
export async function persistenzAnfordern() {
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch { /* egal */ }
}
