import { NextResponse, type NextRequest } from 'next/server';

import { appUrl, isTwitchLoginAllowed } from '@/env';
import { setSessionCookie } from '@/lib/auth';
import { encryptSecret } from '@/lib/crypto';
import { ensureSettings, upsertChannelFromTwitch } from '@/lib/db/channels';
import { consumeOAuthState } from '@/lib/db/misc';
import { saveBotAccount } from '@/lib/db/bot-account';
import { env } from '@/env';
import { clearOAuthCookie, oauthCookieName, stateMatchesCookie } from '@/lib/oauth-binding';
import { TWITCH_BOT_SCOPES } from '@/lib/twitch/config';
import { createSessionToken } from '@/lib/session';
import { ensureSubscriptions } from '@/lib/twitch/eventsub';
import { getSelf } from '@/lib/twitch/helix';
import { refreshLiveStatus } from '@/lib/twitch/live';
import { exchangeTwitchCode, revokeTwitchToken } from '@/lib/twitch/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Jede Antwort dieser Route raeumt das State-Cookie wieder ab. */
function finish(response: NextResponse): NextResponse {
  return clearOAuthCookie(response, 'twitch', appUrl().startsWith('https://'));
}

function fail(reason: string): NextResponse {
  return finish(NextResponse.redirect(`${appUrl()}/login?error=${reason}`));
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  if (params.get('error')) {
    return fail('denied');
  }

  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) return fail('state');

  // Nur der Browser, der die Anmeldung gestartet hat, darf sie abschliessen.
  // Sonst liesse sich jemandem eine fremde Rueckleitung unterschieben, und er
  // waere danach im Konto des Angreifers angemeldet (siehe oauth-binding).
  if (!stateMatchesCookie(state, request.cookies.get(oauthCookieName('twitch'))?.value)) {
    log.warn('auth.twitch.state.unbound');
    return fail('state');
  }

  try {
    // Zuerst pruefen, ob das die Anmeldung des Bot-Accounts ist. Beide
    // Ablaeufe teilen sich diese Callback-URL, damit in der Twitch-Konsole
    // keine zweite eingetragen werden muss - unterschieden werden sie am
    // provider des States, der nur einmal verwendbar ist.
    const botState = await consumeOAuthState(state, 'twitch-bot');
    if (botState) return finish(await completeBotLogin(code, botState.channelId));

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

    // Private Instanz: wer nicht auf der Liste steht, bekommt weder Kanal noch
    // Sitzung. Das eben ausgestellte Token wird gleich wieder zurueckgegeben,
    // damit die App nicht in seinen Twitch-Verbindungen haengen bleibt.
    if (!isTwitchLoginAllowed(profile.value.login)) {
      log.warn('auth.twitch.login.not_allowed', { login: profile.value.login });
      await revokeTwitchToken(tokens.value.accessToken).catch(() => undefined);
      return fail('notallowed');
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
    return finish(NextResponse.redirect(`${appUrl()}${target}`));
  } catch (error) {
    log.error('auth.twitch.callback.failed', { error: errorMessage(error) });
    return fail('config');
  }
}

/**
 * Schliesst die Anmeldung des dedizierten Bot-Accounts ab.
 *
 * Hier entsteht bewusst KEINE Sitzung und KEIN Kanal: Der Bot ist ein
 * Werkzeug der Instanz, kein Nutzer. Wer sich hier anmeldet, bekommt dadurch
 * keinerlei Zugriff auf das Dashboard.
 */
async function completeBotLogin(code: string, channelId: string | null): Promise<NextResponse> {
  const tokens = await exchangeTwitchCode(code);
  if (!tokens.ok) {
    log.warn('auth.bot.exchange.failed', { error: tokens.error });
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=token`);
  }

  const profile = await getSelf(tokens.value.accessToken);
  if (!profile.ok) {
    log.warn('auth.bot.profile.failed', { error: profile.error });
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=token`);
  }

  // Fehlende Rechte jetzt melden, nicht erst wenn im Betrieb keine Nachricht
  // mehr ankommt. Twitch gibt stillschweigend weniger Scopes aus, wenn der
  // Nutzer im Dialog etwas abwaehlt.
  const granted = new Set(tokens.value.scopes);
  const missing = TWITCH_BOT_SCOPES.filter((scope) => !granted.has(scope));
  if (missing.length > 0) {
    log.warn('auth.bot.scopes.missing', { missing });
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=scopes`);
  }

  if (!tokens.value.refreshToken) {
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=token`);
  }

  // Sicherheitsnetz gegen den haeufigsten Fehler: versehentlich den eigenen
  // Account statt des Bots autorisieren. Der Betreiber wuerde dann im Namen
  // aller Kanaele unter seinem eigenen Namen schreiben.
  const owner = env.ownerTwitchLogin;
  if (owner && profile.value.login.toLowerCase() === owner) {
    log.warn('auth.bot.is_owner', { login: profile.value.login });
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=owneraccount`);
  }

  await saveBotAccount({
    twitchUserId: profile.value.id,
    twitchLogin: profile.value.login,
    displayName: profile.value.display_name || profile.value.login,
    accessTokenEnc: encryptSecret(tokens.value.accessToken),
    refreshTokenEnc: encryptSecret(tokens.value.refreshToken) ?? '',
    tokenExpiresAt: new Date(Date.now() + tokens.value.expiresInSeconds * 1000).toISOString(),
    scopes: tokens.value.scopes,
    connectedBy: channelId,
  });

  log.info('auth.bot.connected', { login: profile.value.login });
  return NextResponse.redirect(`${appUrl()}/dashboard?bot=ok`);
}
