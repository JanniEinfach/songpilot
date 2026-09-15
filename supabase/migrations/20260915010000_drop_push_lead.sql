-- =============================================================================
-- SongPilot - "Vorlauf" entfaellt
--
-- push_lead_seconds bestimmte, wie viele Sekunden vor Songende der naechste
-- Titel an Spotify uebergeben wird. Das setzte voraus, dass in genau diesem
-- Fenster jemand nachsieht - und daran ist es im Betrieb gescheitert: Lief
-- kein Overlay und schrieb niemand im Chat, endete der Song ins Leere und es
-- blieb still.
--
-- Stattdessen liegt der naechste Song jetzt schon bei Spotify, sobald der
-- aktuelle laeuft. Spotify spielt dann von selbst weiter, auch wenn uns eine
-- Weile niemand aufweckt.
--
-- Damit hat die Einstellung keine Wirkung mehr, und ein Regler ohne Wirkung
-- ist eine Falle fuer den naechsten, der ihn liest.
--
-- Die Bereichspruefung muss dafuer neu gesetzt werden: sie nannte die Spalte
-- namentlich und wuerde das Loeschen sonst blockieren.
-- =============================================================================

alter table public.channel_settings drop constraint if exists settings_limits_chk;
alter table public.channel_settings drop column if exists push_lead_seconds;

alter table public.channel_settings add constraint settings_limits_chk check (
  max_requests_per_user between 0 and 50
  and max_queue_length between 0 and 500
  and max_song_seconds between 30 and 3600
  and min_song_seconds between 0 and 3600
  and cooldown_seconds between 0 and 3600
  and duplicate_window_minutes between 0 and 10080
  and sub_bonus_requests between 0 and 50
  and vote_skip_votes between 1 and 1000
);
