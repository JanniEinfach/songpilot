import type { NextRequest } from 'next/server';

import { findChannelByOverlayToken, getSettings } from '@/lib/db/channels';
import { findPlaying, listPending } from '@/lib/db/queue';
import { currentFromSnapshot, toPublicTrack, type PublicState } from '@/lib/player/state';
import { syncChannel } from '@/lib/player/sync';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  // Erlaubt eigene Widgets auf anderen Domains (das Token ist das Geheimnis).
  'Access-Control-Allow-Origin': '*',
};

const FRIENDLY_ERRORS: Record<string, string> = {
  not_connected: 'Spotify ist nicht verbunden.',
  premium_required: 'Spotify Premium erforderlich.',
  no_active_device: 'Kein aktives Spotify-Gerät.',
};

/**
 * Herzstück des Overlays. Der Aufruf erledigt bewusst zwei Dinge gleichzeitig:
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

    const settings = await getSettings(channel.id);
    const { snapshot } = await syncChannel(channel, { settings });

    const [pending, playingItem] = await Promise.all([
      listPending(channel.id, 12),
      findPlaying(channel.id),
    ]);

    const errorCode = snapshot?.error_code ?? null;

    const payload: PublicState = {
      channel: { name: channel.twitch_display_name, login: channel.twitch_login },
      enabled: settings.enabled,
      isPlaying: snapshot?.is_playing ?? false,
      fetchedAt: snapshot ? Date.parse(snapshot.fetched_at) : Date.now(),
      progressMs: snapshot?.progress_ms ?? 0,
      current: currentFromSnapshot(snapshot, playingItem),
      // Der aktuell laufende Eintrag steht nicht mehr in `pending`, deshalb
      // ist das hier wirklich "als nächstes".
      queue: pending.map(toPublicTrack),
      queueLength: pending.length,
      device: snapshot?.device_name ?? null,
      volume: snapshot?.volume_percent ?? null,
      error: errorCode ? (FRIENDLY_ERRORS[errorCode] ?? null) : null,
    };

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
