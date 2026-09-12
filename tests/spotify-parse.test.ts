import { describe, expect, it } from 'vitest';

import { buildSearchQuery, describeEntity, parseTrackRef } from '@/lib/spotify/parse';

const TRACK_ID = '4cOdK2wGLETKBW3PvgPWqT';

describe('parseTrackRef', () => {
  it('erkennt eine spotify:track-URI', () => {
    expect(parseTrackRef(`spotify:track:${TRACK_ID}`)).toEqual({ kind: 'track', id: TRACK_ID });
  });

  it('erkennt einen open.spotify.com-Link', () => {
    expect(parseTrackRef(`https://open.spotify.com/track/${TRACK_ID}`)).toEqual({
      kind: 'track',
      id: TRACK_ID,
    });
  });

  it('ignoriert den si-Parameter', () => {
    expect(parseTrackRef(`https://open.spotify.com/track/${TRACK_ID}?si=abc123&utm_source=copy`)).toEqual(
      { kind: 'track', id: TRACK_ID },
    );
  });

  it('versteht Sprachprefixe wie /intl-de/', () => {
    expect(parseTrackRef(`https://open.spotify.com/intl-de/track/${TRACK_ID}`)).toEqual({
      kind: 'track',
      id: TRACK_ID,
    });
  });

  it('entfernt Discord-Klammern um den Link', () => {
    expect(parseTrackRef(`<https://open.spotify.com/track/${TRACK_ID}>`)).toEqual({
      kind: 'track',
      id: TRACK_ID,
    });
  });

  it('akzeptiert eine nackte Track-ID', () => {
    expect(parseTrackRef(TRACK_ID)).toEqual({ kind: 'track', id: TRACK_ID });
  });

  it('lehnt Alben, Playlists und Artists ab', () => {
    expect(parseTrackRef(`https://open.spotify.com/album/${TRACK_ID}`)).toEqual({
      kind: 'unsupported',
      entity: 'album',
    });
    expect(parseTrackRef(`spotify:playlist:${TRACK_ID}`)).toEqual({
      kind: 'unsupported',
      entity: 'playlist',
    });
    expect(parseTrackRef(`https://open.spotify.com/artist/${TRACK_ID}`)).toEqual({
      kind: 'unsupported',
      entity: 'artist',
    });
  });

  it('lehnt fremde Hosts ab', () => {
    const result = parseTrackRef('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(result.kind).toBe('unsupported');
  });

  it('behandelt Freitext als Suchanfrage', () => {
    expect(parseTrackRef('daft punk one more time')).toEqual({
      kind: 'query',
      text: 'daft punk one more time',
    });
  });

  it('meldet leere Eingaben', () => {
    expect(parseTrackRef('   ').kind).toBe('empty');
    expect(parseTrackRef('').kind).toBe('empty');
  });

  it('filtert Zero-Width-Zeichen heraus', () => {
    expect(parseTrackRef(`spotify:track:${TRACK_ID}​`)).toEqual({
      kind: 'track',
      id: TRACK_ID,
    });
  });

  it('lehnt zu kurze IDs ab', () => {
    const result = parseTrackRef('https://open.spotify.com/track/abc');
    expect(result.kind).toBe('unsupported');
  });
});

describe('buildSearchQuery', () => {
  it('uebersetzt "Artist - Titel" in Felder', () => {
    expect(buildSearchQuery('Daft Punk - One More Time')).toBe(
      'track:"One More Time" artist:"Daft Punk"',
    );
  });

  it('versteht Gedankenstriche', () => {
    expect(buildSearchQuery('Daft Punk – One More Time')).toBe(
      'track:"One More Time" artist:"Daft Punk"',
    );
  });

  it('uebersetzt "Titel by Artist"', () => {
    expect(buildSearchQuery('One More Time by Daft Punk')).toBe(
      'track:"One More Time" artist:"Daft Punk"',
    );
  });

  it('laesst einfache Suchen unberuehrt', () => {
    expect(buildSearchQuery('one more time')).toBe('one more time');
  });

  it('entfernt Anfuehrungszeichen, damit die Query nicht bricht', () => {
    expect(buildSearchQuery('Some"thing - Else')).toBe('track:"Else" artist:"Something"');
  });

  it('normalisiert mehrfache Leerzeichen', () => {
    expect(buildSearchQuery('  hallo    welt  ')).toBe('hallo welt');
  });
});

describe('describeEntity', () => {
  it('uebersetzt bekannte Typen', () => {
    expect(describeEntity('album')).toBe('Album');
    expect(describeEntity('episode')).toBe('Podcast');
  });

  it('gibt Unbekanntes unveraendert zurueck', () => {
    expect(describeEntity('foo')).toBe('foo');
  });
});
