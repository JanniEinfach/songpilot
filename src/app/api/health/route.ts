import { configReport, hasPlatformSpotifyApp } from '@/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Konfigurationscheck ohne Geheimnisse: zeigt nur, WELCHE Variablen gesetzt
 * sind - niemals deren Werte. Praktisch nach dem ersten Deploy.
 */
export async function GET() {
  const report = configReport();
  const missing = report.filter((entry) => !entry.ok).map((entry) => entry.key);

  return Response.json(
    {
      ok: missing.length === 0,
      env: Object.fromEntries(report.map((entry) => [entry.key, entry.ok])),
      platformSpotifyApp: hasPlatformSpotifyApp(),
      missing,
      time: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
