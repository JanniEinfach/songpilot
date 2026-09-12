import { describe, expect, it } from 'vitest';

import {
  cleanChannelName,
  describeHint,
  hintFromPageTitle,
  hintFromSoundCloud,
  hintFromYouTube,
  hintToQuery,
  pickBestCandidate,
  scoreCandidate,
  splitArtistTitle,
  stripTitleNoise,
  type TrackHint,
} from '@/lib/music/hints';

describe('stripTitleNoise', () => {
  it('entfernt Video- und Audio-Hinweise', () => {
    expect(stripTitleNoise('Never Gonna Give You Up (Official Video)')).toBe(
      'Never Gonna Give You Up',
    );
    expect(stripTitleNoise('Song [Official Music Video]')).toBe('Song');
    expect(stripTitleNoise('Song (Lyrics)')).toBe('Song');
    expect(stripTitleNoise('Song (Official Audio)')).toBe('Song');
    expect(stripTitleNoise('Song (Visualizer)')).toBe('Song');
  });

  it('entfernt mehrere Klammern hintereinander', () => {
    expect(stripTitleNoise('Never Gonna Give You Up (Official Video) (4K Remaster)')).toBe(
      'Never Gonna Give You Up',
    );
  });

  it('entfernt Qualitaets- und Remaster-Angaben', () => {
    expect(stripTitleNoise('Song (HD)')).toBe('Song');
    expect(stripTitleNoise('Song (Remastered 2011)')).toBe('Song');
    expect(stripTitleNoise('Song (4K)')).toBe('Song');
  });

  it('BEHAELT alles, was den Song identifiziert', () => {
    // Genau hier wuerde eine zu gierige Regel die falsche Aufnahme finden.
    expect(stripTitleNoise('Song (Remix)')).toBe('Song (Remix)');
    expect(stripTitleNoise('Song (feat. Jemand)')).toBe('Song (feat. Jemand)');
    expect(stripTitleNoise('Song (Live)')).toBe('Song (Live)');
    expect(stripTitleNoise('Song (Extended Mix)')).toBe('Song (Extended Mix)');
    expect(stripTitleNoise('Song (Acoustic Version)')).toBe('Song (Acoustic Version)');
    expect(stripTitleNoise('Song (Radio Edit)')).toBe('Song (Radio Edit)');
  });

  it('raeumt uebrig gebliebene Trennzeichen auf', () => {
    expect(stripTitleNoise('Song - (Official Video)')).toBe('Song');
  });
});

describe('cleanChannelName', () => {
  it('entfernt den Topic-Zusatz von YouTube', () => {
    expect(cleanChannelName('Daft Punk - Topic')).toBe('Daft Punk');
  });

  it('entfernt VEVO', () => {
    expect(cleanChannelName('RickAstleyVEVO')).toBe('RickAstley');
  });

  it('laesst normale Namen in Ruhe', () => {
    expect(cleanChannelName('Rick Astley')).toBe('Rick Astley');
  });
});

describe('splitArtistTitle', () => {
  it('trennt an Bindestrich und Gedankenstrich', () => {
    expect(splitArtistTitle('Daft Punk - One More Time')).toEqual({
      artist: 'Daft Punk',
      title: 'One More Time',
    });
    expect(splitArtistTitle('Daft Punk – One More Time')).toEqual({
      artist: 'Daft Punk',
      title: 'One More Time',
    });
  });

  it('versteht "Titel by Interpret"', () => {
    expect(splitArtistTitle('Flickermood by Forss')).toEqual({
      artist: 'Forss',
      title: 'Flickermood',
    });
  });

  it('liefert null, wenn nichts zu trennen ist', () => {
    expect(splitArtistTitle('One More Time')).toEqual({ artist: null, title: 'One More Time' });
  });

  it('zerreisst keine Titel mit Bindestrich ohne Leerzeichen', () => {
    expect(splitArtistTitle('Jay-Z')).toEqual({ artist: null, title: 'Jay-Z' });
  });
});

describe('hintFromYouTube', () => {
  it('liest Interpret und Titel aus dem Videotitel', () => {
    const hint = hintFromYouTube(
      'Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)',
      'Rick Astley',
    );
    expect(hint).toMatchObject({
      artist: 'Rick Astley',
      title: 'Never Gonna Give You Up',
      service: 'youtube',
    });
  });

  it('nimmt den Kanalnamen, wenn der Titel nur den Song enthaelt', () => {
    const hint = hintFromYouTube('One More Time', 'Daft Punk - Topic');
    expect(hint).toMatchObject({ artist: 'Daft Punk', title: 'One More Time' });
  });

  it('kommt ohne Kanalnamen klar', () => {
    const hint = hintFromYouTube('Irgendein Song', null);
    expect(hint).toMatchObject({ artist: null, title: 'Irgendein Song' });
  });

  it('bevorzugt die Angabe im Titel gegenueber dem Kanal', () => {
    const hint = hintFromYouTube('Daft Punk - Da Funk', 'Irgendein Upload-Kanal');
    expect(hint.artist).toBe('Daft Punk');
  });
});

