import { describe, expect, it } from 'vitest';

import {
  computeSignature,
  peekBroadcasterId,
  verifyEventSubSignature,
} from '@/lib/twitch/verify';

const SECRET = 'ein-sehr-geheimes-webhook-secret';
const MESSAGE_ID = 'e76c6bd4-55b9-4ab9-b6b5-4b1d9a1d0c93';

function signedRequest(body: string, now = Date.now()) {
  const timestamp = new Date(now).toISOString();
  return {
    messageId: MESSAGE_ID,
    timestamp,
    signature: computeSignature(SECRET, MESSAGE_ID, timestamp, body),
    rawBody: body,
    secret: SECRET,
    now,
  };
}

describe('verifyEventSubSignature', () => {
  const body = JSON.stringify({
    subscription: { type: 'channel.chat.message', condition: { broadcaster_user_id: '42' } },
    event: { message: { text: '!sr test' } },
  });

  it('akzeptiert eine korrekt signierte Nachricht', () => {
    expect(verifyEventSubSignature(signedRequest(body))).toEqual({ valid: true });
  });

  it('lehnt eine veraenderte Nutzlast ab', () => {
    const request = signedRequest(body);
    const result = verifyEventSubSignature({ ...request, rawBody: `${body} ` });

    expect(result).toEqual({ valid: false, reason: 'bad_signature' });
  });

  it('lehnt ein falsches Secret ab', () => {
    const request = signedRequest(body);
    const result = verifyEventSubSignature({ ...request, secret: 'anderes-secret' });

    expect(result).toEqual({ valid: false, reason: 'bad_signature' });
  });

  it('lehnt fehlende Header ab', () => {
    const request = signedRequest(body);

    expect(verifyEventSubSignature({ ...request, signature: null }).valid).toBe(false);
    expect(verifyEventSubSignature({ ...request, messageId: null }).valid).toBe(false);
    expect(verifyEventSubSignature({ ...request, timestamp: null }).valid).toBe(false);
  });

  it('lehnt alte Nachrichten ab (Replay-Schutz)', () => {
    const past = Date.now() - 20 * 60 * 1000;
    const request = signedRequest(body, past);

    const result = verifyEventSubSignature({ ...request, now: Date.now() });
    expect(result).toEqual({ valid: false, reason: 'stale_timestamp' });
  });

  it('akzeptiert innerhalb der Toleranz', () => {
    const slightlyPast = Date.now() - 60 * 1000;
    const request = signedRequest(body, slightlyPast);

    expect(verifyEventSubSignature({ ...request, now: Date.now() }).valid).toBe(true);
  });

  it('lehnt einen kaputten Zeitstempel ab', () => {
    const request = signedRequest(body);
    const result = verifyEventSubSignature({ ...request, timestamp: 'gestern' });

    expect(result.valid).toBe(false);
  });
});

describe('peekBroadcasterId', () => {
  it('liest die ID aus der Subscription-Condition', () => {
    const body = JSON.stringify({
      subscription: { condition: { broadcaster_user_id: '99' } },
    });
    expect(peekBroadcasterId(body)).toBe('99');
  });

  it('faellt auf das Event zurueck', () => {
    const body = JSON.stringify({
      subscription: { condition: {} },
      event: { broadcaster_user_id: '77' },
    });
    expect(peekBroadcasterId(body)).toBe('77');
  });

  it('gibt null bei kaputtem JSON zurueck', () => {
    expect(peekBroadcasterId('{nicht json')).toBeNull();
  });

  it('gibt null zurueck, wenn nichts zu finden ist', () => {
    expect(peekBroadcasterId(JSON.stringify({ subscription: { condition: {} } }))).toBeNull();
  });
});
