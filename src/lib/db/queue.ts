import 'server-only';

import { db, unwrap } from '@/lib/supabase';
import type {
  EnqueueResult,
  NowPlayingRow,
  QueueItemRow,
  QueueStatus,
  RequestSource,
} from '@/lib/db/types';

const QUEUE_TABLE = 'queue_items';

export type EnqueueInput = {
  channelId: string;
  trackId: string;
  trackUri: string;
  trackName: string;
  artistNames: string;
  albumName: string | null;
  albumImageUrl: string | null;
  durationMs: number;
  explicit: boolean;
  requestedById: string | null;
  requestedByName: string | null;
  source: RequestSource;
  priority: number;
  maxPerUser: number;
  maxQueue: number;
  cooldownSeconds: number;
  duplicateWindowMinutes: number;
  bypassLimits: boolean;
};

/** Atomares Einreihen inkl. aller Limitpruefungen (siehe sp_enqueue). */
export async function enqueue(input: EnqueueInput): Promise<EnqueueResult> {
  const result = await db().rpc('sp_enqueue', {
    p_channel: input.channelId,
    p_track_id: input.trackId,
    p_track_uri: input.trackUri,
    p_track_name: input.trackName,
    p_artist_names: input.artistNames,
    p_album_name: input.albumName,
    p_album_image_url: input.albumImageUrl,
    p_duration_ms: input.durationMs,
    p_explicit: input.explicit,
    p_requested_by_id: input.requestedById,
    p_requested_by_name: input.requestedByName,
    p_source: input.source,
    p_priority: input.priority,
    p_max_per_user: input.maxPerUser,
    p_max_queue: input.maxQueue,
    p_cooldown_seconds: input.cooldownSeconds,
    p_dup_window_minutes: input.duplicateWindowMinutes,
    p_bypass_limits: input.bypassLimits,
  });

  if (result.error) throw new Error(`DB-Fehler (sp_enqueue): ${result.error.message}`);

  const rows = (result.data ?? []) as EnqueueResult[];
  const row = rows[0];
  if (!row) throw new Error('sp_enqueue hat kein Ergebnis geliefert.');
  return row;
}

/**
 * Traegt nach, aus welchem Kanal ein gespiegelter Wunsch stammt.
 *
 * Eigener Schritt statt eines weiteren Parameters von sp_enqueue: die Funktion
 * laeuft bei jedem Wunsch, dieser Weg nur bei aktiver Koop-Sitzung.
 */
export async function setOriginChannel(itemId: string, originChannelId: string): Promise<void> {
  const result = await db()
    .from(QUEUE_TABLE)
    .update({ origin_channel_id: originChannelId })
    .eq('id', itemId);

  if (result.error) throw new Error(`DB-Fehler (setOriginChannel): ${result.error.message}`);
}

/** Reserviert den naechsten Song fuer die Uebergabe an Spotify. */
export async function claimNext(channelId: string): Promise<QueueItemRow | null> {
  const result = await db().rpc('sp_claim_next', { p_channel: channelId });
  if (result.error) throw new Error(`DB-Fehler (sp_claim_next): ${result.error.message}`);
  const rows = (result.data ?? []) as QueueItemRow[];
  return rows[0] ?? null;
}

/** Buchhaltung nach einem Trackwechsel in Spotify. */
export async function advance(
  channelId: string,
  trackId: string | null,
): Promise<QueueItemRow | null> {
  const result = await db().rpc('sp_advance', { p_channel: channelId, p_track_id: trackId });
  if (result.error) throw new Error(`DB-Fehler (sp_advance): ${result.error.message}`);
  const rows = (result.data ?? []) as QueueItemRow[];
  return rows[0] ?? null;
}

export async function setStatus(
  itemId: string,
  status: QueueStatus,
  reason: string | null = null,
): Promise<QueueItemRow | null> {
  const result = await db().rpc('sp_set_status', {
    p_item: itemId,
    p_status: status,
    p_reason: reason,
  });
  if (result.error) throw new Error(`DB-Fehler (sp_set_status): ${result.error.message}`);
  const rows = (result.data ?? []) as QueueItemRow[];
  return rows[0] ?? null;
}

