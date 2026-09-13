/** Handgepflegte Row-Typen zu den Supabase-Tabellen (siehe supabase/migrations). */

export type QueueStatus = 'queued' | 'pushed' | 'playing' | 'played' | 'skipped' | 'removed';
export type RequestSource = 'chat' | 'channel_points' | 'dashboard' | 'api';
export type BlockKind = 'track' | 'artist' | 'user' | 'word';
export type MinRole = 'viewer' | 'follower' | 'subscriber' | 'vip' | 'moderator';
export type Language = 'de' | 'en';

export type ChannelRow = {
  id: string;
  twitch_user_id: string;
  twitch_login: string;
  twitch_display_name: string;
  twitch_avatar_url: string | null;
  twitch_access_token_enc: string | null;
  twitch_refresh_token_enc: string | null;
  twitch_token_expires_at: string | null;
  twitch_scopes: string[];
  twitch_refresh_lock_at: string | null;
  spotify_user_id: string | null;
  spotify_display_name: string | null;
  spotify_product: string | null;
  spotify_access_token_enc: string | null;
  spotify_refresh_token_enc: string | null;
  spotify_token_expires_at: string | null;
  spotify_refresh_lock_at: string | null;
  spotify_client_id_enc: string | null;
  spotify_client_secret_enc: string | null;
  overlay_token: string;
  eventsub_ready: boolean;
  eventsub_error: string | null;
  is_live: boolean;
  live_checked_at: string | null;
  created_at: string;
  updated_at: string;
  last_seen_at: string | null;
  last_sync_at: string | null;
};

export type SettingsRow = {
  channel_id: string;
  enabled: boolean;
  language: Language;
  command_prefix: string;
  max_requests_per_user: number;
  max_queue_length: number;
  max_song_seconds: number;
  min_song_seconds: number;
  cooldown_seconds: number;
  duplicate_window_minutes: number;
  allow_explicit: boolean;
  min_role: MinRole;
  sub_bonus_requests: number;
  offline_requests: boolean;
  vote_skip_enabled: boolean;
  vote_skip_votes: number;
  queue_mode: 'managed' | 'direct';
  push_lead_seconds: number;
  playlist_id: string | null;
  playlist_enabled: boolean;
  playlist_url: string | null;
  playlist_name: string | null;
  playlist_public: boolean;
  playlist_per_stream: boolean;
  allow_volume_command: boolean;
  reply_mode: 'chat' | 'silent';
  sender_identity: 'broadcaster' | 'bot';
  channel_points_enabled: boolean;
  channel_points_reward_id: string | null;
  overlay_theme: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type QueueItemRow = {
  id: string;
  channel_id: string;
  status: QueueStatus;
  sort_order: number;
  priority: number;
  track_id: string;
  track_uri: string;
  track_name: string;
  artist_names: string;
  album_name: string | null;
  album_image_url: string | null;
  duration_ms: number;
  explicit: boolean;
  requested_by_id: string | null;
  requested_by_name: string | null;
  source: RequestSource;
  created_at: string;
  pushed_at: string | null;
  played_at: string | null;
  finished_at: string | null;
  removed_at: string | null;
  removed_reason: string | null;
  /** Kanal, aus dem ein gespiegelter Koop-Wunsch stammt. */
  origin_channel_id: string | null;
};

export type NowPlayingRow = {
  channel_id: string;
  is_playing: boolean;
  item_type: string | null;
  track_id: string | null;
  track_uri: string | null;
  track_name: string | null;
  artist_names: string | null;
  album_name: string | null;
  album_image_url: string | null;
  duration_ms: number | null;
  progress_ms: number | null;
  device_name: string | null;
  volume_percent: number | null;
  shuffle: boolean | null;
  queue_item_id: string | null;
  requested_by_name: string | null;
  fetched_at: string;
  error_code: string | null;
  error_message: string | null;
};

export type BlocklistRow = {
  id: string;
  channel_id: string;
  kind: BlockKind;
  value: string;
  label: string | null;
  created_at: string;
};

export type EnqueueResult = {
  result: 'ok' | 'duplicate' | 'queue_full' | 'user_limit' | 'cooldown';
  detail: string | null;
  item_id: string | null;
  /** 1-basierte Position in der Queue. Heisst nicht `position`, weil das in
   *  Postgres ein reserviertes Wort ist. */
  queue_position: number | null;
};

export type StatsPayload = {
  top_requesters: { name: string; plays: number }[];
  top_tracks: { title: string; artist: string; plays: number }[];
  totals: {
    requests: number;
    played: number;
    skipped: number;
    removed: number;
    minutes: number;
    unique_requesters: number;
  };
};

/** Spalten, die niemals an einen Client gehen duerfen. */
export const CHANNEL_PUBLIC_COLUMNS =
  'id, twitch_user_id, twitch_login, twitch_display_name, twitch_avatar_url, ' +
  'spotify_user_id, spotify_display_name, spotify_product, ' +
  'eventsub_ready, eventsub_error, is_live, created_at, last_sync_at';
