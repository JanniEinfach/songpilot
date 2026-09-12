import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import {
  findPlaying,
  listPending,
  listRecentlyPlayed,
  listUserPending,
  readNowPlaying,
  removeLastOfUser,
} from '@/lib/db/queue';
import { syncChannel } from '@/lib/player/sync';
import { formatDuration, truncate } from '@/lib/util/misc';

const MAX_LIST_ENTRIES = 5;

/** `!song` – was laeuft gerade? */
export const nowPlayingCommand: CommandSpec = {
  names: ['song', 'np', 'nowplaying', 'current', 'läuft', 'laeuft'],
  handler: async (ctx) => {
    // Kein `force`: der Cache ist maximal wenige Sekunden alt.
    const { snapshot } = await syncChannel(ctx.channel, { settings: ctx.settings });
    const state = snapshot ?? (await readNowPlaying(ctx.channel.id));

    if (!state?.track_name) return ctx.tr('np.nothing');

    const playing = await findPlaying(ctx.channel.id);
    const requester = playing?.requested_by_name ?? state.requested_by_name;

    return ctx.tr('np.playing', {
      title: state.track_name,
      artist: state.artist_names ?? '',
      elapsed: formatDuration(state.progress_ms ?? 0),
      duration: formatDuration(state.duration_ms ?? 0),
      requester: requester ? ctx.tr('np.requested_by', { user: requester }) : '',
    });
  },
};

/** `!queue` – die naechsten Songs. */
export const queueCommand: CommandSpec = {
  names: ['queue', 'q', 'songs', 'warteschlange'],
  handler: async (ctx) => {
    const pending = await listPending(ctx.channel.id, 25);

    if (pending.length === 0) {
      return ctx.tr('queue.empty', { prefix: ctx.settings.command_prefix });
    }

    const shown = pending.slice(0, MAX_LIST_ENTRIES);
    const items = shown
      .map(
        (item, index) =>
          `${index + 1}. ${truncate(item.track_name, 40)} – ${truncate(item.artist_names, 28)}` +
          (item.requested_by_name ? ` (@${item.requested_by_name})` : ''),
      )
      .join(' · ');

    const remaining = pending.length - shown.length;
    const more = remaining > 0 ? ctx.tr('queue.more', { count: remaining }) : '';

    return ctx.tr('queue.list', { items: items + more });
  },
};

/** `!mysongs` – eigene Eintraege mit Position. */
export const mySongsCommand: CommandSpec = {
  names: ['mysongs', 'meinesongs', 'meinsong', 'mysong'],
  handler: async (ctx) => {
    if (!ctx.chatter.id) return null;

    const [pending, mine] = await Promise.all([
      listPending(ctx.channel.id, 60),
      listUserPending(ctx.channel.id, ctx.chatter.id),
    ]);

    if (mine.length === 0) {
      return ctx.tr('mysongs.none', { user: ctx.chatter.displayName || ctx.chatter.login });
    }

    const items = mine
      .map((item) => {
        const position = pending.findIndex((entry) => entry.id === item.id) + 1;
        const label = truncate(item.track_name, 34);
        return position > 0 ? `#${position} ${label}` : label;
      })
      .slice(0, MAX_LIST_ENTRIES)
      .join(' · ');

    return ctx.tr('mysongs.list', {
      user: ctx.chatter.displayName || ctx.chatter.login,
      items,
    });
  },
};

/** `!wrongsong` – eigenen letzten Wunsch zuruecknehmen. */
export const wrongSongCommand: CommandSpec = {
  names: ['wrongsong', 'oops', 'unrequest', 'removesong', 'srremove'],
  handler: async (ctx) => {
    if (!ctx.chatter.id) return null;

    const removed = await removeLastOfUser(ctx.channel.id, ctx.chatter.id);
    if (!removed) {
      return ctx.tr('remove.none', { user: ctx.chatter.displayName || ctx.chatter.login });
    }

    return ctx.tr('remove.done', { title: removed.track_name });
  },
};

/** `!lastsong` – was lief davor? */
export const lastSongCommand: CommandSpec = {
  names: ['lastsong', 'prevsong', 'davor'],
  handler: async (ctx) => {
    const history = await listRecentlyPlayed(ctx.channel.id, 2);
    const playing = await findPlaying(ctx.channel.id);
    const previous = history.find((item) => item.id !== playing?.id);

    if (!previous) return ctx.tr('np.nothing');

    return ctx.tr('np.last', {
      title: previous.track_name,
      artist: previous.artist_names,
    });
  },
};
