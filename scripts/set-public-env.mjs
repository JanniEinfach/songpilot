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

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Nur diese Namen sind erlaubt - Tippfehler landen sonst still im Projekt. */
const ALLOWED = new Set(['SUPPORT_URL', 'LEGAL_NAME', 'LEGAL_ADDRESS', 'LEGAL_EMAIL']);

function readSecrets() {
  let text;
  try {
    text = readFileSync(join(ROOT, '.deploy-secrets'), 'utf8');
  } catch {
    console.error('.deploy-secrets nicht gefunden. Ohne Token geht es nicht.');
    process.exit(1);
  }

  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (match) out[match[1]] = match[2].trim();
  }
  return out;
}

function readProject() {
  const raw = readFileSync(join(ROOT, '.vercel/project.json'), 'utf8');
  const { projectId, orgId } = JSON.parse(raw);
  return { projectId, teamId: orgId };
}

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
  console.error('  node scripts/set-public-env.mjs SUPPORT_URL=https://revolut.me/deinname');
  process.exit(1);
}

for (const { key } of pairs) {
  if (!ALLOWED.has(key)) {
    console.error(`Unbekannte Variable: ${key}`);
    console.error(`Erlaubt: ${[...ALLOWED].join(', ')}`);
    process.exit(1);
  }
}

const token = readSecrets().VERCEL_TOKEN;
if (!token) {
  console.error('VERCEL_TOKEN fehlt in .deploy-secrets.');
  process.exit(1);
}

const { projectId, teamId } = readProject();
const base = `https://api.vercel.com/v10/projects/${projectId}/env`;
const suffix = `?teamId=${teamId}`;
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

const existing = await fetch(`${base}${suffix}`, { headers }).then((r) => r.json());
if (existing.error) {
  console.error(`Vercel: ${existing.error.message}`);
  process.exit(1);
}

for (const { key, value } of pairs) {
  // Gleichnamige Eintraege zuerst entfernen.
  for (const entry of existing.envs ?? []) {
    if (entry.key === key && entry.target?.includes('production')) {
      await fetch(`${base}/${entry.id}${suffix}`, { method: 'DELETE', headers });
    }
  }

  const response = await fetch(`${base}${suffix}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ key, value, type: 'plain', target: ['production'] }),
  });
  const body = await response.json();

  if (body.error) {
    console.error(`  ${key}: FEHLER - ${body.error.message}`);
    process.exit(1);
  }

  // Werte nie ausgeben - nur die Laenge, damit man Tippfehler bemerkt.
  console.log(`  ${key}: gesetzt (${value.length} Zeichen)`);
}

console.log('\nFertig. Damit es greift, muss einmal neu deployt werden:');
console.log('  git commit --allow-empty -m "chore: Variablen uebernehmen" && git push');
