-- =============================================================================
-- SongPilot - Grundschema
-- Multi-Tenant: eine Zeile in `channels` pro Streamer.
-- Auf die Tabellen greift ausschliesslich der Service-Role-Key zu (Serverseite).
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Hilfsfunktion: updated_at automatisch pflegen
-- -----------------------------------------------------------------------------
create or replace function public.sp_touch_updated_at()
returns trigger
language plpgsql
as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- channels: ein Streamer / Tenant
-- Alle Tokens liegen AES-256-GCM-verschluesselt vor (Spalten-Suffix `_enc`).
-- -----------------------------------------------------------------------------
create table if not exists public.channels (
  id                          uuid primary key default gen_random_uuid(),

  twitch_user_id              text not null unique,
  twitch_login                text not null,
  twitch_display_name         text not null,
  twitch_avatar_url           text,
  twitch_access_token_enc     text,
  twitch_refresh_token_enc    text,
  twitch_token_expires_at     timestamptz,
  twitch_scopes               text[] not null default '{}',
  twitch_refresh_lock_at      timestamptz,

  spotify_user_id             text,
  spotify_display_name        text,
  spotify_product             text,
  spotify_access_token_enc    text,
  spotify_refresh_token_enc   text,
  spotify_token_expires_at    timestamptz,
  spotify_refresh_lock_at     timestamptz,
  -- BYO-Modus: eigene Spotify-App des Streamers (umgeht das 25-Nutzer-Limit).
  spotify_client_id_enc       text,
  spotify_client_secret_enc   text,

  overlay_token               text not null unique,

  eventsub_ready              boolean not null default false,
  eventsub_error              text,
  is_live                     boolean not null default false,

  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  last_seen_at                timestamptz,
  last_sync_at                timestamptz
);

create index if not exists channels_login_idx on public.channels (lower(twitch_login));
create index if not exists channels_sync_idx  on public.channels (last_sync_at nulls first);

drop trigger if exists channels_touch on public.channels;
create trigger channels_touch before update on public.channels
  for each row execute function public.sp_touch_updated_at();

-- -----------------------------------------------------------------------------
-- channel_settings: alles was der Streamer im Dashboard einstellen kann
-- -----------------------------------------------------------------------------
create table if not exists public.channel_settings (
  channel_id               uuid primary key references public.channels (id) on delete cascade,

  enabled                  boolean not null default true,
  language                 text    not null default 'de',
  command_prefix           text    not null default '!',

  -- Limits
  max_requests_per_user    int     not null default 2,
  max_queue_length         int     not null default 30,
  max_song_seconds         int     not null default 420,
  min_song_seconds         int     not null default 30,
  cooldown_seconds         int     not null default 30,
  duplicate_window_minutes int     not null default 60,
  allow_explicit           boolean not null default true,

  -- Zugang
  min_role                 text    not null default 'viewer',
  sub_bonus_requests       int     not null default 1,
  offline_requests         boolean not null default true,

  -- Skip
  vote_skip_enabled        boolean not null default true,
  vote_skip_votes          int     not null default 5,

  -- Playback
  queue_mode               text    not null default 'managed',
  push_lead_seconds        int     not null default 20,
  archive_playlist_id      text,
  allow_volume_command     boolean not null default false,

  -- Chat
  reply_mode               text    not null default 'chat',
  sender_identity          text    not null default 'broadcaster',

  -- Channel Points
  channel_points_enabled   boolean not null default false,
  channel_points_reward_id text,

  -- Overlay
  overlay_theme            jsonb   not null default '{}'::jsonb,

  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),

  constraint settings_prefix_chk check (length(command_prefix) = 1 and command_prefix in ('!', '?', '$', '+', '~', '#', '.', '-')),
  constraint settings_lang_chk   check (language in ('de', 'en')),
  constraint settings_role_chk   check (min_role in ('viewer', 'follower', 'subscriber', 'vip', 'moderator')),
  constraint settings_mode_chk   check (queue_mode in ('managed', 'direct')),
  constraint settings_reply_chk  check (reply_mode in ('chat', 'silent')),
  constraint settings_sender_chk check (sender_identity in ('broadcaster', 'bot')),
  constraint settings_limits_chk check (
    max_requests_per_user between 0 and 50
    and max_queue_length between 0 and 500
    and max_song_seconds between 30 and 3600
    and min_song_seconds between 0 and 3600
    and cooldown_seconds between 0 and 3600
    and duplicate_window_minutes between 0 and 10080
    and sub_bonus_requests between 0 and 50
    and vote_skip_votes between 1 and 1000
    and push_lead_seconds between 5 and 120
  )
);

drop trigger if exists channel_settings_touch on public.channel_settings;
create trigger channel_settings_touch before update on public.channel_settings
  for each row execute function public.sp_touch_updated_at();

