import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { findChannelById } from '@/lib/db/channels';
import { endCoop, findCoopSession } from '@/lib/db/coop';

/**
 * Gemeinsame Song-Requests im Chat.
 *
 * Eingeladen und zugestimmt wird im Dashboard - das braucht einen angemeldeten
 * Account auf beiden Seiten. Im Chat gibt es nur zwei Dinge, die man mitten im
 * Stream wirklich braucht: nachsehen, ob es laeuft, und es sofort abschalten
 * koennen, ohne erst den Browser zu suchen.
 */

async function partnerName(channelId: string | undefined): Promise<string> {
  if (!channelId) return 'unbekannt';
  const channel = await findChannelById(channelId);
  return channel?.twitch_display_name || channel?.twitch_login || 'unbekannt';
}

/** `!coop` – zeigt, ob gerade gemeinsam gewuenscht wird. */
export const coopStatusCommand: CommandSpec = {
  names: ['coop', 'srcoop', 'gemeinsam'],
  handler: async (ctx) => {
    const session = await findCoopSession(ctx.channel.id);
    if (!session) return ctx.tr('coop.status_off');

    const partner = await partnerName(session.partnerChannelId);

    return session.active
      ? ctx.tr('coop.status_active', { partner })
      : ctx.tr('coop.status_pending', { partner });
  },
};

/**
 * `!coopoff` – beendet die Kopplung sofort, fuer beide Seiten.
 *
 * Bewusst auch fuer Moderatoren: Wenn im Partnerchat etwas aus dem Ruder
 * laeuft, muss das jemand stoppen koennen, ohne auf den Streamer zu warten.
 */
export const coopOffCommand: CommandSpec = {
  names: ['coopoff', 'srcoopoff', 'gemeinsamaus'],
  modOnly: true,
  handler: async (ctx) => {
    const session = await findCoopSession(ctx.channel.id);
    if (!session) return ctx.tr('coop.ended_none');

    const partner = await partnerName(session.partnerChannelId);
    const ended = await endCoop(ctx.channel.id);

    return ended > 0 ? ctx.tr('coop.ended', { partner }) : ctx.tr('coop.ended_none');
  },
};