export async function removeLastOfUser(
  channelId: string,
  userId: string,
): Promise<QueueItemRow | null> {
  const result = await db().rpc('sp_remove_last', { p_channel: channelId, p_user_id: userId });
  if (result.error) throw new Error(`DB-Fehler (sp_remove_last): ${result.error.message}`);
  const rows = (result.data ?? []) as QueueItemRow[];
  return rows[0] ?? null;
}

export async function clearQueue(channelId: string, reason = 'cleared'): Promise<number> {
  const result = await db().rpc('sp_clear_queue', { p_channel: channelId, p_reason: reason });
  if (result.error) throw new Error(`DB-Fehler (sp_clear_queue): ${result.error.message}`);
  return typeof result.data === 'number' ? result.data : 0;
}

export async function reorder(channelId: string, ids: string[]): Promise<number> {
  const result = await db().rpc('sp_reorder', { p_channel: channelId, p_ids: ids });
  if (result.error) throw new Error(`DB-Fehler (sp_reorder): ${result.error.message}`);
  return typeof result.data === 'number' ? result.data : 0;
}

export async function voteSkip(
  channelId: string,
  itemId: string,
  voterId: string,
): Promise<number> {
  const result = await db().rpc('sp_vote_skip', {
    p_channel: channelId,
    p_item: itemId,
    p_voter: voterId,
  });
  if (result.error) throw new Error(`DB-Fehler (sp_vote_skip): ${result.error.message}`);
  return typeof result.data === 'number' ? result.data : 0;
}

/** Wartende Eintraege in Abspielreihenfolge. */
export async function listPending(channelId: string, limit = 50): Promise<QueueItemRow[]> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .in('status', ['queued', 'pushed'])
    .order('priority', { ascending: false })
    .order('sort_order', { ascending: true })
    .limit(limit)
    .returns<QueueItemRow[]>();

  return unwrap(result, 'listPending');
}

export async function findPlaying(channelId: string): Promise<QueueItemRow | null> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .eq('status', 'playing')
    .limit(1)
    .maybeSingle<QueueItemRow>();

  if (result.error) throw new Error(`DB-Fehler (findPlaying): ${result.error.message}`);
  return result.data ?? null;
}

export async function findPushed(channelId: string): Promise<QueueItemRow | null> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .eq('status', 'pushed')
    .limit(1)
    .maybeSingle<QueueItemRow>();

  if (result.error) throw new Error(`DB-Fehler (findPushed): ${result.error.message}`);
  return result.data ?? null;
}

/**
 * Was der Player-Abgleich ueber die Uebergabe wissen muss, in EINER Abfrage:
 * liegt gerade ein Song bei Spotify, und wartet dahinter noch etwas?
 *
 * Vorher waren das zwei Abfragen bei jedem Abgleich (findPushed und
 * listPending) - bei offenem Overlay alle paar Sekunden.
 *
 * Der Kniff ist die Sortierung nach dem Status: 'pushed' steht alphabetisch
 * vor 'queued'. So ist der uebergebene Eintrag sicher unter den ersten beiden
 * Zeilen, egal wie viele dahinter warten oder welche Prioritaet sie haben.
 */
export async function readHandoverState(
  channelId: string,
): Promise<{ pushed: QueueItemRow | null; hasQueued: boolean }> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .in('status', ['queued', 'pushed'])
    .order('status', { ascending: true })
    .order('priority', { ascending: false })
    .order('sort_order', { ascending: true })
    .limit(2)
    .returns<QueueItemRow[]>();

  const rows = unwrap(result, 'readHandoverState');

  return {
    pushed: rows.find((row) => row.status === 'pushed') ?? null,
    hasQueued: rows.some((row) => row.status === 'queued'),
  };
}

export async function findItem(channelId: string, itemId: string): Promise<QueueItemRow | null> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .eq('id', itemId)
    .maybeSingle<QueueItemRow>();

  if (result.error) throw new Error(`DB-Fehler (findItem): ${result.error.message}`);
  return result.data ?? null;
}

