import 'server-only';

import { findCommand } from '@/lib/bot/commands';
import type { Chatter, CommandContext } from '@/lib/bot/context';
import { normalizeLang, translator } from '@/lib/bot/messages';
import { parseCommand } from '@/lib/bot/parse';
import { isModerator } from '@/lib/bot/permissions';
import type { ChannelRow, RequestSource, SettingsRow } from '@/lib/db/types';
import { replyInChat } from '@/lib/twitch/chat';
import { errorMessage, log } from '@/lib/util/log';

export type DispatchInput = {
  channel: ChannelRow;
  settings: SettingsRow;
  chatter: Chatter;
  message: string;
  messageId: string | null;
  source?: RequestSource;
};

export type DispatchOutcome = {
  handled: boolean;
  command?: string;
  reply?: string | null;
};

/**
 * Nimmt eine Chat-Nachricht, findet den passenden Command, prueft Rechte,
 * fuehrt ihn aus und schickt die Antwort in den Chat.
 *
 * Unbekannte Commands werden bewusst ignoriert (kein "unknown command"-Spam):
 * in den meisten Kanaelen laufen noch andere Bots mit demselben Prefix.
 */
export async function dispatchMessage(input: DispatchInput): Promise<DispatchOutcome> {
  const { channel, settings, chatter } = input;

  const parsed = parseCommand(input.message, settings.command_prefix);
  if (!parsed) return { handled: false };

  const command = findCommand(parsed.name);
  if (!command) return { handled: false };

  if (command.modOnly && !isModerator(chatter.flags)) {
    return { handled: false };
  }

  const tr = translator(normalizeLang(settings.language));

  const context: CommandContext = {
    channel,
    settings,
    chatter,
    args: parsed.args,
    rest: parsed.rest,
    messageId: input.messageId,
    source: input.source ?? 'chat',
    tr,
  };

  let reply: string | null = null;
  try {
    reply = await command.handler(context);
  } catch (error) {
    log.error('bot.command.failed', {
      channelId: channel.id,
      command: parsed.name,
      error: errorMessage(error),
    });
    reply = tr('sr.error');
  }

  if (reply && reply.trim().length > 0) {
    await replyInChat(channel, settings, reply, input.messageId);
  }

  return { handled: true, command: parsed.name, reply };
}
