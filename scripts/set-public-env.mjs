#!/usr/bin/env node
/**
 * Setzt die Variablen, die nur fuer den oeffentlichen Betrieb noetig sind.
 *
 *   node scripts/set-public-env.mjs \
 *     SUPPORT_URL=https://revolut.me/deinname \
 *     LEGAL_NAME="Vorname Nachname" \
 *     LEGAL_ADDRESS="Strasse 1|12345 Stadt|Deutschland" \
 *     LEGAL_EMAIL=du@example.com
 *
 * Warum ein eigenes Skript statt `vercel env add`?
 * Der Projekt-Token ist team-gebunden. Die CLI versucht damit zuerst den
 * Benutzer aufzuloesen und scheitert mit "User not found", obwohl der
 * Projektzugriff einwandfrei funktioniert. Ueber die REST-Schnittstelle
 * entfaellt dieser Umweg.
 *
 * Bestehende Werte werden ersetzt, nicht verdoppelt - ein zweiter Eintrag
 * mit demselben Namen wuerde sonst zu einem Deployment-Fehler fuehren.
 */

import { setProductionEnv } from './lib/vercel-env.mjs';

/** Nur diese Namen sind erlaubt - Tippfehler landen sonst still im Projekt. */
const ALLOWED = new Set([
  'SUPPORT_URL',
  'LEGAL_NAME',
  'LEGAL_ADDRESS',
  'LEGAL_EMAIL',
  // Twitch-Login des Betreibers. Entscheidet, wer den Bot-Account der Instanz
  // verbinden darf - also wer im Namen aller Kanaele schreiben lassen kann.
  'OWNER_TWITCH_LOGIN',
]);

const pairs = process.argv.slice(2).map((arg) => {
  const index = arg.indexOf('=');
  if (index < 1) {
    console.error(`Kein NAME=WERT: ${arg}`);
    process.exit(1);
  }
  return { key: arg.slice(0, index), value: arg.slice(index + 1) };
});

if (pairs.length === 0) {
  console.error('Nichts zu tun. Beispiel:');
  console.error('  npm run env:public -- SUPPORT_URL=https://revolut.me/deinname');
  process.exit(1);
}

for (const { key } of pairs) {
  if (!ALLOWED.has(key)) {
    console.error(`Unbekannte Variable: ${key}`);
    console.error(`Erlaubt: ${[...ALLOWED].join(', ')}`);
    process.exit(1);
  }
}

try {
  await setProductionEnv(Object.fromEntries(pairs.map((p) => [p.key, p.value])));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

console.log('\nFertig. Damit es greift, muss einmal neu deployt werden:');
console.log('  git commit --allow-empty -m "chore: Variablen uebernehmen" && git push');
