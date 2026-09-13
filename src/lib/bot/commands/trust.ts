import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { addTrustedUser, listTrustedUsers, removeTrustedUser } from '@/lib/db/trust';
import { getUserByLogin } from '@/lib/twitch/helix';
import { appToken } from '@/lib/twitch/tokens';
import { truncate } from '@/lib/util/misc';

/**
 * Verwaltung der Vertrauten.
 *
 * `requiresRealMod` ist hier entscheidend: Vertraute duerfen alle Mod-Befehle
 * nutzen, aber keine weiteren Vertrauten ernennen. Sonst koennte eine einmal
 * vergebene Freischaltung beliebig weitergereicht werden und der Streamer
 * verloere die Kontrolle darueber, wer seine Musik steuert.
 */

function targetLogin(args: string[]): string {
  return (args[0] ?? '').trim().replace(/^@/, '').toLowerCase();
}

/** `!srtrust <name>` – nur echte Mods und der Broadcaster. */
export const trustCommand: CommandSpec = {
  names: ['srtrust', 'trust', 'vertrauen'],
  requiresRealMod: true,
  handler: async (ctx) => {
    const login = targetLogin(ctx.args);
    if (login.length === 0 || !/^[a-z0-9_]{3,25}$/.test(login)) {
      return ctx.tr('trust.usage', { prefix: ctx.settings.command_prefix });
    }

    const token = await appToken();
    if (!token.ok) return ctx.tr('sr.error');

    const user = await getUserByLogin(token.value, login);
    if (!user.ok) return ctx.tr('trust.not_found', { user: login });

    // Der Broadcaster selbst braucht keine Freischaltung.
    if (user.value.id === ctx.channel.twitch_user_id) {
      return ctx.tr('trust.is_mod', { user: user.value.display_name });
    }

    const added = await addTrustedUser({
      channelId: ctx.channel.id,
      twitchUserId: user.value.id,
      twitchLogin: user.value.login,
      displayName: user.value.display_name,
      addedBy: ctx.chatter.login,
    });

    return added
      ? ctx.tr('trust.added', { user: user.value.display_name })
      : ctx.tr('trust.already', { user: user.value.display_name });
  },
};

/** `!sruntrust <name>` – nur echte Mods und der Broadcaster. */
export const untrustCommand: CommandSpec = {
  names: ['sruntrust', 'untrust', 'entziehen'],
  requiresRealMod: true,
  handler: async (ctx) => {
    const login = targetLogin(ctx.args);
    if (login.length === 0) {
      return ctx.tr('trust.usage', { prefix: ctx.settings.command_prefix });
    }

    // Ueber den Login entfernen reicht: er steht zur Anzeige mit in der
    // Tabelle. Wer sich zwischenzeitlich umbenannt hat, laesst sich im
    // Dashboard entfernen.
    const removed = await removeTrustedUser(ctx.channel.id, { twitchLogin: login });

    return removed > 0
      ? ctx.tr('trust.removed', { user: login })
      : ctx.tr('trust.not_listed', { user: login });
  },
};

/** `!srtrusted` – wer ist freigeschaltet? Fuer alle mit Mod-Rechten. */
export const trustedListCommand: CommandSpec = {
  names: ['srtrusted', 'vertraute'],
  modOnly: true,
  handler: async (ctx) => {
    const users = await listTrustedUsers(ctx.channel.id);
    if (users.length === 0) return ctx.tr('trust.list_empty');

    const names = users
      .slice(0, 20)
      .map((user) => `@${user.display_name ?? user.twitch_login}`)
      .join(', ');

    return ctx.tr('trust.list', { names: truncate(names, 380) });
  },
};
