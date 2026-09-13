-- =============================================================================
-- SongPilot - Stream-Playlist
--
-- Bisher gab es nur `archive_playlist_id`: eine Playlist, die der Streamer
-- selbst in Spotify anlegen und deren ID er von Hand eintragen musste. Das war
-- eher eine versteckte Option als eine Funktion.
--
-- Daraus wird jetzt eine richtige Stream-Playlist: per Klick im Dashboard
-- angelegt, pro Kanal ein- und ausschaltbar, im Chat abrufbar - und ohne
-- Dubletten, weil eine Playlist mit dreimal demselben Song niemandem hilft.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bestehende Spalte umbenennen (idempotent)
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'channel_settings'
      and column_name = 'archive_playlist_id'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'channel_settings'
      and column_name = 'playlist_id'
  ) then
    alter table public.channel_settings rename column archive_playlist_id to playlist_id;
  end if;
end $$;

alter table public.channel_settings
  add column if not exists playlist_id         text,
  add column if not exists playlist_enabled    boolean not null default false,
  add column if not exists playlist_url        text,
  add column if not exists playlist_name       text,
  add column if not exists playlist_public     boolean not null default false,
  -- Fuer Streamer, die pro Sendung eine eigene Playlist wollen: beim
  -- stream.online-Ereignis wird dann automatisch eine neue angelegt.
  add column if not exists playlist_per_stream boolean not null default false;

-- Wer vorher eine Playlist von Hand eingetragen hatte, soll sie behalten -
-- inklusive eingeschalteter Sammlung.
update public.channel_settings
set playlist_enabled = true
where playlist_id is not null and playlist_enabled = false;

-- -----------------------------------------------------------------------------
-- Dubletten-Schutz
--
-- Spotify laesst denselben Titel beliebig oft in eine Playlist. Statt vor
-- jedem Hinzufuegen die (seitenweise) Playlist abzufragen, merken wir uns
-- hier, was wir bereits eingetragen haben. Der Primaerschluessel macht den
-- Test zu einem einzigen INSERT ... ON CONFLICT DO NOTHING.
-- -----------------------------------------------------------------------------
create table if not exists public.playlist_tracks (
  playlist_id text not null,
  track_id    text not null,
  channel_id  uuid not null references public.channels (id) on delete cascade,
  track_name  text,
  added_at    timestamptz not null default now(),
  primary key (playlist_id, track_id)
);

create index if not exists playlist_tracks_channel_idx
  on public.playlist_tracks (channel_id, added_at desc);

-- Gleiches Sicherheitsmodell wie ueberall: nur der Server kommt heran.
alter table public.playlist_tracks enable row level security;
revoke all on public.playlist_tracks from anon, authenticated;

comment on column public.channel_settings.playlist_id is
  'Spotify-Playlist, in der gewuenschte Songs gesammelt werden.';
comment on column public.channel_settings.playlist_per_stream is
  'Bei stream.online automatisch eine neue Playlist anlegen.';
comment on table public.playlist_tracks is
  'Was bereits in welcher Playlist liegt - verhindert doppelte Eintraege.';
