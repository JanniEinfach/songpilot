import 'server-only';

import {
  hintFromPageTitle,
  hintFromSoundCloud,
  hintFromYouTube,
  type TrackHint,
} from '@/lib/music/hints';
import { isAllowedMusicHost, parseMusicLink, type MusicLink } from '@/lib/music/links';
import { requestJson } from '@/lib/util/http';
import { log } from '@/lib/util/log';
import { err, ok, type Result } from '@/lib/util/result';

/**
 * Loest einen Link eines fremden Dienstes in Titel und Interpret auf.
 *
 * Alle benutzten Schnittstellen sind oeffentlich und brauchen keinen
 * Schluessel:
 *   Apple Music  -> iTunes Lookup API
 *   YouTube      -> oEmbed
 *   Deezer       -> oeffentliche API
 *   SoundCloud   -> oEmbed
 *   Tidal/Bandcamp/Amazon -> OpenGraph der Seite
 *
 * Sicherheit: Zuschauer koennen beliebige URLs schreiben. Abgerufen wird
 * ausschliesslich, was `isAllowedMusicHost` erlaubt - auch nach jeder
 * Weiterleitung erneut geprueft. Sonst waere das ein SSRF-Hebel in interne
 * Netze.
 */

const TIMEOUT_MS = 6000;
const USER_AGENT = 'SongPilot/1.0 (+https://github.com/JanniEinfach/songpilot)';
const MAX_HTML_BYTES = 200_000;

// ---------------------------------------------------------------------------
// Weiterleitungen sicher aufloesen
// ---------------------------------------------------------------------------

async function resolveRedirect(rawUrl: string, maxHops = 3): Promise<Result<string, string>> {
  let current = rawUrl;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return err('Ungueltige URL.');
    }

    if (url.protocol !== 'https:' || !isAllowedMusicHost(url.hostname)) {
      return err(`Host nicht erlaubt: ${url.hostname}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*' },
        signal: controller.signal,
        cache: 'no-store',
      });

      // Den Antwortkoerper braucht hier niemand. Ungelesen haelt er die
      // Verbindung offen, bis der Speicher aufgeraeumt wird.
      await response.body?.cancel().catch(() => undefined);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return ok(url.toString());
        current = new URL(location, url).toString();
        continue;
      }

      return ok(url.toString());
    } catch {
      return err('Weiterleitung konnte nicht aufgeloest werden.');
    } finally {
      clearTimeout(timer);
    }
  }

  return err('Zu viele Weiterleitungen.');
}

// ---------------------------------------------------------------------------
// OpenGraph
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  '#x27': "'",
  nbsp: ' ',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const key = entity.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];

    const numeric = /^#x([0-9a-f]+)$/i.exec(entity) ?? /^#(\d+)$/.exec(entity);
    if (numeric?.[1]) {
      const code = Number.parseInt(numeric[1], /^#x/i.test(entity) ? 16 : 10);
      if (Number.isFinite(code) && code > 0 && code < 0x10ffff) return String.fromCodePoint(code);
    }
    return match;
  });
}

function readMeta(html: string, property: string): string | null {
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${property}["'][^>]*content=["']([^"']*)["']`,
    'i',
  );
  const reversed = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${property}["']`,
    'i',
  );

  const match = pattern.exec(html) ?? reversed.exec(html);
  return match?.[1] ? decodeEntities(match[1]).trim() : null;
}

