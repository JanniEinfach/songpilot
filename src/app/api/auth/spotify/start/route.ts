import { NextResponse, type NextRequest } from 'next/server';

import { appUrl } from '@/env';
import { readSession } from '@/lib/auth';
import { randomToken } from '@/lib/crypto';
import { findChannelById } from '@/lib/db/channels';
import { saveOAuthState } from '@/lib/db/misc';
import { canonicalStartUrl, setOAuthCookie } from '@/lib/oauth-binding';
import { buildSpotifyAuthorizeUrl, spotifyAppFor } from '@/lib/spotify/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Startet die Spotify-Verknuepfung fuer den eingeloggten Kanal. */
export async function GET(request: NextRequest) {
  const canonical = canonicalStartUrl(request.url, appUrl());
  if (canonical) return NextResponse.redirect(canonical);

  try {
    const session = await readSession();
    if (!session) return NextResponse.redirect(`${appUrl()}/login`);

    const channel = await findChannelById(session.channelId);
    if (!channel) return NextResponse.redirect(`${appUrl()}/login?error=session`);

    const app = spotifyAppFor(channel);
    if (!app.ok) {
      return NextResponse.redirect(`${appUrl()}/dashboard?spotify=noapp`);
    }

    const state = randomToken(24);
    await saveOAuthState({
      state,
      provider: 'spotify',
      channelId: channel.id,
      redirect: '/dashboard',
    });

    return setOAuthCookie(
      NextResponse.redirect(buildSpotifyAuthorizeUrl(app.value.clientId, state)),
      'spotify',
      state,
      appUrl().startsWith('https://'),
    );
  } catch (error) {
    log.error('auth.spotify.start.failed', { error: errorMessage(error) });
    return NextResponse.redirect(`${appUrl()}/dashboard?spotify=error`);
  }
}
