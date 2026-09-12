import { describe, expect, it } from 'vitest';

import {
  buildOverlayUrl,
  OVERLAY_DEFAULTS,
  parseOverlayOptions,
  sanitizeHexColor,
} from '@/lib/overlay/options';

describe('sanitizeHexColor', () => {
  it('akzeptiert gueltige Hex-Farben', () => {
    expect(sanitizeHexColor('#ff00aa', '#000')).toBe('#ff00aa');
    expect(sanitizeHexColor('FF00AA', '#000')).toBe('#ff00aa');
    expect(sanitizeHexColor('#abc', '#000')).toBe('#abc');
  });

  it('blockt CSS-Injection-Versuche', () => {
    expect(sanitizeHexColor('red;background:url(evil)', '#111')).toBe('#111');
    expect(sanitizeHexColor('}body{display:none', '#111')).toBe('#111');
    expect(sanitizeHexColor('var(--x)', '#111')).toBe('#111');
    expect(sanitizeHexColor('expression(alert(1))', '#111')).toBe('#111');
  });

  it('faellt bei leerem Wert auf den Standard zurueck', () => {
    expect(sanitizeHexColor(undefined, '#222')).toBe('#222');
    expect(sanitizeHexColor('', '#222')).toBe('#222');
  });
});

describe('parseOverlayOptions', () => {
  it('nutzt Standardwerte ohne Parameter', () => {
    expect(parseOverlayOptions(new URLSearchParams())).toEqual(OVERLAY_DEFAULTS);
  });

  it('liest alle Parameter', () => {
    const params = new URLSearchParams({
      layout: 'bar',
      theme: 'neon',
      accent: '#ff0000',
      art: '0',
      progress: 'false',
      requester: 'nein',
      queue: '3',
      hideIdle: '1',
      scale: '1.5',
      align: 'right',
      refresh: '4000',
      marquee: '0',
      radius: '0',
      width: '640',
    });

    expect(parseOverlayOptions(params)).toEqual({
      layout: 'bar',
      theme: 'neon',
      accent: '#ff0000',
      showArt: false,
      showProgress: false,
      showRequester: false,
      queueCount: 3,
      hideIdle: true,
      scale: 1.5,
      align: 'right',
      refreshMs: 4000,
      marquee: false,
      radius: 0,
      width: 640,
    });
  });

  it('faellt bei unbekannten Enum-Werten auf den Standard zurueck', () => {
    const params = new URLSearchParams({ layout: 'hacker', theme: 'rgb', align: 'diagonal' });
    const options = parseOverlayOptions(params);

    expect(options.layout).toBe('card');
    expect(options.theme).toBe('glass');
    expect(options.align).toBe('left');
  });

  it('begrenzt Zahlen auf sinnvolle Bereiche', () => {
    const options = parseOverlayOptions(
      new URLSearchParams({ queue: '999', scale: '99', refresh: '10', radius: '9999' }),
    );

    expect(options.queueCount).toBe(10);
    expect(options.scale).toBe(3);
    expect(options.refreshMs).toBe(1000);
    expect(options.radius).toBe(48);
  });

  it('ignoriert Muell in Zahlenfeldern', () => {
    const options = parseOverlayOptions(new URLSearchParams({ queue: 'viele', scale: 'gross' }));

    expect(options.queueCount).toBe(OVERLAY_DEFAULTS.queueCount);
    expect(options.scale).toBe(OVERLAY_DEFAULTS.scale);
  });

  it('nutzt ohne width die Breite der Browser-Quelle', () => {
    // 0 bedeutet: keine feste Breite setzen, die Quelle gibt sie vor. Wichtig,
    // weil eine inhaltsabhaengige Breite das Overlay bei jedem Trackwechsel
    // die Groesse aendern liesse.
    expect(parseOverlayOptions(new URLSearchParams()).width).toBe(0);
    expect(parseOverlayOptions(new URLSearchParams({ width: '720' })).width).toBe(720);
    expect(parseOverlayOptions(new URLSearchParams({ width: '99999' })).width).toBe(4000);
    expect(parseOverlayOptions(new URLSearchParams({ width: 'breit' })).width).toBe(0);
  });

  it('zeigt beim Queue-Layout auch ohne ?queue= Einträge', () => {
    const options = parseOverlayOptions(new URLSearchParams({ layout: 'queue' }));

    expect(options.layout).toBe('queue');
    expect(options.queueCount).toBe(5);
  });

  it('respektiert ein ausdrückliches queue=0 nur außerhalb des Queue-Layouts', () => {
    expect(parseOverlayOptions(new URLSearchParams({ layout: 'card', queue: '0' })).queueCount).toBe(0);
    expect(parseOverlayOptions(new URLSearchParams({ layout: 'bar' })).queueCount).toBe(0);
  });

  it('funktioniert auch mit Next-searchParams-Objekten', () => {
    const options = parseOverlayOptions({ layout: 'text', queue: ['2', '5'] });

    expect(options.layout).toBe('text');
    expect(options.queueCount).toBe(2);
  });
});

describe('buildOverlayUrl', () => {
  it('laesst Standardwerte aus der URL weg', () => {
    const url = buildOverlayUrl('https://x.dev', 'tok', { layout: 'card', theme: 'glass' });
    expect(url).toBe('https://x.dev/overlay/tok');
  });

  it('nimmt nur Abweichungen auf', () => {
    const url = buildOverlayUrl('https://x.dev', 'tok', { layout: 'bar', queueCount: 3 });
    expect(url).toContain('layout=bar');
    expect(url).toContain('queue=3');
  });

  it('kodiert Booleans als 1/0', () => {
    const url = buildOverlayUrl('https://x.dev', 'tok', { hideIdle: true, showArt: false });
    expect(url).toContain('hideIdle=1');
    expect(url).toContain('art=0');
  });

  it('ist mit parseOverlayOptions symmetrisch', () => {
    const source = { layout: 'queue' as const, theme: 'dark' as const, queueCount: 5, scale: 1.25 };
    const url = buildOverlayUrl('https://x.dev', 'tok', source);
    const parsed = parseOverlayOptions(new URL(url).searchParams);

    expect(parsed).toMatchObject(source);
  });
});
