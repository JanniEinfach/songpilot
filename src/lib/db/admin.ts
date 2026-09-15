import 'server-only';

import { db } from '@/lib/supabase';
import { listRejections, type RejectionRow } from '@/lib/db/rejections';
import type { SettingsRow } from '@/lib/db/types';

/**
 * Datensicht fuer die Betreiber-Uebersicht.
 *
 * Bewusst KEINE Tokens, keine Overlay-Tokens, keine Spotify-Zugangsdaten. Der
 * Betreiber muss sehen, ob bei jemandem etwas klemmt - er muss nicht in
 * fremde Konten hineinkommen. Was hier nicht geladen wird, kann auch nicht
 * versehentlich in einer Seite landen.
 */

export type ChannelOverview = {
  id: string;
  login: string;
  displayName: string;
  avatarUrl: string | null;
  isLive: boolean;
  createdAt: string;
  lastSyncAt: string | null;

  eventsubReady: boolean;
  eventsubError: string | null;

  spotifyConnected: boolean;
  spotifyProduct: string | null;
  spotifyName: string | null;
  ownSpotifyApp: boolean;

  settings: Pick<
    SettingsRow,
    | 'enabled'
    | 'command_prefix'
    | 'allow_explicit'
    | 'min_role'
    | 'queue_mode'
    | 'reply_mode'
    | 'offline_requests'
    | 'max_song_seconds'
    | 'min_song_seconds'
    | 'cooldown_seconds'
    | 'max_requests_per_user'
  > | null;

  queued: number;
  playedTotal: number;
  lastRequestAt: string | null;
  rejections: RejectionRow[];
};

/** Spalten, die gefahrlos in eine Seite duerfen. */
const SAFE_CHANNEL_COLUMNS =
  'id, twitch_login, twitch_display_name, twitch_avatar_url, is_live, created_at, ' +
  'last_sync_at, eventsub_ready, eventsub_error, spotify_product, spotify_display_name';

export async function listChannelOverviews(): Promise<ChannelOverview[]> {
  const channels = await db()
    .from('channels')
    .select(SAFE_CHANNEL_COLUMNS)
    .order('created_at', { ascending: true });

  if (channels.error) throw new Error(`DB-Fehler (listChannels): ${channels.error.message}`);

  // Ob Spotify verbunden ist, laesst sich nicht aus den sicheren Spalten
  // ablesen. Statt die Token-Spalte zu laden, wird nur ihr Vorhandensein
  // abgefragt - der Wert selbst verlaesst die Datenbank nie.
  const connected = await db()
    .from('channels')
    .select('id, spotify_client_id_enc')
    .not('spotify_refresh_token_enc', 'is', null);

  if (connected.error) throw new Error(`DB-Fehler (connected): ${connected.error.message}`);

  const connectedMap = new Map(
    (connected.data ?? []).map((row) => [
      (row as unknown as { id: string }).id,
      Boolean((row as unknown as { spotify_client_id_enc: string | null }).spotify_client_id_enc),
    ]),
  );

  const settings = await db()
    .from('channel_settings')
    .select(
      'channel_id, enabled, command_prefix, allow_explicit, min_role, queue_mode, reply_mode, ' +
        'offline_requests, max_song_seconds, min_song_seconds, cooldown_seconds, max_requests_per_user',
    );

  if (settings.error) throw new Error(`DB-Fehler (settings): ${settings.error.message}`);

  const settingsMap = new Map(
    (settings.data ?? []).map((row) => [
      (row as unknown as { channel_id: string }).channel_id,
      row,
    ]),
  );

  const rows = (channels.data ?? []) as unknown as {
    id: string;
    twitch_login: string;
    twitch_display_name: string;
    twitch_avatar_url: string | null;
    is_live: boolean;
    created_at: string;
    last_sync_at: string | null;
    eventsub_ready: boolean;
    eventsub_error: string | null;
    spotify_product: string | null;
    spotify_display_name: string | null;
  }[];

  return Promise.all(
    rows.map(async (row) => {
      const [queued, played, last, rejections] = await Promise.all([
        countQueue(row.id, ['queued', 'pushed', 'playing']),
        countQueue(row.id, ['played']),
        lastRequest(row.id),
        listRejections(row.id, 10).catch(() => []),
      ]);

      return {
        id: row.id,
        login: row.twitch_login,
        displayName: row.twitch_display_name,
        avatarUrl: row.twitch_avatar_url,
        isLive: row.is_live,
        createdAt: row.created_at,
        lastSyncAt: row.last_sync_at,
        eventsubReady: row.eventsub_ready,
        eventsubError: row.eventsub_error,
        spotifyConnected: connectedMap.has(row.id),
        spotifyProduct: row.spotify_product,
        spotifyName: row.spotify_display_name,
        ownSpotifyApp: connectedMap.get(row.id) ?? false,
        settings: (settingsMap.get(row.id) as unknown as ChannelOverview['settings']) ?? null,
        queued,
        playedTotal: played,
        lastRequestAt: last,
        rejections,
      };
    }),
  );
}

async function countQueue(channelId: string, statuses: string[]): Promise<number> {
  const result = await db()
    .from('queue_items')
    .select('id', { count: 'exact', head: true })
    .eq('channel_id', channelId)
    .in('status', statuses);

  if (result.error) throw new Error(`DB-Fehler (countQueue): ${result.error.message}`);
  return result.count ?? 0;
}

async function lastRequest(channelId: string): Promise<string | null> {
  const result = await db()
    .from('queue_items')
    .select('created_at')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(1);

  if (result.error) throw new Error(`DB-Fehler (lastRequest): ${result.error.message}`);
  return ((result.data ?? [])[0] as { created_at: string } | undefined)?.created_at ?? null;
}
