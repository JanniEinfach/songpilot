/**
 * Die Vercel-Supabase-Integration darf die Variablen mit beliebigem Prefix
 * anlegen (`test_SUPABASE_URL`). Diese Tests halten die Auflösungsreihenfolge
 * fest, damit sie nicht versehentlich "magisch" wird.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SUPABASE_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'test_SUPABASE_URL',
  'test_SUPABASE_SERVICE_ROLE_KEY',
  'test_SUPABASE_SECRET_KEY',
  'NEXT_PUBLIC_test_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'aaa_SUPABASE_URL',
  'zzz_SUPABASE_URL',
];

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const key of SUPABASE_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const load = async () => import('@/env');

describe('Supabase-URL auflösen', () => {
  it('nimmt SUPABASE_URL, wenn gesetzt', async () => {
    process.env.SUPABASE_URL = 'https://kanonisch.supabase.co';
    process.env.test_SUPABASE_URL = 'https://prefix.supabase.co';

    const { env } = await load();
    expect(env.supabaseUrl).toBe('https://kanonisch.supabase.co');
  });

  it('faellt auf die Prefix-Variante der Vercel-Integration zurueck', async () => {
    process.env.test_SUPABASE_URL = 'https://prefix.supabase.co';

    const { env } = await load();
    expect(env.supabaseUrl).toBe('https://prefix.supabase.co');
  });

  it('ignoriert NEXT_PUBLIC_-Varianten', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://oeffentlich.supabase.co';
    process.env.NEXT_PUBLIC_test_SUPABASE_URL = 'https://oeffentlich2.supabase.co';

    const { env } = await load();
    expect(() => env.supabaseUrl).toThrow(/Supabase-URL fehlt/);
  });

  it('ist bei mehreren Prefixen deterministisch (alphabetisch)', async () => {
    process.env.zzz_SUPABASE_URL = 'https://z.supabase.co';
    process.env.aaa_SUPABASE_URL = 'https://a.supabase.co';

    const { env } = await load();
    expect(env.supabaseUrl).toBe('https://a.supabase.co');
  });

  it('behandelt Leerstrings wie "nicht gesetzt"', async () => {
    process.env.SUPABASE_URL = '   ';
    process.env.test_SUPABASE_URL = 'https://prefix.supabase.co';

    const { env } = await load();
    expect(env.supabaseUrl).toBe('https://prefix.supabase.co');
  });

  it('nennt im Fehlerfall die erwarteten Variablennamen', async () => {
    const { env } = await load();
    expect(() => env.supabaseUrl).toThrow(/SUPABASE_URL/);
    expect(() => env.supabaseUrl).toThrow(/<PREFIX>_SUPABASE_URL/);
  });
});

describe('Supabase-Service-Key auflösen', () => {
  it('bevorzugt den klassischen service_role-Key', async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy-jwt';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_neu';

    const { env } = await load();
    expect(env.supabaseServiceRoleKey).toBe('legacy-jwt');
  });

  it('nimmt die Prefix-Variante der Integration', async () => {
    process.env.test_SUPABASE_SERVICE_ROLE_KEY = 'prefix-jwt';

    const { env } = await load();
    expect(env.supabaseServiceRoleKey).toBe('prefix-jwt');
  });

  it('akzeptiert die neue sb_secret-Generation als Fallback', async () => {
    process.env.test_SUPABASE_SECRET_KEY = 'sb_secret_abc';

    const { env } = await load();
    expect(env.supabaseServiceRoleKey).toBe('sb_secret_abc');
  });

  it('wirft mit verwertbarer Meldung, wenn nichts passt', async () => {
    const { env } = await load();
    expect(() => env.supabaseServiceRoleKey).toThrow(/Supabase-Service-Key fehlt/);
  });
});

describe('configReport', () => {
  it('meldet die Prefix-Variante als konfiguriert', async () => {
    process.env.test_SUPABASE_URL = 'https://prefix.supabase.co';
    process.env.test_SUPABASE_SERVICE_ROLE_KEY = 'prefix-jwt';

    const { configReport } = await load();
    const report = Object.fromEntries(configReport().map((e) => [e.key, e.ok]));

    expect(report.SUPABASE_URL).toBe(true);
    expect(report.SUPABASE_SERVICE_ROLE_KEY).toBe(true);
  });

  it('meldet fehlende Supabase-Konfiguration', async () => {
    const { configReport } = await load();
    const report = Object.fromEntries(configReport().map((e) => [e.key, e.ok]));

    expect(report.SUPABASE_URL).toBe(false);
    expect(report.SUPABASE_SERVICE_ROLE_KEY).toBe(false);
  });
});
