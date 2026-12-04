import { beforeEach, describe, expect, it, vi } from 'vitest';

import { songKey } from '@/lib/bot/block-rules';
import type { SettingsRow } from '@/lib/db/types';
import type { TrackSummary } from '@/lib/spotify/api';

/**
 * Inhaltliche Pruefung eines Titels: Laenge, Explicit, Sperrliste.
 *
 * Wird beim eigenen Wunsch und beim Spiegeln in eine Koop-Queue gebraucht.
 * Beim Spiegeln ist die Sperrliste des Partners noch nicht geladen - dann holt
 * die Pruefung sie selbst, aber nur, wenn es darauf ueberhaupt noch ankommt.
 */

type Entry = { id: string; kind: string; value: string; label: string | null };

const blocks = { load: vi.fn(async (): Promise<Entry[]> => []) };

vi.mock('@/lib/db/misc', () => ({
  loadBlockEntries: (...args: unknown[]) => blocks.load(...(args as [])),
}));

const { findFilterReason, findBlocklistReason, findSettingsReason } = await import(
  '@/lib/bot/filters'
);

const settings = {
  max_song_seconds: 420,
  min_song_seconds: 30,
  allow_explicit: true,
} as unknown as SettingsRow;

function summary(overrides: Partial<TrackSummary> = {}): TrackSummary {
  return {
    id: 'T1',
    uri: 'spotify:track:T1',
    name: 'Deepthroat',
    artistNames: 'CupcakKe',
    albumName: 'Cum Cake',
    albumImageUrl: null,
    durationMs: 200_000,
    explicit: true,
    artistIds: ['A1'],
    artists: [{ id: 'A1', name: 'CupcakKe' }],
    ...overrides,
  };
}

beforeEach(() => {
  blocks.load.mockReset().mockResolvedValue([]);
});

describe('findSettingsReason', () => {
  it('laesst einen passenden Song durch', () => {
    expect(findSettingsReason(settings, summary())).toBeNull();
  });

  it('lehnt zu lange und zu kurze Songs ab', () => {
    expect(findSettingsReason(settings, summary({ durationMs: 421_000 }))).toEqual({
      kind: 'too_long',
      max: 420,
    });
    expect(findSettingsReason(settings, summary({ durationMs: 20_000 }))).toEqual({
      kind: 'too_short',
      min: 30,
    });
  });

  it('lehnt Explicit ab, wenn es nicht erlaubt ist', () => {
    const strict = { ...settings, allow_explicit: false } as SettingsRow;

    expect(findSettingsReason(strict, summary())).toEqual({ kind: 'explicit' });
    expect(findSettingsReason(strict, summary({ explicit: false }))).toBeNull();
  });

  it('behandelt 0 als "keine Grenze"', () => {
    const open = { ...settings, max_song_seconds: 0, min_song_seconds: 0 } as SettingsRow;

    expect(findSettingsReason(open, summary({ durationMs: 3_600_000 }))).toBeNull();
    expect(findSettingsReason(open, summary({ durationMs: 1_000 }))).toBeNull();
  });
});

describe('findBlocklistReason', () => {
  it('nennt bei einem gesperrten Interpreten dessen Namen', () => {
    const reason = findBlocklistReason(summary(), [{ kind: 'artist', value: 'A1', label: 'CupcakKe' }]);

    expect(reason).toEqual({ kind: 'blocked_artist', label: 'CupcakKe' });
  });

  it('nennt die Interpreten des Songs, wenn der Eintrag keinen Namen traegt', () => {
    // Alte Eintraege bestehen teils nur aus einer ID.
    const reason = findBlocklistReason(summary(), [{ kind: 'artist', value: 'A1', label: null }]);

    expect(reason).toEqual({ kind: 'blocked_artist', label: 'CupcakKe' });
  });

  it('unterscheidet Song, Interpret und Wortfilter', () => {
    expect(
      findBlocklistReason(summary(), [
        { kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: null },
      ]),
    ).toEqual({ kind: 'blocked_track' });

    expect(
      findBlocklistReason(summary(), [{ kind: 'word', value: 'deepthroat', label: null }]),
    ).toEqual({ kind: 'blocked_word' });

    expect(findBlocklistReason(summary(), [])).toBeNull();
  });
});

describe('findFilterReason', () => {
  it('holt die Sperrliste selbst, wenn sie nicht mitgegeben wurde', async () => {
    blocks.load.mockResolvedValue([{ id: '1', kind: 'word', value: 'deepthroat', label: null }]);

    const reason = await findFilterReason('kanal-1', settings, summary());

    expect(blocks.load).toHaveBeenCalledWith('kanal-1');
    expect(reason).toEqual({ kind: 'blocked_word' });
  });

  it('benutzt eine mitgegebene Sperrliste, ohne die Datenbank zu fragen', async () => {
    const reason = await findFilterReason('kanal-1', settings, summary(), [
      { kind: 'artist', value: 'A1', label: 'CupcakKe' },
    ]);

    expect(blocks.load).not.toHaveBeenCalled();
    expect(reason).toEqual({ kind: 'blocked_artist', label: 'CupcakKe' });
  });

  it('spart sich die Sperrliste, wenn der Song schon an der Laenge scheitert', async () => {
    const reason = await findFilterReason('kanal-1', settings, summary({ durationMs: 900_000 }));

    expect(reason).toEqual({ kind: 'too_long', max: 420 });
    expect(blocks.load).not.toHaveBeenCalled();
  });
});
