/**
 * Findet einen erreichbaren Postgres-Endpunkt fuer das Supabase-Projekt.
 *
 * Hintergrund: Die "Direct connection" (db.<ref>.supabase.co) ist bei neuen
 * Supabase-Projekten nur ueber IPv6 erreichbar. Ohne IPv6 im lokalen Netz
 * scheitert schon die Namensauflösung. Der Session-Pooler
 * (aws-<n>-<region>.pooler.supabase.com) ist dagegen IPv4-faehig - man muss
 * aber die richtige Region treffen, weil jede Region ihren eigenen Pooler hat.
 *
 * Das Skript probiert der Reihe nach:
 *   1. den vorhandenen Host (evtl. geht IPv6 doch)
 *   2. Session-Pooler in plausiblen Regionen
 * und schreibt die erste funktionierende URL zurueck in .deploy-secrets.
 *
 * Gibt niemals Passwort oder vollstaendige URL aus.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve4, resolve6 } from 'node:dns/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from 'pg';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SECRETS = join(ROOT, '.deploy-secrets');

const text = readFileSync(SECRETS, 'utf8');
const current = /^DATABASE_URL=(.*)$/m.exec(text)?.[1]?.trim();
if (!current) {
  console.error('DATABASE_URL fehlt in .deploy-secrets');
  process.exit(1);
}

const parsed = new URL(current);
const password = decodeURIComponent(parsed.password);
const database = parsed.pathname.replace(/^\//, '') || 'postgres';

// Projekt-Ref aus "db.<ref>.supabase.co" oder aus dem Benutzernamen "postgres.<ref>"
const fromHost = /^db\.([a-z0-9]+)\.supabase\.co$/i.exec(parsed.hostname)?.[1];
const fromUser = /^postgres\.([a-z0-9]+)$/i.exec(decodeURIComponent(parsed.username))?.[1];
const ref = fromHost ?? fromUser;

if (!ref) {
  console.error(`Projekt-Ref nicht erkennbar (Host ${parsed.hostname})`);
  process.exit(1);
}

console.log(`Projekt-Ref: ${ref}`);
console.log(`Datenbank:   ${database}`);
console.log('');

// --- DNS-Lage des Direktzugangs ------------------------------------------
const directHost = `db.${ref}.supabase.co`;
const dns = { v4: null, v6: null };
try {
  dns.v4 = (await resolve4(directHost)).length;
} catch (error) {
  dns.v4 = `fehlt (${error.code})`;
}
try {
  dns.v6 = (await resolve6(directHost)).length;
} catch (error) {
  dns.v6 = `fehlt (${error.code})`;
}
console.log(`DNS ${directHost}:  A=${dns.v4}  AAAA=${dns.v6}`);
console.log('');

// --- Kandidaten ----------------------------------------------------------
const REGIONS = [
  'eu-central-1',
  'eu-central-2',
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'eu-north-1',
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-northeast-1',
  'ap-south-1',
  'sa-east-1',
  'ca-central-1',
];

const candidates = [
  { label: 'Direktzugang (wie eingetragen)', url: current },
];

for (const prefix of ['aws-1', 'aws-0']) {
  for (const region of REGIONS) {
    const user = encodeURIComponent(`postgres.${ref}`);
    const host = `${prefix}-${region}.pooler.supabase.com`;
    candidates.push({
      label: `Session-Pooler ${host}`,
      url: `postgresql://${user}:${encodeURIComponent(password)}@${host}:5432/${database}`,
    });
  }
}

// --- Durchprobieren ------------------------------------------------------
async function tryConnect(url) {
  const client = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
    query_timeout: 8000,
  });

  try {
    await client.connect();
    const info = await client.query(
      'select current_database() as db, inet_server_addr()::text as addr, version() as version',
    );
    await client.end();
    return { ok: true, info: info.rows[0] };
  } catch (error) {
    await client.end().catch(() => {});
    return { ok: false, code: error.code ?? '-', message: (error.message ?? '').slice(0, 90) };
  }
}

let winner = null;

for (const candidate of candidates) {
  // Hosts, die gar nicht auflösen, gar nicht erst anfassen.
  const host = new URL(candidate.url).hostname;
  let resolvable = true;
  try {
    await resolve4(host);
  } catch {
    try {
      await resolve6(host);
    } catch {
      resolvable = false;
    }
  }

  if (!resolvable) {
    console.log(`  -            ${candidate.label}  (DNS nicht auflösbar)`);
    continue;
  }

  const result = await tryConnect(candidate.url);
  if (result.ok) {
    console.log(`  ERFOLG       ${candidate.label}`);
    console.log(`               db=${result.info.db}  server=${result.info.addr ?? 'n/a'}`);
    console.log(`               ${String(result.info.version).split(' ').slice(0, 2).join(' ')}`);
    winner = candidate;
    break;
  }

  console.log(`  fehlgeschl.  ${candidate.label}  [${result.code}] ${result.message}`);
}

if (!winner) {
  console.log('');
  console.log('Kein erreichbarer Endpunkt gefunden.');
  process.exit(1);
}

// --- Ergebnis zurueckschreiben -------------------------------------------
if (winner.url !== current) {
  const updated = text.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${winner.url}`);
  writeFileSync(SECRETS, updated, 'utf8');
  console.log('');
  console.log('DATABASE_URL in .deploy-secrets auf den funktionierenden Endpunkt gesetzt.');
} else {
  console.log('');
  console.log('Der eingetragene Endpunkt funktioniert bereits.');
}
