-- =============================================================================
-- SongPilot - Tabellenrechte fuer die Service-Rolle ausdruecklich vergeben
--
-- Supabase gibt neue Tabellen im Schema public seit 2026 nicht mehr
-- automatisch fuer die API-Rollen frei (Einstellung "Automatically expose new
-- tables" der Data API): Standard fuer neue Projekte seit dem 30. Mai 2026,
-- fuer neu angelegte Tabellen in bestehenden Projekten seit dem 30. Oktober
-- 2026.
--
-- SongPilot spricht ausschliesslich mit dem Service-Key ueber die Data API.
-- Ohne diese Rechte legt ein frisches Projekt zwar alle Tabellen an, aber der
-- Server bekommt auf jede Abfrage "permission denied for table". Bestehende
-- Installationen haben die Rechte bereits - fuer sie aendert sich nichts.
--
-- Bewusst eng gehalten:
--  - nur service_role; anon und authenticated bekommen weiterhin nichts
--    (siehe 20260912120200_rls.sql),
--  - nur die eigenen Tabellen; Tabellen anderer Projekte in derselben
--    Datenbank bleiben unberuehrt,
--  - keine Aenderung der Default-Privilegien des Projekts.
--
-- Wer kuenftig eine Tabelle anlegt, vergibt die Rechte in derselben
-- Migration. tests/db-bundle.test.ts prueft das fuer jede Tabelle.
--
-- Idempotent: ein GRANT auf ein vorhandenes Recht aendert nichts.
-- =============================================================================

grant usage on schema public to service_role;

grant select, insert, update, delete on table
  public.channels,
  public.channel_settings,
  public.queue_items,
  public.now_playing,
  public.blocklist,
  public.skip_votes,
  public.eventsub_subscriptions,
  public.processed_events,
  public.oauth_states,
  public.playlist_tracks,
  public.trusted_users,
  public.coop_sessions,
  public.bot_account,
  public.request_rejections
to service_role;
