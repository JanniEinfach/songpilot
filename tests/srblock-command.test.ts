import { beforeEach, describe, expect, it, vi } from 'vitest';

import { songKey } from '@/lib/bot/block-rules';
import { resetNotices } from '@/lib/bot/notice';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import type { SpotifyTrack } from '@/lib/spotify/api';

/**
 * `!srblock` und `!srunblock` von der Chat-Nachricht bis zur Antwort.
 *
 * Anlass: Im Stream wurde `!srblock Deepthroat cupcakKe` getippt, und der Bot
 * antwortete zweimal nur mit seinem Hilfetext. Der Befehl verlangte als erstes
 * Wort zwingend `song`, `artist` oder `user`.
 */

const sent: string[] = [];

// Die Sperren protokollieren sich selbst - im Testlauf waere das nur Rauschen.
vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/twitch/chat', () => ({
  replyInChat: vi.fn(async (_c: unknown, _s: unknown, text: string) => {
    sent.push(text);
  }),
}));

vi.mock('@/lib/db/trust', () => ({ isTrustedUser: vi.fn(async () => false) }));

type Entry = { id: string; kind: string; value: string; label: string | null };
const store = { entries: [] as Entry[] };

vi.mock('@/lib/db/misc', () => ({
  loadBlockEntries: vi.fn(async () => store.entries),
  addBlock: vi.fn(async (_channelId: string, kind: string, value: string, label: string | null) => {
    store.entries = [{ id: `e${store.entries.length + 1}`, kind, value, label }, ...store.entries];
  }),
  removeBlocksByIds: vi.fn(async (_channelId: string, ids: string[]) => {
    store.entries = store.entries.filter((entry) => !ids.includes(entry.id));
    return ids.length;
  }),
}));

const queue = { pending: [] as Record<string, unknown>[], removed: [] as string[] };

vi.mock('@/lib/db/queue', () => ({
  listPending: vi.fn(async () => queue.pending),
  removeQueuedItems: vi.fn(async (_channelId: string, ids: string[]) => {
    queue.removed.push(...ids);
    return ids.length;
  }),
  clearQueue: vi.fn(async () => 0),
}));

// Es laeuft nichts: der Player-Abgleich liefert keinen Stand.
vi.mock('@/lib/player/sync', () => ({
  syncChannel: vi.fn(async () => ({ snapshot: null, playingItem: null, fromCache: false })),
}));

const catalog = new Map<string, SpotifyTrack>();

vi.mock('@/lib/bot/resolve', () => ({
  resolveTrack: vi.fn(async (_channel: unknown, input: string) => {
    const hit = catalog.get(input.toLowerCase());
    return hit
      ? { ok: true, value: hit }
      : { ok: false, error: { reason: 'not_found', query: input } };
  }),
}));

vi.mock('@/lib/spotify/api', () => ({
  getTrack: vi.fn(async () => ({ ok: false, error: { status: 404, message: 'x' } })),
  searchArtists: vi.fn(async () => ({ ok: true, value: [{ id: 'A1', name: 'CupcakKe' }] })),
  getArtist: vi.fn(async () => ({ ok: false, error: { status: 404, message: 'x' } })),
}));

const { dispatchMessage } = await import('@/lib/bot/router');

const channel = {
  id: 'kanal-1',
  twitch_login: 'jannieinfach',
  spotify_refresh_token_enc: 'v1.a.b.c',
} as unknown as ChannelRow;

const settings = { command_prefix: '!', language: 'de' } as unknown as SettingsRow;

const broadcaster = {
  id: 'b1',
  login: 'jannieinfach',
  displayName: 'JanniEinfach',
  flags: {
    isBroadcaster: true,
    isModerator: false,
    isVip: false,
    isSubscriber: false,
    isFollower: false,
    isTrusted: false,
  },
};

const viewer = { ...broadcaster, id: 'v1', login: 'zuschauer', displayName: 'Zuschauer', flags: { ...broadcaster.flags, isBroadcaster: false } };

async function say(message: string, who = broadcaster) {
  await dispatchMessage({ channel, settings, chatter: who as never, message, messageId: 'm1' });
  return sent.at(-1) ?? null;
}

const deepthroat: SpotifyTrack = {
  id: 'T1',
  uri: 'spotify:track:T1',
  type: 'track',
  name: 'Deepthroat',
  duration_ms: 200_000,
  explicit: true,
  artists: [{ id: 'A1', name: 'CupcakKe' }],
  album: { name: 'Cum Cake', images: [] },
};

beforeEach(() => {
  sent.length = 0;
  store.entries = [];
  queue.pending = [];
  queue.removed = [];
  catalog.clear();
  catalog.set('deepthroat cupcakke', deepthroat);
  catalog.set('deepthroat cupcakke 1', deepthroat);
  resetNotices();
});

