import 'server-only';

import { updateSettings } from '@/lib/db/channels';
import { claimPlaylistTrack, forgetPlaylist, releasePlaylistTrack } from '@/lib/db/playlist';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { canWriteToPlaylist, shouldRotatePlaylist } from '@/lib/player/playlist-access';
import { addToPlaylist, createPlaylist, getPlaylist } from '@/lib/spotify/api';
import { log } from '@/lib/util/log';
import { err, ok, type Result } from '@/lib/util/result';

/**
 * Stream-Playlist: gewuenschte Songs wandern automatisch in eine Spotify-
 * Playlist des Streamers.
 *
 * Der Streamer muss dafuer nichts in Spotify anlegen - ein Klick im Dashboard
 * genuegt. Die noetigen Rechte (`playlist-modify-private` / `-public`) fragen
 * wir schon beim Verbinden ab, damit hier keine zweite Zustimmung noetig ist.
 */

export type PlaylistInfo = {
  id: string;
  name: string;
  url: string | null;
  isPublic: boolean;
};

function formatDate(date = new Date()): string {
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Vorschlag fuer den Playlist-Namen. */
export function defaultPlaylistName(channel: ChannelRow, perStream: boolean): string {
  const name = channel.twitch_display_name || channel.twitch_login;
  return perStream ? `${name} – Stream ${formatDate()}` : `${name} – Song Requests`;
}

function describe(channel: ChannelRow): string {
  return `Songwünsche aus dem Twitch-Chat von ${channel.twitch_display_name}. Gesammelt von SongPilot.`;
}

function toInfo(playlist: {
  id: string;
  name: string;
  public: boolean | null;
  external_urls?: { spotify?: string };
}): PlaylistInfo {
  return {
    id: playlist.id,
    name: playlist.name,
    url: playlist.external_urls?.spotify ?? `https://open.spotify.com/playlist/${playlist.id}`,
    isPublic: playlist.public ?? false,
  };
}

/** Legt eine neue Playlist an und hinterlegt sie beim Kanal. */
export async function createStreamPlaylist(
  channel: ChannelRow,
  settings: SettingsRow,
  options: { name?: string; isPublic?: boolean } = {},
): Promise<Result<PlaylistInfo, string>> {
  const name = options.name?.trim() || defaultPlaylistName(channel, settings.playlist_per_stream);
  const isPublic = options.isPublic ?? settings.playlist_public;

  const created = await createPlaylist(channel, {
    name,
    description: describe(channel),
    isPublic,
  });

  if (!created.ok) {
    log.warn('playlist.create.failed', { channelId: channel.id, error: created.error.message });
    return err(created.error.message);
  }

  const info = toInfo(created.value);

  await updateSettings(channel.id, {
    playlist_id: info.id,
    playlist_name: info.name,
    playlist_url: info.url,
    playlist_public: info.isPublic,
    playlist_enabled: true,
  });

  log.info('playlist.created', { channelId: channel.id, playlistId: info.id });
  return ok(info);
}

/** Verknuepft eine bereits vorhandene Playlist. */
export async function linkStreamPlaylist(
  channel: ChannelRow,
  playlistId: string,
): Promise<Result<PlaylistInfo, string>> {
  const found = await getPlaylist(channel, playlistId);
  if (!found.ok) {
    return err(
      found.error.status === 404
        ? 'Diese Playlist gibt es nicht oder sie ist nicht öffentlich.'
        : found.error.message,
    );
  }

  // Spotify gibt jede oeffentliche Playlist heraus - auch fremde. Ohne diese
  // Pruefung liesse sich eine Redaktions-Playlist verknuepfen; das Verknuepfen
  // meldete Erfolg, und danach scheiterte jeder Wunsch still mit 403.
  if (!canWriteToPlaylist(found.value, channel.spotify_user_id)) {
    return err(
      'Diese Playlist gehört nicht zu deinem Spotify-Konto. Wähle eine eigene ' +
        'oder lass SongPilot eine neue anlegen.',
    );
  }

  const info = toInfo(found.value);

  await updateSettings(channel.id, {
    playlist_id: info.id,
    playlist_name: info.name,
    playlist_url: info.url,
    playlist_public: info.isPublic,
    playlist_enabled: true,
  });

  return ok(info);
}

/** Loest die Verknuepfung. Die Playlist selbst bleibt in Spotify bestehen. */
export async function unlinkStreamPlaylist(
  channel: ChannelRow,
  settings: SettingsRow,
): Promise<void> {
  if (settings.playlist_id) await forgetPlaylist(settings.playlist_id);

  await updateSettings(channel.id, {
    playlist_id: null,
    playlist_name: null,
    playlist_url: null,
    playlist_enabled: false,
  });
}

/**
 * Traegt einen Titel in die Stream-Playlist ein.
 *
 * Bewusst "best effort": schlaegt es fehl, darf der Song-Request trotzdem
 * durchgehen. Eine nicht geschriebene Playlist-Zeile ist ein Schoenheitsfehler,
 * ein abgelehnter Wunsch waere einer im Kernablauf.
 */
export async function collectInPlaylist(
  channel: ChannelRow,
  settings: SettingsRow,
  track: { id: string; uri: string; name: string },
): Promise<void> {
  if (!settings.playlist_enabled || !settings.playlist_id) return;

  const playlistId = settings.playlist_id;

  let isNew = false;
  try {
    isNew = await claimPlaylistTrack({
      channelId: channel.id,
      playlistId,
      trackId: track.id,
      trackName: track.name,
    });
  } catch (error) {
    log.warn('playlist.claim.failed', { channelId: channel.id, error: String(error) });
    return;
  }

  // Schon drin - Spotify gar nicht erst fragen.
  if (!isNew) return;

  const added = await addToPlaylist(channel, playlistId, track.uri);
  if (added.ok) return;

  // Reservierung zuruecknehmen, sonst fehlt der Titel dauerhaft: der naechste
  // Versuch haelt ihn sonst fuer "schon gesammelt" und fragt Spotify nie wieder.
  // Scheitert auch das, muss es im Log stehen - sonst ist der Titel fuer diese
  // Playlist unbemerkt und dauerhaft verloren.
  try {
    await releasePlaylistTrack(playlistId, track.id);
  } catch (error) {
    log.warn('playlist.release.failed', {
      channelId: channel.id,
      playlistId,
      trackId: track.id,
      error: String(error),
    });
  }

  // Playlist geloescht (404) oder Schreibrecht entzogen (403): Sammeln
  // abschalten, statt bei jedem Wunsch erneut ins Leere zu schreiben.
  // 403 gehoert ausdruecklich dazu - genau so aeussert sich eine Playlist,
  // die dem Streamer gar nicht gehoert.
  if (added.error.status === 404 || added.error.status === 403) {
    log.warn('playlist.unwritable', {
      channelId: channel.id,
      playlistId,
      status: added.error.status,
    });
    await updateSettings(channel.id, { playlist_enabled: false });
    return;
  }

  log.warn('playlist.add.failed', {
    channelId: channel.id,
    status: added.error.status,
    message: added.error.message,
  });
}

/**
 * Beim Streamstart eine frische Playlist anlegen - fuer Streamer, die pro
 * Sendung eine eigene wollen.
 *
 * Nur beim echten Uebergang offline -> live. Twitch wiederholt `stream.online`
 * nach einem Verbindungsabriss; ohne diese Bedingung entstuende bei jedem
 * Aussetzer eine weitere, fast leere Playlist.
 */
export async function rotatePlaylistForStream(
  channel: ChannelRow,
  settings: SettingsRow,
  /** War der Kanal vor diesem Ereignis schon live? */
  wasLive = false,
): Promise<void> {
  if (
    !shouldRotatePlaylist({
      wasLive,
      perStream: settings.playlist_per_stream,
      enabled: settings.playlist_enabled,
    })
  ) {
    return;
  }

  const created = await createStreamPlaylist(channel, settings, {
    name: defaultPlaylistName(channel, true),
  });

  if (created.ok) {
    log.info('playlist.rotated', { channelId: channel.id, playlistId: created.value.id });
  }
}
