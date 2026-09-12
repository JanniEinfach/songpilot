#!/usr/bin/env node
/** Generiert alle benoetigten Secrets fuer .env.local */
import { randomBytes } from 'node:crypto';

const b64url = (n) => randomBytes(n).toString('base64url');

const values = {
  SESSION_SECRET: b64url(48),
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  TWITCH_EVENTSUB_SECRET: b64url(32),
  CRON_SECRET: b64url(24),
  INTERNAL_API_SECRET: b64url(32),
};

console.log('');
console.log('# --- generierte Secrets (in .env.local einfuegen) ---');
for (const [key, value] of Object.entries(values)) {
  console.log(key + '=' + value);
}
console.log('');
