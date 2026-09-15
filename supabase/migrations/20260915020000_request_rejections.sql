-- =============================================================================
-- SongPilot - Abgelehnte Wuensche festhalten
--
-- Angenommene Wuensche stehen in queue_items. Abgelehnte verschwanden bisher
-- spurlos: Der Zuschauer bekam eine Absage im Chat, danach war sie weg.
--
-- Im Betrieb fuehrt das zum Raten. Ein Streamer meldete "Explicit eingeschaltet
-- und gespeichert, geht trotzdem nicht" - nachpruefbar war nur, dass die
-- Einstellung korrekt gespeichert war. WARUM sein Wunsch scheiterte, liess sich
-- nicht mehr feststellen, weil es dazu keinerlei Aufzeichnung gab.
--
-- Diese Tabelle schliesst die Luecke. Sie speichert bewusst auch den Rohtext
-- der Eingabe: ohne ihn weiss man zwar, DASS etwas abgelehnt wurde, aber nicht
-- was jemand ueberhaupt versucht hat.
--
-- Kurzlebig: sp_cleanup raeumt nach sieben Tagen ab. Das ist eine
-- Diagnosehilfe, kein Archiv - und je weniger Chatverlauf wir aufheben, desto
-- besser.
-- =============================================================================

create table if not exists public.request_rejections (
  id            uuid primary key default gen_random_uuid(),
  channel_id    uuid not null references public.channels (id) on delete cascade,

  /** Was der Zuschauer getippt hat (gekuerzt). */
  input         text not null,
  /** Die Absage, die im Chat stand - sie nennt den Grund im Klartext. */
  reason        text not null,

  requested_by  text,
  source        text not null default 'chat',
  created_at    timestamptz not null default now()
);

create index if not exists rejections_channel_idx
  on public.request_rejections (channel_id, created_at desc);

alter table public.request_rejections enable row level security;
revoke all on public.request_rejections from anon, authenticated;


-- -----------------------------------------------------------------------------
-- Aufraeumen mitnehmen.
-- -----------------------------------------------------------------------------
create or replace function public.sp_cleanup()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from processed_events    where created_at < now() - interval '6 hours';
  delete from oauth_states        where created_at < now() - interval '30 minutes';
  delete from skip_votes          where created_at < now() - interval '1 day';
  delete from request_rejections  where created_at < now() - interval '7 days';

  update coop_sessions
  set status = 'ended', ended_at = now()
  where status <> 'ended'
    and coalesce(activated_at, created_at) < now() - interval '12 hours';
end;
$fn$;
