import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

// Muss VOR dem Import von crypto.ts gesetzt sein, weil der Key gecacht wird.
beforeAll(() => {
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.TWITCH_EVENTSUB_SECRET = 'test-master-secret-für-tests';
});

const load = async () => import('@/lib/crypto');

describe('encryptSecret / decryptSecret', () => {
  it('macht einen Roundtrip', async () => {
    const { encryptSecret, decryptSecret } = await load();
    const payload = 'oauth-token-äöü-🎵';

    const sealed = encryptSecret(payload);
    expect(sealed).toBeTypeOf('string');
    expect(sealed).not.toContain(payload);
    expect(decryptSecret(sealed)).toBe(payload);
  });

  it('erzeugt bei gleichem Klartext unterschiedliche Ciphertexte (frischer IV)', async () => {
    const { encryptSecret } = await load();
    expect(encryptSecret('gleich')).not.toBe(encryptSecret('gleich'));
  });

  it('behandelt null und Leerstring als null', async () => {
    const { encryptSecret, decryptSecret } = await load();
    expect(encryptSecret(null)).toBeNull();
    expect(encryptSecret('')).toBeNull();
    expect(decryptSecret(null)).toBeNull();
  });

  it('wirft bei manipuliertem Ciphertext (AEAD schlaegt an)', async () => {
    const { encryptSecret, decryptSecret } = await load();
    const sealed = encryptSecret('geheim') as string;

    const parts = sealed.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${Buffer.from('boese').toString('base64url')}`;

    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('wirft bei unbekanntem Format', async () => {
    const { decryptSecret } = await load();
    expect(() => decryptSecret('nur-muell')).toThrow(/Format/);
  });
});

describe('randomToken', () => {
  it('ist URL-sicher und ausreichend lang', async () => {
    const { randomToken } = await load();
    const token = randomToken(24);

    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThanOrEqual(32);
  });

  it('kollidiert praktisch nie', async () => {
    const { randomToken } = await load();
    const tokens = new Set(Array.from({ length: 500 }, () => randomToken(24)));
    expect(tokens.size).toBe(500);
  });
});

describe('safeCompare', () => {
  it('vergleicht gleiche Werte als gleich', async () => {
    const { safeCompare } = await load();
    expect(safeCompare('abc', 'abc')).toBe(true);
  });

  it('erkennt Unterschiede und verschiedene Laengen', async () => {
    const { safeCompare } = await load();
    expect(safeCompare('abc', 'abd')).toBe(false);
    expect(safeCompare('abc', 'abcd')).toBe(false);
    expect(safeCompare('', 'x')).toBe(false);
  });
});

describe('deriveEventSubSecret', () => {
  it('ist deterministisch pro Kanal', async () => {
    const { deriveEventSubSecret } = await load();
    expect(deriveEventSubSecret('12345')).toBe(deriveEventSubSecret('12345'));
  });

  it('unterscheidet sich zwischen Kanaelen', async () => {
    const { deriveEventSubSecret } = await load();
    expect(deriveEventSubSecret('12345')).not.toBe(deriveEventSubSecret('54321'));
  });

  it('haelt die Twitch-Laengengrenzen ein (10-100 Zeichen)', async () => {
    const { deriveEventSubSecret } = await load();
    const secret = deriveEventSubSecret('12345');

    expect(secret.length).toBeGreaterThanOrEqual(10);
    expect(secret.length).toBeLessThanOrEqual(100);
  });
});
