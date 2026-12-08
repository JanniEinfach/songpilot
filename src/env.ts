/**
 * Zentraler, lazy ausgelesener Zugriff auf alle Umgebungsvariablen.
 *
 * Wichtig: Die Getter werfen erst beim tatsaechlichen Zugriff. Ein eager
 * `throw` auf Modulebene wuerde `next build` ohne gesetzte Secrets sprengen.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(
      `Umgebungsvariable ${name} fehlt. Siehe .env.example und docs/SELBST-HOSTEN.md.`,
    );
  }
  return value.trim();
}

function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

/** Basis-URL der App, inklusive Vercel-Fallbacks. Ohne Slash am Ende. */
export function appUrl(): string {
  const explicit = optional('APP_URL');
  if (explicit) return explicit.replace(/\/+$/, '');

  const vercelProd = optional('VERCEL_PROJECT_PRODUCTION_URL');
  if (vercelProd) return `https://${vercelProd}`;

  const vercelPreview = optional('VERCEL_URL');
  if (vercelPreview) return `https://${vercelPreview}`;

  return 'http://localhost:3000';
}

// ---------------------------------------------------------------------------
// Supabase-Variablen auflösen
// ---------------------------------------------------------------------------

/**
 * Die Vercel-Supabase-Integration legt die Variablen optional mit einem frei
 * gewaehlten Prefix an - aus `SUPABASE_URL` wird dann z. B. `test_SUPABASE_URL`.
 * Ausserdem gibt es inzwischen zwei Key-Generationen: den klassischen
 * `service_role`-JWT und die neueren `sb_secret_...`-Keys. Beide funktionieren
 * mit supabase-js.
 *
 * Statt den Prefix im Vercel-Dialog erraten zu muessen, akzeptieren wir hier
 * jede dieser Schreibweisen - in fester, dokumentierter Reihenfolge, damit das
 * Verhalten vorhersagbar bleibt.
 */
function resolveBySuffix(suffix: string): string | undefined {
  const keys = Object.keys(process.env)
    .filter((key) => key.endsWith(suffix))
    // NEXT_PUBLIC_* landet im Browser-Bundle und ist nie der Secret-Key.
    .filter((key) => !key.startsWith('NEXT_PUBLIC_'))
    .sort();

  for (const key of keys) {
    const value = optional(key);
    if (value) return value;
  }
  return undefined;
}

function resolveSupabase(candidates: string[], label: string): string {
  for (const candidate of candidates) {
    const value = candidate.startsWith('_')
      ? resolveBySuffix(candidate)
      : optional(candidate);
    if (value) return value;
  }

  throw new Error(
    `${label} fehlt. Erwartet wird eine dieser Variablen: ${candidates
      .map((name) => (name.startsWith('_') ? `<PREFIX>${name}` : name))
      .join(', ')}. Siehe docs/SELBST-HOSTEN.md.`,
  );
}

const SUPABASE_URL_CANDIDATES = ['SUPABASE_URL', '_SUPABASE_URL'];

const SUPABASE_KEY_CANDIDATES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  '_SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  '_SUPABASE_SECRET_KEY',
];

/** Fuer Diagnose: laesst sich die Variable ueberhaupt aufloesen? */
function canResolve(candidates: string[]): boolean {
  return candidates.some((candidate) =>
    candidate.startsWith('_') ? Boolean(resolveBySuffix(candidate)) : Boolean(optional(candidate)),
  );
}

export const env = {
  get sessionSecret() {
    return required('SESSION_SECRET');
  },
  get encryptionKey() {
    return required('ENCRYPTION_KEY');
  },

  get twitchClientId() {
    return required('TWITCH_CLIENT_ID');
  },
  get twitchClientSecret() {
    return required('TWITCH_CLIENT_SECRET');
  },
  get twitchEventSubSecret() {
    return required('TWITCH_EVENTSUB_SECRET');
  },
  get botTwitchRefreshToken() {
    return optional('BOT_TWITCH_REFRESH_TOKEN');
  },

  get spotifyClientId() {
    return optional('SPOTIFY_CLIENT_ID');
  },
  get spotifyClientSecret() {
    return optional('SPOTIFY_CLIENT_SECRET');
  },

  get supabaseUrl() {
    return resolveSupabase(SUPABASE_URL_CANDIDATES, 'Supabase-URL');
  },
  get supabaseServiceRoleKey() {
    return resolveSupabase(SUPABASE_KEY_CANDIDATES, 'Supabase-Service-Key');
  },

  get cronSecret() {
    return optional('CRON_SECRET');
  },
  get internalApiSecret() {
    return optional('INTERNAL_API_SECRET');
  },
  get ownerTwitchLogin() {
    return optional('OWNER_TWITCH_LOGIN')?.toLowerCase();
  },
  /**
   * Zugangsliste fuer eine private Instanz: Twitch-Logins, getrennt durch
   * Komma oder Leerzeichen. Nicht gesetzt = jede:r darf sich anmelden.
   */
  get allowedTwitchLogins(): string[] | null {
    const raw = optional('ALLOWED_TWITCH_LOGINS');
    if (!raw) return null;

    const logins = raw
      .split(/[\s,;]+/)
      .map((entry) => entry.trim().replace(/^@/, '').toLowerCase())
      .filter((entry) => entry.length > 0);

    return logins.length > 0 ? logins : null;
  },

  get isProduction() {
    return process.env.NODE_ENV === 'production';
  },
} as const;

/**
 * Darf sich dieser Twitch-Account an der Instanz anmelden?
 *
 * Ohne ALLOWED_TWITCH_LOGINS: ja, jede:r (oeffentlicher Betrieb). Mit Liste:
 * nur die genannten Logins - und immer der Betreiber (OWNER_TWITCH_LOGIN),
 * damit er sich nicht versehentlich selbst aussperrt.
 */
export function isTwitchLoginAllowed(login: string): boolean {
  const allowed = env.allowedTwitchLogins;
  if (!allowed) return true;

  const normalized = login.trim().replace(/^@/, '').toLowerCase();
  if (normalized.length === 0) return false;
  if (env.ownerTwitchLogin && normalized === env.ownerTwitchLogin) return true;

  return allowed.includes(normalized);
}

/** Fuer die Statusanzeige im Dashboard: was ist konfiguriert, was fehlt? */
export function configReport(): { key: string; ok: boolean }[] {
  const simple = [
    'SESSION_SECRET',
    'ENCRYPTION_KEY',
    'TWITCH_CLIENT_ID',
    'TWITCH_CLIENT_SECRET',
    'TWITCH_EVENTSUB_SECRET',
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
    // Ohne CRON_SECRET lehnt /api/cron/sync im Produktivbetrieb jeden Aufruf ab.
    'CRON_SECRET',
  ];

  return [
    ...simple.map((key) => ({ key, ok: Boolean(optional(key)) })),
    { key: 'SUPABASE_URL', ok: canResolve(SUPABASE_URL_CANDIDATES) },
    { key: 'SUPABASE_SERVICE_ROLE_KEY', ok: canResolve(SUPABASE_KEY_CANDIDATES) },
  ];
}

/** Ist eine plattformweite Spotify-App hinterlegt? (sonst nur BYO moeglich) */
export function hasPlatformSpotifyApp(): boolean {
  return Boolean(env.spotifyClientId && env.spotifyClientSecret);
}
