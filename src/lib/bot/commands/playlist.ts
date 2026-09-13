import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import { countPlaylistTracks } from '@/lib/db/playlist';
import { updateSettings } from '@/lib/db/channels';
import { createStreamPlaylist, defaultPlaylistName } from '@/lib/player/playlist';

/** `!playlist` – zeigt die Stream-Playlist. Fuer alle. */
export const playlistCommand: CommandSpec = {
  names: ['playlist', 'pl', 'spielliste', 'streamplaylist'],
  handler: async (ctx) => {
    const { playlist_id: id, playlist_name: name, playlist_url: url } = ctx.settings;
    if (!id) return ctx.tr('playlist.none');

    let count = 0;
    try {
      count = await countPlaylistTracks(id);
    } catch {
      count = 0;
    }

    const link = url ?? `https://open.spotify.com/playlist/${id}`;
    const label = name ?? 'Stream-Playlist';

    return ctx.settings.playlist_enabled
      ? ctx.tr('playlist.show', { name: label, count, url: link })
      : ctx.tr('playlist.paused', { name: label, url: link });
  },
};

/** `!playlistneu` – legt eine frische Playlist an. Nur Mods. */
export const playlistNewCommand: CommandSpec = {
  names: ['playlistneu', 'playlistnew', 'newplaylist', 'plneu'],
  modOnly: true,
  handler: async (ctx) => {
    if (!ctx.channel.spotify_refresh_token_enc) {
      return ctx.tr('sr.no_spotify', { broadcaster: ctx.channel.twitch_login });
    }

    const created = await createStreamPlaylist(ctx.channel, ctx.settings, {
      // Aus dem Chat heraus ist das immer eine Playlist fuer die laufende
      // Sendung - deshalb mit Datum im Namen.
      name: defaultPlaylistName(ctx.channel, true),
    });

    if (!created.ok) return ctx.tr('playlist.create_failed');

    return ctx.tr('playlist.created', {
      name: created.value.name,
      url: created.value.url ?? '',
    });
  },
};

/** `!playliston` / `!playlistoff` – Sammeln steuern. Nur Mods. */
export const playlistOnCommand: CommandSpec = {
  names: ['playliston', 'plon'],
  modOnly: true,
  handler: async (ctx) => {
    if (!ctx.settings.playlist_id) return ctx.tr('playlist.none');

    await updateSettings(ctx.channel.id, { playlist_enabled: true });
    return ctx.tr('playlist.on', { name: ctx.settings.playlist_name ?? 'Stream-Playlist' });
  },
};

export const playlistOffCommand: CommandSpec = {
  names: ['playlistoff', 'ploff'],
  modOnly: true,
  handler: async (ctx) => {
    if (!ctx.settings.playlist_id) return ctx.tr('playlist.none');

    await updateSettings(ctx.channel.id, { playlist_enabled: false });
    return ctx.tr('playlist.off', { name: ctx.settings.playlist_name ?? 'Stream-Playlist' });
  },
};
