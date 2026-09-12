import 'server-only';

import { env } from '@/env';
import {
  EXPECTED_FUNCTIONS,
  EXPECTED_TABLES,
} from '@/lib/db/schema-expectations';
import { requestJson } from '@/lib/util/http';

export { EXPECTED_FUNCTIONS, EXPECTED_TABLES } from '@/lib/db/schema-expectations';

/**
 * Bestandsaufnahme des Schemas ueber die OpenAPI-Auskunft von PostgREST.
 *
 * Warum so? PostgREST liefert unter `/rest/v1/` ein OpenAPI-Dokument mit allen
 * freigegebenen Tabellen und RPC-Endpunkten. Damit sieht man in EINEM Request,
 * was tatsaechlich in der Datenbank liegt - ohne die Funktionen aufzurufen
 * (was Daten veraendern wuerde) und ohne direkten Postgres-Zugang.
 */

export type SchemaInventory = {
  ok: boolean;
  tables: { found: string[]; missing: string[] };
  functions: { found: string[]; missing: string[] };
  error: string | null;
  /** Diagnose der Rohantwort - ohne sie ist "0 gefunden" nicht deutbar. */
  source: { status: number | null; topLevelKeys: string[]; pathCount: number } | null;
};

type OpenApiDocument = { paths?: Record<string, unknown> };

export async function readSchemaInventory(): Promise<SchemaInventory> {
  const empty = {
    ok: false,
    tables: { found: [] as string[], missing: [...EXPECTED_TABLES] as string[] },
    functions: { found: [] as string[], missing: [...EXPECTED_FUNCTIONS] as string[] },
    source: null,
  };

  let url: string;
  let key: string;
  try {
    url = env.supabaseUrl;
    key = env.supabaseServiceRoleKey;
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : 'Konfiguration fehlt' };
  }

  const response = await requestJson<OpenApiDocument>(`${url.replace(/\/+$/, '')}/rest/v1/`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    timeoutMs: 8000,
  });

  if (!response.ok) {
    return {
      ...empty,
      error: `PostgREST antwortete mit ${response.error.status}: ${response.error.message.slice(0, 120)}`,
      source: { status: response.error.status, topLevelKeys: [], pathCount: 0 },
    };
  }

  const document = response.value;
  const topLevelKeys = document && typeof document === 'object' ? Object.keys(document) : [];
  const paths = Object.keys(document?.paths ?? {});

  // Leere Antwort heisst NICHT "Schema fehlt" - dann ist nur die Auskunft
  // selbst nicht verwertbar. Das auseinanderzuhalten ist der ganze Punkt.
  if (paths.length === 0) {
    return {
      ...empty,
      error:
        'PostgREST hat kein verwertbares OpenAPI-Dokument geliefert ' +
        `(Top-Level-Felder: ${topLevelKeys.join(', ') || 'keine'}). ` +
        'Die Tabellen-/Funktionsliste ist damit unbekannt, nicht leer.',
      source: { status: 200, topLevelKeys, pathCount: 0 },
    };
  }

  // Tabellen liegen unter "/<name>", RPCs unter "/rpc/<name>".
  const tables = new Set(
    paths
      .filter((path) => path.startsWith('/') && !path.startsWith('/rpc/') && path !== '/')
      .map((path) => path.slice(1)),
  );
  const functions = new Set(
    paths.filter((path) => path.startsWith('/rpc/')).map((path) => path.slice('/rpc/'.length)),
  );

  const tableResult = {
    found: EXPECTED_TABLES.filter((name) => tables.has(name)),
    missing: EXPECTED_TABLES.filter((name) => !tables.has(name)),
  };
  const functionResult = {
    found: EXPECTED_FUNCTIONS.filter((name) => functions.has(name)),
    missing: EXPECTED_FUNCTIONS.filter((name) => !functions.has(name)),
  };

  return {
    ok: tableResult.missing.length === 0 && functionResult.missing.length === 0,
    tables: { found: [...tableResult.found], missing: [...tableResult.missing] },
    functions: { found: [...functionResult.found], missing: [...functionResult.missing] },
    error: null,
    source: { status: 200, topLevelKeys, pathCount: paths.length },
  };
}
