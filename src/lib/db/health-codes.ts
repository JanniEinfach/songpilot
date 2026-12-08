/**
 * Reine Fehlerklassifizierung fuer die Datenbank-Selbstdiagnose.
 *
 * Bewusst ohne `server-only` und ohne Supabase-Import: so bleibt die Logik
 * testbar, und der Server-Teil (health.ts) enthaelt nur noch die I/O.
 */

export type DatabaseHealthCode =
  | 'ok'
  | 'schema_missing'
  | 'functions_missing'
  | 'key_rejected'
  | 'config_missing'
  | 'unreachable';

export type DatabaseHealth = {
  /** Verbindung steht und der Key wird akzeptiert. */
  reachable: boolean;
  /** Die Tabellen aus den Migrationen existieren. */
  schema: boolean;
  /** Die sp_*-Funktionen existieren. */
  functions: boolean;
  /** Kurze, nicht sensible Erklaerung fuer den Menschen davor. */
  detail: string | null;
  code: DatabaseHealthCode;
  /**
   * Dauer einer einfachen Abfrage in Millisekunden, gemessen von der Funktion
   * aus. `null`, wenn keine Abfrage durchkam.
   *
   * Der Wert zeigt vor allem eines: ob Funktion und Datenbank in derselben
   * Region stehen. Einstellig bis niedrig zweistellig heisst ja; ab rund
   * hundert liegt ein Ozean dazwischen - und ein Songwunsch macht ein gutes
   * Dutzend solcher Abfragen.
   */
  latencyMs: number | null;
};

/**
 * Ordnet die Fehlermeldung von PostgREST bzw. Postgres einer Ursache zu.
 *
 * Hintergrund: Beim ersten echten Deployment lautete die Meldung nur
 * "error=config" - damit war nicht unterscheidbar, ob ein Secret fehlte, der
 * Key abgelehnt wurde oder bloss die Migrationen fehlten.
 */
export function classifyDatabaseError(message: string): DatabaseHealthCode {
  if (/does not exist|schema cache|undefined_table|42P01/i.test(message)) return 'schema_missing';
  // PostgREST meldet einen falschen Key als "JWSError JWSInvalidSignature" -
  // ohne Leerzeichen und mit JWS statt JWT. Genau das ist der haeufigste Fall.
  if (/JWS|JWT|api ?key|unauthorized|invalid ?signature|permission denied/i.test(message)) {
    return 'key_rejected';
  }
  return 'unreachable';
}

export const DATABASE_HINTS: Record<DatabaseHealthCode, string> = {
  ok: 'Verbindung, Schema und Funktionen sind in Ordnung.',
  schema_missing:
    'Verbindung steht, aber die Tabellen fehlen. Migrationen einspielen: npm run db:bundle und die Datei im Supabase-SQL-Editor ausfuehren, oder npm run db:migrate (siehe docs/SELBST-HOSTEN.md, Datenbank).',
  functions_missing:
    'Tabellen sind da, aber die sp_*-Funktionen fehlen. Nicht alle Migrationen wurden angewendet (siehe docs/SELBST-HOSTEN.md, Datenbank).',
  key_rejected:
    'Supabase verweigert den Zugriff. Entweder ist SUPABASE_SERVICE_ROLE_KEY falsch (nicht den anon- oder publishable-Key verwenden), oder den Tabellen fehlen die Rechte fuer service_role - dann die Migrationen in der aktuellen Version erneut einspielen.',
  config_missing:
    'Supabase-URL oder Service-Key fehlt in der Umgebung. Siehe docs/SELBST-HOSTEN.md, Datenbank.',
  unreachable: 'Supabase ist nicht erreichbar.',
};

/** Baut das Ergebnisobjekt konsistent zum Code. */
export function healthResult(
  code: DatabaseHealthCode,
  overrides: Partial<DatabaseHealth> = {},
): DatabaseHealth {
  return {
    reachable: code === 'ok' || code === 'schema_missing' || code === 'functions_missing',
    schema: code === 'ok' || code === 'functions_missing',
    functions: code === 'ok',
    detail: DATABASE_HINTS[code],
    code,
    latencyMs: null,
    ...overrides,
  };
}

/**
 * Fehlerobjekt einer Supabase-Antwort in eine verwertbare Meldung uebersetzen.
 *
 * Klingt trivial, war aber die Ursache einer falschen Diagnose: bei
 * `head: true` schickt supabase-js eine HEAD-Anfrage, und HEAD-Antworten haben
 * keinen Body. PostgREST kann seine Fehler-JSON also nicht mitschicken, und
 * postgrest-js liefert `{ message: "" }`. Ein Leerstring ist in JavaScript
 * falsy - `error.message ?? fallback` greift aber nur bei null/undefined.
 * Ergebnis: ein 404 wurde als "Tabelle vorhanden" gelesen.
 */
export function describeProbeError(
  error: { message?: string | null } | null | undefined,
): string | null {
  if (!error) return null;

  const message = (error.message ?? '').trim();
  if (message.length > 0) return message;

  return 'Fehler ohne Meldung (leerer Antwortkoerper, typisch bei HEAD-Anfragen)';
}
