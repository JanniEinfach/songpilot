import 'server-only';

import type { Chatter } from '@/lib/bot/context';
import type { Translator } from '@/lib/bot/messages';
import {
  effectiveRequestLimit,
  hasModPowers,
  meetsMinRole,
  roleLabelKey,
} from '@/lib/bot/permissions';
import { mirrorToPartner } from '@/lib/bot/coop-mirror';
import { findFilterReason } from '@/lib/bot/filters';
import { recordRejection } from '@/lib/db/rejections';
import { findBlocks } from '@/lib/db/misc';
import { enqueue, listPending, readNowPlaying, setStatus } from '@/lib/db/queue';
import type { ChannelRow, RequestSource, SettingsRow } from '@/lib/db/types';
import { collectInPlaylist } from '@/lib/player/playlist';
import { syncChannel } from '@/lib/player/sync';
import { refreshLiveStatus } from '@/lib/twitch/live';
import {
  addToQueue,
  getTrack,
  isNoActiveDevice,
  isPremiumRequired,
  searchTracks,
  toTrackSummary,
  type SpotifyTrack,
  type TrackSummary,
} from '@/lib/spotify/api';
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
} from '@/lib/music/links';
import { resolveMusicLink } from '@/lib/music/lookup';
import { buildSearchQuery } from '@/lib/spotify/parse';
import { errorMessage, log } from '@/lib/util/log';
import { formatDuration, formatWait, sanitizeChatInput } from '@/lib/util/misc';

export type AddRequestInput = {
  channel: ChannelRow;
  settings: SettingsRow;
  chatter: Chatter;
  /** Rohtext hinter `!sr` (Suchbegriff oder Spotify-Link). */
  input: string;
  source: RequestSource;
  /** Hoehere Zahl = weiter vorne (Channel Points, Dashboard). */
  priority?: number;
  tr: Translator;
};

export type AddRequestOutcome = {
  accepted: boolean;
  reply: string | null;
  itemId: string | null;
};

function reject(reply: string): AddRequestOutcome {
  return { accepted: false, reply, itemId: null };
}

/** Waehlt das erste Suchergebnis, das wirklich abspielbar ist. */
function pickPlayable(tracks: SpotifyTrack[]): SpotifyTrack | null {
  for (const track of tracks) {
    if (track.id && track.is_playable !== false) return track;
  }
  return tracks.find((track) => Boolean(track.id)) ?? null;
}

/**
 * Kompletter Weg eines Song-Requests: Rechte -> Auflösung -> Filter -> Queue.
 *
 * Wird von `!sr`, von Channel-Points-Einlösungen und aus dem Dashboard
 * benutzt, damit alle Wege dieselben Regeln sehen.
 */
/**
 * Nimmt einen Songwunsch entgegen.
 *
 * Huellt den eigentlichen Ablauf ein, um jede Absage festzuhalten. Die
 * Absagen entstehen an rund fuenfzehn Stellen weiter unten; sie dort einzeln
 * zu protokollieren waere fehleranfaellig, und beim naechsten neuen Grund
 * wuerde man es vergessen. Hier kommen alle zusammen.
 */
export async function addRequest(request: AddRequestInput): Promise<AddRequestOutcome> {
  const outcome = await runRequest(request);

  if (!outcome.accepted && outcome.reply) {
    await recordRejection({
      channelId: request.channel.id,
      input: request.input,
      reason: outcome.reply,
      requestedBy: request.chatter.displayName || request.chatter.login,
      source: request.source,
    });
  }

  return outcome;
}

