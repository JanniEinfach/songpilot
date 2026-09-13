-- =============================================================================
-- SongPilot - Live-Status verlaesslich machen
--
-- Problem: `is_live` wurde ausschliesslich ueber die EventSub-Ereignisse
-- stream.online / stream.offline gepflegt. EventSub liefert aber nur, was NACH
-- dem Anlegen der Subscription passiert. Wer beim Verbinden bereits live war,
-- blieb in der Datenbank dauerhaft "offline" - mit der Folge, dass bei
-- `offline_requests = false` gar keine Wuensche mehr angenommen wurden.
--
-- Events liefern Aenderungen, nicht den Ist-Zustand. Deshalb wird der Status
-- zusaetzlich aktiv abgeglichen; dieser Zeitstempel begrenzt, wie oft.
-- =============================================================================

alter table public.channels
  add column if not exists live_checked_at timestamptz;

comment on column public.channels.live_checked_at is
  'Letzter aktive Abgleich des Live-Status ueber die Helix-API.';
