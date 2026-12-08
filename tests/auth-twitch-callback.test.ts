import { randomBytes } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Twitch-Rueckleitung: nur der Browser, der die Anmeldung gestartet hat,
 * darf sie abschliessen - und auf einer privaten Instanz nur freigeschaltete
 * Accounts.
 */

const calls = { consumed: [] as string[], upserted: 0, revoked: 0, sessions: 0 };
const fake = {
  botState: null as { channelId: string | null; redirect: string | null } | null,
  loginState: { channelId: null, redirect: null } as { channelId: string | null; redirect: string | null } | null,
  login: 'streamer',
};

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/db/misc', () => ({
  consumeOAuthState: vi.fn(async (_state: string, provider: string) => {
    calls.consumed.push(provider);
    return provider === 'twitch-bot' ? fake.botState : fake.loginState;
  }),
}));

vi.mock('@/lib/twitch/oauth', () => ({
  exchangeTwitchCode: vi.fn(async () => ({
    ok: true,
    value: { accessToken: 'access', refreshToken: 'refresh', expiresInSeconds: 3600, scopes: [] },
  })),
  revokeTwitchToken: vi.fn(async () => {
    calls.revoked += 1;
  }),
}));

vi.mock('@/lib/twitch/helix', () => ({
  getSelf: vi.fn(async () => ({
    ok: true,
    value: { id: '42', login: fake.login, display_name: fake.login, profile_image_url: '', broadcaster_type: '' },
  })),
}));

vi.mock('@/lib/db/channels', () => ({
  upsertChannelFromTwitch: vi.fn(async (input: { login: string }) => {
    calls.upserted += 1;
    return { id: 'channel-1', twitch_user_id: '42', twitch_login: input.login };
  }),
  ensureSettings: vi.fn(async () => ({})),
}));

vi.mock('@/lib/db/bot-account', () => ({ saveBotAccount: vi.fn() }));
vi.mock('@/lib/twitch/eventsub', () => ({ ensureSubscriptions: vi.fn(async () => ({ ok: true, value: {} })) }));
vi.mock('@/lib/twitch/live', () => ({ refreshLiveStatus: vi.fn(async () => undefined) }));
vi.mock('@/lib/auth', () => ({
  setSessionCookie: vi.fn(async () => {
    calls.sessions += 1;
  }),
}));

const ENV_KEYS = ['SESSION_SECRET', 'ENCRYPTION_KEY', 'ALLOWED_TWITCH_LOGINS', 'OWNER_TWITCH_LOGIN', 'APP_URL'];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.SESSION_SECRET = 'test-session-secret-mit-genug-laenge-0123456789';
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.APP_URL = 'https://songpilot.example.com';

  calls.consumed = [];
  calls.upserted = 0;
  calls.revoked = 0;
  calls.sessions = 0;
  fake.botState = null;
  fake.loginState = { channelId: null, redirect: null };
  fake.login = 'streamer';
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function callback(cookie?: string) {
  const { GET } = await import('@/app/api/auth/twitch/callback/route');
  const headers = cookie ? { cookie: `sp_oauth_twitch=${cookie}` } : undefined;
  const request = new NextRequest(
    'https://songpilot.example.com/api/auth/twitch/callback?code=der-code&state=state-123',
    { headers },
  );
  return GET(request);
}

function location(response: Response): URL {
  return new URL(response.headers.get('location') ?? '');
}

describe('Twitch-Rueckleitung', () => {
  it('lehnt eine Rueckleitung ohne State-Cookie ab, bevor irgendetwas passiert', async () => {
    const response = await callback();

    expect(location(response).pathname).toBe('/login');
    expect(location(response).searchParams.get('error')).toBe('state');
    expect(calls.consumed).toEqual([]);
    expect(calls.upserted).toBe(0);
    expect(calls.sessions).toBe(0);
  });

  it('lehnt einen State aus einem anderen Vorgang ab', async () => {
    const response = await callback('state-999');

    expect(location(response).searchParams.get('error')).toBe('state');
    expect(calls.consumed).toEqual([]);
    expect(calls.sessions).toBe(0);
  });

  it('meldet mit passendem Cookie an und raeumt das Cookie ab', async () => {
    const response = await callback('state-123');

    expect(location(response).pathname).toBe('/dashboard');
    expect(calls.upserted).toBe(1);
    expect(calls.sessions).toBe(1);

    const cleared = response.headers.get('set-cookie') ?? '';
    expect(cleared).toMatch(/sp_oauth_twitch=;/);
    expect(cleared).toMatch(/Max-Age=0/i);
  });

  it('private Instanz: ein fremder Account bekommt weder Kanal noch Sitzung', async () => {
    process.env.ALLOWED_TWITCH_LOGINS = 'jannieinfach';
    fake.login = 'fremder';

    const response = await callback('state-123');

    expect(location(response).searchParams.get('error')).toBe('notallowed');
    expect(calls.upserted).toBe(0);
    expect(calls.sessions).toBe(0);
    // Das eben ausgestellte Token geht sofort an Twitch zurueck.
    expect(calls.revoked).toBe(1);
  });

  it('private Instanz: der Betreiber kommt immer herein', async () => {
    process.env.ALLOWED_TWITCH_LOGINS = 'freund_1';
    process.env.OWNER_TWITCH_LOGIN = 'jannieinfach';
    fake.login = 'JanniEinfach';

    const response = await callback('state-123');

    expect(location(response).searchParams.get('error')).toBeNull();
    expect(location(response).pathname).toBe('/dashboard');
    expect(calls.sessions).toBe(1);
  });
});
