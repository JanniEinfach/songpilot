/**
 * Bindet einen OAuth-Vorgang an den Browser, der ihn gestartet hat.
 *
 * Der State liegt zusaetzlich in der Datenbank (einmalig verwendbar, mit
 * Ablaufzeit). Das allein reicht aber nicht: Wer selbst einen Vorgang startet
 * und die Rueckleitungs-URL mit SEINEM Code und State einem anderen Menschen
 * unterschiebt, liess diesen Browser den Vorgang abschliessen:
 *
 *  - Twitch: das Opfer landet eingeloggt im Konto des Angreifers
 *    ("Login-CSRF") und verbindet dort womoeglich sein eigenes Spotify.
 *  - Spotify: ein Link auf die Spotify-Freigabe mit dem State des Angreifers
 *    genuegt, und das Spotify-Konto des Opfers haengt danach am Kanal des
 *    Angreifers - inklusive Steuerung der Wiedergabe. Wer die App schon einmal
 *    freigegeben hat, sieht dabei nicht einmal einen Dialog.
 *
 * Deshalb bekommt der startende Browser den State zusaetzlich als httpOnly-
 * Cookie. Die Rueckleitung zaehlt nur, wenn Cookie und State uebereinstimmen.
 * Das Cookie gilt nur unter /api/auth und nur fuer die Dauer eines Vorgangs.
 */
import type { NextResponse } from 'next/server';

import { safeCompare } from '@/lib/crypto';

/**
 * Twitch-Login und Bot-Anmeldung teilen sich eine Callback-URL und damit ein
 * Cookie; Spotify hat ein eigenes. So stoert ein Spotify-Vorgang in einem
 * zweiten Tab keine laufende Twitch-Anmeldung.
 */
export type OAuthFlow = 'twitch' | 'spotify';

export const OAUTH_COOKIE_PATH = '/api/auth';

/** Passt zur Ablaufzeit des States in der Datenbank (consumeOAuthState, 900 s). */
export const OAUTH_COOKIE_MAX_AGE_SECONDS = 15 * 60;

/**
 * Markiert eine Start-URL, die bereits einmal auf APP_URL umgeleitet wurde.
 * Verhindert eine Endlosschleife, falls der Server die Adresse anders sieht
 * als der Browser (etwa hinter einem Tunnel, der den Host-Header umschreibt).
 */
export const CANONICAL_HOP_PARAM = 'hop';

export function oauthCookieName(flow: OAuthFlow): string {
  return flow === 'twitch' ? 'sp_oauth_twitch' : 'sp_oauth_spotify';
}

export function oauthCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
  };
}

/** Haengt den State als Cookie an die Weiterleitung zum Anbieter. */
export function setOAuthCookie(
  response: NextResponse,
  flow: OAuthFlow,
  state: string,
  secure: boolean,
): NextResponse {
  response.cookies.set(oauthCookieName(flow), state, oauthCookieOptions(secure));
  return response;
}

/** Raeumt das Cookie ab - nach jeder Rueckleitung, ob erfolgreich oder nicht. */
export function clearOAuthCookie(
  response: NextResponse,
  flow: OAuthFlow,
  secure: boolean,
): NextResponse {
  response.cookies.set(oauthCookieName(flow), '', { ...oauthCookieOptions(secure), maxAge: 0 });
  return response;
}

/** Gehoert der State aus der Rueckleitung zu diesem Browser? */
export function stateMatchesCookie(
  state: string | null | undefined,
  cookieValue: string | null | undefined,
): boolean {
  if (!state || !cookieValue) return false;
  return safeCompare(state, cookieValue);
}

/**
 * Wurde die Anmeldung unter einer anderen Adresse gestartet als APP_URL,
 * landet das Cookie beim falschen Host: die Rueckleitung von Twitch und
 * Spotify geht immer an APP_URL. Dann einmal auf dieselbe Start-URL unter
 * APP_URL umleiten - damit setzt der Browser das Cookie dort, wo es gebraucht
 * wird.
 *
 * Liefert die Umleitungs-URL oder null, wenn nichts zu tun ist.
 */
export function canonicalStartUrl(requestUrl: string, appBaseUrl: string): string | null {
  let current: URL;
  let canonical: URL;
  try {
    current = new URL(requestUrl);
    canonical = new URL(appBaseUrl);
  } catch {
    return null;
  }

  if (current.origin === canonical.origin) return null;
  if (current.searchParams.get(CANONICAL_HOP_PARAM) === '1') return null;

  const target = new URL(`${current.pathname}${current.search}`, canonical.origin);
  target.searchParams.set(CANONICAL_HOP_PARAM, '1');
  return target.toString();
}
