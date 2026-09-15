import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { hasModPowers } from '@/lib/bot/permissions';
import { updateSettings } from '@/lib/db/channels';
import { addBlock, removeBlockByValue } from '@/lib/db/misc';
import { clearQueue, findPlaying } from '@/lib/db/queue';
import type { BlockKind } from '@/lib/db/types';
import { log } from '@/lib/util/log';
import { clampInt } from '@/lib/util/misc';

/**
 * Haelt fest, WER die Song-Requests an- oder abgeschaltet hat.
 *
 * Nach einem Vorfall ergaenzt, bei dem die Requests mitten im Stream aus
 * waren und sich hinterher nicht mehr rekonstruieren liess, ob das ein
 * Chat-Befehl oder ein Klick im Dashboard war. Die Datenbank speichert nur
 * den Zustand, nicht seine Herkunft.
 */
function logToggle(
  ctx: Parameters<CommandSpec['handler']>[0],
  enabled: boolean,
  command: string,
): void {
  log.info('settings.enabled.changed', {
    channelId: ctx.channel.id,
    enabled,
    via: `chat:${command}`,
    by: ctx.chatter.login,
  });
}

/** `!sron` / `!sroff` / `!srtoggle` */
export const srOnCommand: CommandSpec = {
  names: ['sron', 'songrequestson'],
  modOnly: true,
  handler: async (ctx) => {
    await updateSettings(ctx.channel.id, { enabled: true });
    logToggle(ctx, true, 'sron');
    return ctx.tr('toggle.on');
  },
};

export const srOffCommand: CommandSpec = {
  names: ['sroff', 'songrequestsoff'],
  modOnly: true,
  handler: async (ctx) => {
    await updateSettings(ctx.channel.id, { enabled: false });
    logToggle(ctx, false, 'sroff');
    return ctx.tr('toggle.off');
  },
};

export const srToggleCommand: CommandSpec = {
  names: ['srtoggle'],
  modOnly: true,
  handler: async (ctx) => {
    const next = !ctx.settings.enabled;
    await updateSettings(ctx.channel.id, { enabled: next });
    logToggle(ctx, next, 'srtoggle');
    return next ? ctx.tr('toggle.on') : ctx.tr('toggle.off');
  },
};

/** `!clearqueue` */
export const clearQueueCommand: CommandSpec = {
  names: ['clearqueue', 'srclear', 'queueclear'],
  modOnly: true,
  handler: async (ctx) => {
    const count = await clearQueue(ctx.channel.id, 'mod');
    return ctx.tr('clear.done', { count });
  },
};

const BLOCK_KINDS: Record<string, BlockKind> = {
  song: 'track',
  track: 'track',
  artist: 'artist',
  künstler: 'artist',
  kuenstler: 'artist',
  user: 'user',
  nutzer: 'user',
  word: 'word',
  wort: 'word',
};

/**
 * `!srblock song` blockt den laufenden Song.
 * `!srblock artist` blockt dessen Interpreten.
 * `!srblock user <name>` sperrt einen Zuschauer.
 * `!srblock word <wort>` filtert nach Text.
 */
export const blockCommand: CommandSpec = {
  names: ['srblock', 'blocksong', 'bansong'],
  modOnly: true,
  handler: async (ctx) => {
    const kindRaw = (ctx.args[0] ?? '').toLowerCase();
    const kind = BLOCK_KINDS[kindRaw];
    if (!kind) return ctx.tr('block.usage', { prefix: ctx.settings.command_prefix });

    const value = ctx.args.slice(1).join(' ').trim();

    if (kind === 'track' || kind === 'artist') {
      // Ohne Argument: den laufenden Song bzw. Interpreten sperren.
      const playing = await findPlaying(ctx.channel.id);
      if (value.length === 0) {
        if (!playing) return ctx.tr('skip.nothing');
        if (kind === 'track') {
          await addBlock(ctx.channel.id, 'track', playing.track_id, playing.track_name);
          return ctx.tr('block.added', { value: playing.track_name });
        }
        // Interpreten-IDs stehen in der Queue nicht, daher als Wortfilter.
        await addBlock(ctx.channel.id, 'word', playing.artist_names, playing.artist_names);
        return ctx.tr('block.added', { value: playing.artist_names });
      }

      await addBlock(ctx.channel.id, 'word', value, value);
      return ctx.tr('block.added', { value });
    }

    if (value.length === 0) return ctx.tr('block.usage', { prefix: ctx.settings.command_prefix });

    const clean = value.replace(/^@/, '');
    await addBlock(ctx.channel.id, kind, clean, clean);
    return ctx.tr('block.added', { value: clean });
  },
};

export const unblockCommand: CommandSpec = {
  names: ['srunblock', 'unbansong'],
  modOnly: true,
  handler: async (ctx) => {
    const kindRaw = (ctx.args[0] ?? '').toLowerCase();
    const kind = BLOCK_KINDS[kindRaw];
    const value = ctx.args.slice(1).join(' ').trim().replace(/^@/, '');

    if (!kind || value.length === 0) {
      return ctx.tr('block.usage', { prefix: ctx.settings.command_prefix });
    }

    let removed = await removeBlockByValue(ctx.channel.id, kind, value);
    if (removed === 0 && (kind === 'artist' || kind === 'track')) {
      removed = await removeBlockByValue(ctx.channel.id, 'word', value);
    }

    return removed > 0 ? ctx.tr('block.removed', { value }) : ctx.tr('block.none', { value });
  },
};

const LIMIT_KEYS = {
  user: { column: 'max_requests_per_user', min: 0, max: 50 },
  queue: { column: 'max_queue_length', min: 0, max: 500 },
  cooldown: { column: 'cooldown_seconds', min: 0, max: 3600 },
  length: { column: 'max_song_seconds', min: 30, max: 3600 },
  duplicate: { column: 'duplicate_window_minutes', min: 0, max: 10080 },
  votes: { column: 'vote_skip_votes', min: 1, max: 1000 },
} as const;

/** `!srlimit user 3` etc. – nur Broadcaster/Mods. */
export const limitCommand: CommandSpec = {
  names: ['srlimit', 'srset'],
  modOnly: true,
  handler: async (ctx) => {
    const key = (ctx.args[0] ?? '').toLowerCase() as keyof typeof LIMIT_KEYS;
    const spec = LIMIT_KEYS[key];
    const raw = ctx.args[1];

    if (!spec || !raw || !/^\d{1,5}$/.test(raw)) {
      return ctx.tr('limit.usage', { prefix: ctx.settings.command_prefix });
    }

    const value = clampInt(raw, spec.min, spec.max, spec.min);
    await updateSettings(ctx.channel.id, { [spec.column]: value });

    return ctx.tr('limit.done', { key, value });
  },
};

/** `!srhelp` – kurze Befehlsuebersicht, passend zur Rolle. */
export const helpCommand: CommandSpec = {
  names: ['srhelp', 'songhelp', 'srcommands', 'musikhilfe'],
  handler: async (ctx) => {
    const prefix = ctx.settings.command_prefix;
    const viewer = ctx.tr('help.viewer', {
      prefix,
      voteskip: ctx.settings.vote_skip_enabled ? ` · ${prefix}voteskip` : '',
    });

    if (!hasModPowers(ctx.chatter.flags)) return viewer;
    return `${viewer} || ${ctx.tr('help.mod', { prefix })}`;
  },
};
