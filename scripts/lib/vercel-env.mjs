/**
 * Schreibt Production-Variablen ueber die Vercel-REST-Schnittstelle.
 *
 * Warum nicht `vercel env add`? Der Projekt-Token ist team-gebunden. Die CLI
 * versucht damit zuerst den Benutzer aufzuloesen und scheitert mit
 * "User not found", obwohl der Projektzugriff einwandfrei funktioniert.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function readDeploySecrets() {
  let text;
  try {
    text = readFileSync(join(ROOT, '.deploy-secrets'), 'utf8');
  } catch {
    throw new Error('.deploy-secrets nicht gefunden.');
  }

  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (match) out[match[1]] = match[2].trim();
  }
  return out;
}

function project() {
  const raw = readFileSync(join(ROOT, '.vercel/project.json'), 'utf8');
  const { projectId, orgId } = JSON.parse(raw);
  return { projectId, teamId: orgId };
}

/**
 * Setzt eine Variable fuer Production. Bestehende gleichnamige Eintraege
 * werden vorher entfernt - ein zweiter Eintrag mit demselben Namen laesst
 * das Deployment scheitern.
 */
export async function setProductionEnv(entries) {
  const token = readDeploySecrets().VERCEL_TOKEN;
  if (!token) throw new Error('VERCEL_TOKEN fehlt in .deploy-secrets.');

  const { projectId, teamId } = project();
  const base = `https://api.vercel.com/v10/projects/${projectId}/env`;
  const suffix = `?teamId=${teamId}`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const existing = await fetch(`${base}${suffix}`, { headers }).then((r) => r.json());
  if (existing.error) throw new Error(`Vercel: ${existing.error.message}`);

  for (const [key, value] of Object.entries(entries)) {
    for (const entry of existing.envs ?? []) {
      if (entry.key === key && entry.target?.includes('production')) {
        await fetch(`${base}/${entry.id}${suffix}`, { method: 'DELETE', headers });
      }
    }

    const body = await fetch(`${base}${suffix}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ key, value, type: 'encrypted', target: ['production'] }),
    }).then((r) => r.json());

    if (body.error) throw new Error(`${key}: ${body.error.message}`);

    // Werte nie ausgeben - nur die Laenge, damit man Tippfehler bemerkt.
    console.log(`  ${key}: gesetzt (${value.length} Zeichen)`);
  }
}
