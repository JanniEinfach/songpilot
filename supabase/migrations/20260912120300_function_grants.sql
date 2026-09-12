-- =============================================================================
-- SongPilot - Ausfuehrungsrechte der sp_*-Funktionen
--
-- Wichtige Korrektur zur RLS-Migration: Postgres vergibt EXECUTE auf neue
-- Funktionen standardmaessig an PUBLIC. `revoke ... from anon, authenticated`
-- entfernt das NICHT, weil der Grant an PUBLIC haengt und PUBLIC "alle Rollen"
-- bedeutet - die Rollen erben das Recht also weiterhin.
--
-- Das ist hier sicherheitsrelevant: alle sp_*-Funktionen sind SECURITY DEFINER
-- und umgehen damit bewusst RLS. Ohne diesen Schritt koennte jemand mit dem
-- oeffentlichen anon-Key sie per PostgREST-RPC aufrufen und in fremden Queues
-- schreiben.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Trigger-Funktion haerten: ohne festen search_path koennte ein Aufrufer mit
-- eigenem Schema-Pfad steuern, welche Objekte in der Funktion aufgeloest
-- werden. Supabase's Linter flaggt das als "function_search_path_mutable".
-- -----------------------------------------------------------------------------
create or replace function public.sp_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

-- -----------------------------------------------------------------------------
-- Ausfuehrungsrechte
-- -----------------------------------------------------------------------------
revoke all on all functions in schema public from public;
revoke all on all functions in schema public from anon, authenticated;

-- Nur der Server (Service-Role) darf die Funktionen aufrufen.
grant execute on all functions in schema public to service_role;

-- Auch fuer kuenftig angelegte Funktionen.
alter default privileges in schema public revoke all on functions from public;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public grant execute on functions to service_role;
