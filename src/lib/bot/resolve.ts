import 'server-only';

import type { Translator } from '@/lib/bot/messages';
import type { ChannelRow } from '@/lib/db/types';
import {
  describeHint,
  hintToQuery,
  pickBestCandidate,
  type TrackHint,
} from '@/lib/music/hints';
import {
  describeEntity,
  describeService,
  parseMusicLink,
  type MusicLink,
  type MusicService,
} from '@/lib/music/links';
import { resolveMusicLink } from '@/lib/music/lookup';
import {
  getTrack,
  isPremiumRequired,
  searchTracks,
  type SpotifyTrack,
} from '@/lib/spotify/api';
import { buildSearchQuery } from '@/lib/spotify/parse';
import { log } from '@/lib/util/log';
import { sanitizeChatInput } from '@/lib/util/misc';
import { err, ok, type Result } from '@/lib/util/result';

/**
 * Vom Text hinter einem Befehl zum Spotify-Track.
 *
 * Stand vorher in `request.ts` und galt nur fuer `!sr`. Seit `!srblock` und
 * `!srunblock` dieselbe Eingabe verstehen sollen ("Songname" oder Link von
 * irgendeinem Dienst), liegt es hier - eine Aufloesung, mehrere Befehle. Zwei
 * Kopien wuerden auseinanderlaufen, und dann sperrt `!srblock x` einen anderen
 * Song, als `!sr x` einreiht.
 */

/** Alles, was sich aufloesen laesst (kein Leerwert, kein Album-Link). */
export type ResolvableLink = Exclude<MusicLink, { kind: 'empty' } | { kind: 'unsupported' }>;

export type ParsedTrackInput = { raw: string; link: ResolvableLink };

export type ResolveFailure =
  | { reason: 'empty' }
  | { reason: 'unknown_service'; host: string }
  | { reason: 'unsupported_link'; entity: string; service: MusicService | 'unbekannt' }
  | { reason: 'premium_required' }
  | { reason: 'not_found'; query: string }
  | { reason: 'link_failed'; service: string }
  | { reason: 'link_not_found'; title: string; service: string };

/** Was steht da ueberhaupt? Rein, ohne Netzwerk. */
export function parseTrackInput(input: string): Result<ParsedTrackInput, ResolveFailure> {
  const raw = sanitizeChatInput(input ?? '');
  if (raw.length === 0) return err({ reason: 'empty' });

  const link = parseMusicLink(raw);
  if (link.kind === 'empty') return err({ reason: 'empty' });

  if (link.kind === 'unsupported') {
    // Bei einem unbekannten Host ist `entity` der Hostname - "example.com-Links
    // von dieser Seite gehen nicht" waere Kauderwelsch. Dafuer gibt es eine
    // eigene, hilfreichere Meldung.
    if (link.service === 'unbekannt') return err({ reason: 'unknown_service', host: link.entity });
    return err({ reason: 'unsupported_link', entity: link.entity, service: link.service });
  }

  return ok({ raw, link });
}

/** Waehlt das erste Suchergebnis, das wirklich abspielbar ist. */
function pickPlayable(tracks: SpotifyTrack[]): SpotifyTrack | null {
  for (const track of tracks) {
    if (track.id && track.is_playable !== false) return track;
  }
  return tracks.find((track) => Boolean(track.id)) ?? null;
}

/** Freitextsuche mit Feldsyntax und Volltext-Rueckfall. */
async function searchByText(channel: ChannelRow, text: string): Promise<SpotifyTrack | null> {
  const primary = await searchTracks(channel, buildSearchQuery(text));
  const first = primary.ok ? pickPlayable(primary.value) : null;
  if (first) return first;

  // Zweiter Versuch als reine Volltextsuche - hilft bei Tippfehlern in der
  // "Artist - Titel"-Erkennung.
  const fallback = await searchTracks(channel, text);
  return fallback.ok ? pickPlayable(fallback.value) : null;
}

/**
 * Sucht den Song, der am besten zu einem aufgeloesten Fremd-Link passt.
 *
 * Anders als bei der Freitextsuche wird hier bewertet statt einfach den ersten
 * Treffer zu nehmen: die Spieldauer aus dem Ursprungsdienst unterscheidet
 * zuverlaessig zwischen Original, Remix und Live-Fassung.
 */
