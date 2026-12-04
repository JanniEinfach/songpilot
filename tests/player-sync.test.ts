import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { resetQueueChecks } from '@/lib/player/queue-check';

/**
 * Der Herzschlag des Players - ohne Spotify und ohne Datenbank.
 *
 * Festgehalten wird vor allem, was NICHT mehr passiert: Waehrend eine
 * Warteschlange laeuft, liegt praktisch immer ein Song im Voraus bei Spotify.
 * Jeder Abgleich fragte dann zusaetzlich Spotifys Queue ab und rief die
 * Reservierungsfunktion der Datenbank auf, die in diesem Zustand garantiert
 * nichts tut - bei offenem Overlay alle paar Sekunden.
 */

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const db = {
  settings: vi.fn(),
  markSynced: vi.fn(async () => undefined),
  snapshot: null as Record<string, unknown> | null,
  written: [] as Record<string, unknown>[],
  advance: vi.fn(),
  pushed: null as Record<string, unknown> | null,
  /** Wartet hinter dem uebergebenen Song noch etwas? */
  hasQueued: true,
  handoverReads: 0,
  setStatus: vi.fn(async () => null),
};

vi.mock('@/lib/db/channels', () => ({
  getSettings: (...args: unknown[]) => db.settings(...args),
  markSynced: (...args: unknown[]) => db.markSynced(...(args as [])),
}));

vi.mock('@/lib/db/queue', () => ({
  readNowPlaying: vi.fn(async () => db.snapshot),
  writeNowPlaying: vi.fn(async (row: Record<string, unknown>) => {
    db.written.push(row);
  }),
  advance: (...args: unknown[]) => db.advance(...args),
  readHandoverState: vi.fn(async () => {
    db.handoverReads += 1;
    return { pushed: db.pushed, hasQueued: db.hasQueued };
  }),
  setStatus: (...args: unknown[]) => db.setStatus(...(args as [])),
}));

const spotify = {
  player: vi.fn(),
  queue: vi.fn(),
};

vi.mock('@/lib/spotify/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/spotify/api')>()),
  getPlayerState: (...args: unknown[]) => spotify.player(...args),
  getUserQueue: (...args: unknown[]) => spotify.queue(...args),
}));

const push = { next: vi.fn() };
vi.mock('@/lib/player/push', () => ({
  pushNext: (...args: unknown[]) => push.next(...args),
}));

const live = { refresh: vi.fn(async () => true) };
vi.mock('@/lib/twitch/live', () => ({
  refreshLiveStatus: (...args: unknown[]) => live.refresh(...(args as [])),
}));

const { syncChannel } = await import('@/lib/player/sync');

const channel = {
  id: 'kanal-1',
  twitch_user_id: '123',
  spotify_refresh_token_enc: 'v1.a.b.c',
} as unknown as ChannelRow;

const managed = { queue_mode: 'managed' } as unknown as SettingsRow;
const direct = { queue_mode: 'direct' } as unknown as SettingsRow;

function playing(trackId: string, name = 'Song') {
  return {
    ok: true,
    value: {
      device: { id: 'geraet-1', name: 'PC', volume_percent: 60 },
      shuffle_state: false,
      is_playing: true,
      progress_ms: 30_000,
      currently_playing_type: 'track',
      item: {
        id: trackId,
        uri: `spotify:track:${trackId}`,
        type: 'track',
        name,
        duration_ms: 200_000,
        explicit: false,
        artists: [{ id: 'a1', name: 'Interpret' }],
        album: { name: 'Album', images: [] },
      },
    },
  };
}

function pushedItem(ageMs: number, overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-2',
    track_id: 'T-naechster',
    track_name: 'Naechster',
    pushed_at: new Date(Date.now() - ageMs).toISOString(),
    ...overrides,
  };
}

