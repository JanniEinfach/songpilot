/**
 * Signaturpruefung fuer Twitch-EventSub-Webhooks.
 *
 * Twitch bildet HMAC-SHA256 ueber (message-id + timestamp + rawBody) mit dem
 * Secret, das bei der Subscription gesetzt wurde. Diese Datei ist absichtlich
 * frei von DB- und Next-Abhaengigkeiten, damit sie direkt testbar ist.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const HEADER_MESSAGE_ID = 'twitch-eventsub-message-id';
export const HEADER_TIMESTAMP = 'twitch-eventsub-message-timestamp';
export const HEADER_SIGNATURE = 'twitch-eventsub-message-signature';
export const HEADER_TYPE = 'twitch-eventsub-message-type';
export const HEADER_SUBSCRIPTION_TYPE = 'twitch-eventsub-subscription-type';
export const HEADER_RETRY = 'twitch-eventsub-message-retry';

export type EventSubMessageType =
  | 'webhook_callback_verification'
  | 'notification'
  | 'revocation';

export type VerifyInput = {
  messageId: string | null;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  secret: string;
  /** Replay-Fenster in Sekunden (Twitch empfiehlt 10 Minuten). */
  toleranceSeconds?: number;
  now?: number;
};

export type VerifyOutcome =
  | { valid: true }
  | { valid: false; reason: 'missing_headers' | 'bad_signature' | 'stale_timestamp' };

export function computeSignature(
  secret: string,
  messageId: string,
  timestamp: string,
  rawBody: string,
): string {
  const hmac = createHmac('sha256', secret);
  hmac.update(messageId + timestamp + rawBody);
  return `sha256=${hmac.digest('hex')}`;
}

export function verifyEventSubSignature(input: VerifyInput): VerifyOutcome {
  const { messageId, timestamp, signature, rawBody, secret } = input;

  if (!messageId || !timestamp || !signature) {
    return { valid: false, reason: 'missing_headers' };
  }

  const tolerance = input.toleranceSeconds ?? 600;
  const now = input.now ?? Date.now();
  const sent = Date.parse(timestamp);
  if (Number.isNaN(sent) || Math.abs(now - sent) / 1000 > tolerance) {
    return { valid: false, reason: 'stale_timestamp' };
  }

  const expected = computeSignature(secret, messageId, timestamp, rawBody);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'bad_signature' };
  }

  return { valid: true };
}

/**
 * Liest die Broadcaster-ID aus dem (noch unverifizierten) Body, um das
 * richtige Kanal-Secret auswaehlen zu koennen. Der Wert wird ausschliesslich
 * zur Schluesselauswahl benutzt - danach entscheidet die Signatur.
 */
export function peekBroadcasterId(rawBody: string): string | null {
  try {
    const parsed = JSON.parse(rawBody) as {
      subscription?: { condition?: Record<string, unknown> };
      event?: Record<string, unknown>;
    };

    const condition = parsed.subscription?.condition ?? {};
    const fromCondition = condition['broadcaster_user_id'];
    if (typeof fromCondition === 'string' && fromCondition.length > 0) return fromCondition;

    const fromEvent = parsed.event?.['broadcaster_user_id'];
    if (typeof fromEvent === 'string' && fromEvent.length > 0) return fromEvent;

    return null;
  } catch {
    return null;
  }
}
