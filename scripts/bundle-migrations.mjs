#!/usr/bin/env node
/**
 * Schreibt alle Migrationen in eine Datei fuer den Supabase-SQL-Editor.
 *
 *   npm run db:bundle
 *   -> supabase/_all-migrations.sql
 *
 * Die Datei ist in .gitignore eingetragen: sie entsteht immer frisch aus
 * supabase/migrations/ und soll nicht neben den Quellen veralten.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleMigrations } from './lib/bundle-migrations.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION_DIR = join(ROOT, 'supabase', 'migrations');
const TARGET = join(ROOT, 'supabase', '_all-migrations.sql');

const { files, sql } = bundleMigrations(MIGRATION_DIR);
writeFileSync(TARGET, sql, 'utf8');

console.log(`${files.length} Migrationen zusammengefasst in ${relative(ROOT, TARGET)}`);
console.log('');
console.log('Naechster Schritt: Supabase-Dashboard -> SQL Editor -> New query,');
console.log('den Inhalt der Datei einfuegen und "Run" klicken.');
