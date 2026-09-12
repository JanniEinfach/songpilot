/**
 * Schutz gegen stille Drift: die Erwartungslisten der Selbstdiagnose muessen
 * zu den tatsaechlichen Migrationen passen. Kommt eine Tabelle oder Funktion
 * dazu und wird hier vergessen, meldet /api/health kuenftig "alles in Ordnung",
 * obwohl etwas fehlt - genau das soll dieser Test verhindern.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  EXPECTED_FUNCTIONS,
  EXPECTED_TABLES,
  INTERNAL_FUNCTIONS,
} from '@/lib/db/schema-expectations';

const MIGRATION_DIR = fileURLToPath(new URL('../supabase/migrations', import.meta.url));

function readAllMigrations(): string {
  return readdirSync(MIGRATION_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => readFileSync(join(MIGRATION_DIR, name), 'utf8'))
    .join('\n');
}

const sql = readAllMigrations();


/**
 * Zerlegt die Migrationen in Funktionsbloecke. `head` ist der Teil zwischen
 * Funktionsnamen und Body-Beginn ($fn$) - dort stehen `security definer` und
 * `set search_path`. Kommentare VOR einer Funktion liegen ausserhalb und
 * koennen die Pruefung damit nicht verfaelschen.
 */
function functionBlocks(): { name: string; head: string }[] {
  const pattern = /create\s+or\s+replace\s+function\s+public\.(\w+)([\s\S]*?)as\s+\$fn\$/gi;

  // Migrationen sind eine Historie: eine spaetere Datei darf eine frueher
  // definierte Funktion per `create or replace` korrigieren. Geprueft wird
  // deshalb der Endzustand - also jeweils die LETZTE Definition.
  const latest = new Map<string, string>();
  for (const match of sql.matchAll(pattern)) {
    if (match[1]) latest.set(match[1], match[2] ?? '');
  }

  return [...latest].map(([name, head]) => ({ name, head }));
}

function tablesInMigrations(): string[] {
  const found = new Set<string>();
  const pattern = /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi;
  for (const match of sql.matchAll(pattern)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

function functionsInMigrations(): string[] {
  const found = new Set<string>();
  const pattern = /create\s+or\s+replace\s+function\s+public\.(\w+)/gi;
  for (const match of sql.matchAll(pattern)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

describe('Migrationen vs. Erwartungslisten', () => {
  it('findet ueberhaupt Migrationen', () => {
    expect(sql.length).toBeGreaterThan(1000);
    expect(readdirSync(MIGRATION_DIR).filter((n) => n.endsWith('.sql')).length).toBeGreaterThan(2);
  });

  it('EXPECTED_TABLES stimmt genau mit den Migrationen ueberein', () => {
    expect(tablesInMigrations()).toEqual([...EXPECTED_TABLES]);
  });

  it('EXPECTED_FUNCTIONS deckt alle sp_*-Funktionen ausser den internen ab', () => {
    const exposed = functionsInMigrations().filter(
      (name) => !(INTERNAL_FUNCTIONS as readonly string[]).includes(name),
    );
    expect(exposed).toEqual([...EXPECTED_FUNCTIONS]);
  });

  it('listet keine Funktion, die es nicht gibt', () => {
    const all = functionsInMigrations();
    for (const name of EXPECTED_FUNCTIONS) {
      expect(all).toContain(name);
    }
  });

  it('Listen sind alphabetisch sortiert und ohne Duplikate', () => {
    for (const list of [EXPECTED_TABLES, EXPECTED_FUNCTIONS]) {
      const copy = [...list];
      expect(copy).toEqual([...copy].sort());
      expect(new Set(copy).size).toBe(copy.length);
    }
  });
});

describe('Sicherheitsannahmen der Migrationen', () => {
  it('aktiviert RLS auf allen erwarteten Tabellen', () => {
    for (const table of EXPECTED_TABLES) {
      expect(sql).toMatch(
        new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, 'i'),
      );
    }
  });

  it('entzieht EXECUTE auch PUBLIC, nicht nur anon/authenticated', () => {
    // Der Grant auf neue Funktionen haengt an PUBLIC. Ohne diesen Revoke
    // koennte der oeffentliche anon-Key die SECURITY-DEFINER-Funktionen
    // aufrufen und damit RLS umgehen.
    expect(sql).toMatch(/revoke\s+all\s+on\s+all\s+functions\s+in\s+schema\s+public\s+from\s+public/i);
  });

  it('gibt die Funktionen ausschliesslich der Service-Role frei', () => {
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+all\s+functions\s+in\s+schema\s+public\s+to\s+service_role/i,
    );
  });

  it('setzt bei jeder Funktion einen festen search_path', () => {
    // security definer ohne festen search_path ist ein klassisches
    // Privilege-Escalation-Muster - und auch bei security invoker flaggt
    // Supabase es als "function_search_path_mutable".
    const offenders = functionBlocks()
      .filter((block) => !/set\s+search_path\s*=/i.test(block.head))
      .map((block) => block.name);

    expect(offenders).toEqual([]);
  });

  it('legt die sp_*-Funktionen als SECURITY DEFINER an', () => {
    const invoker = functionBlocks()
      .filter((block) => block.name.startsWith('sp_') && block.name !== 'sp_touch_updated_at')
      .filter((block) => !/security\s+definer/i.test(block.head))
      .map((block) => block.name);

    expect(invoker).toEqual([]);
  });
});
