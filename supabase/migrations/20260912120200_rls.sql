-- =============================================================================
-- SongPilot - Row Level Security
--
-- Sicherheitsmodell: KEIN Client sprich direkt mit Supabase.
-- Alle Zugriffe laufen ueber Next.js Route Handler / Server Actions mit dem
-- Service-Role-Key (der RLS bewusst umgeht). Deshalb wird RLS hier aktiviert
-- und es werden absichtlich KEINE Policies angelegt: anon/authenticated
-- bekommen damit genau nichts zu sehen, selbst wenn der anon-Key leakt.
-- =============================================================================

alter table public.channels               enable row level security;
alter table public.channel_settings       enable row level security;
alter table public.queue_items            enable row level security;
alter table public.now_playing            enable row level security;
alter table public.blocklist              enable row level security;
alter table public.skip_votes             enable row level security;
alter table public.eventsub_subscriptions enable row level security;
alter table public.processed_events       enable row level security;
alter table public.oauth_states           enable row level security;

-- Rechte der oeffentlichen Rollen hart entziehen (Guertel + Hosentraeger).
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

-- Kuenftige Objekte ebenfalls nicht freigeben.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- Die Token-Spalten enthalten verschluesselte Secrets - dokumentieren, damit
-- niemand auf die Idee kommt, sie per View oder Export nach vorne zu geben.
comment on column public.channels.twitch_access_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';
comment on column public.channels.twitch_refresh_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';
comment on column public.channels.spotify_access_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';
comment on column public.channels.spotify_refresh_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';
comment on column public.channels.spotify_client_secret_enc is
  'AES-256-GCM (ENCRYPTION_KEY). BYO-Spotify-App des Streamers.';
comment on column public.channels.overlay_token is
  'Geheimes Token in der OBS-Overlay-URL. Rotierbar ueber das Dashboard.';