/** Schnappschuss, wie ihn der vorige Abgleich hinterlassen hat. */
function staleSnapshot(trackId: string | null) {
  return { channel_id: 'kanal-1', track_id: trackId, fetched_at: new Date(Date.now() - 60_000).toISOString() };
}

const stillQueued = { ok: true, value: { currently_playing: null, queue: [{ id: 'T-naechster' }] } };
const emptyQueue = { ok: true, value: { currently_playing: null, queue: [] } };

beforeEach(() => {
  resetQueueChecks();

  db.settings.mockReset().mockResolvedValue(managed);
  db.markSynced.mockClear();
  db.snapshot = null;
  db.written = [];
  db.advance.mockReset().mockResolvedValue(null);
  db.pushed = null;
  db.hasQueued = true;
  db.handoverReads = 0;
  db.setStatus.mockClear();

  spotify.player.mockReset().mockResolvedValue(playing('T-laeuft'));
  spotify.queue.mockReset().mockResolvedValue(stillQueued);
  push.next.mockReset().mockResolvedValue({ item: null, reason: 'none' });
  live.refresh.mockReset().mockResolvedValue(true);
});

describe('Zwischenspeicher', () => {
  it('liefert einen frischen Stand, ohne Spotify oder die Einstellungen anzufassen', async () => {
    db.snapshot = { channel_id: 'kanal-1', track_name: 'Song', fetched_at: new Date().toISOString() };

    const outcome = await syncChannel(channel);

    expect(outcome.fromCache).toBe(true);
    expect(spotify.player).not.toHaveBeenCalled();
    expect(db.settings).not.toHaveBeenCalled();
  });

  it('wartet im frischen Fall nicht auf mitgegebene Einstellungen', async () => {
    db.snapshot = { channel_id: 'kanal-1', fetched_at: new Date().toISOString() };
    const niemals = new Promise<SettingsRow>(() => undefined);

    const outcome = await syncChannel(channel, { settings: niemals });

    expect(outcome.fromCache).toBe(true);
  });

  it('gleicht mit force immer ab', async () => {
    db.snapshot = { channel_id: 'kanal-1', fetched_at: new Date().toISOString() };

    const outcome = await syncChannel(channel, { force: true, settings: managed });

    expect(outcome.fromCache).toBe(false);
    expect(spotify.player).toHaveBeenCalledTimes(1);
  });

  it('nimmt Einstellungen auch als Versprechen entgegen', async () => {
    await syncChannel(channel, { settings: Promise.resolve(managed) });

    expect(db.settings).not.toHaveBeenCalled();
    expect(push.next).toHaveBeenCalledTimes(1);
  });
});

describe('Naechsten Song uebergeben', () => {
  it('uebergibt, wenn noch nichts bei Spotify liegt', async () => {
    await syncChannel(channel, { settings: managed });

    expect(push.next).toHaveBeenCalledTimes(1);
    expect(push.next).toHaveBeenCalledWith(channel, 'geraet-1');
  });

  it('laesst die Datenbank in Ruhe, solange schon ein Song bei Spotify liegt', async () => {
    db.pushed = pushedItem(30_000);

    await syncChannel(channel, { settings: managed });

    expect(push.next).not.toHaveBeenCalled();
  });

  it('ruht, wenn nichts wartet - der Normalfall zwischen zwei Wuenschen', async () => {
    db.hasQueued = false;

    await syncChannel(channel, { settings: managed });

    expect(push.next).not.toHaveBeenCalled();
    // Eine einzige Abfrage beantwortet "liegt etwas bei Spotify?" und
    // "wartet etwas?" zugleich.
    expect(db.handoverReads).toBe(1);
  });

  it('schreibt den Stand und merkt sich den Abgleich', async () => {
    db.advance.mockResolvedValue({ id: 'item-1', requested_by_name: 'chatterin' });

    const outcome = await syncChannel(channel, { settings: managed });

    expect(db.written).toHaveLength(1);
    expect(db.written[0]).toMatchObject({
      channel_id: 'kanal-1',
      track_id: 'T-laeuft',
      is_playing: true,
      queue_item_id: 'item-1',
      requested_by_name: 'chatterin',
    });
    expect(db.markSynced).toHaveBeenCalledWith('kanal-1');
    expect(outcome.snapshot?.track_id).toBe('T-laeuft');
  });

  it('uebergibt im Modus "direct" nie von sich aus', async () => {
    await syncChannel(channel, { settings: direct });

    expect(push.next).not.toHaveBeenCalled();
  });

  it('meldet ein fehlendes Geraet, statt ins Leere zu uebergeben', async () => {
    spotify.player.mockResolvedValue({ ok: true, value: null });

    await syncChannel(channel, { settings: managed });

    expect(push.next).not.toHaveBeenCalled();
    expect(db.written[0]).toMatchObject({ error_code: 'no_active_device' });
  });

  it('reicht "kein Geraet" und "kein Premium" aus der Uebergabe ans Overlay weiter', async () => {
    push.next.mockResolvedValueOnce({ item: null, reason: 'no_device' });
    await syncChannel(channel, { settings: managed });
    expect(db.written.at(-1)).toMatchObject({ error_code: 'no_active_device' });

    push.next.mockResolvedValueOnce({ item: null, reason: 'premium' });
    await syncChannel(channel, { settings: managed });
    expect(db.written.at(-1)).toMatchObject({ error_code: 'premium_required' });
  });
});