async function searchByHint(channel: ChannelRow, hint: TrackHint): Promise<SpotifyTrack | null> {
  const queries = [buildSearchQuery(hintToQuery(hint)), hintToQuery(hint)];
  const seen = new Map<string, SpotifyTrack>();

  for (const query of queries) {
    const result = await searchTracks(channel, query);
    if (!result.ok) continue;
    for (const candidate of result.value) {
      if (candidate.id && !seen.has(candidate.id)) seen.set(candidate.id, candidate);
    }
    if (seen.size >= 5) break;
  }

  if (seen.size === 0) return null;

  const scored = [...seen.values()].map((candidate) => ({
    title: candidate.name,
    artist: candidate.artists.map((artist) => artist.name).join(', '),
    durationMs: candidate.duration_ms,
    playable: candidate.is_playable !== false,
    track: candidate,
  }));

  return pickBestCandidate(scored, hint)?.track ?? null;
}

/** Menschlicher Dienstname fuer Fehlermeldungen. */
function serviceOfLink(link: ResolvableLink): string {
  switch (link.kind) {
    case 'apple-song':
      return describeService('apple');
    case 'youtube-video':
      return describeService('youtube');
    case 'deezer-track':
    case 'deezer-short':
      return describeService('deezer');
    case 'soundcloud':
      return describeService('soundcloud');
    case 'tidal-track':
      return describeService('tidal');
    case 'page':
      return describeService(link.service);
    default:
      return describeService('unbekannt');
  }
}

/** Findet den Track zu einer bereits zerlegten Eingabe. */
export async function lookupTrack(
  channel: ChannelRow,
  parsed: ParsedTrackInput,
): Promise<Result<SpotifyTrack, ResolveFailure>> {
  const { raw, link } = parsed;

  if (link.kind === 'spotify-track') {
    const result = await getTrack(channel, link.id);
    if (!result.ok) {
      if (isPremiumRequired(result.error)) return err({ reason: 'premium_required' });
      log.warn('request.track.failed', { channelId: channel.id, error: result.error.message });
      return err({ reason: 'not_found', query: raw });
    }
    return ok(result.value);
  }

  if (link.kind === 'text') {
    const track = await searchByText(channel, link.text);
    return track ? ok(track) : err({ reason: 'not_found', query: link.text });
  }

  // Link eines anderen Dienstes: erst ueber dessen oeffentliche Schnittstelle
  // in Titel und Interpret aufloesen, dann hier suchen.
  const resolved = await resolveMusicLink(link);
  if (!resolved.ok) {
    log.info('request.link.unresolved', { kind: link.kind, reason: resolved.error });
    return err({ reason: 'link_failed', service: serviceOfLink(link) });
  }

  const hint = resolved.value;
  const track = await searchByHint(channel, hint);
  if (track) return ok(track);

  return err({
    reason: 'link_not_found',
    title: describeHint(hint),
    service: describeService(hint.service),
  });
}

/** Zerlegen und finden in einem Schritt. */
export async function resolveTrack(
  channel: ChannelRow,
  input: string,
): Promise<Result<SpotifyTrack, ResolveFailure>> {
  const parsed = parseTrackInput(input);
  if (!parsed.ok) return parsed;
  return lookupTrack(channel, parsed.value);
}

/** Absage fuer den Chat, wenn ein Songwunsch nicht aufgeloest werden konnte. */
export function resolveFailureMessage(
  failure: ResolveFailure,
  tr: Translator,
  prefix: string,
): string {
  switch (failure.reason) {
    case 'empty':
      return tr('sr.usage', { prefix });
    case 'unknown_service':
      return tr('sr.unknown_service', { host: failure.host });
    case 'unsupported_link':
      return tr('sr.unsupported_link', {
        entity: describeEntity(failure.entity),
        service: describeService(failure.service),
      });
    case 'premium_required':
      return tr('sr.premium_required');
    case 'not_found':
      return tr('sr.not_found', { query: failure.query });
    case 'link_failed':
      return tr('sr.link_failed', { service: failure.service });
    case 'link_not_found':
      return tr('sr.link_not_found', { title: failure.title, service: failure.service });
  }
}
