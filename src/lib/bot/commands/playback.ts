import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { hasModPowers } from '@/lib/bot/permissions';
import { findPlaying, readNowPlaying, voteSkip } from '@/lib/db/queue';
import { changeVolume, skipCurrent, togglePlayback } from '@/lib/player/controls';
import { clampInt } from '@/lib/util/misc';

function controlError(ctx: Parameters<CommandSpec['handler']>[0], error?: string): string {
  if (error === 'no_device') return ctx.tr('sr.no_device', { broadcaster: ctx.channel.twitch_login });
  if (error === 'premium') return ctx.tr('sr.premium_required');
  if (error === 'nothing_playing') return ctx.tr('skip.nothing');
  return ctx.tr('sr.error');
}

/** `!skip` – nur Mods und Broadcaster. */
export const skipCommand: CommandSpec = {
  names: ['skip', 'next', 'ueberspringen'],
  modOnly: true,
  handler: async (ctx) => {
    const result = await skipCurrent(ctx.channel, ctx.settings);
    if (!result.ok) return controlError(ctx, result.error);
    return ctx.tr('skip.done', { title: result.title ?? '' });
  },
};

/** `!voteskip` – Zuschauer stimmen ab. */
export const voteSkipCommand: CommandSpec = {
  names: ['voteskip', 'vs', 'skipvote'],
  handler: async (ctx) => {
    if (!ctx.settings.vote_skip_enabled) return ctx.tr('skip.disabled');
    if (!ctx.chatter.id) return null;

    // Mods skippen direkt, ohne Abstimmung.
    if (hasModPowers(ctx.chatter.flags)) {
      const direct = await skipCurrent(ctx.channel, ctx.settings);
      if (!direct.ok) return controlError(ctx, direct.error);
      return ctx.tr('skip.done', { title: direct.title ?? '' });
    }

    const playing = await findPlaying(ctx.channel.id);
    const snapshot = await readNowPlaying(ctx.channel.id);
    const title = playing?.track_name ?? snapshot?.track_name ?? null;

    if (!playing) {
      // Ohne Queue-Eintrag (z. B. eigene Playlist des Streamers) kein Vote.
      return title ? ctx.tr('skip.own_only') : ctx.tr('skip.nothing');
    }

    const votes = await voteSkip(ctx.channel.id, playing.id, ctx.chatter.id);
    const needed = ctx.settings.vote_skip_votes;

    if (votes < needed) {
      return ctx.tr('skip.vote', { votes, needed, title: playing.track_name });
    }

    const result = await skipCurrent(ctx.channel, ctx.settings);
    if (!result.ok) return controlError(ctx, result.error);
    return ctx.tr('skip.vote_done', { title: playing.track_name });
  },
};

/** `!play` / `!pause` – nur Mods. */
export const playCommand: CommandSpec = {
  names: ['play', 'resume', 'weiter'],
  modOnly: true,
  handler: async (ctx) => {
    const result = await togglePlayback(ctx.channel, true);
    if (!result.ok) return controlError(ctx, result.error);
    return ctx.tr('play.done');
  },
};

export const pauseCommand: CommandSpec = {
  names: ['pause', 'stop'],
  modOnly: true,
  handler: async (ctx) => {
    const result = await togglePlayback(ctx.channel, false);
    if (!result.ok) return controlError(ctx, result.error);
    return ctx.tr('pause.done');
  },
};

/** `!volume <0-100>` – standardmaessig deaktiviert. */
export const volumeCommand: CommandSpec = {
  names: ['volume', 'vol', 'lautstärke', 'lautstaerke'],
  modOnly: true,
  handler: async (ctx) => {
    if (!ctx.settings.allow_volume_command) return ctx.tr('volume.disabled');

    const raw = ctx.args[0];
    if (!raw || !/^\d{1,3}$/.test(raw)) {
      return ctx.tr('volume.usage', { prefix: ctx.settings.command_prefix });
    }

    const percent = clampInt(raw, 0, 100, 50);
    const result = await changeVolume(ctx.channel, percent);
    if (!result.ok) return controlError(ctx, result.error);

    return ctx.tr('volume.done', { percent });
  },
};
