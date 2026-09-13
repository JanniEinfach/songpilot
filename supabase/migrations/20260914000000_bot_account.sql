-- =============================================================================
-- SongPilot - Dedizierter Bot-Account
--
-- Bisher lag das Refresh-Token des Bot-Accounts in BOT_TWITCH_REFRESH_TOKEN.
-- Das hat zwei Nachteile: jede Aenderung braucht ein neues Deployment, und
-- ein von Twitch rotiertes Token laesst sich gar nicht zurueckschreiben.
--
-- Deshalb wandert es in die Datenbank. Genau eine Zeile, erzwungen ueber einen
-- Primaerschluessel, der nur den Wert `true` annehmen kann - der Bot ist eine
-- Eigenschaft der Instanz, nicht eines Kanals.
--
-- Die Umgebungsvariable bleibt als Rueckfallebene bestehen, damit bestehende
-- Installationen nicht stehenbleiben.
-- =============================================================================

create table if not exists public.bot_account (
  -- Singleton: `check (id)` laesst nur true zu, der Primaerschluessel nur
  -- einen Wert. Zusammen kann es keine zweite Zeile geben.
  id                 boolean primary key default true,

  twitch_user_id     text not null,
  twitch_login       text not null,
  display_name       text,

  access_token_enc   text,
  refresh_token_enc  text not null,
  token_expires_at   timestamptz,
  scopes             text[] not null default '{}',

  -- Wer hat den Bot verbunden (Twitch-Login des Betreibers, zur Nachvollziehbarkeit).
  connected_by       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint bot_account_singleton check (id)
);

drop trigger if exists bot_account_touch on public.bot_account;
create trigger bot_account_touch
  before update on public.bot_account
  for each row execute function public.sp_touch_updated_at();

comment on column public.bot_account.refresh_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';
comment on column public.bot_account.access_token_enc is
  'AES-256-GCM (ENCRYPTION_KEY). Niemals an einen Client ausliefern.';

alter table public.bot_account enable row level security;
revoke all on public.bot_account from anon, authenticated;


-- -----------------------------------------------------------------------------
-- Eigener Zustand fuer den Bot-Login.
--
-- Der Bot meldet sich ueber dieselbe, bereits bei Twitch registrierte
-- Callback-URL an wie ein Streamer - eine zweite URL einzutragen waere ein
-- manueller Schritt in der Twitch-Konsole, den sich niemand merkt.
--
-- Damit die beiden Ablaeufe sich trotzdem nicht vermischen koennen, bekommt
-- der Bot-Login einen eigenen provider-Wert. Ohne diese Trennung koennte eine
-- Bot-Autorisierung versehentlich als Streamer-Anmeldung durchgehen und eine
-- Sitzung eroeffnen.
-- -----------------------------------------------------------------------------
alter table public.oauth_states drop constraint if exists oauth_provider_chk;
alter table public.oauth_states add constraint oauth_provider_chk
  check (provider in ('twitch', 'spotify', 'twitch-bot'));
