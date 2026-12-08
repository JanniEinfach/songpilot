import type { NextRequest } from 'next/server';

import { appUrl, configReport, env, hasPlatformSpotifyApp } from '@/env';
import { checkDatabase } from '@/lib/db/health';
import { readSchemaInventory } from '@/lib/db/inventory';
import { checkBot } from '@/lib/twitch/bot-health';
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
export async function GET(request: NextRequest) {
  // ?deep=1 fragt zusaetzlich das Schema ab (ein Request an PostgREST) und
  // listet genau auf, welche Tabellen oder Funktionen fehlen.
  const deep = request.nextUrl.searchParams.get('deep') === '1';

  const report = configReport();
  const missing = report.filter((entry) => !entry.ok).map((entry) => entry.key);
  const database = await checkDatabase();

  const inventory = deep ? await readSchemaInventory() : null;

  // Nur bei ?deep=1: die Pruefung loest ein echtes Token ein und spricht
  // dafuer mit Twitch. Das gehoert nicht in einen Aufruf, der alle paar
  // Sekunden von einer Ueberwachung kommen kann.
  const bot = deep ? await checkBot() : null;
  const ready = missing.length === 0 && database.code === 'ok';

  const nextSteps: string[] = [];
  if (missing.length > 0) {
    nextSteps.push(`Fehlende Umgebungsvariablen setzen: ${missing.join(', ')}`);
  }
  if (database.code !== 'ok') {
    nextSteps.push(database.detail ?? 'Datenbank pruefen.');
  }
  if (inventory?.error) {
    nextSteps.push(`Schema-Auskunft nicht verwertbar: ${inventory.error}`);
  } else if (inventory && !inventory.ok) {
    if (inventory.tables.missing.length > 0) {
      nextSteps.push(`Fehlende Tabellen: ${inventory.tables.missing.join(', ')}`);
    }
    if (inventory.functions.missing.length > 0) {
      nextSteps.push(`Fehlende Funktionen: ${inventory.functions.missing.join(', ')}`);
    }
  }
  if (bot && !bot.ok) {
    nextSteps.push(
      bot.configured
        ? `Bot-Account hinterlegt, aber nicht nutzbar: ${bot.error}`
        : 'Kein Bot-Account verbunden - SongPilot antwortet nicht im Chat. Im Dashboard verbinden.',
    );
  }
  if (ready) {
    nextSteps.push('Alles bereit. Naechster Schritt: /login durchlaufen, dann Spotify verbinden.');
  }

  return Response.json(
    {
      ok: ready,
      env: Object.fromEntries(report.map((entry) => [entry.key, entry.ok])),
      missing,
      ...(bot ? { bot } : {}),
      // Region, in der diese Funktion laeuft (auf Vercel z. B. "fra1"). Lokal
      // gibt es die Variable nicht.
      region: process.env.VERCEL_REGION ?? null,
      database: {
        reachable: database.reachable,
        schema: database.schema,
        functions: database.functions,
        code: database.code,
        detail: database.detail,
        latencyMs: database.latencyMs,
      },
      urls: {
        app: appUrl(),
        eventSubCallback: eventSubCallbackUrl(),
        twitchRedirect: `${appUrl()}/api/auth/twitch/callback`,
        spotifyRedirect: `${appUrl()}/api/auth/spotify/callback`,
      },
      ...(inventory ? { schema: inventory } : {}),
      platformSpotifyApp: hasPlatformSpotifyApp(),
      // Private Instanz (ALLOWED_TWITCH_LOGINS gesetzt)? Nur ja/nein, keine Namen.
      loginRestricted: env.allowedTwitchLogins !== null,
      nextSteps,
      time: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
