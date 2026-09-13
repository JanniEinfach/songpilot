import { NextResponse, type NextRequest } from 'next/server';

import { appUrl } from '@/env';
import { setSessionCookie } from '@/lib/auth';
import { encryptSecret } from '@/lib/crypto';
import { ensureSettings, upsertChannelFromTwitch } from '@/lib/db/channels';
import { consumeOAuthState } from '@/lib/db/misc';
import { createSessionToken } from '@/lib/session';
import { ensureSubscriptions } from '@/lib/twitch/eventsub';
import { getSelf } from '@/lib/twitch/helix';
import { refreshLiveStatus } from '@/lib/twitch/live';
import { exchangeTwitchCode } from '@/lib/twitch/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function fail(reason: string): NextResponse {
  return NextResponse.redirect(`${appUrl()}/login?error=${reason}`);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  if (params.get('error')) {
    return fail('denied');
  }

  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) return fail('state');

  try {
    const stored = await consumeOAuthState(state, 'twitch');
    if (!stored) return fail('state');

    const tokens = await exchangeTwitchCode(code);
    if (!tokens.ok) {
      log.warn('auth.twitch.exchange.failed', { error: tokens.error });
      return fail('token');
    }

    const profile = await getSelf(tokens.value.accessToken);
    if (!profile.ok) {
      log.warn('auth.twitch.profile.failed', { error: profile.error });
      return fail('token');
    }

    const channel = await upsertChannelFromTwitch({
      twitchUserId: profile.value.id,
      login: profile.value.login,
      displayName: profile.value.display_name || profile.value.login,
      avatarUrl: profile.value.profile_image_url || null,
      accessTokenEnc: encryptSecret(tokens.value.accessToken),
      refreshTokenEnc: encryptSecret(tokens.value.refreshToken),
      expiresAt: new Date(Date.now() + tokens.value.expiresInSeconds * 1000).toISOString(),
      scopes: tokens.value.scopes,
    });

    const settings = await ensureSettings(channel.id);

    // EventSub-Webhooks anlegen. Scheitert das, bleibt der Login trotzdem
    // gueltig - im Dashboard steht dann ein Hinweis mit Reparatur-Knopf.
    const subscriptions = await ensureSubscriptions(channel, settings);
    if (!subscriptions.ok) {
      log.warn('auth.twitch.eventsub.failed', {
        channelId: channel.id,
        error: subscriptions.error,
      });
    }

    // EventSub liefert nur kuenftige Aenderungen. Wer beim Verbinden bereits
    // live ist, bekaeme sonst nie ein stream.online und bliebe dauerhaft auf
    // "offline" stehen.
    try {
      await refreshLiveStatus(channel, 0);
    } catch (error) {
      log.debug('auth.twitch.live.seed.failed', { error: errorMessage(error) });
    }

    const token = await createSessionToken({
      channelId: channel.id,
      twitchUserId: channel.twitch_user_id,
      twitchLogin: channel.twitch_login,
    });
    await setSessionCookie(token);

    const target = stored.redirect ?? '/dashboard';
    return NextResponse.redirect(`${appUrl()}${target}`);
  } catch (error) {
    log.error('auth.twitch.callback.failed', { error: errorMessage(error) });
    return fail('config');
  }
}
