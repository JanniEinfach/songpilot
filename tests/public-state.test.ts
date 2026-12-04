import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChannelRow, SettingsRow } from '@/lib/db/types';

/**
 * Der Zustand, den Overlay und eigene Widgets abrufen.
 *
 * Dieser Aufruf kommt bei offenem Overlay alle zwei Sekunden - jede
 * Netzwerkrunde, die hier wegfaellt, faellt dreissigmal pro Minute weg.
 */

const order: string[] = [];

const player = { sync: vi.fn() };
vi.mock('@/lib/player/sync', () => ({
  syncChannel: (...args: unknown[]) => {
    order.push('sync');
    return player.sync(...args);
  },
}));

vi.mock('@/lib/db/queue', () => ({
  listPending: vi.fn(async () => [
    {
      id: 'q1',
      track_name: 'Naechster',
      artist_names: 'Interpret',
      album_name: null,
      album_image_url: null,
      duration_ms: 180_000,
      explicit: false,
      requested_by_name: 'chatterin',
      source: 'chat',
    },
  ]),
  findPlaying: vi.fn(async () => null),
}));

const { buildPublicState } = await import('@/lib/player/public-state');

const channel = {
  id: 'kanal-1',
  twitch_display_name: 'TestStreamer',
  twitch_login: 'teststreamer',
} as unknown as ChannelRow;

const settings = { enabled: true } as unknown as SettingsRow;

function snapshot(ageMs: number, overrides: Record<string, unknown> = {}) {
  return {
    channel_id: 'kanal-1',
    is_playing: true,
    track_id: 'T1',
    track_name: 'Song',
    artist_names: 'Interpret',
    album_name: 'Album',
    album_image_url: null,
    duration_ms: 200_000,
    progress_ms: 60_000,
    device_name: 'PC',
    volume_percent: 50,
    requested_by_name: null,
    error_code: null,
    fetched_at: new Date(Date.now() - ageMs).toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  order.length = 0;
  player.sync.mockReset().mockResolvedValue({ snapshot: snapshot(0), playingItem: null, fromCache: false });
});

describe('buildPublicState', () => {
  it('liefert laufenden Song, Warteschlange und Kanal', async () => {
    const state = await buildPublicState(channel, settings);

    expect(state.channel).toEqual({ name: 'TestStreamer', login: 'teststreamer' });
    expect(state.enabled).toBe(true);
    expect(state.isPlaying).toBe(true);
    expect(state.current).toMatchObject({ title: 'Song', artist: 'Interpret', durationMs: 200_000 });
    expect(state.queue).toHaveLength(1);
    expect(state.queue[0]).toMatchObject({ title: 'Naechster', requestedBy: 'chatterin' });
    expect(state.queueLength).toBe(1);
  });

  it('nennt das Alter eines Stands aus dem Zwischenspeicher', async () => {
    // Der Fortschritt gilt fuer den Moment der Spotify-Abfrage. Ohne das Alter
    // laeuft der Balken im Overlay um genau diese Zeit hinterher.
    player.sync.mockResolvedValue({ snapshot: snapshot(3000), playingItem: null, fromCache: true });

    const state = await buildPublicState(channel, settings);

    expect(state.ageMs).toBeGreaterThanOrEqual(3000);
    expect(state.ageMs).toBeLessThan(4000);
    expect(state.progressMs).toBe(60_000);
  });

  it('meldet bei einem frischen Stand praktisch kein Alter', async () => {
    const state = await buildPublicState(channel, settings);

    expect(state.ageMs).toBeGreaterThanOrEqual(0);
    expect(state.ageMs).toBeLessThan(500);
  });

  it('laesst sich von einer kaputten Zeitangabe nicht aus dem Tritt bringen', async () => {
    player.sync.mockResolvedValue({
      snapshot: snapshot(0, { fetched_at: 'kein datum' }),
      playingItem: null,
      fromCache: true,
    });

    const state = await buildPublicState(channel, settings);

    expect(Number.isFinite(state.fetchedAt)).toBe(true);
    expect(state.ageMs).toBe(0);
  });

  it('kommt ohne jeden Stand aus', async () => {
    player.sync.mockResolvedValue({ snapshot: null, playingItem: null, fromCache: false });

    const state = await buildPublicState(channel, settings);

    expect(state.current).toBeNull();
    expect(state.isPlaying).toBe(false);
    expect(state.ageMs).toBe(0);
  });

  it('uebersetzt bekannte Fehlercodes in einen lesbaren Hinweis', async () => {
    player.sync.mockResolvedValue({
      snapshot: snapshot(0, { error_code: 'no_active_device', track_name: null }),
      playingItem: null,
      fromCache: false,
    });

    const state = await buildPublicState(channel, settings);

    expect(state.error).toBe('Kein aktives Spotify-Gerät.');
  });

  it('wartet nicht erst auf die Einstellungen, bevor es den Player fragt', async () => {
    let release!: (value: SettingsRow) => void;
    const slowSettings = new Promise<SettingsRow>((resolve) => {
      release = resolve;
    });

    const pending = buildPublicState(channel, slowSettings);
    await new Promise((resolve) => setTimeout(resolve, 5));

    // Der Player ist gefragt, obwohl die Einstellungen noch unterwegs sind.
    expect(order).toEqual(['sync']);

    release({ enabled: false } as unknown as SettingsRow);
    const state = await pending;

    expect(state.enabled).toBe(false);
  });

  it('reicht die laufende Abfrage der Einstellungen an den Abgleich weiter', async () => {
    const pendingSettings = Promise.resolve(settings);

    await buildPublicState(channel, pendingSettings);

    expect(player.sync).toHaveBeenCalledWith(channel, { settings: pendingSettings });
  });
});
