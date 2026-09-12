/**
 * Ersatz fuer das Paket `server-only` in Tests.
 *
 * Das echte Paket wirft beim Import ausserhalb einer Server-Umgebung - genau
 * dafuer ist es da. In Vitest wollen wir serverseitige Module aber pruefen
 * koennen, deshalb dieser leere Platzhalter (siehe vitest.config.ts).
 */
export {};
