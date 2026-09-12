/**
 * Session als signiertes JWT (HS256) im httpOnly-Cookie.
 *
 * Bewusst direkt auf WebCrypto statt auf einer JWT-Bibliothek:
 * Diese Datei laeuft auch in der Edge-Middleware. Fertige Bibliotheken ziehen
 * dort JWE-/Kompressions-Code mit, der im Edge-Runtime nicht existiert
 * (Build-Warnungen) und die Middleware unnoetig gross macht. Wir brauchen
 * genau einen Algorithmus - den kann man in 80 Zeilen korrekt umsetzen.
 */

import { env } from '@/env';

export const SESSION_COOKIE = 'sp_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 Tage

const ISSUER = 'songpilot';
const AUDIENCE = 'songpilot-dashboard';
const HEADER = { alg: 'HS256', typ: 'JWT' } as const;

export type SessionPayload = {
  /** UUID des Kanals (channels.id) */
  channelId: string;
  /** Twitch-User-ID des eingeloggten Streamers */
  twitchUserId: string;
  twitchLogin: string;
};

type Claims = SessionPayload & { iat: number; exp: number; iss: string; aud: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ---------------------------------------------------------------------------
// base64url ohne Buffer (Edge-kompatibel)
// ---------------------------------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeJson(value: unknown): string {
  return toBase64Url(encoder.encode(JSON.stringify(value)));
}

// ---------------------------------------------------------------------------
// Schluessel
// ---------------------------------------------------------------------------

let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;

function signingKey(): Promise<CryptoKey> {
  const secret = env.sessionSecret;

  if (cachedKey?.secret === secret) return cachedKey.key;

  const key = crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );

  cachedKey = { secret, key };
  return key;
}

async function sign(data: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await signingKey(), encoder.encode(data));
  return toBase64Url(new Uint8Array(signature));
}

/** Laufzeitkonstanter Stringvergleich (Signaturpruefung). */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  const claims: Claims = {
    ...payload,
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
    iss: ISSUER,
    aud: AUDIENCE,
  };

  const data = `${encodeJson(HEADER)}.${encodeJson(claims)}`;
  return `${data}.${await sign(data)}`;
}

export async function verifySessionToken(
  token: string | undefined | null,
): Promise<SessionPayload | null> {
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  try {
    const expected = await sign(`${headerPart}.${payloadPart}`);
    if (!constantTimeEqual(expected, signaturePart)) return null;

    const header = JSON.parse(decoder.decode(fromBase64Url(headerPart))) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const claims = JSON.parse(decoder.decode(fromBase64Url(payloadPart))) as Partial<Claims>;

    if (claims.iss !== ISSUER || claims.aud !== AUDIENCE) return null;
    if (typeof claims.exp !== 'number' || claims.exp <= Math.floor(Date.now() / 1000)) return null;

    const { channelId, twitchUserId, twitchLogin } = claims;
    if (
      typeof channelId !== 'string' ||
      typeof twitchUserId !== 'string' ||
      typeof twitchLogin !== 'string'
    ) {
      return null;
    }

    return { channelId, twitchUserId, twitchLogin };
  } catch {
    return null;
  }
}

export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
