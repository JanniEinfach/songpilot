/**
 * Fasst alle Migrationen zu EINEM SQL-Text zusammen.
 *
 * Gedacht fuer alle, die kein CLI und keine Verbindungszeichenfolge anfassen
 * wollen: Datei im Supabase-Dashboard unter "SQL Editor" einfuegen, "Run" -
 * fertig. Postgres fuehrt einen Text mit mehreren Anweisungen als eine
 * Transaktion aus: scheitert eine, bleibt die Datenbank unveraendert.
 *
 * Die Migrationen sind idempotent (`if not exists`, `create or replace`).
 * Dieselbe Datei nach einem Update erneut auszufuehren ist deshalb gefahrlos.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Migrationsdateien in Ausfuehrungsreihenfolge (Zeitstempel im Namen). */
export function listMigrations(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

export function bundleMigrations(dir) {
  const files = listMigrations(dir);
  if (files.length === 0) {
    throw new Error(`Keine .sql-Dateien in ${dir}`);
  }

  const parts = [
    '-- =============================================================================',
    '-- SongPilot - alle Migrationen in einer Datei',
    '--',
    '-- Erzeugt mit `npm run db:bundle` - nicht von Hand bearbeiten.',
    '-- Im Supabase-Dashboard: SQL Editor -> New query -> Inhalt einfuegen -> Run.',
    '-- Erneut ausfuehren (z. B. nach einem Update) ist gefahrlos.',
    `-- Enthaelt ${files.length} Dateien.`,
    '-- =============================================================================',
    '',
  ];

  for (const file of files) {
    const sql = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trimEnd();
    parts.push(
      '',
      '-- -----------------------------------------------------------------------------',
      `-- ${file}`,
      '-- -----------------------------------------------------------------------------',
      sql,
      '',
    );
  }

  return { files, sql: `${parts.join('\n')}\n` };
}
