/** Konstanten der Spotify-Integration. */

export const SPOTIFY_ACCOUNTS_BASE = 'https://accounts.spotify.com';
export const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

/**
 * Scopes:
 *  user-read-playback-state   -> aktuellen Track + Geraet lesen
 *  user-read-currently-playing-> Fallback fuer den laufenden Track
 *  user-modify-playback-state -> Queue, Skip, Play/Pause, Volume
 *  user-read-private          -> `market=from_token` (Regionsverfuegbarkeit)
 *  playlist-modify-*          -> optionales Archiv aller Requests
 */
export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'user-read-private',
  'playlist-modify-private',
  'playlist-modify-public',
] as const;

/** Ab wann gilt der now_playing-Cache als zu alt? */
export const PLAYER_SNAPSHOT_TTL_MS = 3500;

/** Maximale Suchergebnisse, aus denen der erste spielbare Track gewaehlt wird. */
export const SEARCH_LIMIT = 8;
