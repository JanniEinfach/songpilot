-- =============================================================================
-- SongPilot - atomare Queue-Operationen
--
-- Warum Postgres-Funktionen statt Logik im Node-Code?
-- Chat ist bursty: 10 Zuschauer koennen in derselben Millisekunde `!sr` tippen.
-- Ein "erst SELECT count, dann INSERT" im Anwendungscode wuerde Limits
-- zuverlaessig unterlaufen. Alle Pruefungen laufen daher unter einem
-- Advisory-Lock pro Kanal in einer einzigen Transaktion.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- sp_enqueue: Song in die Queue legen, inkl. aller Limitpruefungen.
-- Rueckgabe: result = ok | duplicate | queue_full | user_limit | cooldown
-- Hinweis: die Spalte heisst `queue_position`, weil `position` in Postgres
-- ein reserviertes Wort ist (position(x in y)).
-- -----------------------------------------------------------------------------
create or replace function public.sp_enqueue(
  p_channel                uuid,
  p_track_id               text,
  p_track_uri              text,
  p_track_name             text,
  p_artist_names           text,
  p_album_name             text,
  p_album_image_url        text,
  p_duration_ms            int,
  p_explicit               boolean,
  p_requested_by_id        text,
  p_requested_by_name      text,
  p_source                 text,
  p_priority               int,
  p_max_per_user           int,
  p_max_queue              int,
  p_cooldown_seconds       int,
  p_dup_window_minutes     int,
  p_bypass_limits          boolean
)
returns table (result text, detail text, item_id uuid, queue_position int)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_active      int;
  v_user_active int;
  v_last        timestamptz;
  v_wait        int;
  v_id          uuid;
  v_sort        double precision;
  v_pos         int;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  -- 1) Duplikate (laeuft gerade / liegt in der Queue / lief kuerzlich)
  if coalesce(p_dup_window_minutes, 0) > 0 then
    if exists (
      select 1
      from queue_items q
      where q.channel_id = p_channel
        and q.track_id = p_track_id
        and (
          q.status in ('queued', 'pushed', 'playing')
          or (q.played_at is not null and q.played_at > now() - make_interval(mins => p_dup_window_minutes))
        )
    ) then
      return query select 'duplicate'::text, p_dup_window_minutes::text, null::uuid, null::int;
      return;
    end if;
  end if;

  select count(*) into v_active
  from queue_items q
  where q.channel_id = p_channel and q.status in ('queued', 'pushed');

  if not coalesce(p_bypass_limits, false) then
    -- 2) Queue-Laenge
    if coalesce(p_max_queue, 0) > 0 and v_active >= p_max_queue then
      return query select 'queue_full'::text, p_max_queue::text, null::uuid, null::int;
      return;
    end if;

    if p_requested_by_id is not null then
      -- 3) Requests pro Zuschauer
      if coalesce(p_max_per_user, 0) > 0 then
        select count(*) into v_user_active
        from queue_items q
        where q.channel_id = p_channel
          and q.requested_by_id = p_requested_by_id
          and q.status in ('queued', 'pushed');

        if v_user_active >= p_max_per_user then
          return query select 'user_limit'::text, p_max_per_user::text, null::uuid, null::int;
          return;
        end if;
      end if;

      -- 4) Cooldown
      if coalesce(p_cooldown_seconds, 0) > 0 then
        select max(q.created_at) into v_last
        from queue_items q
        where q.channel_id = p_channel and q.requested_by_id = p_requested_by_id;

        if v_last is not null then
          v_wait := ceil(p_cooldown_seconds - extract(epoch from (now() - v_last)))::int;
          if v_wait > 0 then
            return query select 'cooldown'::text, v_wait::text, null::uuid, null::int;
            return;
          end if;
        end if;
      end if;
    end if;
  end if;

  select coalesce(max(q.sort_order), 0) + 1 into v_sort
  from queue_items q
  where q.channel_id = p_channel;

  insert into queue_items (
    channel_id, status, sort_order, priority,
    track_id, track_uri, track_name, artist_names, album_name, album_image_url,
    duration_ms, explicit, requested_by_id, requested_by_name, source
  ) values (
    p_channel, 'queued', v_sort, coalesce(p_priority, 0),
    p_track_id, p_track_uri, p_track_name, p_artist_names, p_album_name, p_album_image_url,
    p_duration_ms, coalesce(p_explicit, false), p_requested_by_id, p_requested_by_name,
    coalesce(p_source, 'chat')
  )
  returning id into v_id;

  -- Position = Anzahl der Eintraege, die vor oder an derselben Stelle stehen.
  select count(*) into v_pos
  from queue_items q, queue_items me
  where me.id = v_id
    and q.channel_id = p_channel
    and q.status in ('queued', 'pushed')
    and (
      q.priority > me.priority
      or (q.priority = me.priority and q.sort_order <= me.sort_order)
    );

  return query select 'ok'::text, null::text, v_id, v_pos;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_claim_next: naechsten Song fuer die Uebergabe an Spotify reservieren.
