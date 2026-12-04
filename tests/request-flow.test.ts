import { beforeEach, describe, expect, it, vi } from 'vitest';

import { artistKey, songKey } from '@/lib/bot/block-rules';
import type { Chatter } from '@/lib/bot/context';
import { translator } from '@/lib/bot/messages';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import type { SpotifyTrack } from '@/lib/spotify/api';

/**
 * Der Weg eines Songwunsches - ohne Netzwerk und ohne Datenbank.
 *
 * Zwei Dinge sind hier festgehalten, die man dem Code nicht ansieht:
 *
 *  1. Die Antwort wartet nicht auf die Nacharbeit. Frueher sah der Zuschauer
 *     sein "✅ ..." erst, nachdem Spotify die Stream-Playlist bestaetigt und
 *     der Player neu abgeglichen war.
 *  2. Sperrliste und Songsuche laufen gleichzeitig - und trotzdem bleibt die
 *     Reihenfolge der Absagen dieselbe wie vorher.
 */

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

/** Ein Versprechen, das der Test von aussen einloest. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Entry = { id: string; kind: string; value: string; label: string | null };

const calls: string[] = [];

const blocks = {
  load: vi.fn(async (): Promise<Entry[]> => []),
};

vi.mock('@/lib/db/misc', () => ({
  loadBlockEntries: (...args: unknown[]) => {
    calls.push('blocks');
    return blocks.load(...(args as []));
  },
}));

const lookup = {
  run: vi.fn(),
};

vi.mock('@/lib/bot/resolve', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bot/resolve')>()),
  lookupTrack: (...args: unknown[]) => {
    calls.push('lookup');
    return lookup.run(...args);
  },
}));

const queue = {
  enqueue: vi.fn(),
  setStatus: vi.fn(async () => null),
};

vi.mock('@/lib/db/queue', () => ({
  enqueue: (...args: unknown[]) => queue.enqueue(...args),
  listPending: vi.fn(async () => [
    { id: 'vorher', duration_ms: 180_000 },
    { id: 'item-1', duration_ms: 200_000 },
  ]),
  readNowPlaying: vi.fn(async () => ({ is_playing: true, duration_ms: 240_000, progress_ms: 60_000 })),
  setStatus: (...args: unknown[]) => queue.setStatus(...(args as [])),
}));

const rejections = { record: vi.fn(async () => undefined) };
vi.mock('@/lib/db/rejections', () => ({
  recordRejection: (...args: unknown[]) => rejections.record(...(args as [])),
}));

vi.mock('@/lib/bot/coop-mirror', () => ({
  mirrorToPartner: vi.fn(async () => ({ mirrored: false, reason: 'no_session' })),
}));

const playlist = { collect: vi.fn(async () => undefined) };
vi.mock('@/lib/player/playlist', () => ({
  collectInPlaylist: (...args: unknown[]) => {
    calls.push('playlist');
    return playlist.collect(...(args as []));
  },
}));

const player = { sync: vi.fn(async () => ({ snapshot: null, playingItem: null, fromCache: false })) };
vi.mock('@/lib/player/sync', () => ({
  syncChannel: (...args: unknown[]) => {
    calls.push('sync');
    return player.sync(...(args as []));
  },
}));

const live = { refresh: vi.fn(async () => true) };
vi.mock('@/lib/twitch/live', () => ({
  refreshLiveStatus: (...args: unknown[]) => live.refresh(...(args as [])),
}));

const spotify = { addToQueue: vi.fn() };
vi.mock('@/lib/spotify/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/spotify/api')>()),
  addToQueue: (...args: unknown[]) => spotify.addToQueue(...args),
}));

const { addRequest } = await import('@/lib/bot/request');

const channel = {
  id: 'kanal-1',
  twitch_login: 'teststreamer',
  twitch_display_name: 'TestStreamer',
  spotify_refresh_token_enc: 'v1.a.b.c',
  is_live: true,
} as unknown as ChannelRow;

function settings(overrides: Partial<SettingsRow> = {}): SettingsRow {
  return {
    channel_id: 'kanal-1',
    enabled: true,
    language: 'de',
    command_prefix: '!',
    max_requests_per_user: 2,
    max_queue_length: 30,
    max_song_seconds: 420,
    min_song_seconds: 30,
    cooldown_seconds: 30,
    duplicate_window_minutes: 60,
    allow_explicit: true,
    min_role: 'viewer',
    sub_bonus_requests: 1,
    offline_requests: true,
    vote_skip_enabled: true,
    vote_skip_votes: 5,
    queue_mode: 'managed',
    playlist_id: null,
    playlist_enabled: false,
    ...overrides,
  } as SettingsRow;
}

function chatter(flags: Partial<Chatter['flags']> = {}, overrides: Partial<Chatter> = {}): Chatter {
  return {
    id: 'u1',
    login: 'zuschauer',
    displayName: 'Zuschauer',
    flags: {
      isBroadcaster: false,
      isModerator: false,
      isVip: false,
      isSubscriber: false,
      isFollower: false,
      isTrusted: false,
      ...flags,
    },
    ...overrides,
  };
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

function request(input: string, who = chatter(), config = settings()) {
  return addRequest({
    channel,
    settings: config,
    chatter: who,
    input,
    source: 'chat',
    tr: translator('de'),
  });
}

beforeEach(() => {
  calls.length = 0;

  blocks.load.mockReset().mockResolvedValue([]);
  lookup.run.mockReset().mockResolvedValue({ ok: true, value: deepthroat });
  queue.enqueue
    .mockReset()
    .mockResolvedValue({ result: 'ok', detail: null, item_id: 'item-1', queue_position: 1 });
  queue.setStatus.mockClear();
  rejections.record.mockClear();
  playlist.collect.mockReset().mockResolvedValue(undefined);
  player.sync.mockClear();
  live.refresh.mockReset().mockResolvedValue(true);
  spotify.addToQueue.mockReset().mockResolvedValue({ ok: true, value: true });
});

describe('Angenommener Wunsch', () => {
  it('bestaetigt und stoesst den Player an, wenn die Queue leer war', async () => {
    const outcome = await request('deepthroat cupcakke');
    await outcome.settled;

    expect(outcome.accepted).toBe(true);
    expect(outcome.itemId).toBe('item-1');
    expect(outcome.reply).toBe('✅ "Deepthroat" – CupcakKe läuft als nächstes! [@Zuschauer]');
    expect(player.sync).toHaveBeenCalledTimes(1);
    expect(playlist.collect).toHaveBeenCalledTimes(1);
  });

  it('nennt Platz und Wartezeit und laesst den Player in Ruhe, wenn schon etwas wartet', async () => {
    queue.enqueue.mockResolvedValue({ result: 'ok', detail: null, item_id: 'item-1', queue_position: 2 });

    const outcome = await request('deepthroat');
    await outcome.settled;

    // 3:00 davor in der Queue + 3:00 Rest des laufenden Songs.
    expect(outcome.reply).toBe('✅ "Deepthroat" – CupcakKe ist auf Platz 2 (ca. 6 min). [@Zuschauer]');
    expect(player.sync).not.toHaveBeenCalled();
  });

  it('liefert die Antwort, bevor die Playlist fertig ist', async () => {
    const slowPlaylist = deferred<undefined>();
    playlist.collect.mockReturnValue(slowPlaylist.promise);

    // Die Antwort steht, obwohl Spotify die Playlist noch nicht bestaetigt hat.
    const outcome = await request('deepthroat');
    expect(outcome.reply).toContain('läuft als nächstes');

    let done = false;
    void outcome.settled.then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(done).toBe(false);

    slowPlaylist.resolve(undefined);
    await outcome.settled;
    expect(done).toBe(true);
  });

  it('stoesst erst den Player an und befuellt dann die Playlist', async () => {
    const outcome = await request('deepthroat');
    await outcome.settled;

    expect(calls.indexOf('sync')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('sync')).toBeLessThan(calls.indexOf('playlist'));
  });

  it('bleibt angenommen, auch wenn die Nacharbeit scheitert', async () => {
    player.sync.mockRejectedValueOnce(new Error('Spotify weg'));
    playlist.collect.mockRejectedValueOnce(new Error('Datenbank weg'));

    const outcome = await request('deepthroat');

    expect(outcome.accepted).toBe(true);
    await expect(outcome.settled).resolves.toBeUndefined();
  });
});

describe('Sperrliste und Songsuche laufen gleichzeitig', () => {
  it('startet beides, bevor eines von beiden fertig ist', async () => {
    const slowBlocks = deferred<Entry[]>();
    const slowLookup = deferred<unknown>();
    blocks.load.mockReturnValue(slowBlocks.promise);
    lookup.run.mockReturnValue(slowLookup.promise);

    const pending = request('deepthroat');
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(calls).toEqual(['blocks', 'lookup']);

    slowBlocks.resolve([]);
    slowLookup.resolve({ ok: true, value: deepthroat });
    const outcome = await pending;
    await outcome.settled;

    expect(outcome.accepted).toBe(true);
  });

  it('laedt die Sperrliste genau einmal pro Wunsch', async () => {
    const outcome = await request('deepthroat');
    await outcome.settled;

    expect(blocks.load).toHaveBeenCalledTimes(1);
  });

  it('laedt sie fuer Moderatoren gar nicht - die umgehen sie ohnehin', async () => {
    blocks.load.mockResolvedValue([
      { id: '1', kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
    ]);

    const outcome = await request('deepthroat', chatter({ isModerator: true }));
    await outcome.settled;

    expect(blocks.load).not.toHaveBeenCalled();
    expect(outcome.accepted).toBe(true);
  });
});

describe('Absagen', () => {
  it('lehnt einen gesperrten Song ab - auch auf einer anderen Veroeffentlichung', async () => {
    blocks.load.mockResolvedValue([
      { id: '1', kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
    ]);
    lookup.run.mockResolvedValue({
      ok: true,
      value: { ...deepthroat, id: 'ANDERE-AUSGABE', name: 'Deepthroat - Remastered' },
    });

    const outcome = await request('deepthroat');

    expect(outcome.accepted).toBe(false);
    expect(outcome.reply).toBe('"Deepthroat - Remastered" steht auf der Sperrliste. 🚫');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('lehnt einen gesperrten Interpreten ab und nennt ihn', async () => {
    blocks.load.mockResolvedValue([{ id: '1', kind: 'artist', value: 'A1', label: 'CupcakKe' }]);

    const outcome = await request('deepthroat');

    expect(outcome.reply).toBe('CupcakKe steht auf der Sperrliste. 🚫');
  });

  it('lehnt ueber einen Namensschluessel gesperrte Interpreten ab', async () => {
    blocks.load.mockResolvedValue([
      { id: '1', kind: 'artist', value: artistKey('cupcakke'), label: 'cupcakke' },
    ]);

    expect((await request('deepthroat')).accepted).toBe(false);
  });

  it('wendet Wortfilter an', async () => {
    blocks.load.mockResolvedValue([{ id: '1', kind: 'word', value: 'deepthroat', label: 'deepthroat' }]);

    const outcome = await request('deepthroat');

    expect(outcome.reply).toContain('steht auf der Sperrliste');
  });

  it('weist gesperrte Zuschauer ab - noch vor dem Hinweis auf eine leere Eingabe', async () => {
    blocks.load.mockResolvedValue([{ id: '1', kind: 'user', value: 'zuschauer', label: 'zuschauer' }]);

    expect((await request('deepthroat')).reply).toBe('@zuschauer, du darfst hier keine Songs wünschen.');
    expect((await request('')).reply).toBe('@zuschauer, du darfst hier keine Songs wünschen.');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('erkennt gesperrte Zuschauer auch an der ID', async () => {
    blocks.load.mockResolvedValue([{ id: '1', kind: 'user', value: 'u1', label: 'alter_name' }]);

    expect((await request('deepthroat')).accepted).toBe(false);
  });

  it('zeigt bei leerer Eingabe die Hilfe, ohne Spotify zu fragen', async () => {
    const outcome = await request('   ');

    expect(outcome.reply).toContain('So gehts: !sr');
    expect(lookup.run).not.toHaveBeenCalled();
  });

  it('erklaert Album-Links, ohne Spotify zu fragen', async () => {
    const outcome = await request('https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy');

    expect(outcome.reply).toContain('Album-Links von Spotify gehen nicht');
    expect(lookup.run).not.toHaveBeenCalled();
  });

  it('meldet, wenn nichts gefunden wurde', async () => {
    lookup.run.mockResolvedValue({ ok: false, error: { reason: 'not_found', query: 'gibtsnicht' } });

    expect((await request('gibtsnicht')).reply).toContain('Nichts gefunden für "gibtsnicht"');
  });

  it('lehnt zu lange Songs ab, bevor die Sperrliste zaehlt', async () => {
    lookup.run.mockResolvedValue({ ok: true, value: { ...deepthroat, duration_ms: 600_000 } });

    expect((await request('deepthroat')).reply).toContain('ist 10:00 lang – erlaubt sind max. 7:00');
  });

  it('reicht die Gruende der Datenbank durch (Cooldown, Limit, Dopplung, volle Queue)', async () => {
    queue.enqueue.mockResolvedValueOnce({ result: 'cooldown', detail: '18', item_id: null, queue_position: null });
    expect((await request('a')).reply).toBe('@zuschauer, noch 18s Cooldown. ⏳');

    queue.enqueue.mockResolvedValueOnce({ result: 'user_limit', detail: '2', item_id: null, queue_position: null });
    expect((await request('a')).reply).toContain('du hast schon 2 Song(s) in der Queue');

    queue.enqueue.mockResolvedValueOnce({ result: 'duplicate', detail: '60', item_id: null, queue_position: null });
    expect((await request('a')).reply).toContain('lief gerade erst oder liegt schon in der Queue');

    queue.enqueue.mockResolvedValueOnce({ result: 'queue_full', detail: '30', item_id: null, queue_position: null });
    expect((await request('a')).reply).toBe('Die Queue ist voll (30 Songs). Später nochmal probieren!');
  });

  it('haelt jede Absage fest - ohne die Antwort darauf warten zu lassen', async () => {
    const slowRecord = deferred<undefined>();
    rejections.record.mockReturnValueOnce(slowRecord.promise);
    lookup.run.mockResolvedValue({ ok: false, error: { reason: 'not_found', query: 'x' } });

    const outcome = await request('x');

    expect(outcome.accepted).toBe(false);
    expect(rejections.record).toHaveBeenCalledWith(
      expect.objectContaining({ channelId: 'kanal-1', input: 'x', requestedBy: 'Zuschauer' }),
    );

    slowRecord.resolve(undefined);
    await outcome.settled;
  });

  it('nimmt keine Wuensche an, wenn Requests aus sind - ausser von Moderatoren', async () => {
    const off = settings({ enabled: false });

    expect((await request('deepthroat', chatter(), off)).reply).toBe('Song-Requests sind gerade aus. 🚫');

    const fromMod = await request('deepthroat', chatter({ isModerator: true }), off);
    await fromMod.settled;
    expect(fromMod.accepted).toBe(true);
  });

  it('prueft den Live-Status nach, bevor es alle Wuensche abweist', async () => {
    const offlineChannel = { ...channel, is_live: false } as ChannelRow;
    const onlyLive = settings({ offline_requests: false });
    live.refresh.mockResolvedValue(false);

    const outcome = await addRequest({
      channel: offlineChannel,
      settings: onlyLive,
      chatter: chatter(),
      input: 'deepthroat',
      source: 'chat',
      tr: translator('de'),
    });

    expect(live.refresh).toHaveBeenCalledTimes(1);
    expect(outcome.reply).toBe('Song-Requests gibts nur im Live-Stream. 😴');
  });
});

describe('Fehler, die nicht geschluckt werden duerfen', () => {
  it('reicht einen Ausfall der Sperrliste nach oben durch', async () => {
    blocks.load.mockRejectedValue(new Error('DB-Fehler (loadBlockEntries): weg'));

    await expect(request('deepthroat')).rejects.toThrow('loadBlockEntries');
  });

  it('reicht einen unerwarteten Fehler der Songsuche nach oben durch', async () => {
    lookup.run.mockRejectedValue(new Error('kaputt'));

    await expect(request('deepthroat')).rejects.toThrow('kaputt');
  });

  it('hinterlaesst dabei kein unbeobachtetes Versprechen', async () => {
    // Beide scheitern gleichzeitig. Nur der erste Fehler wird geworfen - der
    // zweite darf nicht als "unhandled rejection" den Prozess beenden.
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    blocks.load.mockRejectedValue(new Error('erster'));
    lookup.run.mockRejectedValue(new Error('zweiter'));

    await expect(request('deepthroat')).rejects.toThrow('erster');
    await new Promise((resolve) => setTimeout(resolve, 10));

    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('Modus "direct"', () => {
  const direct = settings({ queue_mode: 'direct' });

  it('uebergibt sofort an Spotify und merkt sich das', async () => {
    const outcome = await request('deepthroat', chatter(), direct);
    await outcome.settled;

    expect(spotify.addToQueue).toHaveBeenCalledTimes(1);
    expect(queue.setStatus).toHaveBeenCalledWith('item-1', 'pushed', null);
    // Der Abgleich ist hier nicht noetig - der Song liegt schon bei Spotify.
    expect(player.sync).not.toHaveBeenCalled();
    expect(outcome.reply).toContain('läuft als nächstes');
  });

  it('sagt, wenn kein Geraet aktiv ist, und behaelt den Wunsch trotzdem', async () => {
    spotify.addToQueue.mockResolvedValue({
      ok: false,
      error: { status: 404, code: 'NO_ACTIVE_DEVICE', message: 'No active device found' },
    });

    const outcome = await request('deepthroat', chatter(), direct);
    await outcome.settled;

    expect(outcome.accepted).toBe(true);
    expect(outcome.reply).toContain('Auf keinem Gerät läuft Spotify');
    expect(queue.setStatus).not.toHaveBeenCalled();
  });
});