-- -----------------------------------------------------------------------------
-- queue_items: unsere Warteschlange (Source of Truth, nicht Spotify)
--   queued  -> in unserer Queue, noch nicht an Spotify uebergeben
--   pushed  -> an die Spotify-Queue uebergeben, laeuft als naechstes
--   playing -> laeuft jetzt
--   played / skipped / removed -> abgeschlossen (Historie + Statistik)
-- -----------------------------------------------------------------------------
create table if not exists public.queue_items (
  id                uuid primary key default gen_random_uuid(),
  channel_id        uuid not null references public.channels (id) on delete cascade,

  status            text not null default 'queued',
  sort_order        double precision not null,
  priority          int  not null default 0,

  track_id          text not null,
  track_uri         text not null,
  track_name        text not null,
  artist_names      text not null,
  album_name        text,
  album_image_url   text,
  duration_ms       int  not null,
  explicit          boolean not null default false,

  requested_by_id   text,
  requested_by_name text,
  source            text not null default 'chat',

  created_at        timestamptz not null default now(),
  pushed_at         timestamptz,
  played_at         timestamptz,
  finished_at       timestamptz,
  removed_at        timestamptz,
  removed_reason    text,

  constraint queue_status_chk check (status in ('queued', 'pushed', 'playing', 'played', 'skipped', 'removed')),
  constraint queue_source_chk check (source in ('chat', 'channel_points', 'dashboard', 'api'))
);

create index if not exists queue_active_idx on public.queue_items (channel_id, status, priority desc, sort_order);
create index if not exists queue_user_idx   on public.queue_items (channel_id, requested_by_id, created_at desc);
create index if not exists queue_played_idx on public.queue_items (channel_id, played_at desc);
create index if not exists queue_track_idx  on public.queue_items (channel_id, track_id);

-- -----------------------------------------------------------------------------
-- now_playing: letzter bekannter Spotify-Zustand (Cache fuer das Overlay)
-- -----------------------------------------------------------------------------
create table if not exists public.now_playing (
  channel_id        uuid primary key references public.channels (id) on delete cascade,
  is_playing        boolean not null default false,
  item_type         text,
  track_id          text,
  track_uri         text,
  track_name        text,
  artist_names      text,
  album_name        text,
  album_image_url   text,
  duration_ms       int,
  progress_ms       int,
  device_name       text,
  volume_percent    int,
  shuffle           boolean,
  queue_item_id     uuid,
  requested_by_name text,
  fetched_at        timestamptz not null default now(),
  error_code        text,
  error_message     text
);

-- -----------------------------------------------------------------------------
-- blocklist: gesperrte Tracks / Artists / User / Worte
-- -----------------------------------------------------------------------------
create table if not exists public.blocklist (
  id         uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels (id) on delete cascade,
  kind       text not null,
  value      text not null,
  label      text,
  created_at timestamptz not null default now(),
  constraint blocklist_kind_chk check (kind in ('track', 'artist', 'user', 'word')),
  constraint blocklist_unique unique (channel_id, kind, value)
);

-- -----------------------------------------------------------------------------
-- skip_votes: Vote-Skip pro laufendem Track
-- -----------------------------------------------------------------------------
create table if not exists public.skip_votes (
  channel_id    uuid not null references public.channels (id) on delete cascade,
  queue_item_id uuid not null references public.queue_items (id) on delete cascade,
  voter_id      text not null,
  created_at    timestamptz not null default now(),
  primary key (queue_item_id, voter_id)
);

-- -----------------------------------------------------------------------------
-- eventsub_subscriptions: Buchhaltung fuer Twitch-Webhooks
-- -----------------------------------------------------------------------------
create table if not exists public.eventsub_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  channel_id      uuid not null references public.channels (id) on delete cascade,
  type            text not null,
  subscription_id text not null,
  status          text not null default 'pending',
  created_at      timestamptz not null default now(),
  constraint eventsub_unique unique (channel_id, type)
);

-- -----------------------------------------------------------------------------
-- processed_events: Idempotenz fuer EventSub (Twitch kann Events wiederholen)
-- -----------------------------------------------------------------------------
create table if not exists public.processed_events (
  id         text primary key,
  created_at timestamptz not null default now()
);

create index if not exists processed_events_age_idx on public.processed_events (created_at);

-- -----------------------------------------------------------------------------
-- oauth_states: CSRF-Schutz + Rueckkehr-Ziel fuer OAuth-Flows
-- -----------------------------------------------------------------------------
create table if not exists public.oauth_states (
  state      text primary key,
  provider   text not null,
  channel_id uuid references public.channels (id) on delete cascade,
  redirect   text,
  created_at timestamptz not null default now(),
  constraint oauth_provider_chk check (provider in ('twitch', 'spotify'))
);

create index if not exists oauth_states_age_idx on public.oauth_states (created_at);
