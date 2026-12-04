import { beforeEach, describe, expect, it, vi } from 'vitest';

import { artistKey, songKey } from '@/lib/bot/block-rules';
import type { ChannelRow } from '@/lib/db/types';
import type { SpotifyTrack } from '@/lib/spotify/api';

/**
 * Sperren und Entsperren - ohne Netzwerk und ohne Datenbank.
 *
 * Ersetzt werden genau die vier Raender: Sperrliste, Queue, Spotify und die
 * Songsuche. Die Regeln selbst (`block-rules`) laufen echt mit.
 */

// Die Sperren protokollieren sich selbst - im Testlauf waere das nur Rauschen.
vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

type Entry = { id: string; kind: string; value: string; label: string | null };

const db = {
  entries: [] as Entry[],
  added: [] as { kind: string; value: string; label: string | null }[],
  removedBlockIds: [] as string[][],
};

vi.mock('@/lib/db/misc', () => ({
  loadBlockEntries: vi.fn(async () => db.entries),
  addBlock: vi.fn(async (_channelId: string, kind: string, value: string, label: string | null) => {
    db.added.push({ kind, value, label });
  }),
  removeBlocksByIds: vi.fn(async (_channelId: string, ids: string[]) => {
    db.removedBlockIds.push([...ids]);
    return ids.length;
  }),
}));

const queue = {
  pending: [] as Record<string, unknown>[],
  /** Was der Player-Abgleich als laufenden Stand liefert. */
  nowPlaying: null as Record<string, unknown> | null,
  removedItemIds: [] as string[][],
  syncs: 0,
};

vi.mock('@/lib/db/queue', () => ({
  listPending: vi.fn(async () => queue.pending),
  removeQueuedItems: vi.fn(async (_channelId: string, ids: string[]) => {
    queue.removedItemIds.push([...ids]);
    return ids.length;
  }),
}));

vi.mock('@/lib/player/sync', () => ({
  syncChannel: vi.fn(async () => {
    queue.syncs += 1;
    return { snapshot: queue.nowPlaying, playingItem: null, fromCache: false };
  }),
}));

const spotify = {
  track: null as SpotifyTrack | null,
  artists: [] as { id: string; name: string }[],
  artistById: null as { id: string; name: string } | null,
  searchedArtists: [] as string[],
};

vi.mock('@/lib/spotify/api', () => ({
  getTrack: vi.fn(async () =>
    spotify.track
      ? { ok: true, value: spotify.track }
      : { ok: false, error: { status: 404, message: 'nicht gefunden' } },
  ),
  searchArtists: vi.fn(async (_channel: unknown, query: string) => {
    spotify.searchedArtists.push(query);
    return { ok: true, value: spotify.artists };
  }),
  getArtist: vi.fn(async () =>
    spotify.artistById
      ? { ok: true, value: spotify.artistById }
      : { ok: false, error: { status: 404, message: 'nicht gefunden' } },
  ),
}));

const search = {
  result: null as SpotifyTrack | null,
  queries: [] as string[],
};

vi.mock('@/lib/bot/resolve', () => ({
  resolveTrack: vi.fn(async (_channel: unknown, input: string) => {
    search.queries.push(input);
    return search.result
      ? { ok: true, value: search.result }
      : { ok: false, error: { reason: 'not_found', query: input } };
  }),
}));

const { blockByInput, parseSpotifyArtistId, unblockByInput } = await import('@/lib/bot/blocking');

const channel = {
  id: 'kanal-1',
  twitch_login: 'teststreamer',
  spotify_refresh_token_enc: 'v1.x.y.z',
} as unknown as ChannelRow;

const offline = { ...channel, spotify_refresh_token_enc: null } as unknown as ChannelRow;

function track(overrides: Partial<SpotifyTrack> = {}): SpotifyTrack {
  return {
    id: 'T1',
    uri: 'spotify:track:T1',
    type: 'track',
    name: 'Deepthroat',
    duration_ms: 200_000,
    explicit: true,
    artists: [{ id: 'A1', name: 'CupcakKe' }],
    album: { name: 'Cum Cake', images: [] },
    ...overrides,
  };
}

