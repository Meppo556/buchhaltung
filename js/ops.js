// Datenmodell und alle Änderungs-Operationen.
// Jede Operation ist eine reine Funktion fn(dokument, args, ctx), die das Dokument verändert.
// Sie kann bei einem Konflikt mehrfach auf neueren Daten ausgeführt werden – deshalb darf sie
// nur aus dokument + args rechnen (z. B. Rechnungsnummer immer aus dem aktuellen Zähler).

import { formatNummer, jahrVon, summePositionen } from './util.js';

export class ValidierungsFehler extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'ValidierungsFehler';
  }
}
const pruefe = (bed, msg) => {
  if (!bed) throw new ValidierungsFehler(msg);
};

export const SCHEMA = 1;

// Kategorien orientiert an der Anlage EÜR (Reihenfolge = Reihenfolge im Formular).
// "system" = wird automatisch befüllt (AfA) und kann nicht manuell gebucht werden.
export const STANDARD_KATEGORIEN = [
  { id: 'ein_betrieb', typ: 'einnahme', name: 'Betriebseinnahmen als Kleinunternehmer (§ 19 UStG)' },
  { id: 'ein_anlage', typ: 'einnahme', name: 'Veräußerung oder Entnahme von Anlagevermögen' },
  { id: 'ein_sonst', typ: 'einnahme', name: 'Sonstige Betriebseinnahmen' },
  { id: 'aus_waren', typ: 'ausgabe', name: 'Waren, Rohstoffe und Hilfsstoffe (Wareneinkauf)' },
  { id: 'aus_fremd', typ: 'ausgabe', name: 'Bezogene Fremdleistungen' },
  { id: 'aus_personal', typ: 'ausgabe', name: 'Ausgaben für eigenes Personal' },
  { id: 'aus_afa', typ: 'ausgabe', name: 'Absetzung für Abnutzung (AfA)', system: true },
  { id: 'aus_gwg', typ: 'ausgabe', name: 'Geringwertige Wirtschaftsgüter (GWG)', system: true },
  { id: 'aus_raum', typ: 'ausgabe', name: 'Miete / Raumkosten' },
  { id: 'aus_telefon', typ: 'ausgabe', name: 'Telekommunikation (Telefon, Internet)' },
  { id: 'aus_reise', typ: 'ausgabe', name: 'Fahrt- und Reisekosten' },
  { id: 'aus_fortbildung', typ: 'ausgabe', name: 'Fortbildungskosten' },
  { id: 'aus_beratung', typ: 'ausgabe', name: 'Rechts- und Steuerberatung, Buchführung' },
  { id: 'aus_versicherung', typ: 'ausgabe', name: 'Beiträge, Gebühren, Abgaben und Versicherungen' },
  { id: 'aus_edv', typ: 'ausgabe', name: 'Laufende EDV-Kosten (Software, Abos)' },
  { id: 'aus_buero', typ: 'ausgabe', name: 'Arbeitsmittel (Büromaterial, Porto)' },
  { id: 'aus_werbung', typ: 'ausgabe', name: 'Werbekosten' },
  { id: 'aus_sonst', typ: 'ausgabe', name: 'Übrige Betriebsausgaben' },
];

export const ZAHLUNGSARTEN = [
  { id: 'ueberweisung', name: 'Überweisung' },
  { id: 'bar', name: 'Bar' },
  { id: 'paypal', name: 'PayPal' },
  { id: 'karte', name: 'Karte' },
];

export const STANDARD_EINSTELLUNGEN = {
  nummernFormat: '{JJJJ}-{NNN}',
  zahlungszielTage: 14,
  hinweis19: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
  einleitung: 'Sehr geehrte Damen und Herren,\n\nvielen Dank für Ihren Auftrag. Ich berechne Ihnen folgende Leistungen:',
  schluss: 'Bitte überweisen Sie den Rechnungsbetrag bis zum {FAELLIG} unter Angabe der Rechnungsnummer auf das unten genannte Konto.',
  grenzeVorjahr: 2500000, // 25.000,00 €
  grenzeLaufend: 10000000, // 100.000,00 €
  warnProzent: 80,
  einheiten: ['Stk.', 'Std.', 'Tag', 'Pauschal', 'km', 'Monat'],
};

