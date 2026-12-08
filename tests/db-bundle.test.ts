/**
 * Der einfachste Weg fuer Selbst-Hoster: `npm run db:bundle` und die Datei im
 * Supabase-SQL-Editor ausfuehren. Der Editor schickt den GANZEN Text auf
 * einmal - genau so laeuft er hier gegen echtes Postgres (PGlite).
 */
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bundleMigrations, listMigrations } from '../scripts/lib/bundle-migrations.mjs';

const MIGRATION_DIR = fileURLToPath(new URL('../supabase/migrations', import.meta.url));

let db: PGlite;
let bundle: { files: string[]; sql: string };

beforeAll(async () => {
  bundle = bundleMigrations(MIGRATION_DIR);

  db = await PGlite.create({ extensions: { pgcrypto } });
  // Supabase-Rollen nachbilden (gibt es in jedem Supabase-Projekt).
  await db.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end $$;
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe('Migrations-Sammeldatei (npm run db:bundle)', () => {
  it('enthaelt jede Migration genau einmal und in Reihenfolge', () => {
    const files = listMigrations(MIGRATION_DIR);
    expect(bundle.files).toEqual(files);

    const positions = files.map((file) => bundle.sql.indexOf(`-- ${file}`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('laeuft in einem Rutsch auf einer leeren Datenbank durch', async () => {
    await expect(db.exec(bundle.sql)).resolves.toBeDefined();

    const tables = await db.query<{ count: number }>(
      `select count(*)::int as count from pg_tables where schemaname = 'public'`,
    );
    expect(tables.rows[0]!.count).toBeGreaterThan(10);

    const functions = await db.query<{ count: number }>(
      `select count(*)::int as count from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'sp\\_%'`,
    );
    expect(functions.rows[0]!.count).toBeGreaterThan(10);
  });

  it('darf nach einem Update gefahrlos erneut laufen', async () => {
    await expect(db.exec(bundle.sql)).resolves.toBeDefined();
  });

  it('laesst keine Tabelle ohne RLS zurueck', async () => {
    const open = await db.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    `);
    expect(open.rows).toEqual([]);
  });

  it('gibt service_role jede Tabelle frei - auch ohne Supabase-Standardrechte', async () => {
    // Supabase vergibt seit 2026 keine automatischen Rechte mehr auf neue
    // Tabellen. PGlite vergibt nie welche - hier zaehlt also nur, was die
    // Migrationen selbst vergeben. Fehlt eine Tabelle, bekaeme der Server auf
    // einem frischen Supabase-Projekt "permission denied for table".
    const missing = await db.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and not (
          has_table_privilege('service_role', c.oid, 'select')
          and has_table_privilege('service_role', c.oid, 'insert')
          and has_table_privilege('service_role', c.oid, 'update')
          and has_table_privilege('service_role', c.oid, 'delete')
        )
    `);
    expect(missing.rows).toEqual([]);
  });

  it('gibt anon und authenticated keine Tabelle frei', async () => {
    const exposed = await db.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and (has_table_privilege('anon', c.oid, 'select')
          or has_table_privilege('authenticated', c.oid, 'select'))
    `);
    expect(exposed.rows).toEqual([]);
  });

  it('gibt keine sp_*-Funktion fuer anon oder authenticated frei', async () => {
    const callable = await db.query<{ proname: string }>(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'sp\\_%'
        and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'))
    `);
    expect(callable.rows).toEqual([]);
  });
});
