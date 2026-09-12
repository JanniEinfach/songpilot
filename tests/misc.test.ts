import { describe, expect, it } from 'vitest';

import {
  ageInSeconds,
  clampInt,
  formatDuration,
  formatWait,
  normalizeForCompare,
  sanitizeChatInput,
  truncate,
  withTimeout,
} from '@/lib/util/misc';

describe('formatDuration', () => {
  it('formatiert Millisekunden als m:ss', () => {
    expect(formatDuration(187_000)).toBe('3:07');
    expect(formatDuration(60_000)).toBe('1:00');
    expect(formatDuration(5_000)).toBe('0:05');
  });

  it('behandelt fehlende Werte als 0:00', () => {
    expect(formatDuration(null)).toBe('0:00');
    expect(formatDuration(undefined)).toBe('0:00');
    expect(formatDuration(-5)).toBe('0:00');
  });
});

describe('formatWait', () => {
  it('nutzt Sekunden unter einer Minute', () => {
    expect(formatWait(20_000)).toBe('20 s');
  });

  it('nutzt Minuten', () => {
    expect(formatWait(5 * 60_000)).toBe('5 min');
  });

  it('nutzt Stunden mit Rest', () => {
    expect(formatWait(90 * 60_000)).toBe('1 h 30 min');
    expect(formatWait(120 * 60_000)).toBe('2 h');
  });

  it('sagt "sofort" bei 0', () => {
    expect(formatWait(0)).toBe('sofort');
  });
});

describe('truncate', () => {
  it('laesst kurze Texte unberuehrt', () => {
    expect(truncate('kurz', 10)).toBe('kurz');
  });

  it('kuerzt mit Auslassungszeichen', () => {
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
  });
});

describe('sanitizeChatInput', () => {
  it('entfernt Steuerzeichen', () => {
    expect(sanitizeChatInput('ab')).toBe('a b');
  });

  it('entfernt Zero-Width-Zeichen', () => {
    expect(sanitizeChatInput('a​b')).toBe('ab');
  });

  it('normalisiert Leerzeichen', () => {
    expect(sanitizeChatInput('  viel    luft  ')).toBe('viel luft');
  });
});

describe('normalizeForCompare', () => {
  it('ignoriert Groß-/Kleinschreibung und Satzzeichen', () => {
    expect(normalizeForCompare('Höllen-Song!!! (Remix)')).toBe(
      normalizeForCompare('höllen song remix'),
    );
  });
});

describe('clampInt', () => {
  it('begrenzt auf den Bereich', () => {
    expect(clampInt('50', 0, 10, 5)).toBe(10);
    expect(clampInt('-3', 0, 10, 5)).toBe(0);
    expect(clampInt('7', 0, 10, 5)).toBe(7);
  });

  it('nutzt den Fallback bei Muell', () => {
    expect(clampInt('abc', 0, 10, 4)).toBe(4);
    expect(clampInt(undefined, 0, 10, 4)).toBe(4);
  });
});

describe('ageInSeconds', () => {
  it('rechnet das Alter aus', () => {
    const now = Date.now();
    const tenSecondsAgo = new Date(now - 10_000).toISOString();

    expect(ageInSeconds(tenSecondsAgo, now)).toBeCloseTo(10, 1);
  });

  it('behandelt null als unendlich alt', () => {
    expect(ageInSeconds(null)).toBe(Number.POSITIVE_INFINITY);
    expect(ageInSeconds('kein datum')).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('withTimeout', () => {
  it('liefert das Ergebnis, wenn es rechtzeitig kommt', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 100, 'fallback')).resolves.toBe('ok');
  });

  it('liefert den Fallback bei Zeitueberschreitung', async () => {
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve('spaet'), 200));
    await expect(withTimeout(slow, 20, 'fallback')).resolves.toBe('fallback');
  });
});
