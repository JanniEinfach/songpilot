-- =============================================================================
-- SongPilot - Der Bot-Account wird der Normalfall
--
-- Bisher antwortete SongPilot unter dem Namen des Streamers, und der
-- Bot-Account war eine Option, die man suchen musste. Das ist verkehrt herum:
-- Ein Bot, der unter deinem eigenen Namen schreibt, sieht im Chat so aus, als
-- wuerdest du selbst dauernd Songtitel posten.
--
-- Also dreht sich die Voreinstellung um. Unter eigenem Namen zu antworten
-- bleibt moeglich, ist aber ab jetzt die bewusste Ausnahme.
--
-- Gefahrlos, weil replyInChat ohnehin auf den Streamer zurueckfaellt, wenn
-- kein Bot verbunden ist oder dessen Nachricht scheitert. Ist noch kein Bot
-- da, aendert diese Migration also nichts am sichtbaren Verhalten.
-- =============================================================================

alter table public.channel_settings
  alter column sender_identity set default 'bot';

-- Bestehende Kanaele mitnehmen.
--
-- Bewusst ohne Ausnahme: Zu diesem Zeitpunkt konnte niemand 'broadcaster'
-- absichtlich gewaehlt haben - es war schlicht der einzige Wert, den es als
-- Voreinstellung gab. Eine "wer hat es bewusst gesetzt"-Unterscheidung gibt
-- die Datenlage nicht her, und wer seinen Namen zurueck will, stellt es in
-- den Einstellungen um.
update public.channel_settings
set sender_identity = 'bot'
where sender_identity = 'broadcaster';
