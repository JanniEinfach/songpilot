import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { addRequest } from '@/lib/bot/request';

/** `!sr <Song oder Spotify-Link>` – Kernbefehl. */
export const songRequestCommand: CommandSpec = {
  names: ['sr', 'songrequest', 'request', 'songwunsch', 'addsong'],
  handler: async (ctx) => {
    const outcome = await addRequest({
      channel: ctx.channel,
      settings: ctx.settings,
      chatter: ctx.chatter,
      input: ctx.rest,
      source: ctx.source,
      tr: ctx.tr,
    });

    // Playlist, Player-Anstoss und Protokoll laufen weiter, waehrend die
    // Antwort schon unterwegs ist.
    ctx.defer(outcome.settled);

    return outcome.reply;
  },
};
