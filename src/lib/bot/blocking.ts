import 'server-only';

import {
  artistKey,
  baseTitle,
  describeEntry,
  findBlockMatch,
  findUnblockCandidates,
  queueItemHitsBlock,
  songKey,
  type BlockSubject,
  type FreshBlock,
} from '@/lib/bot/block-rules';
import { resolveTrack } from '@/lib/bot/resolve';
import { addBlock, loadBlockEntries, removeBlocksByIds, type BlockEntryRow } from '@/lib/db/misc';
import { listPending, removeQueuedItems } from '@/lib/db/queue';
import type { BlockKind, ChannelRow, NowPlayingRow } from '@/lib/db/types';
import { syncChannel } from '@/lib/player/sync';
import { getArtist, getTrack, searchArtists, type SpotifyTrack } from '@/lib/spotify/api';
import { errorMessage, log } from '@/lib/util/log';
import { normalizeForCompare } from '@/lib/util/misc';

/**
 * Sperren und Entsperren - fuer den Chat (`!srblock`, `!srunblock`) und das
 * Dashboard gleichermassen.
 *
 * Beide Wege rufen genau diese Funktionen auf. Vorher gab es zwei Regelwelten:
 * Der Chat legte fuer Songs einen Wortfilter an, das Dashboard verlangte eine
 * Spotify-ID, die kein Streamer kennt. Was im einen ging, ging im anderen
 * nicht.
 */

/** Laengster Wert, der in die Sperrliste geschrieben wird. */
const MAX_VALUE_LENGTH = 200;

/** So viele wartende Wuensche werden nach einer neuen Sperre durchgesehen. */
const QUEUE_SCAN_LIMIT = 200;

export type BlockInput = { kind: BlockKind | null; value: string };

export type BlockResult =
  | { status: 'track'; title: string; artist: string; removed: number }
  | { status: 'artist'; artist: string; removed: number }
  | { status: 'user'; value: string }
  | { status: 'word'; value: string }
  | { status: 'usage' }
  | { status: 'nothing_playing' }
  | { status: 'no_spotify' }
  | { status: 'not_found'; query: string };

export type UnblockResult =
  | { status: 'removed'; labels: string[] }
  | { status: 'ambiguous'; labels: string[] }
  | { status: 'none'; query: string }
  | { status: 'usage' };

