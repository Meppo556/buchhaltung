// Einzige Stelle, die du anpassen musst:
// Den "App key" deiner Dropbox-App eintragen (siehe README, Abschnitt "Dropbox-App anlegen").
// Der App key ist nicht geheim – bei OAuth mit PKCE gibt es kein Client-Secret im Code.
export const DROPBOX_APP_KEY = '4elurvlqzf1stl3';

// Version der App-Dateien (bei jeder Änderung erhöhen, damit der Service Worker neu lädt)
export const APP_VERSION = '0.2.0';
