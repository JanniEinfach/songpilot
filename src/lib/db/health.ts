import 'server-only';

import {
  classifyDatabaseError,
  DATABASE_HINTS,
  describeProbeError,
  healthResult,
  type DatabaseHealth,
} from '@/lib/db/health-codes';
import { db } from '@/lib/supabase';
import { errorMessage } from '@/lib/util/log';
import { withTimeout } from '@/lib/util/misc';

export type { DatabaseHealth, DatabaseHealthCode } from '@/lib/db/health-codes';
export { classifyDatabaseError, DATABASE_HINTS } from '@/lib/db/health-codes';

// Supabase-Free-Projekte brauchen nach Leerlauf messbar lange zum Aufwachen.
const TIMEOUT_MS = 9000;

/** Ergebnis einer Supabase-Abfrage auf das Minimum reduzieren. */
type ProbeResult = { error: { message?: string | null } | null };

async function probe(
  query: PromiseLike<ProbeResult>,
  timeoutMessage: string,
): Promise<string | null> {
  const fallback: ProbeResult = { error: { message: timeoutMessage } };
  const result = await withTimeout<ProbeResult>(query, TIMEOUT_MS, fallback);
  return describeProbeError(result.error);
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

  // Bewusst KEIN head: true - eine HEAD-Antwort hat keinen Body, PostgREST
  // kann seine Fehlermeldung dann nicht mitschicken. limit(1) ist genauso
  // guenstig und liefert im Fehlerfall eine verwertbare Meldung.
  const tableError = await probe(
    client.from('channels').select('id').limit(1),
    'Zeitueberschreitung bei der Datenbankabfrage.',
  );

  if (tableError) {
    const code = classifyDatabaseError(tableError);
    return healthResult(code, { detail: `${DATABASE_HINTS[code]} (${tableError.slice(0, 120)})` });
  }

  // sp_due_for_sync ist rein lesend und damit als Sonde gefahrlos.
  //
  // Gemessen wird hier und nicht bei der ersten Abfrage oben: die baut bei
  // einer frisch gestarteten Instanz erst die Verbindung auf und waere damit
  // um ein Vielfaches zu hoch. Die zweite laeuft ueber die offene Verbindung
  // und zeigt, was eine Abfrage im Betrieb wirklich kostet.
  const startedAt = performance.now();
  const rpcError = await probe(
    client.rpc('sp_due_for_sync', { p_limit: 1 }),
    'Zeitueberschreitung beim Funktionsaufruf.',
  );
  const latencyMs = Math.round(performance.now() - startedAt);

  if (rpcError) {
    // Nicht jeder RPC-Fehler bedeutet "Funktion fehlt": ein Timeout oder ein
    // 504 der Gateway sagt nur, dass die Datenbank gerade nicht antwortet.
    // Das vorher pauschal als functions_missing zu melden war schlicht falsch.
    const looksMissing = /schema cache|does not exist|could not find the function/i.test(rpcError);
    const code = looksMissing ? 'functions_missing' : classifyDatabaseError(rpcError);

    return healthResult(code, {
      // Tabellen sind nachgewiesen vorhanden - das darf ein spaeterer
      // RPC-Fehler nicht wieder wegnehmen.
      schema: true,
      reachable: code === 'functions_missing',
      detail: `${DATABASE_HINTS[code]} (${rpcError.slice(0, 140)})`,
    });
  }

  return healthResult('ok', { latencyMs });
}
