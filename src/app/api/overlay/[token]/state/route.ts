import type { NextRequest } from 'next/server';

import { findChannelByOverlayToken, getSettings } from '@/lib/db/channels';
import { buildPublicState } from '@/lib/player/public-state';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  // Erlaubt eigene Widgets auf anderen Domains (das Token ist das Geheimnis).
  'Access-Control-Allow-Origin': '*',
};

/**
 * Herzstueck des Overlays. Der Aufruf erledigt bewusst zwei Dinge gleichzeitig:
 * Zustand ausliefern UND den Player-Sync antreiben. Solange das Overlay in OBS
 * offen ist, braucht die Anwendung damit keinen eigenen Worker.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;

  try {
    const channel = await findChannelByOverlayToken(token);
    if (!channel) {
      return new Response(JSON.stringify({ error: 'unknown_token' }), {
        status: 404,
        headers: NO_STORE,
      });
    }

    // Einstellungen und Player-Stand gleichzeitig holen (siehe buildPublicState).
    const payload = await buildPublicState(channel, getSettings(channel.id));

    return new Response(JSON.stringify(payload), { status: 200, headers: NO_STORE });
  } catch (error) {
    log.error('overlay.state.failed', { error: errorMessage(error) });
    return new Response(JSON.stringify({ error: 'internal' }), {
      status: 500,
      headers: NO_STORE,
    });
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    },
  });
}
