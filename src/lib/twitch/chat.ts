import 'server-only';

import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { sendChatMessage } from '@/lib/twitch/helix';
import { getBotIdentity } from '@/lib/twitch/tokens';
import { log } from '@/lib/util/log';

/**
 * Antwortet im Chat des Kanals - ausschliesslich unter dem Bot-Account.
 *
 * Es gibt bewusst KEINEN Rueckfall auf den Account des Streamers. Ein
 * Song-Request-Bot, der unter dessen Namen schreibt, sieht im Chat so aus, als
 * wuerde der Streamer selbst dauernd Songtitel posten. Als stiller Rueckfall
 * waere das sogar noch schlechter: Genau dann faellt es niemandem auf.
 *
 * Der Bot braucht dafuer nichts weiter zu tun - kein Beitreten, kein Einladen.
 * Twitch laesst ihn in jedem Kanal schreiben, der beim Login `channel:bot`
 * erteilt hat, und das fragt SongPilot ohnehin immer mit ab.
 *
 * Ist kein Bot verbunden, bleibt der Chat still. Das ist die sichtbare Folge
 * einer fehlenden Einrichtung und keine Panne - das Dashboard sagt es deutlich.
 *
 * Fehler werden geloggt, aber nicht weitergeworfen: eine nicht zustellbare
 * Chat-Antwort darf niemals einen Song-Request kippen.
 */
export async function replyInChat(
  channel: ChannelRow,
  settings: SettingsRow,
  message: string,
  replyToMessageId?: string | null,
): Promise<boolean> {
  if (settings.reply_mode === 'silent') return false;
  if (message.trim().length === 0) return false;

  const bot = await getBotIdentity();
  if (!bot.ok) {
    log.warn('chat.bot.unavailable', { channelId: channel.id, error: bot.error });
    return false;
  }

  const sent = await sendChatMessage({
    token: bot.value.token,
    broadcasterId: channel.twitch_user_id,
    senderId: bot.value.userId,
    message,
    replyToMessageId: replyToMessageId ?? null,
  });

  if (!sent.ok) {
    // Haeufigste Ursachen: der Kanal hat `channel:bot` nicht erteilt (dann hilft
    // eine neue Anmeldung), oder der Chat laesst gerade nur Follower bzw.
    // Abonnenten schreiben (dann hilft, den Bot zum Moderator zu machen).
    log.warn('chat.send.failed', {
      channelId: channel.id,
      bot: bot.value.userId,
      error: sent.error,
    });
    return false;
  }

  return true;
}
