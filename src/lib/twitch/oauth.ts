import 'server-only';

import { appUrl, env } from '@/env';
import { requestJson, type HttpError } from '@/lib/util/http';
import { err, ok, type Result } from '@/lib/util/result';
import { TWITCH_BOT_SCOPES, TWITCH_ID_BASE, TWITCH_STREAMER_SCOPES } from '@/lib/twitch/config';

export type TwitchTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
};

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string[] | string;
};

export function twitchRedirectUri(): string {
  return `${appUrl()}/api/auth/twitch/callback`;
}

/**
 * Autorisierungs-URL fuer Twitch.
 *
 * `bot: true` fragt die schlanken Bot-Rechte an (Chat lesen und schreiben)
 * statt der Streamer-Rechte. Die Callback-URL bleibt in beiden Faellen
 * dieselbe - eine zweite muesste man von Hand in der Twitch-Konsole
 * eintragen, und genau das soll niemand tun muessen.
 */
export function buildTwitchAuthorizeUrl(
  state: string,
  options: { bot?: boolean; forceVerify?: boolean } = {},
): string {
  const scopes = options.bot ? TWITCH_BOT_SCOPES : TWITCH_STREAMER_SCOPES;

  const params = new URLSearchParams({
    client_id: env.twitchClientId,
    redirect_uri: twitchRedirectUri(),
    response_type: 'code',
    scope: (scopes as readonly string[]).join(' '),
    state,
  });
  if (options.forceVerify) params.set('force_verify', 'true');

  return `${TWITCH_ID_BASE}/authorize?${params.toString()}`;
}

function parseScopes(scope: TokenResponse['scope']): string[] {
  if (Array.isArray(scope)) return scope;
  if (typeof scope === 'string') return scope.split(' ').filter(Boolean);
  return [];
}

export async function exchangeTwitchCode(code: string): Promise<Result<TwitchTokenSet, string>> {
  const response = await requestJson<TokenResponse>(`${TWITCH_ID_BASE}/token`, {
    method: 'POST',
    form: {
      client_id: env.twitchClientId,
      client_secret: env.twitchClientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: twitchRedirectUri(),
    },
  });

  if (!response.ok) return err(`Twitch-Token-Tausch fehlgeschlagen: ${response.error.message}`);
  if (!response.value) return err('Twitch hat eine leere Token-Antwort geliefert.');

  return ok({
    accessToken: response.value.access_token,
    refreshToken: response.value.refresh_token ?? null,
    expiresInSeconds: response.value.expires_in,
    scopes: parseScopes(response.value.scope),
  });
}

/**
 * Ist die Twitch-Anmeldung endgueltig hinueber?
 *
 * Twitch antwortet mit 400 "Invalid refresh token", wenn der Streamer den
 * Zugriff entzogen hat oder das Token bereits rotiert wurde. 5xx und
 * Netzwerkfehler sind dagegen voruebergehend und duerfen keine Warnung
 * ausloesen - sonst steht bei jeder Twitch-Stoerung "bitte neu verbinden" im
 * Dashboard, obwohl gar nichts kaputt ist.
 */
export function isTwitchAuthGone(error: Pick<HttpError, 'status' | 'message'>): boolean {
  if (error.status !== 400 && error.status !== 401) return false;

  const message = (error.message ?? '').toLowerCase();
  return (
    message.includes('invalid refresh token') ||
    message.includes('invalid_grant') ||
    message.includes('unauthorized')
  );
}

export async function refreshTwitchToken(
  refreshToken: string,
): Promise<Result<TwitchTokenSet, HttpError>> {
  const response = await requestJson<TokenResponse>(`${TWITCH_ID_BASE}/token`, {
    method: 'POST',
    form: {
      client_id: env.twitchClientId,
      client_secret: env.twitchClientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
  });

  // Unveraendert durchreichen: der Aufrufer muss "endgueltig abgelaufen" von
  // "Twitch hat gerade Schluckauf" unterscheiden koennen.
  if (!response.ok) return err(response.error);
  if (!response.value) {
    return err({ status: 502, message: 'Twitch hat eine leere Refresh-Antwort geliefert.' });
  }

  return ok({
    accessToken: response.value.access_token,
    // Twitch rotiert das Refresh-Token; fehlt es, bleibt das alte gueltig.
    refreshToken: response.value.refresh_token ?? refreshToken,
    expiresInSeconds: response.value.expires_in,
    scopes: parseScopes(response.value.scope),
  });
}

/**
 * App-Access-Token (Client Credentials) fuer EventSub-Verwaltung.
 * Modul-Cache reicht: pro Lambda-Instanz genau ein Abruf.
 */
let appTokenCache: { token: string; expiresAt: number } | null = null;

export async function getAppAccessToken(): Promise<Result<string, string>> {
  if (appTokenCache && appTokenCache.expiresAt > Date.now() + 60_000) {
    return ok(appTokenCache.token);
  }

  const response = await requestJson<TokenResponse>(`${TWITCH_ID_BASE}/token`, {
    method: 'POST',
    form: {
      client_id: env.twitchClientId,
      client_secret: env.twitchClientSecret,
      grant_type: 'client_credentials',
    },
  });

  if (!response.ok || !response.value) {
    return err(`App-Token konnte nicht geholt werden: ${response.ok ? 'leer' : response.error.message}`);
  }

  appTokenCache = {
    token: response.value.access_token,
    expiresAt: Date.now() + response.value.expires_in * 1000,
  };
  return ok(appTokenCache.token);
}

/** Prueft ein User-Token und liefert User-ID + Scopes. */
export async function validateTwitchToken(
  accessToken: string,
): Promise<Result<{ userId: string; login: string; scopes: string[] }, string>> {
  const response = await requestJson<{ user_id: string; login: string; scopes: string[] }>(
    `${TWITCH_ID_BASE}/validate`,
    { headers: { Authorization: `OAuth ${accessToken}` } },
  );

  if (!response.ok || !response.value) {
    return err(`Token ungueltig: ${response.ok ? 'leer' : response.error.message}`);
  }

  return ok({
    userId: response.value.user_id,
    login: response.value.login,
    scopes: response.value.scopes ?? [],
  });
}

export async function revokeTwitchToken(accessToken: string): Promise<void> {
  await requestJson(`${TWITCH_ID_BASE}/revoke`, {
    method: 'POST',
    form: { client_id: env.twitchClientId, token: accessToken },
  });
}
