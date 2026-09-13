-- =============================================================================
-- SongPilot - Vertraute
--
-- Zuschauer, die die Mod-Befehle von SongPilot nutzen duerfen, ohne auf Twitch
-- Moderator zu sein. Typischer Fall: jemand kuemmert sich um die Musik, soll
-- aber keine Twitch-Moderationsrechte bekommen (Timeouts, Bans, Titel aendern).
--
-- Bewusst eine eigene Tabelle statt eines weiteren `kind` in der Sperrliste:
-- eine Erlaubnisliste ist inhaltlich das Gegenteil einer Sperrliste, und beides
-- in einer Tabelle zu mischen laedt zu Fehlern ein.
--
-- Schluessel ist die Twitch-User-ID, nicht der Login: Logins lassen sich
-- aendern, IDs nicht. Der Login wird nur zur Anzeige mitgefuehrt.
-- =============================================================================

create table if not exists public.trusted_users (
  channel_id     uuid not null references public.channels (id) on delete cascade,
  twitch_user_id text not null,
  twitch_login   text not null,
  display_name   text,
  added_by       text,
  created_at     timestamptz not null default now(),
  primary key (channel_id, twitch_user_id)
);

create index if not exists trusted_users_login_idx
  on public.trusted_users (channel_id, lower(twitch_login));

alter table public.trusted_users enable row level security;
revoke all on public.trusted_users from anon, authenticated;

comment on table public.trusted_users is
  'Zuschauer, die die Mod-Befehle von SongPilot nutzen duerfen.';
comment on column public.trusted_users.twitch_user_id is
  'Stabiler Schluessel - Logins koennen sich aendern.';
