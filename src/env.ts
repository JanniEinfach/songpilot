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
      `Umgebungsvariable ${name} fehlt. Siehe .env.example und docs/SETUP.md.`,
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
    return required('SUPABASE_URL');
  },
  get supabaseServiceRoleKey() {
    return required('SUPABASE_SERVICE_ROLE_KEY');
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

  get isProduction() {
    return process.env.NODE_ENV === 'production';
  },
} as const;

/** Fuer die Statusanzeige im Dashboard: was ist konfiguriert, was fehlt? */
export function configReport(): { key: string; ok: boolean }[] {
  const keys = [
    'SESSION_SECRET',
    'ENCRYPTION_KEY',
    'TWITCH_CLIENT_ID',
    'TWITCH_CLIENT_SECRET',
    'TWITCH_EVENTSUB_SECRET',
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
  ];
  return keys.map((key) => ({ key, ok: Boolean(optional(key)) }));
}

/** Ist eine plattformweite Spotify-App hinterlegt? (sonst nur BYO moeglich) */
export function hasPlatformSpotifyApp(): boolean {
  return Boolean(env.spotifyClientId && env.spotifyClientSecret);
}