describe('!srblock ohne Art - der gemeldete Fall', () => {
  it('sperrt "!srblock Deepthroat cupcakKe" statt nur die Hilfe zu zeigen', async () => {
    const reply = await say('!srblock Deepthroat cupcakKe');

    expect(reply).toBe('🚫 "Deepthroat" – CupcakKe ist gesperrt.');
    expect(store.entries).toEqual([
      { id: 'e1', kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
    ]);
  });

  it('kommt auch mit dem zweiten Versuch "... 1" zurecht', async () => {
    const reply = await say('!srblock Deepthroat cupcakKe 1');
    expect(reply).toContain('ist gesperrt');
  });

  it('nennt, wie viele wartende Wuensche dabei aus der Queue geflogen sind', async () => {
    queue.pending = [
      { id: 'q1', status: 'queued', track_id: 'T1', track_name: 'Deepthroat', artist_names: 'CupcakKe' },
    ];

    const reply = await say('!srblock Deepthroat cupcakKe');

    expect(reply).toBe('🚫 "Deepthroat" – CupcakKe ist gesperrt. 1× aus der Queue genommen.');
    expect(queue.removed).toEqual(['q1']);
  });

  it('sagt ehrlich, wenn nichts gefunden und deshalb nichts gesperrt wurde', async () => {
    const reply = await say('!srblock asdfghjkl');

    expect(reply).toContain('keinen Song gefunden');
    expect(reply).toContain('nichts gesperrt');
    expect(store.entries).toEqual([]);
  });
});

describe('!srblock mit Art', () => {
  it('versteht "song <Suchtext>" als Songsuche statt als Wortfilter', async () => {
    const reply = await say('!srblock song Deepthroat cupcakKe');

    expect(reply).toContain('"Deepthroat" – CupcakKe ist gesperrt');
    expect(store.entries[0]?.kind).toBe('track');
  });

  it('sperrt einen Interpreten ueber seinen Namen', async () => {
    const reply = await say('!srblock artist cupcakke');

    expect(reply).toContain('CupcakKe ist gesperrt');
    expect(store.entries[0]).toMatchObject({ kind: 'artist', value: 'A1', label: 'CupcakKe' });
  });

  it('sperrt Zuschauer und Wortfilter wie bisher', async () => {
    expect(await say('!srblock user @Poebler123')).toBe('🚫 "poebler123" zur Sperrliste hinzugefügt.');
    expect(await say('!srblock word nightcore')).toBe('🚫 "nightcore" zur Sperrliste hinzugefügt.');
    expect(await say('!srblock wort hardstyle')).toBe('🚫 "hardstyle" zur Sperrliste hinzugefügt.');
  });

  it('sagt bei "song" ohne laufenden Song, wie es mit Namen geht', async () => {
    const reply = await say('!srblock song');

    expect(reply).toContain('Gerade läuft kein Song');
    expect(reply).toContain('!srblock <Song>');
  });
});

describe('Hilfetext', () => {
  it('erklaert bei leerem Befehl alle Formen - auch den Wortfilter', async () => {
    const reply = await say('!srblock');

    expect(reply).toContain('!srblock <Song oder Link>');
    expect(reply).toContain('!srblock artist <Name>');
    expect(reply).toContain('!srblock user <Name>');
    expect(reply).toContain('!srblock word <Wort>');
  });

  it('nutzt den Prefix des Kanals', async () => {
    const other = { command_prefix: '?', language: 'de' } as unknown as SettingsRow;
    await dispatchMessage({ channel, settings: other, chatter: broadcaster as never, message: '?srblock', messageId: 'm' });

    expect(sent.at(-1)).toContain('?srblock <Song oder Link>');
  });

  it('passt in eine Twitch-Nachricht', async () => {
    const reply = await say('!srblock');
    expect((reply ?? '').length).toBeLessThanOrEqual(480);
  });
});

describe('!srunblock', () => {
  it('hebt die Sperre mit denselben Worten wieder auf', async () => {
    await say('!srblock Deepthroat cupcakKe');

    const reply = await say('!srunblock Deepthroat cupcakKe');

    expect(reply).toBe('✅ "Deepthroat – CupcakKe" von der Sperrliste entfernt.');
    expect(store.entries).toEqual([]);
  });

  it('akzeptiert weiterhin die alte Schreibweise mit Art', async () => {
    await say('!srblock word nightcore');
    expect(await say('!srunblock word nightcore')).toContain('von der Sperrliste entfernt');
  });

  it('meldet, wenn nichts passte', async () => {
    expect(await say('!srunblock niemals gesperrt')).toBe('"niemals gesperrt" stand nicht auf der Sperrliste.');
  });

  it('erklaert sich bei leerem Befehl', async () => {
    expect(await say('!srunblock')).toContain('!srunblock <Song, Interpret, Zuschauer oder Wort>');
  });
});

describe('Rechte', () => {
  it('laesst normale Zuschauer weiterhin nichts sperren', async () => {
    const reply = await say('!srblock Deepthroat cupcakKe', viewer);

    expect(reply).toContain('können nur Moderatoren');
    expect(store.entries).toEqual([]);
  });
});
