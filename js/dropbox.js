// Dropbox-Anbindung: OAuth 2 mit PKCE (ohne Client-Secret) + Datei-API.
// Die App läuft mit Berechtigung "App folder": Alle Pfade beziehen sich auf /Apps/<App-Name>/.
//
// Schnittstelle (identisch im Demo-Backend, siehe backend-demo.js):
//   download(pfad)          -> { blob, rev } | null (wenn Datei nicht existiert)
//   upload(pfad, blob, rev) -> { rev }   rev = Revision, die überschrieben werden darf
//                                         rev = null  -> nur anlegen, wenn Datei noch nicht existiert
//                                         rev = 'overwrite' -> immer überschreiben (nur Backups/PDFs)
//   Wirft KonfliktFehler, wenn sich die Datei inzwischen geändert hat.

import { DROPBOX_APP_KEY } from './config.js';
import { idb } from './idb.js';

export class KonfliktFehler extends Error {
  constructor(pfad) {
    super('Die Datei wurde zwischenzeitlich auf einem anderen Gerät geändert: ' + pfad);
    this.name = 'KonfliktFehler';
  }
}
export class OfflineFehler extends Error {
  constructor() {
    super('Keine Verbindung zu Dropbox.');
    this.name = 'OfflineFehler';
  }
}
export class AnmeldeFehler extends Error {
  constructor(msg) {
    super(msg || 'Bitte erneut bei Dropbox anmelden.');
    this.name = 'AnmeldeFehler';
  }
}

const AUTH_KEY = 'auth:dropbox';
const VERIFIER_KEY = 'dropbox_pkce_verifier';

function redirectUri() {
  return location.origin + location.pathname;
}

// ---------- PKCE ----------
function base64url(bytes) {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function zufallsVerifier() {
  const a = new Uint8Array(48);
  crypto.getRandomValues(a);
  return base64url(a);
}
async function challenge(verifier) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(hash));
}

export function appKeyGesetzt() {
  return !!DROPBOX_APP_KEY;
}

/**
 * Anmeldung starten.
 * mitRedirect = true: Weiterleitung zu Dropbox und zurück (Safari, PC).
 * mitRedirect = false: Dropbox zeigt einen Code an, den man in die App kopiert
 *                      (zuverlässig in der installierten iPhone-App).
 */
export async function anmeldungStarten(mitRedirect = true) {
  const verifier = zufallsVerifier();
  localStorage.setItem(VERIFIER_KEY, verifier);
  const params = new URLSearchParams({
    client_id: DROPBOX_APP_KEY,
    response_type: 'code',
    code_challenge: await challenge(verifier),
    code_challenge_method: 'S256',
    token_access_type: 'offline',
  });
  if (mitRedirect) params.set('redirect_uri', redirectUri());
  const url = 'https://www.dropbox.com/oauth2/authorize?' + params;
  if (mitRedirect) location.assign(url);
  else window.open(url, '_blank');
}

/** Code gegen Tokens tauschen. */
export async function codeEinloesen(code, mitRedirect = true) {
  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) throw new AnmeldeFehler('Anmeldung bitte neu starten.');
  const body = new URLSearchParams({
    code: code.trim(),
    grant_type: 'authorization_code',
    code_verifier: verifier,
    client_id: DROPBOX_APP_KEY,
  });
  if (mitRedirect) body.set('redirect_uri', redirectUri());
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body });
  if (!res.ok) throw new AnmeldeFehler('Anmeldung fehlgeschlagen (' + (await res.text()) + ')');
  const t = await res.json();
  localStorage.removeItem(VERIFIER_KEY);
  await idb.set(AUTH_KEY, {
    access: t.access_token,
    refresh: t.refresh_token,
    ablauf: Date.now() + (t.expires_in - 60) * 1000,
    accountId: t.account_id,
  });
}

