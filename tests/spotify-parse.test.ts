/**
 * Nur noch die Spotify-spezifische Suchsyntax. Das Erkennen von Links ist
 * dienstneutral geworden und liegt in tests/music-links.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { buildSearchQuery } from '@/lib/spotify/parse';

describe('buildSearchQuery', () => {
  it('uebersetzt "Artist - Titel" in Feldsuche', () => {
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

  it('kommt mit leerer Eingabe klar', () => {
    expect(buildSearchQuery('')).toBe('');
    expect(buildSearchQuery('   ')).toBe('');
  });
});
