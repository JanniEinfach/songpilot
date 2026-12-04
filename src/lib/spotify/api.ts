import 'server-only';

import type { ChannelRow } from '@/lib/db/types';
import { SEARCH_LIMIT, SPOTIFY_API_BASE } from '@/lib/spotify/config';
import { getSpotifyToken } from '@/lib/spotify/tokens';
import { requestJson, type HttpError } from '@/lib/util/http';
import { err, ok, type Result } from '@/lib/util/result';

// ---------------------------------------------------------------------------
// Rohtypen (nur die Felder, die wir wirklich brauchen)
// ---------------------------------------------------------------------------

export type SpotifyImage = { url: string; width: number | null; height: number | null };

export type SpotifyTrack = {
  id: string | null;
  uri: string;
  type: 'track';
  name: string;
  duration_ms: number;
  explicit: boolean;
  is_playable?: boolean;
  restrictions?: { reason: string };
  artists: { id: string; name: string }[];
  album: { name: string; images: SpotifyImage[] };
  linked_from?: { id: string; uri: string };
};

export type SpotifyEpisode = {
  id: string | null;
  uri: string;
  type: 'episode';
  name: string;
  duration_ms: number;
  explicit: boolean;
  images?: SpotifyImage[];
  show?: { name: string };
};

export type SpotifyPlayerState = {
  device: { id: string | null; name: string; volume_percent: number | null } | null;
  shuffle_state: boolean;
  is_playing: boolean;
  progress_ms: number | null;
  currently_playing_type: string;
  item: SpotifyTrack | SpotifyEpisode | null;
};

export type SpotifyDevice = {
  id: string | null;
  name: string;
  is_active: boolean;
  type: string;
  volume_percent: number | null;
};

/** Auf unser DB-Format reduzierter Track. */
export type TrackSummary = {
  id: string;
  uri: string;
  name: string;
  artistNames: string;
  albumName: string | null;
  albumImageUrl: string | null;
  durationMs: number;
  explicit: boolean;
  artistIds: string[];
  /**
   * Interpreten einzeln. `artistNames` ist nur der zusammengesetzte Text fuer
   * die Anzeige - an dessen Kommas laesst sich nicht verlaesslich trennen
   * ("Tyler, The Creator" ist ein Name).
   */
  artists: { id: string; name: string }[];
};

export function toTrackSummary(track: SpotifyTrack): TrackSummary | null {
  if (!track.id) return null;

  const images = [...track.album.images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  const cover = images[0]?.url ?? null;

  return {
    id: track.id,
    uri: track.uri,
    name: track.name,
    artistNames: track.artists.map((artist) => artist.name).join(', '),
    albumName: track.album.name,
    albumImageUrl: cover,
    durationMs: track.duration_ms,
    explicit: track.explicit,
    artistIds: track.artists.map((artist) => artist.id),
    artists: track.artists.map((artist) => ({ id: artist.id, name: artist.name })),
  };
}

// ---------------------------------------------------------------------------
// Request-Kern mit einmaligem Retry nach 401
// ---------------------------------------------------------------------------

type FetchOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | undefined>;
  json?: unknown;
};

