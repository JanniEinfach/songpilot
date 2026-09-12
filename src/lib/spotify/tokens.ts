import 'server-only';

import { decryptSecret, encryptSecret } from '@/lib/crypto';
import {
  findChannelById,
  releaseRefreshLock,
  tryAcquireRefreshLock,
  updateChannel,
} from '@/lib/db/channels';
import type { ChannelRow } from '@/lib/db/types';
import { refreshSpotifyToken, spotifyAppFor } from '@/lib/spotify/oauth';
import { log } from '@/lib/util/log';
import { sleep } from '@/lib/util/misc';
import { err, ok, type Result } from '@/lib/util/result';

const REFRESH_MARGIN_SECONDS = 90;

function isExpiring(expiresAt: string | null): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return true;
  return parsed - Date.now() < REFRESH_MARGIN_SECONDS * 1000;
}

/** Gueltiges Spotify-Access-Token fuer den Kanal (mit Refresh + Sperre). */
export async function getSpotifyToken(channel: ChannelRow): Promise<Result<string, string>> {
  if (!channel.spotify_refresh_token_enc) {
    return err('Spotify ist fuer diesen Kanal nicht verbunden.');
  }

  if (!isExpiring(channel.spotify_token_expires_at) && channel.spotify_access_token_enc) {
    const token = decryptSecret(channel.spotify_access_token_enc);
    if (token) return ok(token);
  }

  const app = spotifyAppFor(channel);
  if (!app.ok) return err(app.error);

  const gotLock = await tryAcquireRefreshLock(channel.id, 'spotify_refresh_lock_at');

  if (!gotLock) {
    await sleep(600);
    const fresh = await findChannelById(channel.id);
    const token = fresh?.spotify_access_token_enc
      ? decryptSecret(fresh.spotify_access_token_enc)
      : null;
    if (token && !isExpiring(fresh?.spotify_token_expires_at ?? null)) return ok(token);
    return err('Spotify-Token wird gerade erneuert. Bitte nochmal probieren.');
  }

  try {
    const refreshToken = decryptSecret(channel.spotify_refresh_token_enc);
    if (!refreshToken) return err('Spotify-Refresh-Token konnte nicht gelesen werden.');

    const refreshed = await refreshSpotifyToken(
      refreshToken,
      app.value.clientId,
      app.value.clientSecret,
    );

    if (!refreshed.ok) {
      log.warn('spotify.refresh.failed', { channelId: channel.id, error: refreshed.error });
      return err(refreshed.error);
    }

    await updateChannel(channel.id, {
      spotify_access_token_enc: encryptSecret(refreshed.value.accessToken),
      spotify_refresh_token_enc: encryptSecret(refreshed.value.refreshToken),
      spotify_token_expires_at: new Date(
        Date.now() + refreshed.value.expiresInSeconds * 1000,
      ).toISOString(),
    });

    return ok(refreshed.value.accessToken);
  } finally {
    await releaseRefreshLock(channel.id, 'spotify_refresh_lock_at');
  }
}

/** Trennt Spotify vom Kanal (Tokens loeschen). */
export async function disconnectSpotify(channelId: string): Promise<void> {
  await updateChannel(channelId, {
    spotify_user_id: null,
    spotify_display_name: null,
    spotify_product: null,
    spotify_access_token_enc: null,
    spotify_refresh_token_enc: null,
    spotify_token_expires_at: null,
  });
}