const SPOTIFY_ARTIST_LINK =
  /^(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?artist\/|spotify:artist:)([A-Za-z0-9]{22})(?:[/?#].*)?$/i;

/** Spotify-ID aus einem Interpreten-Link oder einer `spotify:artist:`-URI. */
export function parseSpotifyArtistId(input: string): string | null {
  return SPOTIFY_ARTIST_LINK.exec(input.trim())?.[1] ?? null;
}

function hasSpotify(channel: ChannelRow): boolean {
  return Boolean(channel.spotify_refresh_token_enc);
}

/**
 * Der Song, der JETZT laeuft - oder `null`, wenn das nicht sicher feststeht.
 *
 * Bewusst ueber den Player-Abgleich und nicht nur aus dem gespeicherten Stand:
 * der kann beliebig alt sein, wenn gerade kein Overlay offen ist. `!srblock
 * song` wuerde dann einen Song sperren, der vor einer halben Stunde lief. Der
 * Abgleich liefert einen Stand, der hoechstens ein paar Sekunden alt ist.
 *
 * Meldet der Abgleich einen Fehler, gilt: nichts laeuft. Lieber die Auskunft
 * "sag mir den Namen" als eine Sperre auf den falschen Song.
 */
async function readCurrentTrack(channel: ChannelRow): Promise<NowPlayingRow | null> {
  const { snapshot } = await syncChannel(channel);

  if (!snapshot || snapshot.error_code) return null;
  if (snapshot.item_type !== 'track' || !snapshot.track_name) return null;

  return snapshot;
}

// ---------------------------------------------------------------------------
// Queue aufraeumen
// ---------------------------------------------------------------------------

/**
 * Nimmt wartende Wuensche heraus, die unter die neue Sperre fallen.
 *
 * Wer einen Song sperrt, will ihn nicht fuenf Minuten spaeter doch noch
 * hoeren, nur weil er schon eingereiht war. Der bereits an Spotify uebergebene
 * Song bleibt unberuehrt - der laesst sich dort nicht mehr entfernen.
 *
 * Wirft nie: die Sperre ist zu diesem Zeitpunkt gespeichert, ein Fehler beim
 * Aufraeumen darf sie nicht wie gescheitert aussehen lassen.
 */
async function sweepQueue(channel: ChannelRow, block: FreshBlock): Promise<number> {
  try {
    const pending = await listPending(channel.id, QUEUE_SCAN_LIMIT);
    const hits = pending
      .filter((item) => item.status === 'queued' && queueItemHitsBlock(item, block))
      .map((item) => item.id);

    if (hits.length === 0) return 0;
    return await removeQueuedItems(channel.id, hits, 'blocked');
  } catch (error) {
    log.warn('block.sweep.failed', { channelId: channel.id, error: errorMessage(error) });
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Song
// ---------------------------------------------------------------------------

async function storeTrackBlock(channel: ChannelRow, track: SpotifyTrack): Promise<BlockResult> {
  const names = track.artists.map((artist) => artist.name);
  const primary = names[0] ?? '';

  await addBlock(
    channel.id,
    'track',
    songKey(track.name, primary),
    `${baseTitle(track.name)} – ${primary}`,
  );

  const removed = await sweepQueue(channel, {
    kind: 'track',
    trackId: track.id,
    title: track.name,
    artists: primary.length > 0 ? [primary] : [],
  });

  log.info('block.track.added', { channelId: channel.id, track: track.name, removed });
  return { status: 'track', title: track.name, artist: names.join(', '), removed };
}

/** Der Song, der gerade laeuft - auch wenn er nicht aus der Queue stammt. */
async function blockCurrentTrack(channel: ChannelRow): Promise<BlockResult> {
  const playing = await readCurrentTrack(channel);
  if (!playing?.track_name) return { status: 'nothing_playing' };

  if (playing.track_id && hasSpotify(channel)) {
    const fetched = await getTrack(channel, playing.track_id);
    if (fetched.ok) return storeTrackBlock(channel, fetched.value);
  }

  // Ohne Antwort von Spotify fehlen die einzelnen Interpreten. Dann wenigstens
  // genau diese Aufnahme sperren, statt gar nichts zu tun.
  const artists = playing.artist_names ?? '';
  const label = artists.length > 0 ? `${playing.track_name} – ${artists}` : playing.track_name;
  const value = playing.track_id ?? songKey(playing.track_name, artists);

  await addBlock(channel.id, 'track', value, label);

  const removed = await sweepQueue(channel, {
    kind: 'track',
    trackId: playing.track_id,
    title: playing.track_name,
    artists: artists.length > 0 ? [artists] : [],
  });

  return { status: 'track', title: playing.track_name, artist: artists, removed };
}

async function blockTrackBySearch(channel: ChannelRow, query: string): Promise<BlockResult> {
  if (!hasSpotify(channel)) return { status: 'no_spotify' };

  const found = await resolveTrack(channel, query);
  if (!found.ok) return { status: 'not_found', query };

  return storeTrackBlock(channel, found.value);
}

// ---------------------------------------------------------------------------
// Interpret
// ---------------------------------------------------------------------------

async function storeArtistBlock(
  channel: ChannelRow,
  artist: { id: string | null; name: string },
): Promise<BlockResult> {
  await addBlock(channel.id, 'artist', artist.id ?? artistKey(artist.name), artist.name);

  const removed = await sweepQueue(channel, { kind: 'artist', name: artist.name });

  log.info('block.artist.added', { channelId: channel.id, artist: artist.name, removed });
  return { status: 'artist', artist: artist.name, removed };
}

async function blockCurrentArtist(channel: ChannelRow): Promise<BlockResult> {
  const playing = await readCurrentTrack(channel);
  if (!playing?.track_name) return { status: 'nothing_playing' };

  if (playing.track_id && hasSpotify(channel)) {
    const fetched = await getTrack(channel, playing.track_id);
    const primary = fetched.ok ? fetched.value.artists[0] : undefined;
    if (primary) return storeArtistBlock(channel, primary);
  }

  // Rueckfall ohne Spotify: der erste Name aus dem Anzeigetext. Bei Namen mit
  // Komma ungenau, aber besser als ein Befehl, der stumm nichts tut.
  const first = (playing.artist_names ?? '').split(/,\s+/)[0]?.trim() ?? '';
  if (first.length === 0) return { status: 'nothing_playing' };

  return storeArtistBlock(channel, { id: null, name: first });
}

async function blockArtistByName(channel: ChannelRow, query: string): Promise<BlockResult> {
  const linkedId = parseSpotifyArtistId(query);
  if (linkedId) {
    // Ein Link laesst sich nur mit Spotify in einen Namen uebersetzen. Ohne
    // Verbindung den Link selbst als "Namen" zu speichern waere ein Eintrag,
    // der nie greift.
    if (!hasSpotify(channel)) return { status: 'no_spotify' };

    const fetched = await getArtist(channel, linkedId);
    return fetched.ok ? storeArtistBlock(channel, fetched.value) : { status: 'not_found', query };
  }

  if (!hasSpotify(channel)) return storeArtistBlock(channel, { id: null, name: query });

  const found = await searchArtists(channel, query);
  const candidates = found.ok ? found.value : [];
  const wanted = normalizeForCompare(query);

  // Der exakte Name gewinnt gegen Spotifys Reihenfolge: bei "cupcakke" steht
  // sonst gern ein bekannterer "Cupcake" davor.
  const best =
    candidates.find((candidate) => normalizeForCompare(candidate.name) === wanted) ?? candidates[0];

  // Spotify liefert nichts oder antwortet nicht: ueber den Namen sperren. Das
  // greift auf jeden Interpreten, der genau so heisst.
  return storeArtistBlock(channel, best ?? { id: null, name: query });
}

// ---------------------------------------------------------------------------
// Einstieg: sperren
// ---------------------------------------------------------------------------

export async function blockByInput(channel: ChannelRow, input: BlockInput): Promise<BlockResult> {
  const value = input.value.trim();
  if (value.length > MAX_VALUE_LENGTH) return { status: 'usage' };

  switch (input.kind) {
    case 'user': {
      const login = value.replace(/^@/, '');
      if (login.length === 0) return { status: 'usage' };

      await addBlock(channel.id, 'user', login.toLowerCase(), login);
      return { status: 'user', value: login.toLowerCase() };
    }

    case 'word': {
      if (value.length === 0) return { status: 'usage' };

      await addBlock(channel.id, 'word', value, value);
      return { status: 'word', value };
    }

    case 'artist':
      return value.length === 0 ? blockCurrentArtist(channel) : blockArtistByName(channel, value);

    case 'track':
      return value.length === 0 ? blockCurrentTrack(channel) : blockTrackBySearch(channel, value);

    case null: {
      if (value.length === 0) return { status: 'usage' };
      // Ein Link auf einen Interpreten meint den Interpreten, auch ohne "artist".
      if (parseSpotifyArtistId(value)) return blockArtistByName(channel, value);
      return blockTrackBySearch(channel, value);
    }
  }
}

// ---------------------------------------------------------------------------
// Einstieg: entsperren
// ---------------------------------------------------------------------------

function subjectOf(track: SpotifyTrack): BlockSubject {
  return {
    id: track.id,
    title: track.name,
    artists: track.artists.map((artist) => ({ id: artist.id, name: artist.name })),
  };
}

/**
 * Letzter Versuch ueber Spotify: Wer mit einem Link entsperrt, tippt nichts,
 * was in der Bezeichnung des Eintrags vorkommt. Also den Song aufloesen und
 * nachsehen, welche Song-Sperren auf ihn zutreffen.
 */
async function findByLookup(
  channel: ChannelRow,
  entries: readonly BlockEntryRow[],
  query: string,
): Promise<BlockEntryRow[]> {
  if (!hasSpotify(channel)) return [];

  const found = await resolveTrack(channel, query);
  if (!found.ok) return [];

  const subject = subjectOf(found.value);
  return entries.filter(
    (entry) => entry.kind === 'track' && findBlockMatch([entry], subject) !== null,
  );
}

async function removeEntries(
  channel: ChannelRow,
  entries: readonly BlockEntryRow[],
): Promise<UnblockResult> {
  await removeBlocksByIds(
    channel.id,
    entries.map((entry) => entry.id),
  );

  const labels = entries.map(describeEntry);
  log.info('block.removed', { channelId: channel.id, count: labels.length });
  return { status: 'removed', labels };
}

export async function unblockByInput(
  channel: ChannelRow,
  input: BlockInput,
): Promise<UnblockResult> {
  const query = input.value.trim().replace(/^@/, '');
  if (query.length === 0 || query.length > MAX_VALUE_LENGTH) return { status: 'usage' };

  const entries = await loadBlockEntries(channel.id);
  const { exact, fuzzy } = findUnblockCandidates(entries, input.kind, query);

  if (exact.length > 0) return removeEntries(channel, exact);
  if (fuzzy.length === 1) return removeEntries(channel, fuzzy);
  if (fuzzy.length > 1) return { status: 'ambiguous', labels: fuzzy.slice(0, 4).map(describeEntry) };

  if (input.kind === null || input.kind === 'track') {
    const viaSpotify = await findByLookup(channel, entries, query);
    if (viaSpotify.length > 0) return removeEntries(channel, viaSpotify);
  }

  return { status: 'none', query };
}
