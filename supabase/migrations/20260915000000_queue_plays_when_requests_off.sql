-- =============================================================================
-- SongPilot - "Song-Requests aus" haelt die Wiedergabe nicht mehr an
--
-- Realer Vorfall: Mitten in einem Stream wurden die Song-Requests
-- abgeschaltet. Damit hoerte auch die Musik auf - die bereits eingereihten
-- Songs wurden nie mehr an Spotify uebergeben, und der Cron liess den Kanal
-- vollstaendig aus. Fuer den Streamer sah das aus wie ein Ausfall des Bots.
--
-- Der Schalter heisst "Song-Requests aktiv" und die Absage im Chat lautet
-- "Song-Requests sind gerade aus". Beides verspricht genau eine Wirkung: keine
-- NEUEN Wuensche. Dass er zusaetzlich die Wiedergabe einfriert, stand nirgends
-- und erwartet niemand - wer Wuensche schliesst, will nicht, dass die Musik
-- stehenbleibt.
--
-- Die Pruefung auf `enabled` entfaellt deshalb hier. Sie bleibt an der einen
-- Stelle, an die sie gehoert: beim Annehmen neuer Wuensche (siehe addRequest).
--
-- Die Sparsamkeit der Funktion bleibt unangetastet - es werden weiterhin nur
-- Kanaele geliefert, bei denen es tatsaechlich etwas zu tun gibt und die
-- Spotify verbunden haben.
-- =============================================================================

create or replace function public.sp_due_for_sync(p_limit int default 25)
returns setof uuid
language sql
security definer
set search_path = public
as $fn$
  select c.id
  from channels c
  join channel_settings s on s.channel_id = c.id
  where c.spotify_refresh_token_enc is not null
    and (
      exists (select 1 from queue_items q where q.channel_id = c.id and q.status in ('queued', 'pushed'))
      or exists (select 1 from now_playing n where n.channel_id = c.id and n.is_playing)
    )
  order by c.last_sync_at asc nulls first
  limit p_limit;
$fn$;
