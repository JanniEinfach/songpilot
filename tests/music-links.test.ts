import { describe, expect, it } from 'vitest';

import {
  describeEntity,
  describeService,
  isAllowedMusicHost,
  parseMusicLink,
} from '@/lib/music/links';

const SPOTIFY_ID = '4cOdK2wGLETKBW3PvgPWqT';

describe('Spotify', () => {
  it('erkennt die URI-Form', () => {
    expect(parseMusicLink(`spotify:track:${SPOTIFY_ID}`)).toEqual({
      kind: 'spotify-track',
      id: SPOTIFY_ID,
    });
  });

  it('erkennt den Web-Link', () => {
    expect(parseMusicLink(`https://open.spotify.com/track/${SPOTIFY_ID}`)).toEqual({
      kind: 'spotify-track',
      id: SPOTIFY_ID,
    });
  });

  it('ignoriert si-Parameter und Sprachprefix', () => {
    expect(
      parseMusicLink(`https://open.spotify.com/intl-de/track/${SPOTIFY_ID}?si=abc&utm_source=copy`),
    ).toEqual({ kind: 'spotify-track', id: SPOTIFY_ID });
  });

  it('erkennt eine nackte Track-ID', () => {
    expect(parseMusicLink(SPOTIFY_ID)).toEqual({ kind: 'spotify-track', id: SPOTIFY_ID });
  });

  it('lehnt Album, Playlist und Interpret ab', () => {
    expect(parseMusicLink(`https://open.spotify.com/album/${SPOTIFY_ID}`)).toMatchObject({
      kind: 'unsupported',
      service: 'spotify',
      entity: 'album',
    });
    expect(parseMusicLink(`spotify:playlist:${SPOTIFY_ID}`)).toMatchObject({
      kind: 'unsupported',
      entity: 'playlist',
    });
  });
});

describe('Apple Music', () => {
  it('liest die Song-ID aus dem i-Parameter eines Album-Links', () => {
    expect(
      parseMusicLink('https://music.apple.com/de/album/kitchen/1443108897?i=1443109064'),
    ).toEqual({ kind: 'apple-song', songId: '1443109064', storefront: 'de' });
  });

  it('erkennt einen direkten Song-Link', () => {
    expect(parseMusicLink('https://music.apple.com/us/song/kitchen/1443109064')).toEqual({
      kind: 'apple-song',
      songId: '1443109064',
      storefront: 'us',
    });
  });

  it('kommt ohne Storefront klar', () => {
    expect(parseMusicLink('https://music.apple.com/song/kitchen/1443109064')).toEqual({
      kind: 'apple-song',
      songId: '1443109064',
      storefront: null,
    });
  });

  it('erkennt geo- und embed-Varianten', () => {
    expect(
      parseMusicLink('https://geo.music.apple.com/de/album/x/123456?i=7891011'),
    ).toMatchObject({ kind: 'apple-song', songId: '7891011' });
    expect(
      parseMusicLink('https://embed.music.apple.com/de/album/x/123456?i=7891011'),
    ).toMatchObject({ kind: 'apple-song', songId: '7891011' });
  });

  it('lehnt Album-Links ohne Song ab', () => {
    expect(parseMusicLink('https://music.apple.com/de/album/discovery/697194953')).toMatchObject({
      kind: 'unsupported',
      service: 'apple',
      entity: 'album',
    });
  });

  it('lehnt Playlists ab', () => {
    expect(
      parseMusicLink('https://music.apple.com/de/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb'),
    ).toMatchObject({ kind: 'unsupported', service: 'apple', entity: 'playlist' });
  });
});

