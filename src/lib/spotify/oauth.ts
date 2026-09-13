import 'server-only';

import { appUrl, env } from '@/env';
import { decryptSecret } from '@/lib/crypto';
import type { ChannelRow } from '@/lib/db/types';
import { SPOTIFY_ACCOUNTS_BASE, SPOTIFY_SCOPES } from '@/lib/spotify/config';
import { requestJson, type HttpError } from '@/lib/util/http';
import { err, ok, type Result } from '@/lib/util/result';

export type SpotifyTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
};

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
};

/**
 * Welche Spotify-App gilt fuer diesen Kanal?
 * BYO (eigene Credentials des Streamers) hat Vorrang, sonst die Plattform-App.
 * Grund: Spotify laesst im Development-Mode nur 25 Nutzer zu - mit BYO ist die
 * Nutzerzahl unbegrenzt, ohne auf ein Quota-Review warten zu muessen.
 */
export function spotifyAppFor(channel: ChannelRow | null): Result<
  { clientId: string; clientSecret: string; byo: boolean },
  string
> {
  if (channel?.spotify_client_id_enc && channel.spotify_client_secret_enc) {
    const clientId = decryptSecret(channel.spotify_client_id_enc);
    const clientSecret = decryptSecret(channel.spotify_client_secret_enc);
    if (clientId && clientSecret) return ok({ clientId, clientSecret, byo: true });
  }

  const clientId = env.spotifyClientId;
  const clientSecret = env.spotifyClientSecret;
  if (!clientId || !clientSecret) {
    return err(
      'Keine Spotify-App konfiguriert. Entweder SPOTIFY_CLIENT_ID/SECRET setzen ' +
        'oder im Dashboard eine eigene Spotify-App eintragen (BYO).',
    );
  }

  return ok({ clientId, clientSecret, byo: false });
}

export function spotifyRedirectUri(): string {
  return `${appUrl()}/api/auth/spotify/callback`;
}

export function buildSpotifyAuthorizeUrl(clientId: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: spotifyRedirectUri(),
    scope: SPOTIFY_SCOPES.join(' '),
    state,
    show_dialog: 'false',
  });
  return `${SPOTIFY_ACCOUNTS_BASE}/authorize?${params.toString()}`;
}

function basicAuth(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
}

export async function exchangeSpotifyCode(
  code: string,
  clientId: string,
  clientSecret: string,
): Promise<Result<SpotifyTokenSet, string>> {
  const response = await requestJson<TokenResponse>(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
    method: 'POST',
    headers: { Authorization: basicAuth(clientId, clientSecret) },
    form: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: spotifyRedirectUri(),
    },
  });

  if (!response.ok) return err(`Spotify-Token-Tausch fehlgeschlagen: ${response.error.message}`);
  if (!response.value) return err('Spotify hat eine leere Token-Antwort geliefert.');

  return ok({
    accessToken: response.value.access_token,
    refreshToken: response.value.refresh_token ?? null,
    expiresInSeconds: response.value.expires_in,
    scopes: response.value.scope?.split(' ').filter(Boolean) ?? [],
  });
}

/**
 * Ist das Refresh-Token endgueltig hinueber?
 *
 * Spotify antwortet mit `invalid_grant`, sobald der Streamer den Zugriff in
 * seinem Konto entzogen hat oder die zugehoerige App geloescht wurde. Das geht
 * nie von selbst wieder weg - im Gegensatz zu 429, 5xx oder Netzwerkfehlern.
 *
 * Die Unterscheidung ist wichtig genug fuer eine eigene Funktion: wer hier zu
 * grosszuegig prueft, loescht bei einer Spotify-Stoerung die Verbindungen
 * aller Kanaele auf einmal.
 */
export function isInvalidGrant(error: Pick<HttpError, 'status' | 'message'> & { code?: string }): boolean {
  // Nur 4xx kommt infrage. 5xx und 0 (Netzwerk) sind voruebergehend.
  if (error.status < 400 || error.status >= 500) return false;

  if (error.code?.toLowerCase() === 'invalid_grant') return true;

  const message = (error.message ?? '').toLowerCase();
  return message.includes('invalid_grant') || message.includes('refresh token revoked');
}

export async function refreshSpotifyToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string,
): Promise<Result<SpotifyTokenSet, HttpError>> {
  const response = await requestJson<TokenResponse>(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
    method: 'POST',
    headers: { Authorization: basicAuth(clientId, clientSecret) },
    form: { grant_type: 'refresh_token', refresh_token: refreshToken },
  });

  // Der Fehler wird unveraendert durchgereicht: der Aufrufer muss
  // `invalid_grant` von einer Stoerung unterscheiden koennen.
  if (!response.ok) return err(response.error);
  if (!response.value) {
    return err({ status: 502, message: 'Spotify hat eine leere Refresh-Antwort geliefert.' });
  }

  return ok({
    accessToken: response.value.access_token,
    refreshToken: response.value.refresh_token ?? refreshToken,
    expiresInSeconds: response.value.expires_in,
    scopes: response.value.scope?.split(' ').filter(Boolean) ?? [],
  });
}
