-- =============================================================================
-- SongPilot - Nachrichten kommen ausschliesslich vom Bot-Account
--
-- Bisher gab es die Wahl zwischen dem Bot und dem eigenen Twitch-Account des
-- Streamers, und der Bot fiel auf den Streamer zurueck, wenn etwas klemmte.
--
-- Beides entfaellt. Ein Song-Request-Bot, der unter dem Namen des Streamers
-- schreibt, sieht im Chat so aus, als wuerde der Streamer selbst dauernd
-- Songtitel posten - das ist ausdruecklich unerwuenscht. Auch als stiller
-- Rueckfall: Genau dann faellt es naemlich niemandem auf.
--
-- Damit verschwindet die Einstellung ersatzlos. Eine Einstellung, die nur noch
-- einen zulaessigen Wert hat, ist keine Einstellung mehr, sondern eine Falle
-- fuer den naechsten, der sie liest.
--
-- Folge, bewusst in Kauf genommen: Ist kein Bot verbunden, antwortet SongPilot
-- gar nicht mehr im Chat. Das Dashboard weist deutlich darauf hin - eine
-- sichtbare Luecke ist besser als ein Bot, der sich als der Streamer ausgibt.
-- =============================================================================

alter table public.channel_settings drop constraint if exists settings_sender_chk;
alter table public.channel_settings drop column if exists sender_identity;
