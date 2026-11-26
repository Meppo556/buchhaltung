// Demo-Backend: simuliert Dropbox lokal im Browser (IndexedDB), inkl. Revisionsprüfung.
// Zum Ausprobieren ohne Dropbox-Konto. Daten bleiben nur auf diesem Gerät!

import { KonfliktFehler } from './dropbox.js';
import { idb } from './idb.js';

const P = 'demo:';

export const demoBackend = {
  name: 'demo',

  async download(pfad) {
    const e = await idb.get(P + pfad.toLowerCase());
    if (!e) return null;
    return { blob: e.blob, rev: e.rev };
  },

  async upload(pfad, blob, rev) {
    const key = P + pfad.toLowerCase();
    const e = await idb.get(key);
    if (rev !== 'overwrite') {
      if (rev === null && e) throw new KonfliktFehler(pfad);
      if (rev && (!e || e.rev !== rev)) throw new KonfliktFehler(pfad);
    }
    const neu = { blob, rev: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), pfad };
    await idb.set(key, neu);
    return { rev: neu.rev };
  },

  async kontoName() {
    return 'Demo-Modus (nur dieses Gerät)';
  },

  /** Nur für Demo: Dateien auflisten (zum Ansehen der "Dropbox"-Ablage) */
  async liste() {
    const keys = await idb.keys();
    return keys.filter((k) => String(k).startsWith(P)).map((k) => k.slice(P.length));
  },
};
