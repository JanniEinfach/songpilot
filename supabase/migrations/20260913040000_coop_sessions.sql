-- =============================================================================
-- SongPilot - Gemeinsame Song-Requests (Koop-Sitzung)
--
-- Zwei Streamer, die zusammen senden, koppeln ihre Warteschlangen: ein Wunsch
-- aus dem einen Chat landet auch beim anderen. Ausdrueckliche Anforderungen:
--
--   * Zusatzfunktion, standardmaessig aus
--   * beide muessen zustimmen, sonst passiert nichts
--   * schaltet einer ab, ist es sofort fuer beide aus
--
-- Modellierung: genau EINE Zeile pro Paar, die ihren Zustand wechselt
-- (pending -> active -> ended -> pending ...). Das haelt die Tabelle klein und
-- macht "gibt es zwischen A und B gerade etwas?" zu einer einzigen Zeile statt
-- zu einer Historie, die man erst sortieren muesste.
--
-- Damit A-B und B-A nicht zwei verschiedene Paare sind, werden die beiden
-- Kanal-IDs immer sortiert abgelegt (channel_low < channel_high). Ohne diese
-- Normalisierung braeuchte jede Abfrage zwei Richtungen und die Eindeutigkeit
-- waere nicht erzwingbar.
-- =============================================================================

create table if not exists public.coop_sessions (
  id             uuid primary key default gen_random_uuid(),

  channel_low    uuid not null references public.channels (id) on delete cascade,
  channel_high   uuid not null references public.channels (id) on delete cascade,

  -- Wer hat die Einladung ausgesprochen (fuer die Anzeige "X hat dich eingeladen").
  invited_by     uuid not null references public.channels (id) on delete cascade,

  -- Zustimmung beider Seiten. Beide true = die Sitzung laeuft.
  accepted_low   boolean not null default false,
  accepted_high  boolean not null default false,

  status         text not null default 'pending',

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- Wann wurde die Sitzung scharf geschaltet?
  --
  -- Bewusst NICHT updated_at dafuer verwenden: das setzt der Trigger bei
  -- jeder beliebigen Aenderung zurueck. Die Laufzeit einer Kopplung darf
  -- nicht davon abhaengen, ob jemand nebenbei ein Feld angefasst hat.
  activated_at   timestamptz,
  ended_at       timestamptz,
  ended_by       uuid references public.channels (id) on delete set null,

  constraint coop_status_valid check (status in ('pending', 'active', 'ended')),
  -- Erzwingt die sortierte Ablage und schliesst nebenbei aus, dass sich ein
  -- Kanal mit sich selbst koppelt.
  constraint coop_sorted check (channel_low < channel_high),
  constraint coop_pair_unique unique (channel_low, channel_high)
);

create index if not exists coop_low_idx  on public.coop_sessions (channel_low, status);
create index if not exists coop_high_idx on public.coop_sessions (channel_high, status);

drop trigger if exists coop_touch on public.coop_sessions;
create trigger coop_touch
  before update on public.coop_sessions
  for each row execute function public.sp_touch_updated_at();


-- -----------------------------------------------------------------------------
-- Herkunft eines Wunsches.
--
-- Ein gespiegelter Eintrag stammt aus einem fremden Chat. Ohne diese Spalte
-- saehen die Zuschauer im Overlay einen Namen, den sie noch nie gehoert haben,
-- und niemand koennte erklaeren, woher der Song kommt.
-- -----------------------------------------------------------------------------
alter table public.queue_items
  add column if not exists origin_channel_id uuid references public.channels (id) on delete set null;


-- -----------------------------------------------------------------------------
-- sp_coop_invite: Einladung aussprechen.
--
-- Der Einladende stimmt damit automatisch zu - eine Einladung ohne eigene
-- Zustimmung waere sinnlos. Eine bestehende beendete Zeile wird
-- wiederverwendet, damit pro Paar genau eine Zeile existiert.
--
-- Laeuft bereits eine Sitzung, passiert nichts: erst beenden, dann neu
-- einladen. Sonst koennte eine Einladung eine laufende Kopplung still
-- umbiegen.
-- -----------------------------------------------------------------------------
create or replace function public.sp_coop_invite(p_from uuid, p_to uuid)
returns setof public.coop_sessions
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_low  uuid;
  v_high uuid;
begin
  if p_from = p_to then
    return;
  end if;

  v_low  := least(p_from, p_to);
  v_high := greatest(p_from, p_to);

  -- Wer schon in einer laufenden Sitzung steckt, kann keine zweite eingehen.
  if exists (
    select 1 from coop_sessions
    where status <> 'ended'
      and (channel_low in (p_from, p_to) or channel_high in (p_from, p_to))
      and not (channel_low = v_low and channel_high = v_high)
  ) then
    return;
  end if;

  insert into coop_sessions as c (
    channel_low, channel_high, invited_by,
    accepted_low, accepted_high, status, ended_at, ended_by
  )
  values (
    v_low, v_high, p_from,
    p_from = v_low, p_from = v_high, 'pending', null, null
  )
  on conflict (channel_low, channel_high) do update
  set invited_by    = excluded.invited_by,
      accepted_low  = excluded.accepted_low,
      accepted_high = excluded.accepted_high,
      status        = 'pending',
      created_at    = now(),
      activated_at  = null,
      ended_at      = null,
      ended_by      = null
  where c.status = 'ended';

  return query
    select * from coop_sessions
    where channel_low = v_low and channel_high = v_high and status <> 'ended';