-- Liefert 0 Zeilen, wenn nichts zu tun ist (leer oder schon etwas 'pushed').
-- -----------------------------------------------------------------------------
create or replace function public.sp_claim_next(p_channel uuid)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_push:' || p_channel::text, 0));

  if exists (select 1 from queue_items where channel_id = p_channel and status = 'pushed') then
    return;
  end if;

  select q.id into v_id
  from queue_items q
  where q.channel_id = p_channel and q.status = 'queued'
  order by q.priority desc, q.sort_order asc
  limit 1;

  if v_id is null then
    return;
  end if;

  update queue_items
  set status = 'pushed', pushed_at = now()
  where id = v_id;

  return query select * from queue_items where id = v_id;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_advance: Spotify hat den Track gewechselt -> Buchhaltung nachziehen.
-- Liefert den aktuell laufenden Queue-Eintrag (falls es einer von uns ist).
-- -----------------------------------------------------------------------------
create or replace function public.sp_advance(p_channel uuid, p_track_id text)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_push:' || p_channel::text, 0));

  -- Laufenden Eintrag abschliessen, wenn Spotify inzwischen etwas anderes spielt.
  update queue_items
  set status = 'played', finished_at = now()
  where channel_id = p_channel
    and status = 'playing'
    and (p_track_id is null or track_id is distinct from p_track_id);

  -- Uebergebenen Eintrag auf "laeuft jetzt" heben.
  if p_track_id is not null then
    update queue_items
    set status = 'playing', played_at = coalesce(played_at, now())
    where id = (
      select q.id from queue_items q
      where q.channel_id = p_channel and q.status = 'pushed' and q.track_id = p_track_id
      order by q.pushed_at asc nulls last
      limit 1
    );
  end if;

  return query
    select * from queue_items
    where channel_id = p_channel and status = 'playing'
    limit 1;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_set_status: Einzelnen Eintrag umbuchen (skip / remove) inkl. Zeitstempel.
-- -----------------------------------------------------------------------------
create or replace function public.sp_set_status(p_item uuid, p_status text, p_reason text)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
begin
  update queue_items
  set status = p_status,
      removed_reason = coalesce(p_reason, removed_reason),
      removed_at  = case when p_status in ('removed', 'skipped') then now() else removed_at end,
      finished_at = case when p_status in ('removed', 'skipped', 'played') then now() else finished_at end
  where id = p_item;

  return query select * from queue_items where id = p_item;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_remove_last: letzten offenen Request eines Zuschauers entfernen.
-- -----------------------------------------------------------------------------
create or replace function public.sp_remove_last(p_channel uuid, p_user_id text)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  select q.id into v_id
  from queue_items q
  where q.channel_id = p_channel
    and q.requested_by_id = p_user_id
    and q.status = 'queued'
  order by q.created_at desc
  limit 1;

  if v_id is null then
    return;
  end if;

  update queue_items
  set status = 'removed', removed_at = now(), finished_at = now(), removed_reason = 'self'
  where id = v_id;

  return query select * from queue_items where id = v_id;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_clear_queue: alle wartenden Eintraege verwerfen. Liefert die Anzahl.
