import 'server-only';

import { env } from '@/env';
import { readBotAccountSummary } from '@/lib/db/bot-account';
import { getBotIdentity } from '@/lib/twitch/tokens';
import { errorMessage } from '@/lib/util/log';

/**
 * Kann SongPilot ueberhaupt im Chat antworten?
 *
 * Seit der Bot-Account der einzige Absender ist, entscheidet diese eine Frage
 * darueber, ob im Chat ueberhaupt etwas ankommt. Vorher war sie von aussen
 * nicht zu beantworten: Ein fehlender Bot aeussert sich nur dadurch, dass
 * nichts passiert - dasselbe Bild wie bei einem Ausfall.
 *
 * Die Pruefung holt bewusst ein echtes Token, statt nur "ist ein Eintrag da"
 * zu melden. Ein hinterlegtes, aber widerrufenes Token sieht sonst genauso
 * gesund aus wie ein funktionierendes.
 */
export type BotHealth = {
  /** Ist ein Bot hinterlegt - egal ob er funktioniert? */
  configured: boolean;
  /** Woher stammt er? */
  source: 'database' | 'environment' | 'none';
  /** Funktioniert er wirklich (Token einloesbar)? */
  ok: boolean;
  /** Twitch-Login des Bots. Oeffentlich, kein Geheimnis. */
  login: string | null;
  error: string | null;
};

export async function checkBot(): Promise<BotHealth> {
  let source: BotHealth['source'] = 'none';
  let login: string | null = null;

  try {
    const stored = await readBotAccountSummary();
    if (stored) {
      source = 'database';
      login = stored.twitch_login;
    } else if (env.botTwitchRefreshToken) {
      source = 'environment';
    }
  } catch (error) {
    return {
      configured: false,
      source: 'none',
      ok: false,
      login: null,
      error: errorMessage(error),
    };
  }

  if (source === 'none') {
    return {
      configured: false,
      source,
      ok: false,
      login: null,
      error: 'Kein Bot-Account verbunden - SongPilot antwortet nicht im Chat.',
    };
  }

  const identity = await getBotIdentity();

  return {
    configured: true,
    source,
    ok: identity.ok,
    login,
    error: identity.ok ? null : identity.error,
  };
}
