import 'server-only';

import { findCommand } from '@/lib/bot/commands';
import type { Chatter, CommandContext } from '@/lib/bot/context';
import { normalizeLang, translator } from '@/lib/bot/messages';
import { parseCommand } from '@/lib/bot/parse';
import { shouldSendPermissionNotice } from '@/lib/bot/notice';
import { hasModPowers, isRealModerator, type ChatterFlags } from '@/lib/bot/permissions';
import { isTrustedUser } from '@/lib/db/trust';
import type { ChannelRow, RequestSource, SettingsRow } from '@/lib/db/types';
import { replyInChat } from '@/lib/twitch/chat';
import { errorMessage, log } from '@/lib/util/log';
import { settle } from '@/lib/util/result';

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
 * Ergaenzt die Badge-Rechte um die Freischaltung aus der Datenbank.
 *
 * Wer ohnehin Moderator oder Broadcaster ist, braucht die Abfrage nicht -
 * das spart bei jedem Mod-Befehl eine Datenbankrunde. Faellt die Abfrage aus,
 * gilt der Chatter als nicht freigeschaltet: im Zweifel weniger Rechte.
 */
async function resolveTrust(channelId: string, chatter: Chatter): Promise<ChatterFlags> {
  if (!chatter.id || isRealModerator(chatter.flags)) return chatter.flags;

  try {
    const trusted = await isTrustedUser(channelId, chatter.id);
    return trusted ? { ...chatter.flags, isTrusted: true } : chatter.flags;
  } catch (error) {
    log.warn('bot.trust.lookup.failed', { channelId, error: errorMessage(error) });
    return chatter.flags;
  }
}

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

  // Erst jetzt nachschlagen, ob der Chatter freigeschaltet ist: nur fuer
  // erkannte Befehle, und nur wenn es ueberhaupt etwas aendern kann.
  const flags = await resolveTrust(channel.id, chatter);
  const effective: Chatter = { ...chatter, flags };

  const tr = translator(normalizeLang(settings.language));

  // Fehlende Rechte fuehren zu einer kurzen Antwort statt zu Schweigen.
  //
  // Vorher passierte hier gar nichts. Wer !skip tippte und keine Reaktion
  // bekam, konnte nicht erkennen, ob der Bot ausgefallen ist oder ihm nur die
  // Moderatorenrechte fehlen - genau daran ist einmal eine lange Fehlersuche
  // gescheitert. Der Hinweis geht hoechstens einmal pro Minute und Zuschauer
  // raus, damit aus einem Troll mit zwanzig !skip kein Spamwerkzeug wird.
  const denied = (key: 'perm.mod_only' | 'perm.real_mod_only'): DispatchOutcome => {
    if (!shouldSendPermissionNotice(channel.id, chatter.id)) {
      return { handled: false };
    }

    return {
      handled: false,
      reply: tr(key, {
        user: chatter.displayName || chatter.login,
        prefix: settings.command_prefix,
        command: parsed.name,
      }),
    };
  };

  if (command.requiresRealMod && !isRealModerator(flags)) {
    return await deliver(denied('perm.real_mod_only'));
  }
  if (command.modOnly && !hasModPowers(flags)) {
    return await deliver(denied('perm.mod_only'));
  }

  // Nacharbeit, die ein Befehl anmeldet (siehe CommandContext.defer).
  //
  // Jede Aufgabe wird beim Anmelden sofort mit `settle` umhuellt. Zwischen
  // Anmelden und Abwarten liegt das Senden der Antwort - also echte
  // Netzwerkzeit. Scheitert die Aufgabe in dieser Luecke, haette ihr
  // Versprechen noch keinen Abnehmer, und Node wertet das als unbehandelten
  // Fehler, der die ganze Funktion beendet.
  const deferred: Promise<void>[] = [];

  const context: CommandContext = {
    channel,
    settings,
    chatter: effective,
    args: parsed.args,
    rest: parsed.rest,
    messageId: input.messageId,
    source: input.source ?? 'chat',
    tr,
    defer: (task) => {
      deferred.push(
        settle(task).then((result) => {
          if (result.ok) return;
          log.warn('bot.command.deferred.failed', {
            channelId: channel.id,
            command: parsed.name,
            error: errorMessage(result.error),
          });
        }),
      );
    },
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

  try {
    if (reply && reply.trim().length > 0) {
      await replyInChat(channel, settings, reply, input.messageId);
    }
  } finally {
    // Erst antworten, dann aufraeumen. Keines dieser Versprechen kann
    // ablehnen (siehe oben) - ein Fehler in der Nacharbeit stoert also weder
    // die Antwort noch die uebrige Nacharbeit.
    await Promise.all(deferred);
  }

  return { handled: true, command: parsed.name, reply };

  /** Schickt die Antwort eines Ergebnisses in den Chat, falls es eine gibt. */
  async function deliver(outcome: DispatchOutcome): Promise<DispatchOutcome> {
    if (outcome.reply && outcome.reply.trim().length > 0) {
      await replyInChat(channel, settings, outcome.reply, input.messageId);
    }
    return outcome;
  }
}
