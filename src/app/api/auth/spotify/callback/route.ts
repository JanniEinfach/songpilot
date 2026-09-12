import { NextResponse, type NextRequest } from 'next/server';

import { appUrl } from '@/env';
import { encryptSecret } from '@/lib/crypto';
import { findChannelById, updateChannel } from '@/lib/db/channels';
import { consumeOAuthState } from '@/lib/db/misc';
import { getSpotifyProfile } from '@/lib/spotify/api';
import { exchangeSpotifyCode, spotifyAppFor } from '@/lib/spotify/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function back(status: string): NextResponse {
  return NextResponse.redirect(`${appUrl()}/dashboard?spotify=${status}`);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  if (params.get('error')) return back('denied');

  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) return back('state');

  try {
    const stored = await consumeOAuthState(state, 'spotify');
    if (!stored?.channelId) return back('state');

    const channel = await findChannelById(stored.channelId);
    if (!channel) return back('state');

    const app = spotifyAppFor(channel);
    if (!app.ok) return back('noapp');

    const tokens = await exchangeSpotifyCode(code, app.value.clientId, app.value.clientSecret);
    if (!tokens.ok) {
      log.warn('auth.spotify.exchange.failed', { channelId: channel.id, error: tokens.error });
      return back('token');
    }

    const saved = await updateChannel(channel.id, {
      spotify_access_token_enc: encryptSecret(tokens.value.accessToken),
      spotify_refresh_token_enc: encryptSecret(tokens.value.refreshToken),
      spotify_token_expires_at: new Date(
        Date.now() + tokens.value.expiresInSeconds * 1000,
      ).toISOString(),
    });

    // Profil holen, um Premium-Status und Anzeigenamen zu speichern.
    const profile = await getSpotifyProfile(saved);
    if (profile.ok) {
      await updateChannel(channel.id, {
        spotify_user_id: profile.value.id,
        spotify_display_name: profile.value.display_name,
        spotify_product: profile.value.product,
      });

      if (profile.value.product !== 'premium') {
        return back('nopremium');
      }
    }

    return back('ok');
  } catch (error) {
    log.error('auth.spotify.callback.failed', { error: errorMessage(error) });
    return back('error');
  }
}
