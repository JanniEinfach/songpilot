/**
 * Verschluesselung aller OAuth-Tokens (Node-Runtime, nicht Edge).
 *
 * Format: `v1.<iv>.<authTag>.<ciphertext>` jeweils base64url.
 * Algorithmus: AES-256-GCM mit 96-Bit-IV (Empfehlung NIST SP 800-38D).
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

import { env } from '@/env';

const VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (cachedKey) return cachedKey;

  const raw = env.encryptionKey;
  let buffer: Buffer;
  try {
    buffer = Buffer.from(raw, 'base64');
  } catch {
    throw new Error('ENCRYPTION_KEY ist kein gueltiges base64.');
  }

  if (buffer.length !== KEY_BYTES) {
    throw new Error(
      `ENCRYPTION_KEY muss base64 von genau ${KEY_BYTES} Byte sein (aktuell ${buffer.length}). ` +
        'Neu erzeugen mit: npm run secrets',
    );
  }

  cachedKey = buffer;
  return buffer;
}

/** Klartext -> Speicherformat. Leerstring/undefined ergibt null. */
export function encryptSecret(plain: string | null | undefined): string | null {
  if (plain === null || plain === undefined || plain.length === 0) return null;

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

/** Speicherformat -> Klartext. Wirft bei manipulierten Daten. */
export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;

  const parts = payload.split('.');
  if (parts.length !== 4) {
    throw new Error('Verschluesselter Wert hat ein unbekanntes Format.');
  }
  const [version, ivPart, tagPart, dataPart] = parts as [string, string, string, string];
  if (version !== VERSION) {
    throw new Error(`Unbekannte Verschluesselungs-Version: ${version}`);
  }

  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));

  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

/** Kryptografisch sicheres URL-taugliches Token (z. B. Overlay-URL). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** HMAC-SHA256 als Hex. */
export function hmacHex(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message).digest('hex');
}

/** Laufzeitkonstanter Vergleich zweier Strings (Signaturpruefung). */
export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Pro Kanal ein eigenes EventSub-Webhook-Secret, deterministisch aus dem
 * Master-Secret abgeleitet. Vorteil: nichts zusaetzlich zu speichern, und ein
 * geleaktes Kanal-Secret gibt keinen Zugriff auf andere Kanaele.
 * Twitch erlaubt 10-100 Zeichen.
 */
export function deriveEventSubSecret(twitchUserId: string): string {
  return hmacHex(env.twitchEventSubSecret, `eventsub:${twitchUserId}`).slice(0, 64);
}
