/**
 * Datenform, die Overlay und Dashboard bekommen.
 * Enthaelt bewusst keine Tokens, IDs von Zuschauern oder interne Spalten.
 */
import type { NowPlayingRow, QueueItemRow } from '@/lib/db/types';

export type PublicTrack = {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  cover: string | null;
  durationMs: number;
  explicit: boolean;
  requestedBy: string | null;
  source: string;
};

export type PublicState = {
  channel: { name: string; login: string };
  enabled: boolean;
  isPlaying: boolean;
  /** Serverzeit des Snapshots als Epoch-ms, damit der Client interpolieren kann. */
  fetchedAt: number;
  /**
   * Alter des Snapshots beim Ausliefern, in Millisekunden.
   *
   * `progressMs` gilt fuer den Moment `fetchedAt`, und der Stand wird bis zu
   * dreieinhalb Sekunden aus dem Zwischenspeicher bedient. Mit `fetchedAt`
   * allein kann ein Client das nicht ausgleichen - er muesste seine eigene Uhr
   * gegen die des Servers halten. Dieser Wert ist Serveruhr gegen Serveruhr
   * und damit unabhaengig davon, wie die Uhr im OBS-Rechner geht.
   */
  ageMs: number;
  progressMs: number;
  current: PublicTrack | null;
  queue: PublicTrack[];
  queueLength: number;
  device: string | null;
  volume: number | null;
  error: string | null;
};

export function toPublicTrack(item: QueueItemRow): PublicTrack {
  return {
    id: item.id,
    title: item.track_name,
    artist: item.artist_names,
    album: item.album_name,
    cover: item.album_image_url,
    durationMs: item.duration_ms,
    explicit: item.explicit,
    requestedBy: item.requested_by_name,
    source: item.source,
  };
}

/**
 * Baut den aktuellen Track aus dem Spotify-Snapshot. Der Snapshot gewinnt
 * gegenueber unserer Queue, weil der Streamer jederzeit manuell etwas anderes
 * starten kann - das Overlay soll die Wahrheit zeigen.
 */
export function currentFromSnapshot(
  snapshot: NowPlayingRow | null,
  playingItem: QueueItemRow | null,
): PublicTrack | null {
  if (!snapshot?.track_name) return null;

  return {
    id: snapshot.track_id ?? 'unknown',
    title: snapshot.track_name,
    artist: snapshot.artist_names ?? '',
    album: snapshot.album_name,
    cover: snapshot.album_image_url,
    durationMs: snapshot.duration_ms ?? 0,
    explicit: false,
    requestedBy: playingItem?.requested_by_name ?? snapshot.requested_by_name ?? null,
    source: playingItem?.source ?? 'spotify',
  };
}