async function runRequest(request: AddRequestInput): Promise<AddRequestOutcome> {
  const { channel, settings, chatter, tr } = request;
  const mod = hasModPowers(chatter.flags);
  const prefix = settings.command_prefix;

  // --- 1) Grundsaetzliche Verfuegbarkeit ---------------------------------
  if (!settings.enabled && !mod) return reject(tr('sr.disabled'));

  if (!channel.spotify_refresh_token_enc) {
    return reject(tr('sr.no_spotify', { broadcaster: channel.twitch_login }));
  }

  if (!settings.offline_requests && !channel.is_live && !mod) {
    // Der gespeicherte Status kann veraltet sein - EventSub liefert nur
    // Aenderungen. Bevor wir deshalb ALLE Wuensche abweisen, einmal aktiv
    // nachsehen. Das ist die teuerste Fehlfunktion, die dieser Schalter haben
    // kann, und ein einzelner Helix-Aufruf ist dagegen billig.
    const live = await refreshLiveStatus(channel, 30);
    if (!live) return reject(tr('sr.not_live'));
  }

  if (!mod && !meetsMinRole(chatter.flags, settings.min_role)) {
    return reject(tr('sr.no_permission', { role: tr(roleLabelKey(settings.min_role)) }));
  }

  // --- 2) Gesperrte Zuschauer -------------------------------------------
  if (chatter.id && !mod) {
    const userBlocks = await findBlocks(channel.id, {
      userId: chatter.id,
      userLogin: chatter.login,
    });
    if (userBlocks.some((block) => block.kind === 'user')) {
      return reject(tr('sr.blocked_user', { user: chatter.login }));
    }
  }

  // --- 3) Track auflösen -------------------------------------------------
  const raw = sanitizeChatInput(request.input);
  if (raw.length === 0) return reject(tr('sr.usage', { prefix }));

  const link = parseMusicLink(raw);
  if (link.kind === 'empty') return reject(tr('sr.usage', { prefix }));
  if (link.kind === 'unsupported') {
    // Bei einem unbekannten Host ist `entity` der Hostname - "example.com-Links
    // von dieser Seite gehen nicht" waere Kauderwelsch. Dafuer gibt es eine
    // eigene, hilfreichere Meldung.
    if (link.service === 'unbekannt') {
      return reject(tr('sr.unknown_service', { host: link.entity }));
    }

    return reject(
      tr('sr.unsupported_link', {
        entity: describeEntity(link.entity),
        service: describeService(link.service),
      }),
    );
  }

  let track: SpotifyTrack | null = null;

  if (link.kind === 'spotify-track') {
    const result = await getTrack(channel, link.id);
    if (!result.ok) {
      if (isPremiumRequired(result.error)) return reject(tr('sr.premium_required'));
      log.warn('request.track.failed', { channelId: channel.id, error: result.error.message });
      return reject(tr('sr.not_found', { query: raw }));
    }
    track = result.value;
  } else if (link.kind === 'text') {
    track = await searchByText(channel, link.text);
    if (!track) return reject(tr('sr.not_found', { query: link.text }));
  } else {
    // Link eines anderen Dienstes: erst ueber dessen oeffentliche Schnittstelle
    // in Titel und Interpret aufloesen, dann hier suchen.
    const resolved = await resolveMusicLink(link);
    if (!resolved.ok) {
      log.info('request.link.unresolved', { kind: link.kind, reason: resolved.error });
      return reject(tr('sr.link_failed', { service: serviceOfLink(link) }));
    }

    const hint = resolved.value;
    track = await searchByHint(channel, hint);

    if (!track) {
      return reject(
        tr('sr.link_not_found', {
          title: describeHint(hint),
          service: describeService(hint.service),
        }),
      );
    }
  }

  const summary = toTrackSummary(track);
  if (!summary) return reject(tr('sr.not_found', { query: raw }));

  if (track.is_playable === false) {
    return reject(tr('sr.not_playable', { title: summary.name }));
  }

  // --- 4) Inhaltliche Filter --------------------------------------------
  const filterReply = await applyContentFilters(channel.id, settings, summary, mod, tr);
  if (filterReply) return reject(filterReply);

  // --- 5) Einreihen (atomar, inkl. Limits) ------------------------------
  const limit = effectiveRequestLimit(
    chatter.flags,
    settings.max_requests_per_user,
    settings.sub_bonus_requests,
  );

  let outcome;
  try {
    outcome = await enqueue({
      channelId: channel.id,
      trackId: summary.id,
      trackUri: summary.uri,
      trackName: summary.name,
      artistNames: summary.artistNames,
      albumName: summary.albumName,
      albumImageUrl: summary.albumImageUrl,
      durationMs: summary.durationMs,
      explicit: summary.explicit,
      requestedById: chatter.id,
      requestedByName: chatter.displayName || chatter.login,
      source: request.source,
      priority: request.priority ?? 0,
      maxPerUser: limit,
      maxQueue: settings.max_queue_length,
      cooldownSeconds: settings.cooldown_seconds,
      duplicateWindowMinutes: settings.duplicate_window_minutes,
      bypassLimits: mod,
    });
  } catch (error) {
    log.error('request.enqueue.failed', { channelId: channel.id, error: errorMessage(error) });
    return reject(tr('sr.error'));
  }

  switch (outcome.result) {
    case 'duplicate':
      return reject(tr('sr.duplicate', { title: summary.name }));
    case 'queue_full':
      return reject(tr('sr.queue_full', { limit: outcome.detail ?? '' }));
    case 'user_limit':
      return reject(
        tr('sr.user_limit', { user: chatter.login, limit: outcome.detail ?? String(limit) }),
      );
    case 'cooldown':
      return reject(tr('sr.cooldown', { user: chatter.login, seconds: outcome.detail ?? '' }));
    case 'ok':
      break;
  }

  const itemId = outcome.item_id;
  const position = outcome.queue_position ?? 1;

  // --- 5b) Koop: Wunsch beim Partner spiegeln ---------------------------
  // Laeuft keine Sitzung, kostet das genau eine schlanke Abfrage und die
  // Funktion verhaelt sich exakt wie vorher. Ein Fehler hier darf den bereits
  // angenommenen Wunsch nie kippen - mirrorToPartner wirft deshalb nie.
  const mirror = await mirrorToPartner({
    channel,
    summary,
    requestedById: chatter.id,
    requestedByName: chatter.displayName || chatter.login,
    source: request.source,
  });

  // --- 6) Stream-Playlist -----------------------------------------------
  // Bewusst ohne Fehlerbehandlung an dieser Stelle: collectInPlaylist ist
  // "best effort" und wirft nie. Eine nicht geschriebene Playlist-Zeile darf
  // niemals einen angenommenen Wunsch kippen.
  await collectInPlaylist(channel, settings, {
    id: summary.id,
    uri: summary.uri,
    name: summary.name,
  });

  // --- 7) An Spotify weitergeben ----------------------------------------
  if (settings.queue_mode === 'direct' && itemId) {
    const pushed = await addToQueue(channel, summary.uri);
    if (pushed.ok) {
      await setStatus(itemId, 'pushed', null);
    } else if (isNoActiveDevice(pushed.error)) {
      return {
        accepted: true,
        itemId,
        reply: tr('sr.no_device', { broadcaster: channel.twitch_login }),
      };
    } else if (isPremiumRequired(pushed.error)) {
      return { accepted: true, itemId, reply: tr('sr.premium_required') };
    }
  } else if (position === 1) {
    // Queue war leer: sofort synchronisieren, damit der Song direkt anlaeuft
    // und nicht erst beim naechsten Overlay-Herzschlag.
    try {
      await syncChannel(channel, { force: true, settings });
    } catch (error) {
      log.warn('request.sync.failed', { channelId: channel.id, error: errorMessage(error) });
    }
  }

  // --- 8) Antwort bauen --------------------------------------------------
  const base = await buildAddedReply({
    channel,
    itemId,
    position,
    summary,
    chatter,
    tr,
    lang: settings.language,
  });

  // Sichtbar machen, dass der Wunsch zusaetzlich nebenan gelandet ist - sonst
  // merkt niemand, dass die Kopplung ueberhaupt laeuft.
  const reply = mirror.mirrored
    ? `${base} ${tr('coop.also_sent', { partner: mirror.partner.twitch_display_name || mirror.partner.twitch_login })}`
    : base;

  log.info('request.accepted', {
    channelId: channel.id,
    itemId,
    position,
    source: request.source,
  });

  return { accepted: true, reply, itemId };
}

