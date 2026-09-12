/**
 * Erkennt Musik-Links beliebiger Dienste.
 *
 * Rein und ohne Abhaengigkeiten - der Parser entscheidet nur, WAS da steht.
 * Das Aufloesen in Titel und Interpret passiert getrennt in lookup.ts, damit
 * diese Logik ohne Netzwerk testbar bleibt.
 *
 * Bewusst dienstneutral: SongPilot spielt aktuell ueber Spotify ab, aber ein
 * Apple-Music-Link muss trotzdem funktionieren - er wird dann eben auf dem
 * konfigurierten Dienst gesucht. Genauso andersherum, sobald ein zweiter
 * Wiedergabe-Provider dazukommt.
 */

export type MusicService =
  | 'spotify'
  | 'apple'
  | 'youtube'
  | 'deezer'
  | 'soundcloud'
  | 'tidal'
  | 'bandcamp'
  | 'amazon';

export type MusicLink =
  /** Direkt auf dem Wiedergabe-Dienst aufloesbar. */
  | { kind: 'spotify-track'; id: string }
  /** Auf einem anderen Dienst - muss erst zu Titel/Interpret aufgeloest werden. */
  | { kind: 'apple-song'; songId: string; storefront: string | null }
  | { kind: 'youtube-video'; videoId: string }
  | { kind: 'deezer-track'; trackId: string }
  | { kind: 'deezer-short'; url: string }
  | { kind: 'soundcloud'; url: string }
  | { kind: 'tidal-track'; trackId: string }
  | { kind: 'page'; url: string; service: MusicService }
  /** Erkannt, aber kein einzelner Song (Album, Playlist, Interpret). */
  | { kind: 'unsupported'; service: MusicService | 'unbekannt'; entity: string }
  /** Freitext - wird als Suchanfrage behandelt. */
  | { kind: 'text'; text: string }
  | { kind: 'empty' };

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const DIGITS = /^\d{4,20}$/;

/**
 * Hosts, von denen wir eine Seite abrufen duerfen.
 *
 * Wichtig als Schutz vor SSRF: Zuschauer koennen beliebige URLs in den Chat
 * schreiben. Ohne Allowlist wuerde der Server auf Zuruf fremde Adressen
 * abrufen - inklusive interner Netze. Alles ausserhalb dieser Liste wird
 * niemals abgerufen, sondern als Suchtext behandelt.
 */
const ALLOWED_HOSTS = [
  'music.apple.com',
  'geo.music.apple.com',
  'embed.music.apple.com',
  'itunes.apple.com',
  'open.spotify.com',
  'spotify.link',
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.deezer.com',
  'deezer.com',
  'link.deezer.com',
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
  'tidal.com',
  'www.tidal.com',
  'listen.tidal.com',
  'music.amazon.com',
  'music.amazon.de',
  'music.amazon.co.uk',
] as const;

export function isAllowedMusicHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if ((ALLOWED_HOSTS as readonly string[]).includes(host)) return true;
  // Bandcamp vergibt pro Interpret eine eigene Subdomain.
  return host === 'bandcamp.com' || host.endsWith('.bandcamp.com');
}