describe('Liegt der uebergebene Song noch bei Spotify?', () => {
  it('fragt beim ersten Abgleich nach', async () => {
    db.pushed = pushedItem(30_000);

    await syncChannel(channel, { settings: managed });

    expect(spotify.queue).toHaveBeenCalledTimes(1);
    expect(db.setStatus).not.toHaveBeenCalled();
  });

  it('fragt nicht bei jedem Abgleich neu, solange derselbe Track laeuft', async () => {
    db.pushed = pushedItem(30_000);

    await syncChannel(channel, { settings: managed });
    db.snapshot = staleSnapshot('T-laeuft');
    await syncChannel(channel, { settings: managed });
    await syncChannel(channel, { settings: managed });

    expect(spotify.player).toHaveBeenCalledTimes(3);
    expect(spotify.queue).toHaveBeenCalledTimes(1);
  });

  it('fragt sofort wieder nach, wenn der Track wechselt', async () => {
    db.pushed = pushedItem(30_000);

    await syncChannel(channel, { settings: managed });
    spotify.player.mockResolvedValue(playing('T-anderer'));
    await syncChannel(channel, { settings: managed });

    expect(spotify.queue).toHaveBeenCalledTimes(2);
  });

  it('erkennt, dass der Streamer von Hand weitergedrueckt hat, und schiebt sofort nach', async () => {
    db.pushed = pushedItem(30_000);
    spotify.queue.mockResolvedValue(emptyQueue);

    await syncChannel(channel, { settings: managed });

    expect(db.setStatus).toHaveBeenCalledWith('item-2', 'skipped', 'nicht mehr in der Spotify-Queue');
    // Im selben Abgleich - sonst spielt Spotify bis zum naechsten aus der
    // eigenen Playlist weiter.
    expect(push.next).toHaveBeenCalledTimes(1);
  });

  it('gibt einem eben erst uebergebenen Song Zeit, in Spotifys Queue aufzutauchen', async () => {
    db.pushed = pushedItem(5_000);
    spotify.queue.mockResolvedValue(emptyQueue);

    await syncChannel(channel, { settings: managed });

    expect(spotify.queue).not.toHaveBeenCalled();
    expect(db.setStatus).not.toHaveBeenCalled();
    expect(push.next).not.toHaveBeenCalled();
  });

  it('verbraucht den Trackwechsel nicht, wenn die Nachfrage noch zu frueh war', async () => {
    // Streamer drueckt kurz nach der Uebergabe weiter: beim ersten Abgleich
    // ist der Song zu frisch, beim zweiten muss trotzdem nachgefragt werden.
    db.pushed = pushedItem(5_000);
    spotify.queue.mockResolvedValue(emptyQueue);
    await syncChannel(channel, { settings: managed });

    db.pushed = pushedItem(25_000);
    db.snapshot = staleSnapshot('T-laeuft');
    await syncChannel(channel, { settings: managed });

    expect(spotify.queue).toHaveBeenCalledTimes(1);
    expect(db.setStatus).toHaveBeenCalledTimes(1);
  });

  it('fragt nicht nach, wenn der uebergebene Song gerade laeuft', async () => {
    db.pushed = pushedItem(30_000, { track_id: 'T-laeuft' });

    await syncChannel(channel, { settings: managed });

    expect(spotify.queue).not.toHaveBeenCalled();
  });

  it('ueberlaesst eine uralte Uebergabe der Datenbank, wenn Spotify nicht antwortet', async () => {
    // sp_claim_next gibt nach einer Stunde von sich aus auf. Dafuer muss es
    // aber aufgerufen werden - auch wenn noch ein Song als uebergeben gilt.
    db.pushed = pushedItem(56 * 60_000);
    // Auch wenn dahinter nichts wartet: sonst bliebe der Eintrag ewig stehen.
    db.hasQueued = false;
    spotify.queue.mockResolvedValue({ ok: false, error: { status: 503, message: 'weg' } });

    await syncChannel(channel, { settings: managed });

    expect(push.next).toHaveBeenCalledTimes(1);
  });
});

