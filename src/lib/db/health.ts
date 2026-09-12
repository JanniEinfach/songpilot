import 'server-only';

import {
  classifyDatabaseError,
  DATABASE_HINTS,
  healthResult,
  type DatabaseHealth,
} from '@/lib/db/health-codes';
import { db } from '@/lib/supabase';
import { errorMessage } from '@/lib/util/log';
import { withTimeout } from '@/lib/util/misc';

export type { DatabaseHealth, DatabaseHealthCode } from '@/lib/db/health-codes';
export { classifyDatabaseError, DATABASE_HINTS } from '@/lib/db/health-codes';

const TIMEOUT_MS = 6000;

/** Ergebnis einer Supabase-Abfrage auf das Minimum reduzieren. */
type ProbeResult = { error: { message?: string } | null };

async function probe(
  query: PromiseLike<ProbeResult>,
  timeoutMessage: string,
): Promise<string | null> {
  const fallback: ProbeResult = { error: { message: timeoutMessage } };
  const result = await withTimeout<ProbeResult>(query, TIMEOUT_MS, fallback);
  return result.error ? (result.error.message ?? 'unbekannter Fehler') : null;
}

/**
 * Prueft die Datenbank in drei Stufen, damit /api/health eine verwertbare
 * Antwort geben kann statt nur "irgendwas ist kaputt":
 *   1. Lassen sich URL und Key ueberhaupt aufloesen?
 *   2. Existieren die Tabellen?
 *   3. Existieren die sp_*-Funktionen?
 */
export async function checkDatabase(): Promise<DatabaseHealth> {
  let client: ReturnType<typeof db>;
  try {
    client = db();
  } catch (error) {
    return healthResult('config_missing', { detail: errorMessage(error).slice(0, 200) });
  }

  // head-Query: liest keine Daten, nur Metadaten.
  const tableError = await probe(
    client.from('channels').select('id', { count: 'exact', head: true }),
    'Zeitueberschreitung bei der Datenbankabfrage.',
  );

  if (tableError) {
    const code = classifyDatabaseError(tableError);
    return healthResult(code, { detail: `${DATABASE_HINTS[code]} (${tableError.slice(0, 120)})` });
  }

  // sp_due_for_sync ist rein lesend und damit als Sonde gefahrlos.
  const rpcError = await probe(
    client.rpc('sp_due_for_sync', { p_limit: 1 }),
    'Zeitueberschreitung beim Funktionsaufruf.',
  );

  if (rpcError) {
    return healthResult('functions_missing', {
      detail: `${DATABASE_HINTS.functions_missing} (${rpcError.slice(0, 120)})`,
    });
  }

  return healthResult('ok');
}
