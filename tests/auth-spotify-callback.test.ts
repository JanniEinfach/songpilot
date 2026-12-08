import { randomBytes } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Spotify-Rueckleitung. Der Angriff, den das verhindert: Jemand startet die
 * Verknuepfung fuer SEINEN Kanal und schickt den Link zur Spotify-Freigabe an
 * ein Opfer. Ohne Bindung an Browser und Sitzung landete das Spotify-Konto
 * des Opfers im Kanal des Angreifers.
 */

const calls = { consumed: 0, exchanged: 0 };
const fake = {
  session: { channelId: 'kanal-angreifer', twitchUserId: '1', twitchLogin: 'angreifer' } as {
    channelId: string;
    twitchUserId: string;
    twitchLogin: string;
  } | null,
  stored: { channelId: 'kanal-angreifer', redirect: '/dashboard' } as { channelId: string | null; redirect: string | null } | null,
};

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/auth', () => ({ readSession: vi.fn(async () => fake.session) }));

vi.mock('@/lib/db/misc', () => ({
  consumeOAuthState: vi.fn(async () => {
    calls.consumed += 1;
    return fake.stored;
  }),
}));

vi.mock('@/lib/db/channels', () => ({
  findChannelById: vi.fn(async (id: string) => ({ id })),
  updateChannel: vi.fn(async (id: string, patch: Record<string, unknown>) => ({ id, ...patch })),
}));

vi.mock('@/lib/spotify/oauth', () => ({
  spotifyAppFor: () => ({ ok: true, value: { clientId: 'client', clientSecret: 'secret' } }),
  exchangeSpotifyCode: vi.fn(async () => {
    calls.exchanged += 1;
    return { ok: true, value: { accessToken: 'a', refreshToken: 'r', expiresInSeconds: 3600 } };
  }),
}));

vi.mock('@/lib/spotify/api', () => ({
  getSpotifyProfile: vi.fn(async () => ({
    ok: true,
    value: { id: 'spotify-user', display_name: 'Name', product: 'premium' },
  })),
}));

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = { ENCRYPTION_KEY: process.env.ENCRYPTION_KEY, APP_URL: process.env.APP_URL };
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.APP_URL = 'https://songpilot.example.com';

  calls.consumed = 0;
  calls.exchanged = 0;
  fake.session = { channelId: 'kanal-angreifer', twitchUserId: '1', twitchLogin: 'angreifer' };
  fake.stored = { channelId: 'kanal-angreifer', redirect: '/dashboard' };
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function callback(cookie?: string) {
  const { GET } = await import('@/app/api/auth/spotify/callback/route');
  const headers = cookie ? { cookie: `sp_oauth_spotify=${cookie}` } : undefined;
  const request = new NextRequest(
    'https://songpilot.example.com/api/auth/spotify/callback?code=der-code&state=state-abc',
    { headers },
  );
  return GET(request);
}

function status(response: Response): string | null {
  return new URL(response.headers.get('location') ?? '').searchParams.get('spotify');
}

describe('Spotify-Rueckleitung', () => {
  it('Opfer-Browser ohne Cookie: nichts wird verknuepft', async () => {
    const response = await callback();

    expect(status(response)).toBe('state');
    expect(calls.consumed).toBe(0);
    expect(calls.exchanged).toBe(0);
  });

  it('Cookie passt, aber angemeldet ist ein anderer Kanal: nichts wird verknuepft', async () => {
    fake.session = { channelId: 'kanal-opfer', twitchUserId: '2', twitchLogin: 'opfer' };

    const response = await callback('state-abc');

    expect(status(response)).toBe('state');
    expect(calls.exchanged).toBe(0);
  });

  it('ohne Sitzung: nichts wird verknuepft', async () => {
    fake.session = null;

    const response = await callback('state-abc');

    expect(status(response)).toBe('state');
    expect(calls.exchanged).toBe(0);
  });

  it('der richtige Browser mit der richtigen Sitzung verknuepft wie bisher', async () => {
    const response = await callback('state-abc');

    expect(status(response)).toBe('ok');
    expect(calls.exchanged).toBe(1);
    expect(response.headers.get('set-cookie') ?? '').toMatch(/sp_oauth_spotify=;/);
  });
});