/** Menschlicher Dienstname fuer Fehlermeldungen. */
function serviceOfLink(link: MusicLink): string {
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

/** Freitextsuche mit Feldsyntax und Volltext-Rueckfall. */
async function searchByText(
  channel: ChannelRow,
  text: string,
): Promise<SpotifyTrack | null> {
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
async function searchByHint(
  channel: ChannelRow,
  hint: TrackHint,
): Promise<SpotifyTrack | null> {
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

/**
 * Uebersetzt das Pruefergebnis in eine Absage fuer den Chat.
 *
 * Die Pruefung selbst steht in `findFilterReason` - sie wird auch beim
 * Spiegeln in eine Koop-Queue gebraucht, und dort gibt es niemanden, dem man
 * antworten koennte.
 */
async function applyContentFilters(
  channelId: string,
  settings: SettingsRow,
  summary: TrackSummary,
  mod: boolean,
  tr: Translator,
): Promise<string | null> {
  if (mod) return null;

  const reason = await findFilterReason(channelId, settings, summary);
  if (!reason) return null;

  switch (reason.kind) {
    case 'too_long':
      return tr('sr.too_long', {
        title: summary.name,
        length: formatDuration(summary.durationMs),
        max: formatDuration(reason.max * 1000),
      });
    case 'too_short':
      return tr('sr.too_short', {
        title: summary.name,
        length: formatDuration(summary.durationMs),
        min: formatDuration(reason.min * 1000),
      });
    case 'explicit':
      return tr('sr.explicit_blocked', { title: summary.name });
    case 'blocked_artist':
      return tr('sr.blocked_artist', { artist: reason.label });
    case 'blocked_track':
    case 'blocked_word':
      return tr('sr.blocked_track', { title: summary.name });
  }
}

/** Bestaetigung inkl. Position und geschaetzter Wartezeit. */
async function buildAddedReply(input: {
  channel: ChannelRow;
  itemId: string | null;
  position: number;
  summary: TrackSummary;
  chatter: Chatter;
  tr: Translator;
  lang: 'de' | 'en';
}): Promise<string> {
  const { channel, itemId, position, summary, chatter, tr, lang } = input;

  if (position <= 1) {
    return tr('sr.added_next', {
      title: summary.name,
      artist: summary.artistNames,
      user: chatter.displayName || chatter.login,
    });
  }

  let waitMs = 0;
  try {
    const [pending, snapshot] = await Promise.all([
      listPending(channel.id, 60),
      readNowPlaying(channel.id),
    ]);

    const index = itemId ? pending.findIndex((entry) => entry.id === itemId) : position - 1;
    const ahead = index >= 0 ? pending.slice(0, index) : pending.slice(0, position - 1);
    waitMs = ahead.reduce((total, entry) => total + entry.duration_ms, 0);

    if (snapshot?.is_playing && snapshot.duration_ms) {
      waitMs += Math.max(0, snapshot.duration_ms - (snapshot.progress_ms ?? 0));
    }
  } catch {
    waitMs = 0;
  }

  return tr('sr.added', {
    title: summary.name,
    artist: summary.artistNames,
    position,
    wait: formatWait(waitMs, lang),
    user: chatter.displayName || chatter.login,
  });
}