async function fetchOpenGraph(
  rawUrl: string,
): Promise<Result<{ title: string; siteName: string | null }, string>> {
  const resolved = await resolveRedirect(rawUrl);
  if (!resolved.ok) return err(resolved.error);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(resolved.value, {
      // Weiterleitungen sind oben bereits Schritt fuer Schritt aufgeloest und
      // jede einzeln gegen die Liste erlaubter Hosts geprueft. Folgte fetch
      // hier von sich aus einer weiteren, liefe genau die an der Pruefung
      // vorbei.
      redirect: 'manual',
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      return err('Seite leitet unerwartet weiter.');
    }

    if (!response.ok) return err(`Seite antwortete mit ${response.status}`);

    const html = (await response.text()).slice(0, MAX_HTML_BYTES);

    const title =
      readMeta(html, 'og:title') ??
      readMeta(html, 'twitter:title') ??
      /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1]?.trim() ??
      null;

    if (!title) return err('Kein Titel auf der Seite gefunden.');

    return ok({ title: decodeEntities(title), siteName: readMeta(html, 'og:site_name') });
  } catch {
    return err('Seite konnte nicht geladen werden.');
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Dienstspezifische Aufloesung
// ---------------------------------------------------------------------------

type ITunesResult = {
  wrapperType?: string;
  kind?: string;
  trackName?: string;
  artistName?: string;
  trackTimeMillis?: number;
};

async function itunesLookup(
  songId: string,
  country: string | null,
): Promise<ITunesResult | null> {
  const params = new URLSearchParams({ id: songId, entity: 'song' });
  if (country) params.set('country', country);

  const response = await requestJson<{ resultCount: number; results: ITunesResult[] }>(
    `https://itunes.apple.com/lookup?${params.toString()}`,
    { timeoutMs: TIMEOUT_MS, headers: { 'User-Agent': USER_AGENT } },
  );

  if (!response.ok) return null;

  // Bei einer Album-ID liefert Apple zuerst die Sammlung, dann die Titel.
  return (
    (response.value?.results ?? []).find(
      (entry) => entry.wrapperType === 'track' && entry.trackName,
    ) ?? null
  );
}

/**
 * Apple-Music-Link aufloesen.
 *
 * Reihenfolge ist wichtig: iTunes-IDs sind storefront-spezifisch. Ein Link mit
 * /de/ im Pfad kann trotzdem eine ID aus dem US-Katalog enthalten - mit
 * `country=de` liefert die Abfrage dann null Treffer. Deshalb erst ohne
 * Storefront (Standard ist US) und nur bei Leerergebnis mit der Storefront
 * aus dem Link nachfassen.
 */
async function resolveApple(
  songId: string,
  storefront: string | null,
): Promise<Result<TrackHint, string>> {
  let track = await itunesLookup(songId, null);

  if (!track && storefront && storefront.toLowerCase() !== 'us') {
    track = await itunesLookup(songId, storefront);
  }

  if (!track?.trackName) return err('Zu diesem Apple-Music-Link gibt es keinen Titel.');

  return ok({
    title: track.trackName,
    artist: track.artistName ?? null,
    durationMs: track.trackTimeMillis ?? null,
    service: 'apple',
  });
}

async function resolveYouTube(videoId: string): Promise<Result<TrackHint, string>> {
  const target = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const response = await requestJson<{ title?: string; author_name?: string }>(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`,
    { timeoutMs: TIMEOUT_MS, headers: { 'User-Agent': USER_AGENT } },
  );

  if (!response.ok || !response.value?.title) {
    return err('YouTube-Link nicht auflösbar (privat oder gelöscht?).');
  }

  return ok(hintFromYouTube(response.value.title, response.value.author_name ?? null));
}

async function resolveDeezer(trackId: string): Promise<Result<TrackHint, string>> {
  const response = await requestJson<{
    title?: string;
    title_short?: string;
    duration?: number;
    artist?: { name?: string };
    error?: unknown;
  }>(`https://api.deezer.com/track/${encodeURIComponent(trackId)}`, {
    timeoutMs: TIMEOUT_MS,
    headers: { 'User-Agent': USER_AGENT },
  });

  const data = response.ok ? response.value : null;
  if (!data?.title || data.error) return err('Deezer-Link nicht auflösbar.');

  return ok({
    title: data.title_short ?? data.title,
    artist: data.artist?.name ?? null,
    durationMs: typeof data.duration === 'number' ? data.duration * 1000 : null,
    service: 'deezer',
  });
}

async function resolveSoundCloud(url: string): Promise<Result<TrackHint, string>> {
  const resolved = await resolveRedirect(url);
  const target = resolved.ok ? resolved.value : url;

  const response = await requestJson<{ title?: string }>(
    `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(target)}`,
    { timeoutMs: TIMEOUT_MS, headers: { 'User-Agent': USER_AGENT } },
  );

  if (!response.ok || !response.value?.title) return err('SoundCloud-Link nicht auflösbar.');
  return ok(hintFromSoundCloud(response.value.title));
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

export async function resolveMusicLink(link: MusicLink): Promise<Result<TrackHint, string>> {
  switch (link.kind) {
    case 'apple-song':
      return resolveApple(link.songId, link.storefront);

    case 'youtube-video':
      return resolveYouTube(link.videoId);

    case 'deezer-track':
      return resolveDeezer(link.trackId);

    case 'deezer-short': {
      const resolved = await resolveRedirect(link.url);
      if (!resolved.ok) return err(resolved.error);

      const again = parseMusicLink(resolved.value);
      if (again.kind === 'deezer-track') return resolveDeezer(again.trackId);
      return err('Deezer-Kurzlink zeigt nicht auf einen Titel.');
    }

    case 'soundcloud':
      return resolveSoundCloud(link.url);

    case 'tidal-track': {
      const page = await fetchOpenGraph(`https://tidal.com/browse/track/${link.trackId}`);
      if (!page.ok) return err('Tidal-Link nicht auflösbar.');
      return ok(hintFromPageTitle(page.value.title, 'tidal', page.value.siteName));
    }

    case 'page': {
      const page = await fetchOpenGraph(link.url);
      if (!page.ok) return err(page.error);
      return ok(hintFromPageTitle(page.value.title, link.service, page.value.siteName));
    }

    default:
      return err('Dieser Link lässt sich nicht auflösen.');
  }
}

/** Nur fuer Logging: welcher Dienst war es? */
export function logResolution(hint: TrackHint, originalKind: string): void {
  log.debug('music.link.resolved', {
    service: hint.service,
    kind: originalKind,
    hasArtist: Boolean(hint.artist),
  });
}
