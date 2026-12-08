import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * /api/cron/sync loest fuer bis zu 20 Kanaele Spotify- und Datenbankarbeit
 * aus. Frueher war der Endpunkt ohne CRON_SECRET fuer jeden offen.
 */

const calls = { due: 0 };

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/db/channels', () => ({
  channelsDueForSync: vi.fn(async () => {
    calls.due += 1;
    return [];
  }),
  findChannelById: vi.fn(),
  getSettings: vi.fn(),
}));

vi.mock('@/lib/db/misc', () => ({ cleanupHousekeeping: vi.fn(async () => undefined) }));
vi.mock('@/lib/player/sync', () => ({ syncChannel: vi.fn() }));

beforeEach(() => {
  calls.due = 0;
  vi.stubEnv('CRON_SECRET', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function call(authorization?: string) {
  const { GET } = await import('@/app/api/cron/sync/route');
  const request = new Request('https://songpilot.example.com/api/cron/sync', {
    headers: authorization ? { authorization } : undefined,
  });
  return GET(request as Parameters<typeof GET>[0]);
}

describe('/api/cron/sync', () => {
  it('lehnt im Betrieb ohne CRON_SECRET jeden Aufruf ab', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const response = await call();

    expect(response.status).toBe(503);
    expect(calls.due).toBe(0);
  });

  it('bleibt lokal in der Entwicklung ohne Secret aufrufbar', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    const response = await call();

    expect(response.status).toBe(200);
    expect(calls.due).toBe(1);
  });

  it('prueft das Secret, sobald es gesetzt ist', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRON_SECRET', 'richtig');

    expect((await call()).status).toBe(403);
    expect((await call('Bearer falsch')).status).toBe(403);
    expect(calls.due).toBe(0);

    expect((await call('Bearer richtig')).status).toBe(200);
    expect(calls.due).toBe(1);
  });
});
