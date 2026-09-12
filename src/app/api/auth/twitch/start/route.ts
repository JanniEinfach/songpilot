import { NextResponse, type NextRequest } from 'next/server';

import { appUrl } from '@/env';
import { randomToken } from '@/lib/crypto';
import { saveOAuthState } from '@/lib/db/misc';
import { buildTwitchAuthorizeUrl } from '@/lib/twitch/oauth';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Startet den Twitch-Login. Der State wird serverseitig hinterlegt (CSRF). */
export async function GET(request: NextRequest) {
  try {
    const state = randomToken(24);
    const nextParam = request.nextUrl.searchParams.get('next');

    // Nur interne Ziele erlauben - sonst waere das ein Open-Redirect.
    const redirectTarget =
      nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;

    await saveOAuthState({
      state,
      provider: 'twitch',
      channelId: null,
      redirect: redirectTarget,
    });

    return NextResponse.redirect(buildTwitchAuthorizeUrl(state));
  } catch (error) {
    const message = errorMessage(error);
    log.error('auth.twitch.start.failed', { error: message });

    // Zwischen "Secret fehlt" und "Datenbank/Migrationen fehlen" unterscheiden -
    // sonst steht man vor einem nutzlosen "error=config".
    const reason = /DB-Fehler|does not exist|schema cache/i.test(message) ? 'database' : 'config';
    return NextResponse.redirect(`${appUrl()}/login?error=${reason}`);
  }
}
