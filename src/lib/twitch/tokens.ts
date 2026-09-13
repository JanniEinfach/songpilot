import 'server-only';

import { env } from '@/env';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import {
  findChannelById,
  releaseRefreshLock,
  tryAcquireRefreshLock,
  updateChannel,
} from '@/lib/db/channels';
import type { ChannelRow } from '@/lib/db/types';
import { getAppAccessToken, isTwitchAuthGone, refreshTwitchToken } from '@/lib/twitch/oauth';
import { requestJson } from '@/lib/util/http';
import { log } from '@/lib/util/log';
import { sleep } from '@/lib/util/misc';
import { err, ok, type Result } from '@/lib/util/result';
import { TWITCH_ID_BASE } from '@/lib/twitch/config';

const REFRESH_MARGIN_SECONDS = 120;

function isExpiring(expiresAt: string | null): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return true;
  return parsed - Date.now() < REFRESH_MARGIN_SECONDS * 1000;
}

/**
 * Liefert ein gueltiges Twitch-User-Token fuer den Kanal und erneuert es bei
 * Bedarf. Der Refresh laeuft unter einer DB-Sperre, weil Twitch das alte
 * Refresh-Token beim Rotieren invalidiert - parallele Lambdas wuerden sich
 * sonst gegenseitig aussperren.
 */
export async function getChannelTwitchToken(
  channel: ChannelRow,
): Promise<Result<string, string>> {
  if (!channel.twitch_refresh_token_enc) {
    return err('Twitch-Verbindung fehlt. Bitte im Dashboard neu anmelden.');
  }

  if (!isExpiring(channel.twitch_token_expires_at) && channel.twitch_access_token_enc) {
    const token = decryptSecret(channel.twitch_access_token_enc);
    if (token) return ok(token);
  }

  const gotLock = await tryAcquireRefreshLock(channel.id, 'twitch_refresh_lock_at');

  if (!gotLock) {
    // Eine andere Instanz refresht bereits - kurz warten und neu lesen.
    await sleep(600);
    const fresh = await findChannelById(channel.id);
    const token = fresh?.twitch_access_token_enc ? decryptSecret(fresh.twitch_access_token_enc) : null;
    if (token && !isExpiring(fresh?.twitch_token_expires_at ?? null)) return ok(token);
    return err('Twitch-Token wird gerade erneuert. Bitte nochmal probieren.');
  }

  try {
    const refreshToken = decryptSecret(channel.twitch_refresh_token_enc);
    if (!refreshToken) return err('Twitch-Refresh-Token konnte nicht gelesen werden.');

    const refreshed = await refreshTwitchToken(refreshToken);
    if (!refreshed.ok) {
      // Nur bei einer echten Absage warnen. Ein Twitch-Ausfall (5xx) oder ein
      // Netzwerkfehler darf keine Aufforderung zum Neuverbinden erzeugen -
      // und schon gar nicht eine echte EventSub-Fehlermeldung ueberschreiben.
      if (isTwitchAuthGone(refreshed.error)) {
        log.warn('twitch.token.revoked', { channelId: channel.id, status: refreshed.error.status });
        await updateChannel(channel.id, {
          eventsub_ready: false,
          eventsub_error: 'Twitch-Anmeldung abgelaufen. Bitte neu anmelden.',
        });
        return err('Twitch-Anmeldung abgelaufen. Bitte neu anmelden.');
      }

      log.warn('twitch.token.refresh.failed', {
        channelId: channel.id,
        status: refreshed.error.status,
        error: refreshed.error.message,
      });
      return err(refreshed.error.message);
    }

    await updateChannel(channel.id, {
      twitch_access_token_enc: encryptSecret(refreshed.value.accessToken),
      twitch_refresh_token_enc: encryptSecret(refreshed.value.refreshToken),
      twitch_token_expires_at: new Date(
        Date.now() + refreshed.value.expiresInSeconds * 1000,
      ).toISOString(),
      ...(refreshed.value.scopes.length > 0 ? { twitch_scopes: refreshed.value.scopes } : {}),
    });

    log.info('twitch.token.refreshed', { channelId: channel.id });
    return ok(refreshed.value.accessToken);
  } finally {
    await releaseRefreshLock(channel.id, 'twitch_refresh_lock_at');
  }
}

// ---------------------------------------------------------------------------
// Optionaler dedizierter Bot-Account
// ---------------------------------------------------------------------------

type BotIdentity = { userId: string; login: string; token: string; expiresAt: number };

let botCache: BotIdentity | null = null;

/**
 * Token + User-ID des Bot-Accounts aus BOT_TWITCH_REFRESH_TOKEN.
 * Wird nur benutzt, wenn der Streamer `sender_identity = 'bot'` waehlt.
 */
export async function getBotIdentity(): Promise<Result<{ userId: string; token: string }, string>> {
  if (botCache && botCache.expiresAt > Date.now() + 60_000) {
    return ok({ userId: botCache.userId, token: botCache.token });
  }

  const refreshToken = env.botTwitchRefreshToken;
  if (!refreshToken) return err('Kein Bot-Account konfiguriert (BOT_TWITCH_REFRESH_TOKEN).');

  const refreshed = await refreshTwitchToken(refreshToken);
  if (!refreshed.ok) return err(`Bot-Token-Refresh fehlgeschlagen: ${refreshed.error.message}`);

  const validated = await requestJson<{ user_id: string; login: string }>(
    `${TWITCH_ID_BASE}/validate`,
    { headers: { Authorization: `OAuth ${refreshed.value.accessToken}` } },
  );

  if (!validated.ok || !validated.value) {
    return err('Bot-Token konnte nicht validiert werden.');
  }

  botCache = {
    userId: validated.value.user_id,
    login: validated.value.login,
    token: refreshed.value.accessToken,
    expiresAt: Date.now() + refreshed.value.expiresInSeconds * 1000,
  };

  return ok({ userId: botCache.userId, token: botCache.token });
}

/** Bequemer Zugriff fuer EventSub-Verwaltung. */
export async function appToken(): Promise<Result<string, string>> {
  return getAppAccessToken();
}