/** Entfernt Zero-Width-Zeichen sowie Klammern von Discord- und Chat-Links. */
function clean(input: string): string {
  return (input ?? '')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/^[<(["']+/, '')
    .replace(/[>)\]"']+$/, '')
    .trim();
}

function segments(pathname: string): string[] {
  return pathname
    .split('/')
    .map((part) => decodeURIComponent(part))
    .filter((part) => part.length > 0)
    // Sprach- und Regionsprefixe wie /de/ oder /intl-de/ ueberspringen.
    .filter((part) => !/^intl(-[a-z]{2})?$/i.test(part));
}

function parseSpotify(url: URL): MusicLink {
  // segments() entfernt bereits /intl-de/ und Aehnliches - mehr braucht
  // Spotify nicht, der Pfad ist danach /<typ>/<id>.
  const parts = segments(url.pathname);
  const entity = (parts[0] ?? '').toLowerCase();
  const id = parts[1] ?? '';

  if (entity === 'track' && SPOTIFY_ID.test(id)) return { kind: 'spotify-track', id };
  if (entity.length > 0) return { kind: 'unsupported', service: 'spotify', entity };
  return { kind: 'unsupported', service: 'spotify', entity: 'link' };
}

function parseApple(url: URL): MusicLink {
  const parts = segments(url.pathname);
  // Erstes Segment ist der Storefront-Code (z. B. "de"), wenn zweistellig.
  const storefront = parts[0] && /^[a-z]{2}$/i.test(parts[0]) ? parts[0].toLowerCase() : null;
  const rest = storefront ? parts.slice(1) : parts;

  const entity = (rest[0] ?? '').toLowerCase();
  const songParam = url.searchParams.get('i');

  // Album-Link mit ?i=<songId> zeigt auf genau einen Titel.
  if (songParam && DIGITS.test(songParam)) {
    return { kind: 'apple-song', songId: songParam, storefront };
  }

  if (entity === 'song') {
    // .../song/<slug>/<id>  oder  .../song/<id>
    const candidate = rest.find((part, index) => index > 0 && DIGITS.test(part));
    if (candidate) return { kind: 'apple-song', songId: candidate, storefront };
  }

  if (entity.length > 0) return { kind: 'unsupported', service: 'apple', entity };
  return { kind: 'unsupported', service: 'apple', entity: 'link' };
}

function parseYouTube(url: URL): MusicLink {
  const host = url.hostname.toLowerCase();

  if (host === 'youtu.be') {
    const id = segments(url.pathname)[0] ?? '';
    if (YOUTUBE_ID.test(id)) return { kind: 'youtube-video', videoId: id };
    return { kind: 'unsupported', service: 'youtube', entity: 'link' };
  }

  const video = url.searchParams.get('v');
  if (video && YOUTUBE_ID.test(video)) return { kind: 'youtube-video', videoId: video };

  const parts = segments(url.pathname);
  if ((parts[0] ?? '').toLowerCase() === 'shorts' && YOUTUBE_ID.test(parts[1] ?? '')) {
    return { kind: 'youtube-video', videoId: parts[1] as string };
  }

  if (url.searchParams.get('list')) {
    return { kind: 'unsupported', service: 'youtube', entity: 'playlist' };
  }
  return { kind: 'unsupported', service: 'youtube', entity: 'link' };
}

function parseDeezer(url: URL): MusicLink {
  if (url.hostname.toLowerCase() === 'link.deezer.com') {
    return { kind: 'deezer-short', url: url.toString() };
  }

  const parts = segments(url.pathname).filter((part) => !/^[a-z]{2}$/i.test(part));
  const entity = (parts[0] ?? '').toLowerCase();
  const id = parts[1] ?? '';

  if (entity === 'track' && DIGITS.test(id)) return { kind: 'deezer-track', trackId: id };
  if (entity.length > 0) return { kind: 'unsupported', service: 'deezer', entity };
  return { kind: 'unsupported', service: 'deezer', entity: 'link' };
}

function parseSoundCloud(url: URL): MusicLink {
  const host = url.hostname.toLowerCase();
  if (host === 'on.soundcloud.com') return { kind: 'soundcloud', url: url.toString() };

  const parts = segments(url.pathname);
  if (parts.includes('sets')) {
    return { kind: 'unsupported', service: 'soundcloud', entity: 'playlist' };
  }
  // Ein Track ist /<nutzer>/<titel>; nur /<nutzer> ist ein Profil.
  if (parts.length >= 2) return { kind: 'soundcloud', url: url.toString() };
  return { kind: 'unsupported', service: 'soundcloud', entity: 'profil' };
}

function parseTidal(url: URL): MusicLink {
  const parts = segments(url.pathname).filter((part) => part.toLowerCase() !== 'browse');
  const entity = (parts[0] ?? '').toLowerCase();
  const id = parts[1] ?? '';

  if (entity === 'track' && DIGITS.test(id)) return { kind: 'tidal-track', trackId: id };
  if (entity.length > 0) return { kind: 'unsupported', service: 'tidal', entity };
  return { kind: 'unsupported', service: 'tidal', entity: 'link' };
}

function parseBandcamp(url: URL): MusicLink {
  const parts = segments(url.pathname);
  const entity = (parts[0] ?? '').toLowerCase();

  if (entity === 'track') return { kind: 'page', url: url.toString(), service: 'bandcamp' };
  if (entity.length > 0) return { kind: 'unsupported', service: 'bandcamp', entity };
  return { kind: 'unsupported', service: 'bandcamp', entity: 'link' };
}

/** Zerlegt die Eingabe hinter `!sr` in etwas Auswertbares. */
export function parseMusicLink(rawInput: string): MusicLink {
  const input = clean(rawInput);
  if (input.length === 0) return { kind: 'empty' };

  // spotify:track:<id> und verwandte URIs
  const uri = /^spotify:([a-z]+):([A-Za-z0-9]+)$/i.exec(input);
  if (uri) {
    const entity = (uri[1] ?? '').toLowerCase();
    const id = uri[2] ?? '';
    if (entity === 'track' && SPOTIFY_ID.test(id)) return { kind: 'spotify-track', id };
    return { kind: 'unsupported', service: 'spotify', entity };
  }

  if (/^https?:\/\//i.test(input)) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return { kind: 'text', text: input };
    }

    const host = url.hostname.toLowerCase();

    if (host.endsWith('spotify.com') || host === 'spotify.link') return parseSpotify(url);
    if (host.endsWith('music.apple.com') || host === 'itunes.apple.com') return parseApple(url);
    if (host.endsWith('youtube.com') || host === 'youtu.be') return parseYouTube(url);
    if (host.endsWith('deezer.com')) return parseDeezer(url);
    if (host.endsWith('soundcloud.com')) return parseSoundCloud(url);
    if (host.endsWith('tidal.com')) return parseTidal(url);
    if (host === 'bandcamp.com' || host.endsWith('.bandcamp.com')) return parseBandcamp(url);
    if (host.startsWith('music.amazon.')) return { kind: 'page', url: url.toString(), service: 'amazon' };

    return { kind: 'unsupported', service: 'unbekannt', entity: host };
  }

  // Nackte Spotify-ID (kommt vor, wenn nur der ID-Teil kopiert wird).
  if (SPOTIFY_ID.test(input)) return { kind: 'spotify-track', id: input };

  return { kind: 'text', text: input };
}

/** Menschlicher Name des Dienstes fuer Chat-Antworten. */
export function describeService(service: MusicService | 'unbekannt'): string {
  switch (service) {
    case 'spotify':
      return 'Spotify';
    case 'apple':
      return 'Apple Music';
    case 'youtube':
      return 'YouTube';
    case 'deezer':
      return 'Deezer';
    case 'soundcloud':
      return 'SoundCloud';
    case 'tidal':
      return 'Tidal';
    case 'bandcamp':
      return 'Bandcamp';
    case 'amazon':
      return 'Amazon Music';
    default:
      return 'dieser Seite';
  }
}

/** Menschlicher Name fuer nicht unterstuetzte Link-Typen. */
export function describeEntity(entity: string): string {
  switch (entity.toLowerCase()) {
    case 'album':
      return 'Album';
    case 'playlist':
      return 'Playlist';
    case 'artist':
      return 'Interpret';
    case 'episode':
    case 'show':
    case 'podcast':
      return 'Podcast';
    case 'profil':
      return 'Profil';
    case 'link':
      return 'Link';
    default:
      return entity;
  }
}
