import type { NextRequest } from 'next/server';

import { env } from '@/env';
import { channelsDueForSync, findChannelById, getSettings } from '@/lib/db/channels';
import { cleanupHousekeeping } from '@/lib/db/misc';
import { syncChannel } from '@/lib/player/sync';
import { errorMessage, log } from '@/lib/util/log';
import { safeCompare } from '@/lib/crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_CHANNELS_PER_RUN = 20;

/**
 * Doppelter Boden fuer den Player-Sync.
 *
 * Normalerweise treibt das offene OBS-Overlay den Sync an. Ist es geschlossen
 * (oder OBS neu gestartet), sorgt dieser Minuten-Cron dafuer, dass die Queue
 * trotzdem weiterlaeuft. Es werden nur Kanaele angefasst, bei denen es etwas
 * zu tun gibt (siehe sp_due_for_sync).
 */
export async function GET(request: NextRequest) {
  const secret = env.cronSecret;

  if (secret) {
    const header = request.headers.get('authorization') ?? '';
    const expected = `Bearer ${secret}`;
    if (!safeCompare(header, expected)) {
      return new Response('forbidden', { status: 403 });
    }
  } else if (env.isProduction) {
    // Frueher lief der Endpunkt ohne CRON_SECRET fuer jeden offen - jeder
    // konnte so beliebig oft Spotify- und Datenbankarbeit fuer bis zu 20 Kanaele
    // ausloesen. Im Betrieb lieber gar nicht als ungeschuetzt. Lokal mit
    // `npm run dev` bleibt er ohne Secret aufrufbar.
    log.error('cron.secret.missing');
    return new Response('CRON_SECRET fehlt - siehe docs/SELBST-HOSTEN.md', { status: 503 });
  }

  const started = Date.now();
  let synced = 0;
  const failures: string[] = [];

  try {
    const channelIds = await channelsDueForSync(MAX_CHANNELS_PER_RUN);

    for (const channelId of channelIds) {
      try {
        const channel = await findChannelById(channelId);
        if (!channel) continue;

        const settings = await getSettings(channelId);
        await syncChannel(channel, { force: true, settings });
        synced += 1;
      } catch (error) {
        failures.push(channelId);
        log.warn('cron.sync.channel.failed', { channelId, error: errorMessage(error) });
      }
    }

    await cleanupHousekeeping();
  } catch (error) {
    log.error('cron.sync.failed', { error: errorMessage(error) });
    return Response.json({ ok: false, error: 'internal' }, { status: 500 });
  }

  const result = { ok: true, synced, failed: failures.length, ms: Date.now() - started };
  log.info('cron.sync.done', result);

  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