function queued(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    status: 'queued',
    track_id: 'T1',
    track_name: 'Deepthroat',
    artist_names: 'CupcakKe',
    ...overrides,
  };
}

beforeEach(() => {
  db.entries = [];
  db.added = [];
  db.removedBlockIds = [];
  queue.pending = [];
  queue.nowPlaying = null;
  queue.removedItemIds = [];
  queue.syncs = 0;
  spotify.track = null;
  spotify.artists = [];
  spotify.artistById = null;
  spotify.searchedArtists = [];
  search.result = null;
  search.queries = [];
});

describe('Song sperren', () => {
  it('sperrt den gesuchten Song - der gemeldete Fall "!srblock Deepthroat cupcakKe"', async () => {
    search.result = track();

    const result = await blockByInput(channel, { kind: null, value: 'Deepthroat cupcakKe' });

    expect(search.queries).toEqual(['Deepthroat cupcakKe']);
    expect(result).toEqual({ status: 'track', title: 'Deepthroat', artist: 'CupcakKe', removed: 0 });
    expect(db.added).toEqual([
      { kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
    ]);
  });

  it('merkt sich den Song ohne Versionszusatz, damit jede Ausgabe gesperrt ist', async () => {
    search.result = track({ name: 'Deepthroat - Remastered 2020' });

    await blockByInput(channel, { kind: 'track', value: 'deepthroat' });

    expect(db.added[0]).toEqual({
      kind: 'track',
      value: songKey('Deepthroat', 'CupcakKe'),
      label: 'Deepthroat – CupcakKe',
    });
  });

  it('nimmt wartende Wuensche dieses Songs aus der Queue', async () => {
    search.result = track();
    queue.pending = [
      queued('q1'),
      queued('q2', { track_id: 'T2', track_name: 'Hello', artist_names: 'Adele' }),
      // Andere Ausgabe desselben Songs.
      queued('q3', { track_id: 'T9', track_name: 'Deepthroat (Clean)' }),
      // Schon an Spotify uebergeben - laesst sich nicht mehr zurueckholen.
      queued('q4', { status: 'pushed' }),
    ];

    const result = await blockByInput(channel, { kind: null, value: 'Deepthroat cupcakKe' });

    expect(queue.removedItemIds).toEqual([['q1', 'q3']]);
    expect(result).toMatchObject({ status: 'track', removed: 2 });
  });

  it('meldet, wenn nichts gefunden wurde, und sperrt dann auch nichts', async () => {
    const result = await blockByInput(channel, { kind: null, value: 'gibtsnicht' });

    expect(result).toEqual({ status: 'not_found', query: 'gibtsnicht' });
    expect(db.added).toEqual([]);
  });

  it('sagt deutlich, wenn Spotify nicht verbunden ist', async () => {
    const result = await blockByInput(offline, { kind: null, value: 'Deepthroat' });

    expect(result).toEqual({ status: 'no_spotify' });
    expect(search.queries).toEqual([]);
  });

  it('sperrt mit "song" ohne Wert den laufenden Song', async () => {
    queue.nowPlaying = {
      item_type: 'track',
      track_id: 'T1',
      track_name: 'Deepthroat',
      artist_names: 'CupcakKe',
    };
    spotify.track = track();

    const result = await blockByInput(channel, { kind: 'track', value: '' });

    expect(result).toMatchObject({ status: 'track', title: 'Deepthroat' });
    expect(db.added[0]?.value).toBe(songKey('Deepthroat', 'CupcakKe'));
  });

  it('sperrt den laufenden Song notfalls ueber seine ID, wenn Spotify nicht antwortet', async () => {
    queue.nowPlaying = {
      item_type: 'track',
      track_id: 'T1',
      track_name: 'Deepthroat',
      artist_names: 'CupcakKe',
    };
    spotify.track = null;

    const result = await blockByInput(channel, { kind: 'track', value: '' });

    expect(result).toMatchObject({ status: 'track', title: 'Deepthroat', artist: 'CupcakKe' });
    expect(db.added).toEqual([{ kind: 'track', value: 'T1', label: 'Deepthroat – CupcakKe' }]);
  });

  it('sperrt nichts, wenn gerade nichts laeuft', async () => {
    const result = await blockByInput(channel, { kind: 'track', value: '' });

    expect(result).toEqual({ status: 'nothing_playing' });
    expect(db.added).toEqual([]);
  });

  it('fragt fuer "den laufenden Song" den Player, statt einem alten Stand zu trauen', async () => {
    // Ohne offenes Overlay kann der gespeicherte Stand beliebig alt sein -
    // gesperrt wuerde dann ein Song, der vor einer halben Stunde lief.
    queue.nowPlaying = {
      item_type: 'track',
      track_id: 'T1',
      track_name: 'Deepthroat',
      artist_names: 'CupcakKe',
      error_code: null,
    };
    spotify.track = track();

    await blockByInput(channel, { kind: 'track', value: '' });

    expect(queue.syncs).toBe(1);
  });

  it('sperrt nicht den zuletzt bekannten Song, wenn der Player-Stand unsicher ist', async () => {
    // Bei einer Stoerung haengt am Stand noch der alte Titel - mit Fehlercode.
    queue.nowPlaying = {
      item_type: 'track',
      track_id: 'T-alt',
      track_name: 'Alter Song',
      artist_names: 'Irgendwer',
      error_code: 'http_502',
    };

    const result = await blockByInput(channel, { kind: 'track', value: '' });

    expect(result).toEqual({ status: 'nothing_playing' });
    expect(db.added).toEqual([]);
  });

  it('haelt einen Podcast nicht fuer einen Song', async () => {
    queue.nowPlaying = { item_type: 'episode', track_id: null, track_name: 'Folge 12', artist_names: 'Podcast' };

    expect(await blockByInput(channel, { kind: 'track', value: '' })).toEqual({
      status: 'nothing_playing',
    });
  });

  it('zeigt ohne Art und ohne Wert die Hilfe', async () => {
    expect(await blockByInput(channel, { kind: null, value: '  ' })).toEqual({ status: 'usage' });
  });
});

describe('Interpret sperren', () => {
  it('loest den Namen bei Spotify auf und nimmt den exakten Treffer', async () => {
    spotify.artists = [
      { id: 'A9', name: 'Cupcake' },
      { id: 'A1', name: 'CupcakKe' },
    ];

    const result = await blockByInput(channel, { kind: 'artist', value: 'cupcakke' });

    expect(spotify.searchedArtists).toEqual(['cupcakke']);
    expect(result).toEqual({ status: 'artist', artist: 'CupcakKe', removed: 0 });
    expect(db.added).toEqual([{ kind: 'artist', value: 'A1', label: 'CupcakKe' }]);
  });

  it('nimmt ohne exakten Treffer den ersten Vorschlag von Spotify', async () => {
    spotify.artists = [{ id: 'A1', name: 'CupcakKe' }];

    const result = await blockByInput(channel, { kind: 'artist', value: 'cupcake' });

    expect(result).toMatchObject({ status: 'artist', artist: 'CupcakKe' });
  });

  it('sperrt ueber den Namen, wenn Spotify nichts liefert', async () => {
    const result = await blockByInput(channel, { kind: 'artist', value: 'Unbekannte Band' });

    expect(result).toEqual({ status: 'artist', artist: 'Unbekannte Band', removed: 0 });
    expect(db.added).toEqual([
      { kind: 'artist', value: artistKey('Unbekannte Band'), label: 'Unbekannte Band' },
    ]);
  });

  it('sperrt ueber den Namen, wenn Spotify gar nicht verbunden ist', async () => {
    const result = await blockByInput(offline, { kind: 'artist', value: 'CupcakKe' });

    expect(result).toMatchObject({ status: 'artist', artist: 'CupcakKe' });
    expect(spotify.searchedArtists).toEqual([]);
    expect(db.added[0]?.value).toBe(artistKey('CupcakKe'));
  });

  it('versteht einen Spotify-Link auf den Interpreten - auch ohne das Wort "artist"', async () => {
    spotify.artistById = { id: '3BmGtnKgCSGYIUhmivXKWX', name: 'CupcakKe' };

    const result = await blockByInput(channel, {
      kind: null,
      value: 'https://open.spotify.com/intl-de/artist/3BmGtnKgCSGYIUhmivXKWX?si=abc',
    });

    expect(result).toMatchObject({ status: 'artist', artist: 'CupcakKe' });
    expect(db.added).toEqual([
      { kind: 'artist', value: '3BmGtnKgCSGYIUhmivXKWX', label: 'CupcakKe' },
    ]);
    expect(search.queries).toEqual([]);
  });

  it('speichert ohne Spotify keinen Link als Interpretennamen', async () => {
    const result = await blockByInput(offline, {
      kind: 'artist',
      value: 'https://open.spotify.com/artist/3BmGtnKgCSGYIUhmivXKWX',
    });

    expect(result).toEqual({ status: 'no_spotify' });
    expect(db.added).toEqual([]);
  });

  it('sperrt mit "artist" ohne Wert den ersten Interpreten des laufenden Songs', async () => {
    queue.nowPlaying = {
      item_type: 'track',
      track_id: 'T1',
      track_name: 'Deepthroat',
      artist_names: 'CupcakKe, Gast',
    };
    spotify.track = track({
      artists: [
        { id: 'A1', name: 'CupcakKe' },
        { id: 'A2', name: 'Gast' },
      ],
    });

    const result = await blockByInput(channel, { kind: 'artist', value: '' });

    expect(result).toMatchObject({ status: 'artist', artist: 'CupcakKe' });
    expect(db.added).toEqual([{ kind: 'artist', value: 'A1', label: 'CupcakKe' }]);
  });

  it('nimmt wartende Wuensche des Interpreten aus der Queue', async () => {
    spotify.artists = [{ id: 'A1', name: 'CupcakKe' }];
    queue.pending = [
      queued('q1'),
      queued('q2', { track_id: 'T2', track_name: 'Hello', artist_names: 'Adele' }),
      queued('q3', { track_id: 'T3', track_name: 'Duck Duck Goose', artist_names: 'CupcakKe' }),
    ];

    const result = await blockByInput(channel, { kind: 'artist', value: 'cupcakke' });

    expect(queue.removedItemIds).toEqual([['q1', 'q3']]);
    expect(result).toMatchObject({ removed: 2 });
  });
});

describe('parseSpotifyArtistId', () => {
  const id = '3BmGtnKgCSGYIUhmivXKWX';

  it('liest die ID aus Link und URI', () => {
    expect(parseSpotifyArtistId(`https://open.spotify.com/artist/${id}`)).toBe(id);
    expect(parseSpotifyArtistId(`https://open.spotify.com/intl-de/artist/${id}?si=abc123`)).toBe(id);
    expect(parseSpotifyArtistId(`  spotify:artist:${id}  `)).toBe(id);
  });

  it('haelt Song-Links und Freitext nicht fuer Interpreten', () => {
    expect(parseSpotifyArtistId(`https://open.spotify.com/track/${id}`)).toBeNull();
    expect(parseSpotifyArtistId('artist cupcakke')).toBeNull();
    expect(parseSpotifyArtistId('')).toBeNull();
  });

  it('akzeptiert nur Spotify selbst als Host', () => {
    // Die ID landet in einem Aufruf an die Spotify-API - ein fremder Host darf
    // sich hier nicht als Spotify-Link ausgeben koennen.
    expect(parseSpotifyArtistId(`https://open.spotify.com.boese.example/artist/${id}`)).toBeNull();
    expect(parseSpotifyArtistId(`https://boese.example/open.spotify.com/artist/${id}`)).toBeNull();
  });

  it('lehnt IDs in falscher Laenge ab', () => {
    expect(parseSpotifyArtistId('https://open.spotify.com/artist/zukurz')).toBeNull();
    expect(parseSpotifyArtistId(`spotify:artist:${id}XYZ`)).toBeNull();
  });
});

describe('Zuschauer und Wortfilter', () => {
  it('sperrt einen Zuschauer ohne das @ und in Kleinschreibung', async () => {
    const result = await blockByInput(channel, { kind: 'user', value: '@Poebler_123' });

    expect(result).toEqual({ status: 'user', value: 'poebler_123' });
    expect(db.added).toEqual([{ kind: 'user', value: 'poebler_123', label: 'Poebler_123' }]);
  });

  it('legt einen Wortfilter an', async () => {
    const result = await blockByInput(channel, { kind: 'word', value: 'Nightcore' });

    expect(result).toEqual({ status: 'word', value: 'Nightcore' });
    expect(db.added).toEqual([{ kind: 'word', value: 'Nightcore', label: 'Nightcore' }]);
  });

  it('verlangt bei beiden einen Wert', async () => {
    expect(await blockByInput(channel, { kind: 'user', value: '' })).toEqual({ status: 'usage' });
    expect(await blockByInput(channel, { kind: 'word', value: ' ' })).toEqual({ status: 'usage' });
    expect(db.added).toEqual([]);
  });

  it('lehnt ueberlange Werte ab, statt sie in die Datenbank zu schreiben', async () => {
    expect(await blockByInput(channel, { kind: 'word', value: 'x'.repeat(201) })).toEqual({
      status: 'usage',
    });
  });
});

describe('Entsperren', () => {
  beforeEach(() => {
    db.entries = [
      { id: '1', kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
      { id: '2', kind: 'track', value: songKey('Stay', 'Rihanna'), label: 'Stay – Rihanna' },
      { id: '3', kind: 'track', value: songKey('Stay', 'Zedd'), label: 'Stay – Zedd' },
      { id: '4', kind: 'artist', value: 'A1', label: 'CupcakKe' },
      { id: '5', kind: 'user', value: 'poebler_123', label: 'Poebler_123' },
      { id: '6', kind: 'word', value: 'nightcore', label: 'Nightcore' },
    ];
  });

  it('entfernt den Song mit denselben Worten, mit denen er gesperrt wurde', async () => {
    const result = await unblockByInput(channel, { kind: null, value: 'Deepthroat cupcakKe' });

    expect(result).toEqual({ status: 'removed', labels: ['Deepthroat – CupcakKe'] });
    expect(db.removedBlockIds).toEqual([['1']]);
  });

  it('entfernt bei einem eindeutigen Teiltreffer genau diesen Eintrag', async () => {
    const result = await unblockByInput(channel, { kind: null, value: 'deepthroat' });

    expect(result).toEqual({ status: 'removed', labels: ['Deepthroat – CupcakKe'] });
  });

  it('fragt nach, statt zu raten, wenn mehrere Eintraege passen', async () => {
    const result = await unblockByInput(channel, { kind: null, value: 'stay' });

    expect(result).toEqual({ status: 'ambiguous', labels: ['Stay – Rihanna', 'Stay – Zedd'] });
    expect(db.removedBlockIds).toEqual([]);
  });

  it('entfernt Zuschauer und Wortfilter ueber die Art', async () => {
    expect(await unblockByInput(channel, { kind: 'user', value: '@poebler_123' })).toEqual({
      status: 'removed',
      labels: ['Poebler_123'],
    });
    expect(await unblockByInput(channel, { kind: 'word', value: 'nightcore' })).toEqual({
      status: 'removed',
      labels: ['Nightcore'],
    });
  });

  it('findet ueber einen Link den Eintrag, den niemand so getippt hat', async () => {
    search.result = track();

    const result = await unblockByInput(channel, {
      kind: null,
      value: 'https://open.spotify.com/track/5WTxbyWTpoqhdxEN2szOnl',
    });

    expect(result).toEqual({ status: 'removed', labels: ['Deepthroat – CupcakKe'] });
    expect(db.removedBlockIds).toEqual([['1']]);
  });

  it('meldet, wenn nichts auf der Sperrliste stand', async () => {
    const result = await unblockByInput(channel, { kind: null, value: 'niemals gesperrt' });

    expect(result).toEqual({ status: 'none', query: 'niemals gesperrt' });
    expect(db.removedBlockIds).toEqual([]);
  });

  it('fragt Spotify nicht, wenn nur ein Zuschauer oder Wort gemeint ist', async () => {
    search.result = track();

    await unblockByInput(channel, { kind: 'user', value: 'unbekannt' });
    await unblockByInput(channel, { kind: 'word', value: 'unbekannt' });

    expect(search.queries).toEqual([]);
  });

  it('zeigt ohne Wert die Hilfe', async () => {
    expect(await unblockByInput(channel, { kind: null, value: '' })).toEqual({ status: 'usage' });
  });
});
