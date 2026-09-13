/**
 * Spotify-spezifischer Teil der Suchanfrage.
 *
 * Das Erkennen von Links liegt in `@/lib/music/links` - dienstneutral, weil
 * ein Apple-Music- oder YouTube-Link genauso ankommen kann. Hier bleibt nur,
 * was wirklich Spotify-Syntax ist: die Feldsuche `track:"..." artist:"..."`.
 */
import { splitArtistTitle } from '@/lib/music/hints';

function quote(value: string): string {
  return `"${value.replace(/"/g, '')}"`;
}

/**
 * Baut aus Freitext eine Spotify-Suchanfrage.
 *
 * "Artist - Titel" und "Titel by Artist" werden in Felder uebersetzt, weil das
 * deutlich treffsicherer ist als eine reine Volltextsuche.
 */
export function buildSearchQuery(input: string): string {
  const text = (input ?? '').replace(/\s+/g, ' ').trim();
  if (text.length === 0) return text;

  const split = splitArtistTitle(text);
  if (split.artist) {
    return `track:${quote(split.title)} artist:${quote(split.artist)}`;
  }

  return text;
}

/**
 * Akzeptiert Playlist-ID, `spotify:playlist:...` oder einen open.spotify.com-Link.
 * Gibt `null` zurueck, wenn nichts Brauchbares erkennbar ist.
 */
export function parsePlaylistId(input: string): string | null {
  const text = (input ?? '').trim();
  if (text.length === 0) return null;

  const uri = /^spotify:playlist:([A-Za-z0-9]{22})$/.exec(text);
  if (uri?.[1]) return uri[1];

  const url = /playlist\/([A-Za-z0-9]{22})/.exec(text);
  if (url?.[1]) return url[1];

  return /^[A-Za-z0-9]{22}$/.test(text) ? text : null;
}
