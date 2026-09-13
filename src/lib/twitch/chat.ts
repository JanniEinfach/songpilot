import 'server-only';

import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { sendChatMessage } from '@/lib/twitch/helix';
import { getBotIdentity, getChannelTwitchToken } from '@/lib/twitch/tokens';
import { log } from '@/lib/util/log';

/**
 * Antwortet im Chat des Kanals.
 *
 * Zwei Identitaeten moeglich:
 *  - 'bot' (Standard): der Bot-Account der Instanz. Braucht `channel:bot` vom
 *    Streamer, was beim Login ohnehin mit abgefragt wird.
 *  - 'broadcaster': die Nachricht kommt vom Streamer selbst. Sieht im Chat so
 *    aus, als wuerde er dauernd Songtitel posten - deshalb die Ausnahme.
 *
 * Der Rueckfall vom Bot auf den Streamer ist Absicht und kein Notbehelf: Ohne
 * ihn wuerde eine Instanz ohne verbundenen Bot gar nicht mehr antworten,
 * sobald 'bot' die Voreinstellung ist.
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

  if (settings.sender_identity === 'bot') {
    const bot = await getBotIdentity();
    if (bot.ok) {
      const sent = await sendChatMessage({
        token: bot.value.token,
        broadcasterId: channel.twitch_user_id,
        senderId: bot.value.userId,
        message,
        replyToMessageId: replyToMessageId ?? null,
      });
      if (sent.ok) return true;
      log.warn('chat.bot.send.failed', { channelId: channel.id, error: sent.error });
      // Absichtlicher Fallback auf den Broadcaster-Account.
    } else {
      log.warn('chat.bot.unavailable', { channelId: channel.id, error: bot.error });
    }
  }

  const tokenResult = await getChannelTwitchToken(channel);
  if (!tokenResult.ok) {
    log.warn('chat.token.missing', { channelId: channel.id, error: tokenResult.error });
    return false;
  }

  const sent = await sendChatMessage({
    token: tokenResult.value,
    broadcasterId: channel.twitch_user_id,
    senderId: channel.twitch_user_id,
    message,
    replyToMessageId: replyToMessageId ?? null,
  });

  if (!sent.ok) {
    log.warn('chat.send.failed', { channelId: channel.id, error: sent.error });
    return false;
  }

  return true;
}
