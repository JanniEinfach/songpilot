import { appUrl, configReport, hasPlatformSpotifyApp } from '@/env';
import { checkDatabase } from '@/lib/db/health';
import { eventSubCallbackUrl } from '@/lib/twitch/eventsub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Selbstdiagnose ohne Geheimnisse.
 *
 * Zeigt, WELCHE Variablen gesetzt sind - niemals deren Werte - und prueft
 * zusaetzlich die Datenbank. Das ist der erste Ort, an dem man nach einem
 * Deployment nachsieht: "error=config" auf der Login-Seite sagt sonst nicht,
 * ob ein Secret fehlt, der Key abgelehnt wird oder nur die Migrationen fehlen.
 */
export async function GET() {
  const report = configReport();
  const missing = report.filter((entry) => !entry.ok).map((entry) => entry.key);
  const database = await checkDatabase();

  const ready = missing.length === 0 && database.code === 'ok';

  const nextSteps: string[] = [];
  if (missing.length > 0) {
    nextSteps.push(`Fehlende Umgebungsvariablen setzen: ${missing.join(', ')}`);
  }
  if (database.code !== 'ok') {
    nextSteps.push(database.detail ?? 'Datenbank pruefen.');
  }
  if (ready) {
    nextSteps.push('Alles bereit. Naechster Schritt: /login durchlaufen, dann Spotify verbinden.');
  }

  return Response.json(
    {
      ok: ready,
      env: Object.fromEntries(report.map((entry) => [entry.key, entry.ok])),
      missing,
      database: {
        reachable: database.reachable,
        schema: database.schema,
        functions: database.functions,
        code: database.code,
        detail: database.detail,
      },
      urls: {
        app: appUrl(),
        eventSubCallback: eventSubCallbackUrl(),
        twitchRedirect: `${appUrl()}/api/auth/twitch/callback`,
        spotifyRedirect: `${appUrl()}/api/auth/spotify/callback`,
      },
      platformSpotifyApp: hasPlatformSpotifyApp(),
      nextSteps,
      time: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