describe('YouTube', () => {
  it('erkennt watch-Links', () => {
    expect(parseMusicLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      kind: 'youtube-video',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('erkennt Kurzlinks', () => {
    expect(parseMusicLink('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({
      kind: 'youtube-video',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('erkennt YouTube Music', () => {
    expect(parseMusicLink('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM')).toEqual({
      kind: 'youtube-video',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('erkennt Shorts', () => {
    expect(parseMusicLink('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({
      kind: 'youtube-video',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('lehnt reine Playlist-Links ab', () => {
    expect(
      parseMusicLink('https://www.youtube.com/playlist?list=PLabc123'),
    ).toMatchObject({ kind: 'unsupported', service: 'youtube', entity: 'playlist' });
  });
});

describe('Deezer, SoundCloud, Tidal, Bandcamp, Amazon', () => {
  it('erkennt Deezer-Tracks mit und ohne Sprachprefix', () => {
    expect(parseMusicLink('https://www.deezer.com/de/track/3135556')).toEqual({
      kind: 'deezer-track',
      trackId: '3135556',
    });
    expect(parseMusicLink('https://deezer.com/track/3135556')).toEqual({
      kind: 'deezer-track',
      trackId: '3135556',
    });
  });

  it('erkennt Deezer-Kurzlinks', () => {
    expect(parseMusicLink('https://link.deezer.com/s/30abcDEF')).toMatchObject({
      kind: 'deezer-short',
    });
  });

  it('erkennt SoundCloud-Tracks, aber keine Sets oder Profile', () => {
    expect(parseMusicLink('https://soundcloud.com/forss/flickermood')).toMatchObject({
      kind: 'soundcloud',
    });
    expect(parseMusicLink('https://soundcloud.com/forss/sets/album')).toMatchObject({
      kind: 'unsupported',
      entity: 'playlist',
    });
    expect(parseMusicLink('https://soundcloud.com/forss')).toMatchObject({
      kind: 'unsupported',
      entity: 'profil',
    });
  });

  it('erkennt Tidal in beiden Pfadformen', () => {
    expect(parseMusicLink('https://tidal.com/browse/track/77822794')).toEqual({
      kind: 'tidal-track',
      trackId: '77822794',
    });
    expect(parseMusicLink('https://listen.tidal.com/track/77822794')).toEqual({
      kind: 'tidal-track',
      trackId: '77822794',
    });
  });

  it('erkennt Bandcamp-Tracks, aber keine Alben', () => {
    expect(parseMusicLink('https://artist.bandcamp.com/track/song-name')).toMatchObject({
      kind: 'page',
      service: 'bandcamp',
    });
    expect(parseMusicLink('https://artist.bandcamp.com/album/album-name')).toMatchObject({
      kind: 'unsupported',
      service: 'bandcamp',
      entity: 'album',
    });
  });

  it('behandelt Amazon Music als Seite', () => {
    expect(parseMusicLink('https://music.amazon.de/albums/B01234?trackAsin=B05678')).toMatchObject({
      kind: 'page',
      service: 'amazon',
    });
  });
});

describe('Freitext und Randfaelle', () => {
  it('behandelt normalen Text als Suchanfrage', () => {
    expect(parseMusicLink('daft punk one more time')).toEqual({
      kind: 'text',
      text: 'daft punk one more time',
    });
  });

  it('meldet leere Eingaben', () => {
    expect(parseMusicLink('   ').kind).toBe('empty');
    expect(parseMusicLink('').kind).toBe('empty');
  });

  it('entfernt Discord-Klammern und Zero-Width-Zeichen', () => {
    expect(parseMusicLink(`<https://open.spotify.com/track/${SPOTIFY_ID}>`)).toEqual({
      kind: 'spotify-track',
      id: SPOTIFY_ID,
    });
    expect(parseMusicLink(`spotify:track:${SPOTIFY_ID}​`)).toEqual({
      kind: 'spotify-track',
      id: SPOTIFY_ID,
    });
  });

  it('lehnt fremde Hosts ab, statt sie abzurufen', () => {
    const result = parseMusicLink('https://example.com/etwas');
    expect(result).toMatchObject({ kind: 'unsupported', service: 'unbekannt' });
  });
});

describe('isAllowedMusicHost (SSRF-Schutz)', () => {
  it('erlaubt die bekannten Musikdienste', () => {
    for (const host of [
      'music.apple.com',
      'open.spotify.com',
      'www.youtube.com',
      'youtu.be',
      'api.deezer.com'.replace('api.', 'www.'),
      'soundcloud.com',
      'tidal.com',
      'kuenstler.bandcamp.com',
      'bandcamp.com',
    ]) {
      expect(isAllowedMusicHost(host)).toBe(true);
    }
  });

  it('blockt alles andere - besonders interne Adressen', () => {
    for (const host of [
      'example.com',
      'localhost',
      '127.0.0.1',
      '169.254.169.254',
      'metadata.google.internal',
      'bandcamp.com.evil.example',
      'notspotify.com',
    ]) {
      expect(isAllowedMusicHost(host)).toBe(false);
    }
  });

  it('ist unabhaengig von Gross- und Kleinschreibung', () => {
    expect(isAllowedMusicHost('Music.Apple.COM')).toBe(true);
  });
});

describe('Beschriftungen', () => {
  it('nennt die Dienste beim Namen', () => {
    expect(describeService('apple')).toBe('Apple Music');
    expect(describeService('youtube')).toBe('YouTube');
    expect(describeService('unbekannt')).toBe('dieser Seite');
  });

  it('uebersetzt Link-Typen', () => {
    expect(describeEntity('album')).toBe('Album');
    expect(describeEntity('playlist')).toBe('Playlist');
    expect(describeEntity('episode')).toBe('Podcast');
    expect(describeEntity('etwas-anderes')).toBe('etwas-anderes');
  });
});