-- -----------------------------------------------------------------------------
create or replace function public.sp_clear_queue(p_channel uuid, p_reason text)
returns int
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  with cleared as (
    update queue_items
    set status = 'removed', removed_at = now(), finished_at = now(),
        removed_reason = coalesce(p_reason, 'cleared')
    where channel_id = p_channel and status = 'queued'
    returning 1
  )
  select count(*) into v_count from cleared;

  return coalesce(v_count, 0);
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_reorder: Reihenfolge der wartenden Eintraege neu setzen (Dashboard).
-- -----------------------------------------------------------------------------
create or replace function public.sp_reorder(p_channel uuid, p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  with ranked as (
    select t.id, t.ord
    from unnest(p_ids) with ordinality as t(id, ord)
  ),
  updated as (
    update queue_items q
    set sort_order = r.ord
    from ranked r
    where q.id = r.id and q.channel_id = p_channel and q.status = 'queued'
    returning 1
  )
  select count(*) into v_count from updated;

  return coalesce(v_count, 0);
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_vote_skip: Stimme zaehlen (ein Vote pro Zuschauer pro Song).
-- -----------------------------------------------------------------------------
create or replace function public.sp_vote_skip(p_channel uuid, p_item uuid, p_voter text)
returns int
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_count int;
begin
  insert into skip_votes (channel_id, queue_item_id, voter_id)
  values (p_channel, p_item, p_voter)
  on conflict (queue_item_id, voter_id) do nothing;

  select count(*) into v_count from skip_votes where queue_item_id = p_item;
  return coalesce(v_count, 0);
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_stats: Kennzahlen fuer das Dashboard (ein Roundtrip).
-- -----------------------------------------------------------------------------
create or replace function public.sp_stats(p_channel uuid, p_days int default 30)
returns json
language sql
security definer
set search_path = public
as $fn$
  select json_build_object(
    'top_requesters', coalesce((
      select json_agg(x) from (
        select requested_by_name as name, count(*)::int as plays
        from queue_items
        where channel_id = p_channel
          and requested_by_name is not null
          and created_at > now() - make_interval(days => p_days)
        group by 1 order by 2 desc, 1 asc limit 10
      ) x
    ), '[]'::json),
    'top_tracks', coalesce((
      select json_agg(x) from (
        select track_name as title, artist_names as artist, count(*)::int as plays
        from queue_items
        where channel_id = p_channel
          and created_at > now() - make_interval(days => p_days)
        group by 1, 2 order by 3 desc, 1 asc limit 10
      ) x
    ), '[]'::json),
    'totals', (
      select json_build_object(
        'requests', count(*)::int,
        'played', count(*) filter (where status = 'played')::int,
        'skipped', count(*) filter (where status = 'skipped')::int,
        'removed', count(*) filter (where status = 'removed')::int,
        'minutes', coalesce(round(sum(duration_ms) filter (where status = 'played') / 60000.0)::int, 0),
        'unique_requesters', count(distinct requested_by_id)::int
      )
      from queue_items
      where channel_id = p_channel
        and created_at > now() - make_interval(days => p_days)
    )
  );
$fn$;

-- -----------------------------------------------------------------------------
-- sp_cleanup: kurzlebige Hilfszeilen aufraeumen (vom Cron aufgerufen).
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
end;
$fn$;

-- -----------------------------------------------------------------------------
-- sp_due_for_sync: Kanaele, die der Cron abgleichen soll.
-- -----------------------------------------------------------------------------
create or replace function public.sp_due_for_sync(p_limit int default 25)
returns setof uuid
language sql
security definer
set search_path = public
as $fn$
  select c.id
  from channels c
  join channel_settings s on s.channel_id = c.id
  where s.enabled
    and c.spotify_refresh_token_enc is not null
    and (
      exists (select 1 from queue_items q where q.channel_id = c.id and q.status in ('queued', 'pushed'))
      or exists (select 1 from now_playing n where n.channel_id = c.id and n.is_playing)
    )
  order by c.last_sync_at asc nulls first
  limit p_limit;
$fn$;
