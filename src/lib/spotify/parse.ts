/**
 * Erkennt, was der Zuschauer hinter `!sr` geschrieben hat.
 * Reine Funktion ohne Abhaengigkeiten -> gut testbar.
 */

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

export type TrackRef =
  | { kind: 'track'; id: string }
  | { kind: 'query'; text: string }
  | { kind: 'unsupported'; entity: string }
  | { kind: 'empty' };

/** Entfernt Zero-Width-Zeichen, Klammern von Discord-Links und Satzzeichen. */
function clean(input: string): string {
  return input
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/^[<(\["']+/, '')
    .replace(/[>)\]"']+$/, '')
    .trim();
}

function normalizeId(raw: string): string | null {
  const id = raw.split(/[?#]/)[0] ?? '';
  return SPOTIFY_ID.test(id) ? id : null;
}

export function parseTrackRef(rawInput: string): TrackRef {
  const input = clean(rawInput ?? '');
  if (input.length === 0) return { kind: 'empty' };

  // 1) spotify:track:<id> / spotify:album:<id> ...
  const uriMatch = /^spotify:([a-z]+):([A-Za-z0-9]+)$/i.exec(input);
  if (uriMatch) {
    const entity = (uriMatch[1] ?? '').toLowerCase();
    const id = normalizeId(uriMatch[2] ?? '');
    if (entity === 'track' && id) return { kind: 'track', id };
    return { kind: 'unsupported', entity };
  }

  // 2) https://open.spotify.com[/intl-de]/track/<id>?si=...
  if (/^https?:\/\//i.test(input)) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return { kind: 'query', text: input };
    }

    const host = url.hostname.toLowerCase();
    if (!host.endsWith('spotify.com') && host !== 'spotify.link') {
      return { kind: 'unsupported', entity: host };
    }

    // Sprachprefixe wie /intl-de/ ueberspringen.
    const segments = url.pathname.split('/').filter((part) => part.length > 0 && !/^intl(-[a-z]{2})?$/i.test(part));
    const entity = (segments[0] ?? '').toLowerCase();
    const id = normalizeId(segments[1] ?? '');

    if (entity === 'track' && id) return { kind: 'track', id };
    if (entity.length > 0) return { kind: 'unsupported', entity };
    return { kind: 'unsupported', entity: 'link' };
  }

  // 3) Nackte Track-ID (kommt vor, wenn Leute nur den ID-Teil kopieren).
  if (SPOTIFY_ID.test(input)) return { kind: 'track', id: input };

  // 4) Alles andere ist eine Suchanfrage.
  return { kind: 'query', text: input };
}

/**
 * Baut aus Freitext eine brauchbare Spotify-Suchanfrage.
 * "Artist - Titel" und "Titel by Artist" werden in Felder uebersetzt, weil das
 * deutlich treffsicherer ist als eine reine Volltextsuche.
 */
export function buildSearchQuery(input: string): string {
  const text = clean(input).replace(/\s+/g, ' ');

  const dash = /^(.{2,60}?)\s+[-–—]\s+(.{2,80})$/.exec(text);
  if (dash) {
    const left = (dash[1] ?? '').trim();
    const right = (dash[2] ?? '').trim();
    return `track:${quote(right)} artist:${quote(left)}`;
  }

  const by = /^(.{2,80}?)\s+by\s+(.{2,60})$/i.exec(text);
  if (by) {
    const title = (by[1] ?? '').trim();
    const artist = (by[2] ?? '').trim();
    return `track:${quote(title)} artist:${quote(artist)}`;
  }

  return text;
}

function quote(value: string): string {
  const escaped = value.replace(/"/g, '');
  return `"${escaped}"`;
}

/** Menschlicher Name fuer nicht unterstuetzte Link-Typen. */
export function describeEntity(entity: string): string {
  switch (entity) {
    case 'album':
      return 'Album';
    case 'playlist':
      return 'Playlist';
    case 'artist':
      return 'Artist';
    case 'episode':
    case 'show':
      return 'Podcast';
    case 'link':
      return 'Spotify-Link';
    default:
      return entity;
  }
}
