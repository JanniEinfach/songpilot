#!/usr/bin/env node
/**
 * Migrationen gegen eine beliebige Postgres-Instanz einspielen.
 *
 * Warum eigenes Skript statt `supabase db push`?
 * Das Supabase-CLI braucht einen Access-Token fuer die Organisation, der das
 * Projekt gehoert. Bei einer Datenbank, die ueber die Vercel-Supabase-
 * Integration angelegt wurde, liegt das Projekt in einer von Vercel
 * verwalteten Organisation - ein persoenlicher Token sieht sie nicht.
 * Mit der reinen Verbindungszeichenfolge funktioniert es dagegen immer.
 *
 * Verwendung:
 *   DATABASE_URL="postgresql://..." npm run db:migrate
 *   npm run db:migrate            # liest DATABASE_URL aus .deploy-secrets
 *   npm run db:migrate -- --dry   # nur anzeigen, was passieren wuerde
 *
 * Eigenschaften:
 *   - Reihenfolge = Dateiname (Zeitstempel-Prefix)
 *   - jede Datei laeuft in einer eigenen Transaktion
 *   - bereits angewandte Dateien werden uebersprungen (Tabelle unten)
 *   - aendert sich eine bereits angewandte Datei, wird gewarnt statt stumm
 *     etwas Falsches zu tun
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION_DIR = join(ROOT, 'supabase', 'migrations');
const TRACKING_TABLE = '_songpilot_migrations';

const dryRun = process.argv.includes('--dry');

// ---------------------------------------------------------------------------
// Verbindungszeichenfolge finden
// ---------------------------------------------------------------------------

function fromDeploySecrets(key) {
  const path = join(ROOT, '.deploy-secrets');
  if (!existsSync(path)) return undefined;

  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = new RegExp(`^${key}=(.*)$`).exec(line.trim());
    if (match) {
      const value = (match[1] ?? '').trim();
      if (value) return value;
    }
  }
  return undefined;
}

const connectionString =
  process.env.DATABASE_URL ||
  fromDeploySecrets('DATABASE_URL') ||
  fromDeploySecrets('POSTGRES_URL_NON_POOLING');

if (!connectionString) {
  console.error(
    [
      'Keine Verbindungszeichenfolge gefunden.',
      '',
      'Entweder:',
      '  DATABASE_URL="postgresql://..." npm run db:migrate',
      'oder DATABASE_URL in .deploy-secrets eintragen.',
      '',
      'Zu finden im Supabase-Dashboard des Projekts:',
      '  Connect -> Connection string -> URI  (Session/Direct, nicht Pooler)',
    ].join('\n'),
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// pg laden (devDependency)
// ---------------------------------------------------------------------------

let Client;
try {
  ({ Client } = await import('pg'));
} catch {
  console.error('Das Paket "pg" fehlt. Einmalig: npm install -D pg');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Migrationen einlesen
// ---------------------------------------------------------------------------

const files = readdirSync(MIGRATION_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

if (files.length === 0) {
  console.error(`Keine .sql-Dateien in ${MIGRATION_DIR}`);
  process.exit(1);
}

const migrations = files.map((name) => {
  const sql = readFileSync(join(MIGRATION_DIR, name), 'utf8');
  return {
    name,
    sql,
    checksum: createHash('sha256').update(sql).digest('hex').slice(0, 16),
  };
});

// Verbindungszeichenfolgen aus Dashboards enthalten oft noch <PASSWORD>.
if (/\[YOUR-PASSWORD\]|<PASSWORD>|\[PASSWORD\]/i.test(connectionString)) {
  console.error('In der Verbindungszeichenfolge steht noch der Passwort-Platzhalter.');
  process.exit(1);
}

const host = (() => {
  try {
    return new URL(connectionString).host;
  } catch {
    return 'unbekannt';
  }
})();

console.log(`Ziel:      ${host}`);
console.log(`Dateien:   ${migrations.length}`);
console.log(`Modus:     ${dryRun ? 'Probelauf (nichts wird geschrieben)' : 'anwenden'}`);
console.log('');

const client = new Client({
  connectionString,
  // Supabase erzwingt TLS, nutzt aber eine eigene CA - deshalb hier
  // bewusst keine Zertifikatspruefung gegen den System-Store.
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
  statement_timeout: 120_000,
});

try {
  await client.connect();
} catch (error) {
  console.error(`Verbindung fehlgeschlagen: ${error.message}`);
  process.exit(1);
}

let applied = 0;
let skipped = 0;
let failed = 0;

try {
  await client.query(`
    create table if not exists ${TRACKING_TABLE} (
      name       text primary key,
      checksum   text not null,
      applied_at timestamptz not null default now()
    )
  `);

  // Auch diese Hilfstabelle liegt in "public" und waere ohne RLS ueber die
  // Supabase-API sichtbar, sobald jemand einen gueltigen Key hat. Der
  // Security-Advisor von Supabase meldet sie sonst als Fehler.
  await client.query(`
    alter table ${TRACKING_TABLE} enable row level security;
    do $$ begin
      if exists (select 1 from pg_roles where rolname = 'anon') then
        execute 'revoke all on table ${TRACKING_TABLE} from anon, authenticated';
      end if;
    end $$;
  `);

  const known = new Map(
    (await client.query(`select name, checksum from ${TRACKING_TABLE}`)).rows.map((row) => [
      row.name,
      row.checksum,
    ]),
  );

  for (const migration of migrations) {
    const previous = known.get(migration.name);

    if (previous === migration.checksum) {
      console.log(`  uebersprungen  ${migration.name}  (unveraendert)`);
      skipped += 1;
      continue;
    }

    if (previous && previous !== migration.checksum) {
      console.log(
        `  GEAENDERT      ${migration.name}  (war ${previous}, ist ${migration.checksum})`,
      );
      console.log('                 Die Migrationen sind idempotent - wird erneut angewandt.');
    }

    if (dryRun) {
      console.log(`  wuerde laufen  ${migration.name}`);
      continue;
    }

    try {
      await client.query('begin');
      await client.query(migration.sql);
      await client.query(
        `insert into ${TRACKING_TABLE} (name, checksum) values ($1, $2)
         on conflict (name) do update set checksum = excluded.checksum, applied_at = now()`,
        [migration.name, migration.checksum],
      );
      await client.query('commit');
      console.log(`  angewandt      ${migration.name}`);
      applied += 1;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      console.error(`  FEHLER         ${migration.name}`);
      console.error(`                 ${error.message}`);
      failed += 1;
      break;
    }
  }

  if (!dryRun && failed === 0) {
    // Kurzer Funktionstest, damit nicht nur "kein Fehler" gemeldet wird.
    //
    // Gezaehlt werden ausdruecklich nur die Tabellen von SongPilot. In
    // derselben Datenbank kann ein weiteres Projekt liegen (hier GuildPilot
    // mit gp_*-Tabellen). Ein "Tabellen in public: 39" nach einer Migration,
    // die eine einzige Tabelle anlegt, sieht aus wie ein Unfall - und genau
    // so wurde es auch einmal gelesen.
    const check = await client.query(
      `select
        (select count(*)::int from information_schema.tables
          where table_schema = 'public' and table_type = 'BASE TABLE') as gesamt,
        (select count(*)::int from information_schema.tables
          where table_schema = 'public' and table_type = 'BASE TABLE'
            and left(table_name, 3) <> 'gp_'
            and left(table_name, 1) <> '_') as eigene,
        (select count(*)::int from information_schema.routines
          where routine_schema = 'public' and routine_name like 'sp\_%') as funktionen`
    );
    const row = check.rows[0];
    const fremd = row.gesamt - row.eigene;

    console.log('');
    console.log(`SongPilot-Tabellen:      ${row.eigene}`);
    console.log(`sp_*-Funktionen:         ${row.funktionen}`);
    if (fremd > 0) {
      console.log(`Hinweis: ${fremd} weitere Tabellen im selben Schema gehoeren anderen Projekten.`);
    }
  }
} finally {
  await client.end().catch(() => {});
}

console.log('');
console.log(`angewandt ${applied} | uebersprungen ${skipped} | Fehler ${failed}`);
process.exit(failed === 0 ? 0 : 1);