describe('hintFromSoundCloud und hintFromPageTitle', () => {
  it('zerlegt das SoundCloud-Format', () => {
    expect(hintFromSoundCloud('Flickermood by Forss')).toMatchObject({
      artist: 'Forss',
      title: 'Flickermood',
      service: 'soundcloud',
    });
  });

  it('entfernt den angehaengten Dienstnamen aus OpenGraph-Titeln', () => {
    const hint = hintFromPageTitle('Harder Better Faster Stronger | TIDAL', 'tidal', 'TIDAL');
    expect(hint.title).toBe('Harder Better Faster Stronger');
    expect(hint.service).toBe('tidal');
  });

  it('kommt ohne siteName klar', () => {
    const hint = hintFromPageTitle('Daft Punk - Da Funk', 'bandcamp', null);
    expect(hint).toMatchObject({ artist: 'Daft Punk', title: 'Da Funk' });
  });
});

describe('hintToQuery und describeHint', () => {
  const hint: TrackHint = {
    title: 'One More Time',
    artist: 'Daft Punk',
    durationMs: null,
    service: 'apple',
  };

  it('baut eine Suchanfrage', () => {
    expect(hintToQuery(hint)).toBe('Daft Punk - One More Time');
    expect(hintToQuery({ ...hint, artist: null })).toBe('One More Time');
  });

  it('beschreibt den Treffer fuer den Chat', () => {
    expect(describeHint(hint)).toBe('One More Time – Daft Punk');
    expect(describeHint({ ...hint, artist: null })).toBe('One More Time');
  });
});

describe('scoreCandidate', () => {
  const hint: TrackHint = {
    title: 'One More Time',
    artist: 'Daft Punk',
    durationMs: 320_000,
    service: 'apple',
  };

  it('bewertet den exakten Treffer am hoechsten', () => {
    const exact = scoreCandidate(
      { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000 },
      hint,
    );
    const remix = scoreCandidate(
      { title: 'One More Time (Remix)', artist: 'Daft Punk', durationMs: 420_000 },
      hint,
    );
    expect(exact).toBeGreaterThan(remix);
  });

  it('nutzt die Spieldauer, um Fassungen zu unterscheiden', () => {
    const original = scoreCandidate(
      { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_500 },
      hint,
    );
    const live = scoreCandidate(
      { title: 'One More Time', artist: 'Daft Punk', durationMs: 600_000 },
      hint,
    );
    expect(original).toBeGreaterThan(live);
  });

  it('bestraft nicht abspielbare Treffer hart', () => {
    const blocked = scoreCandidate(
      { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000, playable: false },
      hint,
    );
    expect(blocked).toBeLessThan(0);
  });

  it('kommt ohne Interpret im Hinweis klar', () => {
    const score = scoreCandidate(
      { title: 'One More Time', artist: 'Irgendwer', durationMs: 320_000 },
      { ...hint, artist: null },
    );
    expect(score).toBeGreaterThan(0);
  });
});

describe('pickBestCandidate', () => {
  const hint: TrackHint = {
    title: 'One More Time',
    artist: 'Daft Punk',
    durationMs: 320_000,
    service: 'apple',
  };

  it('waehlt das Original statt des zuerst gelisteten Remix', () => {
    const best = pickBestCandidate(
      [
        { title: 'One More Time (Club Mix)', artist: 'Daft Punk', durationMs: 480_000, id: 'remix' },
        { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000, id: 'original' },
      ],
      hint,
    );
    expect(best?.id).toBe('original');
  });

  it('ueberspringt nicht abspielbare Treffer', () => {
    const best = pickBestCandidate(
      [
        { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000, playable: false, id: 'gesperrt' },
        { title: 'One More Time', artist: 'Daft Punk', durationMs: 321_000, id: 'ok' },
      ],
      hint,
    );
    expect(best?.id).toBe('ok');
  });

  it('gibt null bei leerer Liste', () => {
    expect(pickBestCandidate([], hint)).toBeNull();
  });

  it('behaelt bei Gleichstand die Reihenfolge des Anbieters', () => {
    const best = pickBestCandidate(
      [
        { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000, id: 'erster' },
        { title: 'One More Time', artist: 'Daft Punk', durationMs: 320_000, id: 'zweiter' },
      ],
      hint,
    );
    expect(best?.id).toBe('erster');
  });
});
