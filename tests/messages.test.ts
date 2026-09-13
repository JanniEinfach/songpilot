import { describe, expect, it } from 'vitest';

import { normalizeLang, t, translator } from '@/lib/bot/messages';

describe('t (Uebersetzung)', () => {
  it('ersetzt Platzhalter', () => {
    const text = t('de', 'sr.added_next', {
      title: 'One More Time',
      artist: 'Daft Punk',
      user: 'chatterin',
    });

    expect(text).toContain('One More Time');
    expect(text).toContain('Daft Punk');
    expect(text).toContain('@chatterin');
  });

  it('liefert Englisch, wenn gewaehlt', () => {
    expect(t('en', 'np.nothing')).toBe('Nothing is playing right now. 🔇');
    expect(t('de', 'np.nothing')).toBe('Gerade läuft nichts. 🔇');
  });

  it('laesst fehlende Variablen leer statt "undefined" zu schreiben', () => {
    const text = t('de', 'sr.cooldown', { user: 'x' });

    expect(text).not.toContain('undefined');
    expect(text).not.toContain('{seconds}');
  });

  it('behandelt Zahlen wie Strings', () => {
    expect(t('de', 'clear.done', { count: 7 })).toContain('7');
  });

  it('hat fuer jeden deutschen Key auch einen englischen', () => {
    // Beide Woerterbuecher sind ueber den Typ gekoppelt; hier pruefen wir,
    // dass keine Uebersetzung versehentlich leer ist.
    const keys = [
      'sr.usage',
      'sr.added',
      'sr.duplicate',
      'queue.empty',
      'skip.done',
      'block.usage',
      'help.viewer',
    ] as const;

    for (const key of keys) {
      expect(t('de', key).length).toBeGreaterThan(3);
      expect(t('en', key).length).toBeGreaterThan(3);
      expect(t('de', key)).not.toBe(key);
      expect(t('en', key)).not.toBe(key);
    }
  });
});

describe('translator', () => {
  it('bindet die Sprache', () => {
    const tr = translator('en');
    expect(tr('pause.done')).toBe('⏸ Paused.');
  });
});

describe('normalizeLang', () => {
  it('erkennt Englisch', () => {
    expect(normalizeLang('en')).toBe('en');
  });

  it('nutzt Deutsch als Standard', () => {
    expect(normalizeLang('de')).toBe('de');
    expect(normalizeLang('fr')).toBe('de');
    expect(normalizeLang(null)).toBe('de');
    expect(normalizeLang(undefined)).toBe('de');
  });
});

describe('Meldungen zu Links fremder Dienste', () => {
  it('nennt bei unbekannten Hosts die unterstuetzten Dienste', () => {
    const text = t('de', 'sr.unknown_service', { host: 'example.com' });

    expect(text).toContain('example.com');
    expect(text).toContain('Apple Music');
    expect(text).toContain('YouTube');
    // Darf NICHT die kryptische Variante sein.
    expect(text).not.toContain('dieser Seite');
  });

  it('nennt bei Alben und Playlists Dienst und Typ', () => {
    const text = t('de', 'sr.unsupported_link', { entity: 'Album', service: 'Apple Music' });

    expect(text).toContain('Album');
    expect(text).toContain('Apple Music');
  });

  it('hat beide Meldungen auch auf Englisch', () => {
    expect(t('en', 'sr.unknown_service', { host: 'x.de' })).toContain('x.de');
    expect(t('en', 'sr.link_not_found', { title: 'A', service: 'Deezer' })).toContain('Deezer');
  });
});

describe('Stream-Playlist', () => {
  it('nennt Name, Anzahl und Link', () => {
    const text = t('de', 'playlist.show', {
      name: 'Stream vom 13.09.',
      count: 42,
      url: 'https://open.spotify.com/playlist/abc',
    });

    expect(text).toContain('Stream vom 13.09.');
    expect(text).toContain('42');
    expect(text).toContain('https://open.spotify.com/playlist/abc');
  });

  it('unterscheidet sammelnd und pausiert', () => {
    const aktiv = t('de', 'playlist.show', { name: 'X', count: 1, url: 'u' });
    const pausiert = t('de', 'playlist.paused', { name: 'X', url: 'u' });

    expect(aktiv).not.toBe(pausiert);
    expect(pausiert).toMatch(/sammelt gerade nicht/i);
  });

  it('hat alle Playlist-Meldungen auch auf Englisch', () => {
    for (const key of [
      'playlist.show',
      'playlist.paused',
      'playlist.none',
      'playlist.created',
      'playlist.create_failed',
      'playlist.on',
      'playlist.off',
    ] as const) {
      expect(t('en', key, { name: 'X', count: 1, url: 'u' }).length).toBeGreaterThan(5);
      expect(t('en', key)).not.toBe(key);
    }
  });

  it('erwaehnt die Playlist in der Hilfe', () => {
    expect(t('de', 'help.viewer', { prefix: '!', voteskip: '' })).toContain('!playlist');
    expect(t('de', 'help.mod', { prefix: '!' })).toContain('!playlistneu');
  });
});

describe('Vertraute', () => {
  it('bestaetigt Freischaltung und Entzug unterschiedlich', () => {
    const added = t('de', 'trust.added', { user: 'Helfer' });
    const removed = t('de', 'trust.removed', { user: 'Helfer' });

    expect(added).toContain('Helfer');
    expect(removed).toContain('Helfer');
    expect(added).not.toBe(removed);
  });

  it('erklaert die Verwendung mit dem richtigen Prefix', () => {
    expect(t('de', 'trust.usage', { prefix: '?' })).toContain('?srtrust');
  });

  it('hat alle Trust-Meldungen auch auf Englisch', () => {
    for (const key of [
      'trust.usage',
      'trust.added',
      'trust.already',
      'trust.removed',
      'trust.not_listed',
      'trust.not_found',
      'trust.is_mod',
      'trust.list',
      'trust.list_empty',
    ] as const) {
      expect(t('en', key, { user: 'X', prefix: '!', names: 'X' }).length).toBeGreaterThan(5);
      expect(t('en', key)).not.toBe(key);
    }
  });
});