/** Falls die Seite mit ?code=... von Dropbox zurückkommt: Code einlösen. */
export async function redirectVerarbeiten() {
  const p = new URLSearchParams(location.search);
  if (p.get('error')) {
    history.replaceState(null, '', location.pathname);
    throw new AnmeldeFehler('Anmeldung abgebrochen: ' + (p.get('error_description') || p.get('error')));
  }
  const code = p.get('code');
  if (!code) return false;
  history.replaceState(null, '', location.pathname);
  await codeEinloesen(code, true);
  return true;
}

export async function istAngemeldet() {
  return !!(await idb.get(AUTH_KEY))?.refresh;
}

export async function abmelden() {
  const auth = await idb.get(AUTH_KEY);
  if (auth?.access) {
    fetch('https://api.dropboxapi.com/2/auth/token/revoke', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + auth.access },
    }).catch(() => {});
  }
  await idb.del(AUTH_KEY);
}

async function token(erzwingen = false) {
  const auth = await idb.get(AUTH_KEY);
  if (!auth?.refresh) throw new AnmeldeFehler();
  if (!erzwingen && auth.access && Date.now() < auth.ablauf) return auth.access;
  let res;
  try {
    res = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: auth.refresh, client_id: DROPBOX_APP_KEY }),
    });
  } catch {
    throw new OfflineFehler();
  }
  if (res.status === 400 || res.status === 401) {
    await idb.del(AUTH_KEY);
    throw new AnmeldeFehler();
  }
  if (!res.ok) throw new Error('Token-Erneuerung fehlgeschlagen: ' + res.status);
  const t = await res.json();
  auth.access = t.access_token;
  auth.ablauf = Date.now() + (t.expires_in - 60) * 1000;
  await idb.set(AUTH_KEY, auth);
  return auth.access;
}

// Dropbox verlangt im Header "Dropbox-API-Arg" reines ASCII -> Umlaute escapen.
function apiArg(obj) {
  return JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

async function anfrage(url, optionen, versuch = 0) {
  const t = await token(versuch > 0 && optionen._401);
  let res;
  try {
    res = await fetch(url, { ...optionen, headers: { ...optionen.headers, Authorization: 'Bearer ' + t } });
  } catch {
    throw new OfflineFehler();
  }
  if (res.status === 401 && versuch === 0) return anfrage(url, { ...optionen, _401: true }, 1);
  if (res.status === 429 && versuch < 3) {
    const warte = Number(res.headers.get('Retry-After') || 2);
    await new Promise((r) => setTimeout(r, warte * 1000));
    return anfrage(url, optionen, versuch + 1);
  }
  return res;
}

export const dropboxBackend = {
  name: 'dropbox',

  async download(pfad) {
    const res = await anfrage('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': apiArg({ path: pfad }) },
    });
    if (res.status === 409) {
      const txt = await res.text();
      if (txt.includes('not_found')) return null;
      throw new Error('Dropbox-Fehler beim Laden: ' + txt);
    }
    if (!res.ok) throw new Error('Dropbox-Fehler beim Laden: ' + res.status);
    const meta = JSON.parse(res.headers.get('Dropbox-API-Result'));
    return { blob: await res.blob(), rev: meta.rev };
  },

  async upload(pfad, blob, rev) {
    let mode;
    if (rev === 'overwrite') mode = { '.tag': 'overwrite' };
    else if (rev) mode = { '.tag': 'update', update: rev };
    else mode = { '.tag': 'add' };
    const res = await anfrage('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': apiArg({ path: pfad, mode, autorename: false, mute: true, strict_conflict: true }),
      },
      body: blob,
    });
    if (res.status === 409) {
      const txt = await res.text();
      if (txt.includes('conflict')) throw new KonfliktFehler(pfad);
      throw new Error('Dropbox-Fehler beim Speichern: ' + txt);
    }
    if (!res.ok) throw new Error('Dropbox-Fehler beim Speichern: ' + res.status + ' ' + (await res.text()));
    const meta = await res.json();
    return { rev: meta.rev };
  },

  async kontoName() {
    const res = await anfrage('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST' });
    if (!res.ok) return '';
    const j = await res.json();
    return j.name?.display_name || j.email || '';
  },
};