export function leeresDokument(name) {
  if (name === 'stammdaten') {
    return {
      schema: SCHEMA,
      firma: { name: '', inhaber: '', strasse: '', plz: '', ort: '', telefon: '', email: '', web: '', steuernummer: '', bank: '', iban: '', bic: '', logo: '' },
      einstellungen: { ...STANDARD_EINSTELLUNGEN },
      kategorien: STANDARD_KATEGORIEN.map((k) => ({ ...k })),
      kunden: [],
      vorlagen: [],
      entwuerfe: [],
      jahre: [],
    };
  }
  const jahr = Number(name.split(':')[1]);
  return {
    schema: SCHEMA,
    jahr,
    zaehler: { rechnung: 0, beleg: 0 },
    rechnungen: [],
    buchungen: [],
    anlagen: [],
    abschluss: null,
    protokoll: [],
  };
}

function protokoll(doc, ctx, aktion, ref, text = '') {
  doc.protokoll.push({ ts: ctx.jetzt, aktion, ref, text });
}

function findeIndex(liste, id) {
  return liste.findIndex((x) => x.id === id);
}

function upsert(liste, obj) {
  const i = findeIndex(liste, obj.id);
  if (i >= 0) liste[i] = obj;
  else liste.push(obj);
}

function pruefeNichtAbgeschlossen(doc) {
  pruefe(!doc.abschluss, `Das Jahr ${doc.jahr} ist abgeschlossen. Änderungen nur noch per Korrekturbuchung.`);
}

// Interne Funktion: Einnahme-/Ausgabebuchung zu einer Rechnung (Zahlung oder Erstattung)
function buchungZuRechnung(doc, ctx, r, args) {
  if (doc.buchungen.some((b) => b.rechnungId === r.id && !b.korrekturVon)) return; // idempotent
  pruefeNichtAbgeschlossen(doc);
  doc.buchungen.push({
    id: 'b-' + r.id,
    belegnr: r.nummer,
    datum: args.datum,
    art: 'einnahme',
    betrag: r.summe, // bei Stornorechnungen negativ (Erstattung)
    kategorie: 'ein_betrieb',
    zahlungsart: args.zahlungsart || 'ueberweisung',
    beschreibung: `${r.summe < 0 ? 'Erstattung zu Stornorechnung' : 'Zahlung Rechnung'} ${r.nummer} – ${r.kunde?.name || ''}`.trim(),
    rechnungId: r.id,
    erstelltAm: ctx.jetzt,
  });
  protokoll(doc, ctx, 'buchung', r.nummer, 'automatisch aus Rechnung');
}

