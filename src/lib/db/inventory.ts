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
};

type OpenApiDocument = { paths?: Record<string, unknown> };

export async function readSchemaInventory(): Promise<SchemaInventory> {
  const empty = {
    ok: false,
    tables: { found: [], missing: [...EXPECTED_TABLES] },
    functions: { found: [], missing: [...EXPECTED_FUNCTIONS] },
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
    return { ...empty, error: `PostgREST antwortete mit ${response.error.status}` };
  }

  const paths = Object.keys(response.value?.paths ?? {});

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
  };
}
