import { NextResponse } from 'next/server';

import { appUrl, env } from '@/env';
import { readSession } from '@/lib/auth';
import { randomToken } from '@/lib/crypto';
import { saveOAuthState } from '@/lib/db/misc';
import { buildTwitchAuthorizeUrl } from '@/lib/twitch/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Startet die Anmeldung des dedizierten Bot-Accounts.
 *
 * Nur der Betreiber der Instanz darf das. Der Bot schreibt im Namen ALLER
 * Kanaele, die ihn als Absender gewaehlt haben - wer ihn austauschen kann,
 * kann in fremden Chats schreiben. Deshalb ist das hier hart an
 * OWNER_TWITCH_LOGIN gebunden und nicht etwa an "eingeloggt sein".
 *
 * Verwendet bewusst dieselbe Callback-URL wie der normale Login: eine zweite
 * URL muesste man von Hand in der Twitch-Konsole eintragen. Auseinandergehalten
 * werden die beiden Ablaeufe ueber den provider-Wert des States.
 */
export async function GET() {
  try {
    const session = await readSession();
    if (!session) return NextResponse.redirect(`${appUrl()}/login`);

    const owner = env.ownerTwitchLogin;
    if (!owner || session.twitchLogin.toLowerCase() !== owner) {
      log.warn('auth.bot.start.denied', { login: session.twitchLogin });
      return NextResponse.redirect(`${appUrl()}/dashboard?bot=denied`);
    }

    const state = randomToken(24);
    await saveOAuthState({
      state,
      provider: 'twitch-bot',
      channelId: session.channelId,
      redirect: '/dashboard',
    });

    // force_verify erzwingt die Kontoauswahl. Ohne das nimmt Twitch
    // stillschweigend den Account, der im Browser gerade angemeldet ist - und
    // das ist erfahrungsgemaess der eigene, nicht der Bot.
    return NextResponse.redirect(buildTwitchAuthorizeUrl(state, { bot: true, forceVerify: true }));
  } catch (error) {
    log.error('auth.bot.start.failed', { error: errorMessage(error) });
    return NextResponse.redirect(`${appUrl()}/dashboard?bot=error`);
  }
}
