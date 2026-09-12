import type { NextRequest } from 'next/server';

import { env } from '@/env';
import { safeCompare } from '@/lib/crypto';
import { listChannelsForWorker } from '@/lib/db/channels';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Kanal-Liste fuer den IRC-Worker: nur Login + Command-Prefix.
 * Keine Tokens, keine IDs von Zuschauern, nichts Personenbezogenes.
 */
export async function GET(request: NextRequest) {
  const expected = env.internalApiSecret;
  const header = request.headers.get('x-songpilot-secret') ?? '';

  if (!expected || !safeCompare(header, expected)) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }

  try {
    const channels = await listChannelsForWorker();
    return Response.json(
      { ok: true, channels },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const message = errorMessage(error);
    log.error('bot.channels.failed', { error: message });

    // Der Endpunkt ist bereits durch INTERNAL_API_SECRET geschuetzt. Die echte
    // Meldung hier zurueckzugeben spart beim Betrieb eine Log-Suche - ein
    // blankes "internal" kostete oben schon einen Debug-Umweg.
    return Response.json({ ok: false, error: 'internal', detail: message }, { status: 500 });
  }
}
