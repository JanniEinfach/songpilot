/**
 * Einziger Datenbank-Zugang der App: Supabase mit Service-Role-Key.
 *
 * Der Key darf niemals in Client-Code landen - deshalb `server-only`.
 * RLS ist auf allen Tabellen aktiv und ohne Policies, d. h. selbst ein
 * geleakter anon-Key gibt keinen Datenzugriff.
 */
import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { env } from '@/env';

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (client) return client;

  client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-application-name': 'songpilot' } },
  });

  return client;
}

/** Wirft mit lesbarer Meldung, statt stumm `null` weiterzugeben. */
export function unwrap<T>(
  result: { data: T | null; error: { message: string } | null },
  context: string,
): T {
  if (result.error) {
    throw new Error(`DB-Fehler (${context}): ${result.error.message}`);
  }
  if (result.data === null || result.data === undefined) {
    throw new Error(`DB-Fehler (${context}): keine Daten erhalten.`);
  }
  return result.data;
}

/** Wie `unwrap`, erlaubt aber ein leeres Ergebnis. */
export function unwrapMaybe<T>(
  result: { data: T | null; error: { message: string } | null },
  context: string,
): T | null {
  if (result.error) {
    throw new Error(`DB-Fehler (${context}): ${result.error.message}`);
  }
  return result.data ?? null;
}