export async function listUserPending(
  channelId: string,
  userId: string,
): Promise<QueueItemRow[]> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .eq('requested_by_id', userId)
    .in('status', ['queued', 'pushed'])
    .order('sort_order', { ascending: true })
    .returns<QueueItemRow[]>();

  return unwrap(result, 'listUserPending');
}

export async function listRecentlyPlayed(channelId: string, limit = 10): Promise<QueueItemRow[]> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .in('status', ['played', 'skipped'])
    .not('played_at', 'is', null)
    .order('played_at', { ascending: false })
    .limit(limit)
    .returns<QueueItemRow[]>();

  return unwrap(result, 'listRecentlyPlayed');
}

/** Setzt Prioritaet hoch, damit der Song als naechstes laeuft. */
/**
 * Zieht einen Eintrag nach vorne.
 *
 * Lesen des Maximums und Schreiben der neuen Prioritaet passieren in der
 * Datenbank unter der Kanalsperre. Vorher waren es zwei getrennte Aufrufe -
 * zwei gleichzeitig vorziehende Moderatoren bekamen dadurch dieselbe
 * Prioritaet, und einer der beiden Songs lief nicht als naechster.
 */
export async function promote(channelId: string, itemId: string): Promise<QueueItemRow | null> {
  const result = await db().rpc('sp_promote', { p_channel: channelId, p_item: itemId });
  if (result.error) throw new Error(`DB-Fehler (sp_promote): ${result.error.message}`);

  const rows = (result.data ?? []) as QueueItemRow[];
  return rows[0] ?? null;
}

export async function readNowPlaying(channelId: string): Promise<NowPlayingRow | null> {
  const result = await db()
    .from('now_playing')
    .select('*')
    .eq('channel_id', channelId)
    .maybeSingle<NowPlayingRow>();

  if (result.error) throw new Error(`DB-Fehler (readNowPlaying): ${result.error.message}`);
  return result.data ?? null;
}

export async function writeNowPlaying(
  row: Partial<NowPlayingRow> & { channel_id: string },
): Promise<void> {
  const result = await db()
    .from('now_playing')
    .upsert({ ...row, fetched_at: new Date().toISOString() }, { onConflict: 'channel_id' });

  if (result.error) throw new Error(`DB-Fehler (writeNowPlaying): ${result.error.message}`);
}

/** Rollt eine fehlgeschlagene Spotify-Uebergabe zurueck. */
export async function revertToQueued(itemId: string): Promise<void> {
  const result = await db()
    .from(QUEUE_TABLE)
    .update({ status: 'queued', pushed_at: null })
    .eq('id', itemId)
    .eq('status', 'pushed');

  if (result.error) throw new Error(`DB-Fehler (revertToQueued): ${result.error.message}`);
}

/**
 * Nimmt wartende Wuensche aus der Queue - z. B. weil ihr Song gerade gesperrt
 * wurde.
 *
 * Die Bedingung auf `queued` steht im UPDATE selbst: ein Eintrag, der in der
 * Zwischenzeit an Spotify uebergeben wurde, bleibt unangetastet. Ihn als
 * entfernt zu fuehren waere eine Luege - er laesst sich aus der Spotify-Queue
 * nicht mehr zurueckholen.
 */
export async function removeQueuedItems(
  channelId: string,
  itemIds: readonly string[],
  reason: string,
): Promise<number> {
  if (itemIds.length === 0) return 0;

  const now = new Date().toISOString();
  const result = await db()
    .from(QUEUE_TABLE)
    .update({ status: 'removed', removed_at: now, finished_at: now, removed_reason: reason })
    .eq('channel_id', channelId)
    .eq('status', 'queued')
    .in('id', [...itemIds])
    .select('id');

  if (result.error) throw new Error(`DB-Fehler (removeQueuedItems): ${result.error.message}`);
  return (result.data ?? []).length;
}

/** Nur den Zaehler wartender Eintraege holen (fuer Limit-Hinweise). */
export async function countPending(channelId: string): Promise<number> {
  const result = await db()
    .from(QUEUE_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('channel_id', channelId)
    .in('status', ['queued', 'pushed']);

  if (result.error) throw new Error(`DB-Fehler (countPending): ${result.error.message}`);
  return result.count ?? 0;
}
