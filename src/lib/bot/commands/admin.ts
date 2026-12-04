import 'server-only';

import { parseBlockArgs } from '@/lib/bot/block-rules';
import { blockByInput, unblockByInput } from '@/lib/bot/blocking';
import type { CommandSpec } from '@/lib/bot/context';
import { hasModPowers } from '@/lib/bot/permissions';
import { updateSettings } from '@/lib/db/channels';
import { clearQueue } from '@/lib/db/queue';
import { log } from '@/lib/util/log';
import { clampInt, truncate } from '@/lib/util/misc';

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

/** Laengster Suchtext, der in einer Chat-Antwort wiederholt wird. */
const ECHO_MAX = 80;

/**
 * `!srblock <Song oder Link>`   sucht den Song und sperrt ihn
 * `!srblock song`               sperrt den laufenden Song
 * `!srblock artist [Name]`      sperrt einen Interpreten (ohne Name: den laufenden)
 * `!srblock user <Name>`        sperrt einen Zuschauer
 * `!srblock word <Wort>`        filtert nach Text in Titel und Interpret
 *
 * Die Art vorne ist freiwillig. Frueher war sie Pflicht, und
 * `!srblock Deepthroat cupcakKe` lieferte nur den Hilfetext - mitten im
 * Stream, waehrend der Song lief.
 */
export const blockCommand: CommandSpec = {
  names: ['srblock', 'blocksong', 'bansong'],
  modOnly: true,
  handler: async (ctx) => {
    const prefix = ctx.settings.command_prefix;
    const result = await blockByInput(ctx.channel, parseBlockArgs(ctx.args, ctx.rest));

    const swept = (count: number) => (count > 0 ? ctx.tr('block.swept', { count }) : '');

    switch (result.status) {
      case 'track':
        // Ohne Interpreten (Rueckfall ohne Spotify-Antwort) wuerde im Satz
        // eine Luecke stehen - dann lieber die allgemeine Bestaetigung.
        return result.artist.length > 0
          ? ctx.tr('block.added_track', {
              title: result.title,
              artist: result.artist,
              removed: swept(result.removed),
            })
          : ctx.tr('block.added', { value: result.title });
      case 'artist':
        return ctx.tr('block.added_artist', {
          artist: result.artist,
          removed: swept(result.removed),
        });
      case 'user':
      case 'word':
        return ctx.tr('block.added', { value: result.value });
      case 'usage':
        return ctx.tr('block.usage', { prefix });
      case 'nothing_playing':
        return ctx.tr('block.nothing_playing', { prefix });
      case 'no_spotify':
        return ctx.tr('sr.no_spotify', { broadcaster: ctx.channel.twitch_login });
      case 'not_found':
        return ctx.tr('block.not_found', { query: truncate(result.query, ECHO_MAX), prefix });
    }
  },
};

/** `!srunblock <Song, Interpret, Zuschauer oder Wort>` - die Art ist freiwillig. */
export const unblockCommand: CommandSpec = {
  names: ['srunblock', 'unbansong'],
  modOnly: true,
  handler: async (ctx) => {
    const result = await unblockByInput(ctx.channel, parseBlockArgs(ctx.args, ctx.rest));

    switch (result.status) {
      case 'removed':
        return ctx.tr('block.removed', { value: truncate(result.labels.join(', '), 200) });
      case 'ambiguous':
        return ctx.tr('unblock.ambiguous', {
          items: truncate(result.labels.map((label) => `"${label}"`).join(', '), 300),
        });
      case 'none':
        return ctx.tr('block.none', { value: truncate(result.query, ECHO_MAX) });
      case 'usage':
        return ctx.tr('unblock.usage', { prefix: ctx.settings.command_prefix });
    }
  },
};

/**
 * Bewusst eine Map: bei einem Objekt waere `LIMIT_KEYS['constructor']` ein
 * Treffer, weil jedes Objekt diese Eigenschaft erbt.
 */
const LIMIT_KEYS = new Map<string, { column: string; min: number; max: number }>([
  ['user', { column: 'max_requests_per_user', min: 0, max: 50 }],
  ['queue', { column: 'max_queue_length', min: 0, max: 500 }],
  ['cooldown', { column: 'cooldown_seconds', min: 0, max: 3600 }],
  ['length', { column: 'max_song_seconds', min: 30, max: 3600 }],
  ['duplicate', { column: 'duplicate_window_minutes', min: 0, max: 10080 }],
  ['votes', { column: 'vote_skip_votes', min: 1, max: 1000 }],
]);

/** `!srlimit user 3` etc. – nur Broadcaster/Mods. */
export const limitCommand: CommandSpec = {
  names: ['srlimit', 'srset'],
  modOnly: true,
  handler: async (ctx) => {
    const key = (ctx.args[0] ?? '').toLowerCase();
    const spec = LIMIT_KEYS.get(key);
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
