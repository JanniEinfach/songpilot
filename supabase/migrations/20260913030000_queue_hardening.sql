-- =============================================================================
-- SongPilot - Haertung der Queue-Buchhaltung
--
-- Drei Fehler, die erst unter Last oder im Dauerbetrieb auftreten. Alle drei
-- wurden bei einem Review der Nebenlaeufigkeit gefunden, nicht im Betrieb -
-- genau deshalb stehen sie hier zusammen und nicht verteilt.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1) sp_claim_next: zwei getrennte Sperren waren eine Sperre zu viel
--
-- sp_claim_next und sp_advance sperrten auf 'sp_push:<kanal>', waehrend
-- sp_enqueue, sp_clear_queue, sp_remove_last und sp_reorder auf
-- 'sp_queue:<kanal>' sperrten. Zwei verschiedene Sperren schliessen sich
-- gegenseitig nicht aus - die Funktionen liefen also ungebremst parallel.
--
-- Der konkrete Schaden: sp_claim_next sucht einen Eintrag mit status='queued',
-- danach setzt ein Moderator per !clearqueue alles auf 'removed', und erst
-- dann fuehrt sp_claim_next sein UPDATE aus - ohne Bedingung auf den Status.
-- Ergebnis: ein bereits entfernter Song wurde wieder auf 'pushed' gehoben und
-- an Spotify uebergeben. Die Queue war geleert, der Song lief trotzdem.
--
-- Zwei Gegenmassnahmen, bewusst beide:
--   a) dieselbe Sperre wie alle anderen Queue-Funktionen
--   b) das UPDATE haelt zusaetzlich am erwarteten Status fest
-- Punkt b allein wuerde reichen; er schuetzt aber auch dann noch, wenn spaeter
-- jemand eine neue Funktion mit falscher Sperre hinzufuegt.
--
--
-- 2) Ein haengengebliebenes 'pushed' blockierte den Kanal dauerhaft
--
-- sp_claim_next bricht ab, sobald irgendein Eintrag 'pushed' ist - das ist
-- richtig, denn es soll immer nur genau ein Song bei Spotify liegen. Wird
-- dieser Song aber nie gespielt (Geraet weg, Streamer startet manuell etwas
-- anderes, Spotify verwirft die Queue), bleibt er fuer immer 'pushed'.
-- Danach liefert sp_claim_next nie wieder etwas: die Warteschlange des Kanals
-- steht still, und zwar ohne Fehlermeldung.
--
-- Es gibt zwar eine Aufraeumroutine im Player-Sync, die genau das erkennt -
-- sie braucht dafuer aber eine erfolgreiche Spotify-Antwort. Faellt die
-- dauerhaft aus, greift sie nie.
--
-- Deshalb hier ein Notausstieg, der ohne Spotify auskommt: ein 'pushed'-Eintrag,
-- der nach einer Stunde weder gespielt noch abgeschlossen wurde, gilt als
-- verloren. Eine Stunde ist grosszuegig - ein uebergebener Song startet
-- normalerweise binnen einer Minute. Pausiert der Streamer laenger, wird
-- hoechstens ein Song zusaetzlich uebergeben; das korrigiert sich von selbst.
-- Ein dauerhaft stehender Kanal korrigiert sich nie.
-- -----------------------------------------------------------------------------

create or replace function public.sp_claim_next(p_channel uuid)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_id uuid;
  v_updated int;
begin
  -- Dieselbe Sperre wie alle anderen Queue-Funktionen des Kanals.
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  -- Notausstieg: verlorene Uebergaben freigeben, bevor wir aufgeben.
  update queue_items
  set status = 'skipped',
      removed_at = now(),
      finished_at = now(),
      removed_reason = 'push_timeout'
  where channel_id = p_channel
    and status = 'pushed'
    and pushed_at is not null
    and pushed_at < now() - interval '1 hour';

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

  -- Am Status festhalten: der Eintrag darf zwischen Auswahl und Update nicht
  -- entfernt worden sein.
  update queue_items
  set status = 'pushed', pushed_at = now()
  where id = v_id and status = 'queued';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return;
  end if;

  return query select * from queue_items where id = v_id;
end;
$fn$;


-- -----------------------------------------------------------------------------
-- sp_advance: gleiche Sperre wie der Rest, sonst laeuft es an sp_claim_next
-- vorbei und kann denselben Eintrag gleichzeitig umbuchen.
-- -----------------------------------------------------------------------------

create or replace function public.sp_advance(p_channel uuid, p_track_id text)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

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
-- 3) sp_promote: Vorziehen war nicht atomar
--
-- Bisher las das Dashboard die hoechste Prioritaet des Kanals und schrieb sie
-- danach in einem zweiten Aufruf um eins erhoeht zurueck. Ziehen zwei
-- Moderatoren gleichzeitig je einen Song vor, lesen beide denselben Wert und
-- schreiben dieselbe neue Prioritaet - einer der beiden Songs laeuft dann
-- nicht als naechster, obwohl die Oberflaeche es bestaetigt hat.
--
-- Lesen und Schreiben gehoeren damit in dieselbe Transaktion, unter dieselbe
-- Kanalsperre wie alle anderen Queue-Aenderungen.
-- -----------------------------------------------------------------------------

create or replace function public.sp_promote(p_channel uuid, p_item uuid)
returns setof public.queue_items
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_next int;
  v_updated int;
begin
  perform pg_advisory_xact_lock(hashtextextended('sp_queue:' || p_channel::text, 0));

  select coalesce(max(q.priority), 0) + 1 into v_next
  from queue_items q
  where q.channel_id = p_channel and q.status = 'queued';

  update queue_items
  set priority = v_next
  where id = p_item and channel_id = p_channel and status = 'queued';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return;
  end if;

  return query select * from queue_items where id = p_item;
end;
$fn$;


-- -----------------------------------------------------------------------------
-- Rechte: wie alle sp_*-Funktionen nur fuer die Service-Rolle.
-- Postgres vergibt EXECUTE auf neue Funktionen sonst an PUBLIC - bei
-- SECURITY DEFINER waere das der Weg, mit dem oeffentlichen anon-Key in
-- fremden Queues zu schreiben.
-- -----------------------------------------------------------------------------
revoke all on function public.sp_promote(uuid, uuid) from public;
grant execute on function public.sp_promote(uuid, uuid) to service_role;
