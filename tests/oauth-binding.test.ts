import { describe, expect, it } from 'vitest';

import {
  canonicalStartUrl,
  CANONICAL_HOP_PARAM,
  oauthCookieName,
  oauthCookieOptions,
  OAUTH_COOKIE_MAX_AGE_SECONDS,
  stateMatchesCookie,
} from '@/lib/oauth-binding';

/**
 * Die Rueckleitung von Twitch/Spotify zaehlt nur in dem Browser, der den
 * Vorgang gestartet hat. Diese Bausteine entscheiden darueber.
 */
describe('stateMatchesCookie', () => {
  it('akzeptiert nur exakt denselben Wert', () => {
    expect(stateMatchesCookie('abc123', 'abc123')).toBe(true);
    expect(stateMatchesCookie('abc123', 'abc124')).toBe(false);
    expect(stateMatchesCookie('abc123', 'abc1234')).toBe(false);
  });

  it('lehnt ab, wenn eines von beiden fehlt', () => {
    // Genau der Angriffsfall: die untergeschobene Rueckleitung kommt in einem
    // Browser an, der den Vorgang nie gestartet hat - es gibt kein Cookie.
    expect(stateMatchesCookie('abc123', undefined)).toBe(false);
    expect(stateMatchesCookie('abc123', '')).toBe(false);
    expect(stateMatchesCookie(null, 'abc123')).toBe(false);
    expect(stateMatchesCookie('', '')).toBe(false);
  });
});

describe('State-Cookie', () => {
  it('ist fuer Skripte unsichtbar und nur unter /api/auth gueltig', () => {
    const options = oauthCookieOptions(true);
    expect(options).toMatchObject({ httpOnly: true, secure: true, path: '/api/auth' });
    // lax, nicht strict: die Rueckleitung von Twitch/Spotify ist eine
    // seitenuebergreifende Navigation - mit strict kaeme das Cookie nicht mit.
    expect(options.sameSite).toBe('lax');
    expect(options.maxAge).toBe(OAUTH_COOKIE_MAX_AGE_SECONDS);
  });

  it('ist lokal ueber http ohne Secure-Flag nutzbar', () => {
    expect(oauthCookieOptions(false).secure).toBe(false);
  });

  it('trennt Twitch und Spotify, damit sich zwei Tabs nicht stoeren', () => {
    expect(oauthCookieName('twitch')).not.toBe(oauthCookieName('spotify'));
  });
});

describe('canonicalStartUrl', () => {
  const app = 'https://songpilot.example.com';

  it('laesst Aufrufe unter APP_URL in Ruhe', () => {
    expect(canonicalStartUrl(`${app}/api/auth/twitch/start`, app)).toBeNull();
  });

  it('leitet einmal auf APP_URL um und behaelt Pfad und Ziel', () => {
    const target = canonicalStartUrl(
      'https://songpilot-abc123.vercel.app/api/auth/twitch/start?next=%2Fdashboard%2Fsetup',
      app,
    );
    expect(target).not.toBeNull();

    const url = new URL(target!);
    expect(url.origin).toBe(app);
    expect(url.pathname).toBe('/api/auth/twitch/start');
    expect(url.searchParams.get('next')).toBe('/dashboard/setup');
    expect(url.searchParams.get(CANONICAL_HOP_PARAM)).toBe('1');
  });

  it('leitet kein zweites Mal um (keine Schleife hinter Tunneln)', () => {
    // Hinter einem Tunnel sieht der Server womoeglich "localhost", obwohl der
    // Browser schon auf APP_URL ist. Nach einem Umweg ist Schluss.
    expect(
      canonicalStartUrl(`http://localhost:3000/api/auth/twitch/start?${CANONICAL_HOP_PARAM}=1`, app),
    ).toBeNull();
  });

  it('vergleicht auch Schema und Port', () => {
    expect(canonicalStartUrl('http://127.0.0.1:3000/api/auth/spotify/start', 'http://127.0.0.1:3000')).toBeNull();
    expect(canonicalStartUrl('http://localhost:3000/api/auth/spotify/start', 'http://127.0.0.1:3000')).not.toBeNull();
  });

  it('bricht bei kaputter Konfiguration nicht ab', () => {
    expect(canonicalStartUrl('https://a.example/x', 'kein-url')).toBeNull();
  });
});