function buildUrl(path: string, query?: FetchOptions['query']): string {
  const url = new URL(`${SPOTIFY_API_BASE}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

async function call<T>(
  channel: ChannelRow,
  path: string,
  options: FetchOptions = {},
  isRetry = false,
): Promise<Result<T | null, HttpError>> {
  const tokenResult = await getSpotifyToken(channel);
  if (!tokenResult.ok) {
    return err({ status: 401, code: 'not_connected', message: tokenResult.error });
  }

  const response = await requestJson<T>(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers: { Authorization: `Bearer ${tokenResult.value}` },
    json: options.json,
  });

  if (!response.ok && response.error.status === 401 && !isRetry) {
    // Token wurde serverseitig entwertet -> Refresh erzwingen und einmal neu.
    const forced: ChannelRow = {
      ...channel,
      spotify_access_token_enc: null,
      spotify_token_expires_at: null,
    };
    return call<T>(forced, path, options, true);
  }

  return response;
}

// ---------------------------------------------------------------------------
// Katalog
// ---------------------------------------------------------------------------

export async function getTrack(
  channel: ChannelRow,
  trackId: string,
): Promise<Result<SpotifyTrack, HttpError>> {
  const response = await call<SpotifyTrack>(channel, `/tracks/${trackId}`, {
    query: { market: 'from_token' },
  });
  if (!response.ok) return response;
  if (!response.value) return err({ status: 404, message: 'Track nicht gefunden.' });
  return ok(response.value);
}

export async function searchTracks(
  channel: ChannelRow,
  query: string,
): Promise<Result<SpotifyTrack[], HttpError>> {
  const response = await call<{ tracks?: { items: SpotifyTrack[] } }>(channel, '/search', {
    query: {
      q: query,
      type: 'track',
      limit: String(SEARCH_LIMIT),
      market: 'from_token',
    },
  });
  if (!response.ok) return response;
  return ok(response.value?.tracks?.items ?? []);
}

export type SpotifyArtist = { id: string; name: string };

/** Interpreten suchen - gebraucht, um `!srblock artist <name>` aufzuloesen. */
export async function searchArtists(
  channel: ChannelRow,
  query: string,
): Promise<Result<SpotifyArtist[], HttpError>> {
  const response = await call<{ artists?: { items: SpotifyArtist[] } }>(channel, '/search', {
    query: { q: query, type: 'artist', limit: '5' },
  });
  if (!response.ok) return response;

  const items = response.value?.artists?.items ?? [];
  return ok(items.filter((artist) => Boolean(artist?.id && artist.name)));
}

export async function getArtist(
  channel: ChannelRow,
  artistId: string,
): Promise<Result<SpotifyArtist, HttpError>> {
  const response = await call<SpotifyArtist>(channel, `/artists/${encodeURIComponent(artistId)}`);
  if (!response.ok) return response;
  if (!response.value?.id) return err({ status: 404, message: 'Interpret nicht gefunden.' });
  return ok({ id: response.value.id, name: response.value.name });
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

/** `null` bedeutet: kein aktives Geraet (Spotify antwortet mit 204). */
export async function getPlayerState(
  channel: ChannelRow,
): Promise<Result<SpotifyPlayerState | null, HttpError>> {
  return call<SpotifyPlayerState>(channel, '/me/player', {
    query: { additional_types: 'track,episode', market: 'from_token' },
  });
}

export async function getUserQueue(
  channel: ChannelRow,
): Promise<Result<{ currently_playing: SpotifyTrack | null; queue: SpotifyTrack[] }, HttpError>> {
  const response = await call<{ currently_playing: SpotifyTrack | null; queue: SpotifyTrack[] }>(
    channel,
    '/me/player/queue',
  );
  if (!response.ok) return response;
  return ok(response.value ?? { currently_playing: null, queue: [] });
}

export async function listDevices(
  channel: ChannelRow,
): Promise<Result<SpotifyDevice[], HttpError>> {
  const response = await call<{ devices: SpotifyDevice[] }>(channel, '/me/player/devices');
  if (!response.ok) return response;
  return ok(response.value?.devices ?? []);
}

export async function addToQueue(
  channel: ChannelRow,
  trackUri: string,
  deviceId?: string,
): Promise<Result<true, HttpError>> {
  const response = await call<null>(channel, '/me/player/queue', {
    method: 'POST',
    query: { uri: trackUri, device_id: deviceId },
  });
  if (!response.ok) return response;
  return ok(true);
}

export async function skipToNext(
  channel: ChannelRow,
  deviceId?: string,
): Promise<Result<true, HttpError>> {
  const response = await call<null>(channel, '/me/player/next', {
    method: 'POST',
    query: { device_id: deviceId },
  });
  if (!response.ok) return response;
  return ok(true);
}

export async function setPlaying(
  channel: ChannelRow,
  playing: boolean,
  deviceId?: string,
): Promise<Result<true, HttpError>> {
  const response = await call<null>(channel, playing ? '/me/player/play' : '/me/player/pause', {
    method: 'PUT',
    query: { device_id: deviceId },
  });
  if (!response.ok) return response;
  return ok(true);
}

export async function setVolume(
  channel: ChannelRow,
  percent: number,
  deviceId?: string,
): Promise<Result<true, HttpError>> {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const response = await call<null>(channel, '/me/player/volume', {
    method: 'PUT',
    query: { volume_percent: String(clamped), device_id: deviceId },
  });
  if (!response.ok) return response;
  return ok(true);
}

// ---------------------------------------------------------------------------
// Profil + Archiv-Playlist
// ---------------------------------------------------------------------------

export async function getSpotifyProfile(
  channel: ChannelRow,
): Promise<Result<{ id: string; display_name: string | null; product: string | null }, HttpError>> {
  const response = await call<{ id: string; display_name: string | null; product: string | null }>(
    channel,
    '/me',
  );
  if (!response.ok) return response;
  if (!response.value) return err({ status: 502, message: 'Leeres Spotify-Profil.' });
  return ok(response.value);
}

export type SpotifyPlaylist = {
  id: string;
  name: string;
  public: boolean | null;
  external_urls?: { spotify?: string };
  tracks?: { total?: number };
  /** Wem die Playlist gehoert - noetig, um Fremdverknuepfungen zu erkennen. */
  owner?: { id?: string };
  /** Bei kollaborativen Playlists darf auch schreiben, wer sie nicht besitzt. */
  collaborative?: boolean;
};

/**
 * Legt eine Playlist im Konto des Streamers an.
 *
 * Braucht `playlist-modify-private` bzw. `-public` - beides fragen wir beim
 * Verbinden bereits ab, damit genau das hier ohne Nachfrage funktioniert.
 */
export async function createPlaylist(
  channel: ChannelRow,
  input: { name: string; description?: string; isPublic?: boolean },
): Promise<Result<SpotifyPlaylist, HttpError>> {
  if (!channel.spotify_user_id) {
    return err({ status: 400, message: 'Spotify-Profil unbekannt. Bitte neu verbinden.' });
  }

  const response = await call<SpotifyPlaylist>(
    channel,
    `/users/${encodeURIComponent(channel.spotify_user_id)}/playlists`,
    {
      method: 'POST',
      json: {
        name: input.name.slice(0, 100),
        description: (input.description ?? '').slice(0, 300),
        public: input.isPublic ?? false,
      },
    },
  );

  if (!response.ok) return response;
  if (!response.value?.id) return err({ status: 502, message: 'Spotify lieferte keine Playlist.' });
  return ok(response.value);
}

export async function getPlaylist(
  channel: ChannelRow,
  playlistId: string,
): Promise<Result<SpotifyPlaylist, HttpError>> {
  const response = await call<SpotifyPlaylist>(channel, `/playlists/${playlistId}`, {
    query: { fields: 'id,name,public,collaborative,external_urls,owner(id),tracks(total)' },
  });

  if (!response.ok) return response;
  if (!response.value?.id) return err({ status: 404, message: 'Playlist nicht gefunden.' });
  return ok(response.value);
}

export async function addToPlaylist(
  channel: ChannelRow,
  playlistId: string,
  trackUri: string,
): Promise<Result<true, HttpError>> {
  const response = await call<unknown>(channel, `/playlists/${playlistId}/tracks`, {
    method: 'POST',
    json: { uris: [trackUri] },
  });
  if (!response.ok) return response;
  return ok(true);
}

// ---------------------------------------------------------------------------
// Fehler-Interpretation
// ---------------------------------------------------------------------------

export function isNoActiveDevice(error: HttpError): boolean {
  return (
    error.status === 404 &&
    (error.code === 'NO_ACTIVE_DEVICE' || /no active device/i.test(error.message))
  );
}

export function isPremiumRequired(error: HttpError): boolean {
  return (
    error.status === 403 &&
    (error.code === 'PREMIUM_REQUIRED' || /premium/i.test(error.message))
  );
}

export function isRateLimited(error: HttpError): boolean {
  return error.status === 429;
}

export function isNotConnected(error: HttpError): boolean {
  return error.code === 'not_connected';
}
