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
    log.error('bot.channels.failed', { error: errorMessage(error) });
    return Response.json({ ok: false, error: 'internal' }, { status: 500 });
  }
}