describe('Stoerungen', () => {
  it('behaelt bei einem Rate-Limit den alten Stand, statt das Overlay zu leeren', async () => {
    db.snapshot = { ...staleSnapshot('T-alt'), track_name: 'Alt' };
    spotify.player.mockResolvedValue({ ok: false, error: { status: 429, message: 'langsam' } });

    const outcome = await syncChannel(channel, { settings: managed });

    expect(outcome.fromCache).toBe(true);
    expect(outcome.snapshot?.track_name).toBe('Alt');
    expect(db.written).toEqual([]);
  });

  it('haelt einen Spotify-Fehler im Stand fest', async () => {
    spotify.player.mockResolvedValue({ ok: false, error: { status: 502, message: 'Bad Gateway' } });

    const outcome = await syncChannel(channel, { settings: managed });

    expect(db.written[0]).toMatchObject({ error_code: 'http_502', is_playing: false });
    expect(outcome.snapshot?.error_code).toBe('http_502');
  });

  it('laeuft weiter, wenn der Abgleich des Live-Status scheitert', async () => {
    live.refresh.mockRejectedValue(new Error('Twitch weg'));

    const outcome = await syncChannel(channel, { settings: managed });

    expect(outcome.fromCache).toBe(false);
    expect(db.written).toHaveLength(1);
  });

  it('fragt Twitch und Spotify gleichzeitig', async () => {
    const order: string[] = [];
    let releaseLive!: () => void;

    live.refresh.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          order.push('live-start');
          releaseLive = () => resolve(true);
        }),
    );
    spotify.player.mockImplementation(async () => {
      order.push('spotify-start');
      return playing('T-laeuft');
    });

    const pending = syncChannel(channel, { settings: managed });
    await new Promise((resolve) => setTimeout(resolve, 5));

    // Spotify ist gefragt, obwohl Twitch noch nicht geantwortet hat.
    expect(order).toEqual(['live-start', 'spotify-start']);

    releaseLive();
    await pending;
  });

  it('meldet einen nicht verbundenen Kanal, ohne Spotify zu fragen', async () => {
    const unconnected = { ...channel, spotify_refresh_token_enc: null } as ChannelRow;

    const outcome = await syncChannel(unconnected, { settings: managed });

    expect(spotify.player).not.toHaveBeenCalled();
    expect(outcome.snapshot?.error_code).toBe('not_connected');
  });
});
