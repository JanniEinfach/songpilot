-- =============================================================================
-- SongPilot - Der Bot-Account wird der Normalfall
--
-- Bisher antwortete SongPilot unter dem Namen des Streamers, und der
-- Bot-Account war eine Option, die man suchen musste. Das ist verkehrt herum:
-- Ein Bot, der unter deinem eigenen Namen schreibt, sieht im Chat so aus, als
-- wuerdest du selbst dauernd Songtitel posten.
--
-- HINWEIS: Diese Migration ist inzwischen ueberholt. Die naechste
-- (20260914020000_bot_only.sql) entfernt die Spalte ganz, weil der Bot nicht
-- nur die Voreinstellung, sondern der einzige Absender sein soll.
--
-- Sie bleibt trotzdem stehen und ist deshalb gegen eine fehlende Spalte
-- abgesichert: Der Migrationslaeufer wendet eine Datei erneut an, sobald sich
-- ihr Inhalt aendert. Ohne diese Pruefung wuerde jede kuenftige Aenderung an
-- dieser Datei den gesamten Lauf sprengen - der Integrationstest gegen echtes
-- Postgres hat genau das aufgedeckt.
-- =============================================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'channel_settings'
      and column_name = 'sender_identity'
  ) then
    alter table public.channel_settings
      alter column sender_identity set default 'bot';

    -- Bestehende Kanaele mitnehmen. Bewusst ohne Ausnahme: Zu diesem
    -- Zeitpunkt konnte niemand 'broadcaster' absichtlich gewaehlt haben, es
    -- war schlicht der einzige Wert, den es als Voreinstellung gab.
    update public.channel_settings
    set sender_identity = 'bot'
    where sender_identity = 'broadcaster';
  end if;
end $$;