end;
$fn$;


-- -----------------------------------------------------------------------------
-- sp_coop_respond: Einladung annehmen oder ablehnen.
--
-- Der Statuswechsel auf 'active' passiert in derselben Anweisung wie das
-- Setzen der Zustimmung. Zwei getrennte Schritte haetten ein Zeitfenster, in
-- dem beide zugestimmt haben, die Sitzung aber noch nicht laeuft.
-- -----------------------------------------------------------------------------
create or replace function public.sp_coop_respond(p_channel uuid, p_accept boolean)
returns setof public.coop_sessions
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_id   uuid;
  v_low  boolean;
  v_high boolean;
  v_is_low boolean;
begin
  select id, accepted_low, accepted_high, channel_low = p_channel
    into v_id, v_low, v_high, v_is_low
  from coop_sessions
  where status <> 'ended'
    and (channel_low = p_channel or channel_high = p_channel)
  limit 1;

  if v_id is null then
    return;
  end if;

  if not p_accept then
    update coop_sessions
    set status = 'ended', ended_at = now(), ended_by = p_channel
    where id = v_id;

    return query select * from coop_sessions where id = v_id;
    return;
  end if;

  if v_is_low then
    v_low := true;
  else
    v_high := true;
  end if;

  update coop_sessions
  set accepted_low  = v_low,
      accepted_high = v_high,
      status        = case when v_low and v_high then 'active' else 'pending' end,
      activated_at  = case when v_low and v_high then now() else activated_at end
  where id = v_id;

  return query select * from coop_sessions where id = v_id;
end;
$fn$;


-- -----------------------------------------------------------------------------
-- sp_coop_end: Sitzung beenden - von jeder Seite aus.
--
-- "Schaltet einer ab, ist es fuer beide aus" ist damit keine Absprache,
-- sondern eine Eigenschaft der Daten: es gibt nur eine Zeile, und die ist
-- danach beendet.
-- -----------------------------------------------------------------------------
create or replace function public.sp_coop_end(p_channel uuid)
returns int
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_count int;
begin
  with closed as (
    update coop_sessions
    set status = 'ended', ended_at = now(), ended_by = p_channel
    where status <> 'ended'
      and (channel_low = p_channel or channel_high = p_channel)
    returning 1
  )
  select count(*) into v_count from closed;

  return coalesce(v_count, 0);
end;
$fn$;


-- -----------------------------------------------------------------------------
-- sp_coop_partner: Mit wem laeuft gerade eine aktive Sitzung?
--
-- Wird bei jedem angenommenen Wunsch aufgerufen und muss deshalb billig sein -
-- eine Zeile ueber den Index, mehr nicht.
-- -----------------------------------------------------------------------------
create or replace function public.sp_coop_partner(p_channel uuid)
returns uuid
language sql
security definer
set search_path = public
as $fn$
  select case when channel_low = p_channel then channel_high else channel_low end
  from coop_sessions
  where status = 'active'
    and (channel_low = p_channel or channel_high = p_channel)
    -- Notbremse: eine Kopplung soll niemals unbemerkt weiterlaufen. Wird das
    -- Streamende verpasst (Twitch-Ereignis verloren, Browser zu), endet sie
    -- hier spaetestens nach zwoelf Stunden von selbst. Die Funktion ist
    -- bewusst die Stelle dafuer: was hier nichts liefert, spiegelt auch nichts.
    and coalesce(activated_at, created_at) > now() - interval '12 hours'
  limit 1;
$fn$;


-- -----------------------------------------------------------------------------
-- Vergessene Kopplungen aufraeumen.
--
-- Die Zwoelf-Stunden-Grenze in sp_coop_partner stoppt das Spiegeln sofort;
-- diese Erweiterung bringt danach auch die Zeile in Ordnung, damit im
-- Dashboard nicht "aktiv" steht, was laengst nichts mehr tut.
-- -----------------------------------------------------------------------------
create or replace function public.sp_cleanup()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from processed_events where created_at < now() - interval '6 hours';
  delete from oauth_states    where created_at < now() - interval '30 minutes';
  delete from skip_votes      where created_at < now() - interval '1 day';

  update coop_sessions
  set status = 'ended', ended_at = now()
  where status <> 'ended'
    and coalesce(activated_at, created_at) < now() - interval '12 hours';
end;
$fn$;


-- -----------------------------------------------------------------------------
-- Rechte: wie alle sp_*-Funktionen nur fuer die Service-Rolle. Postgres
-- vergibt EXECUTE auf neue Funktionen sonst an PUBLIC, und alle diese
-- Funktionen sind SECURITY DEFINER - mit dem oeffentlichen anon-Key koennte
-- man sonst fremde Kanaele koppeln.
-- -----------------------------------------------------------------------------
alter table public.coop_sessions enable row level security;
revoke all on public.coop_sessions from public, anon, authenticated;

revoke all on function public.sp_coop_invite(uuid, uuid) from public;
revoke all on function public.sp_coop_respond(uuid, boolean) from public;
revoke all on function public.sp_coop_end(uuid) from public;
revoke all on function public.sp_coop_partner(uuid) from public;

grant execute on function public.sp_coop_invite(uuid, uuid) to service_role;
grant execute on function public.sp_coop_respond(uuid, boolean) to service_role;
grant execute on function public.sp_coop_end(uuid) to service_role;
grant execute on function public.sp_coop_partner(uuid) to service_role;
