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