export const OPS = {
  // ---------------- Stammdaten ----------------
  firmaSpeichern: {
    fn(doc, { firma }) {
      doc.firma = { ...doc.firma, ...firma };
    },
  },
  einstellungenSpeichern: {
    fn(doc, { einstellungen }) {
      doc.einstellungen = { ...doc.einstellungen, ...einstellungen };
    },
  },
  kundeSpeichern: {
    fn(doc, { kunde }) {
      pruefe(kunde.name?.trim(), 'Bitte einen Namen angeben.');
      upsert(doc.kunden, kunde);
    },
  },
  kundeLoeschen: {
    fn(doc, { id }) {
      doc.kunden = doc.kunden.filter((k) => k.id !== id);
    },
  },
  vorlageSpeichern: {
    fn(doc, { vorlage }) {
      pruefe(vorlage.beschreibung?.trim(), 'Bitte eine Beschreibung angeben.');
      upsert(doc.vorlagen, vorlage);
    },
  },
  vorlageLoeschen: {
    fn(doc, { id }) {
      doc.vorlagen = doc.vorlagen.filter((v) => v.id !== id);
    },
  },
  entwurfSpeichern: {
    fn(doc, { entwurf }) {
      upsert(doc.entwuerfe, entwurf);
    },
  },
  entwurfLoeschen: {
    fn(doc, { id }) {
      doc.entwuerfe = doc.entwuerfe.filter((e) => e.id !== id);
    },
  },
  jahrRegistrieren: {
    fn(doc, { jahr }) {
      if (!doc.jahre.includes(jahr)) doc.jahre.push(jahr);
      doc.jahre.sort();
    },
  },

  // ---------------- Rechnungen (Jahresdokument) ----------------

  /** Entwurf als Rechnung stellen: vergibt die nächste fortlaufende Nummer. */
  rechnungStellen: {
    nurOnline: true,
    sicherung: 'vor-rechnung',
    fn(doc, { entwurf, format, firma }, ctx) {
      const vorhanden = doc.rechnungen.find((r) => r.entwurfId === entwurf.id);
      if (vorhanden) return vorhanden; // bereits gestellt (z. B. Wiederholung nach Verbindungsabbruch)
      pruefeNichtAbgeschlossen(doc);
      pruefe(jahrVon(entwurf.rechnungsdatum) === doc.jahr, 'Rechnungsdatum passt nicht zum Jahr.');
      pruefe(entwurf.kunde?.name, 'Bitte einen Kunden wählen.');
      pruefe(entwurf.positionen?.length, 'Bitte mindestens eine Position erfassen.');
      pruefe(entwurf.positionen.every((p) => p.beschreibung?.trim()), 'Jede Position braucht eine Beschreibung.');
      pruefe(entwurf.leistungVon, 'Bitte Leistungsdatum angeben.');
      // Rechnungen dürfen nicht vor der letzten gestellten Rechnung datiert sein (fortlaufend)
      const letzte = doc.rechnungen.reduce((m, r) => (r.rechnungsdatum > m ? r.rechnungsdatum : m), '');
      pruefe(entwurf.rechnungsdatum >= letzte, `Das Rechnungsdatum liegt vor der letzten Rechnung (${letzte.split('-').reverse().join('.')}).`);

      doc.zaehler.rechnung += 1;
      const nummer = formatNummer(format, doc.jahr, doc.zaehler.rechnung);
      pruefe(!doc.rechnungen.some((r) => r.nummer === nummer), `Rechnungsnummer ${nummer} existiert bereits – bitte Nummernformat prüfen.`);
      const r = {
        id: entwurf.id,
        entwurfId: entwurf.id,
        nummer,
        status: 'gestellt',
        kunde: entwurf.kunde,
        firma, // Firmendaten zum Zeitpunkt der Rechnung (ohne Logo)
        rechnungsdatum: entwurf.rechnungsdatum,
        leistungVon: entwurf.leistungVon,
        leistungBis: entwurf.leistungBis || '',
        zahlungszielTage: Number(entwurf.zahlungszielTage) || 0,
        positionen: entwurf.positionen,
        summe: summePositionen(entwurf.positionen),
        einleitung: entwurf.einleitung || '',
        schluss: entwurf.schluss || '',
        hinweis19: entwurf.hinweis19,
        gestelltAm: ctx.jetzt,
        bezahltAm: '',
        pdfPfad: '',
      };
      doc.rechnungen.push(r);
      protokoll(doc, ctx, 'rechnung-gestellt', nummer);
      return r;
    },
  },

  rechnungPdfVermerken: {
    fn(doc, { id, pfad }) {
      const r = doc.rechnungen.find((x) => x.id === id);
      if (r && !r.pdfPfad) r.pdfPfad = pfad;
    },
  },

  /**
   * Rechnung als bezahlt markieren (bei Stornorechnung: Erstattung erfolgt).
   * mitBuchung: Buchung gleich im selben Dokument anlegen (Zahlungsjahr = Rechnungsjahr).
   */
  rechnungBezahlt: {
    fn(doc, { id, datum, zahlungsart, mitBuchung }, ctx) {
      const r = doc.rechnungen.find((x) => x.id === id);
      pruefe(r, 'Rechnung nicht gefunden.');
      if (r.status === 'bezahlt' || r.status === 'erstattet') return r;
      pruefe(r.status === 'gestellt', 'Nur gestellte Rechnungen können als bezahlt markiert werden.');
      pruefe(datum, 'Bitte Zahlungsdatum angeben.');
      pruefe(datum >= r.rechnungsdatum.slice(0, 4) + '-01-01', 'Zahlungsdatum ist ungültig.');
      r.status = r.summe < 0 ? 'erstattet' : 'bezahlt';
      r.bezahltAm = datum;
      r.zahlungsart = zahlungsart;
      protokoll(doc, ctx, 'rechnung-bezahlt', r.nummer, datum);
      if (mitBuchung) buchungZuRechnung(doc, ctx, r, { datum, zahlungsart });
      return r;
    },
  },

  /** Einnahme-Buchung für eine Rechnung aus einem anderen Jahr (Zuflussprinzip). */
  einnahmeAusRechnung: {
    fn(doc, { rechnung, datum, zahlungsart }, ctx) {
      buchungZuRechnung(doc, ctx, rechnung, { datum, zahlungsart });
    },
  },

  /** Stornorechnung erzeugen (im Jahr des Stornodatums). */
  stornoErstellen: {
    nurOnline: true,
    sicherung: 'vor-storno',
    fn(doc, { original, datum, grund, format }, ctx) {
      const vorhanden = doc.rechnungen.find((r) => r.stornoVon === original.id);
      if (vorhanden) return vorhanden;
      pruefeNichtAbgeschlossen(doc);
      doc.zaehler.rechnung += 1;
      const nummer = formatNummer(format, doc.jahr, doc.zaehler.rechnung);
      const unbezahlt = original.status === 'gestellt';
      const r = {
        id: 'st-' + original.id,
        nummer,
        status: unbezahlt ? 'erledigt' : 'gestellt', // bezahlt -> Erstattung steht noch aus
        stornoVon: original.id,
        stornoVonNummer: original.nummer,
        stornoGrund: grund || '',
        kunde: original.kunde,
        firma: original.firma,
        rechnungsdatum: datum,
        leistungVon: original.leistungVon,
        leistungBis: original.leistungBis,
        zahlungszielTage: 0,
        positionen: original.positionen.map((p) => ({ ...p, preis: -p.preis })),
        summe: -original.summe,
        einleitung: `Sehr geehrte Damen und Herren,

hiermit storniere ich die Rechnung Nr. ${original.nummer} vom ${original.rechnungsdatum.split('-').reverse().join('.')} vollständig.`,
        schluss: unbezahlt ? 'Die ursprüngliche Rechnung ist damit gegenstandslos.' : 'Der bereits gezahlte Betrag wird Ihnen erstattet.',
        hinweis19: original.hinweis19,
        gestelltAm: ctx.jetzt,
        bezahltAm: '',
        pdfPfad: '',
      };
      doc.rechnungen.push(r);
      protokoll(doc, ctx, 'storno-erstellt', nummer, 'zu ' + original.nummer);
      return r;
    },
  },

  /** Original als storniert markieren (im Jahr der Originalrechnung). */
  rechnungStorniertMarkieren: {
    nurOnline: true,
    fn(doc, { id, stornoId, stornoNummer }, ctx) {
      const r = doc.rechnungen.find((x) => x.id === id);
      pruefe(r, 'Rechnung nicht gefunden.');
      if (r.stornoDurch) return;
      r.stornoDurch = stornoId;
      r.stornoNummer = stornoNummer;
      r.statusVorStorno = r.status;
      r.status = 'storniert';
      protokoll(doc, ctx, 'rechnung-storniert', r.nummer, 'durch ' + stornoNummer);
    },
  },
};
