/**
 * Netzwerktest gegen die echten oeffentlichen Schnittstellen.
 *
 * Standardmaessig uebersprungen: die CI darf nicht rot werden, nur weil
 * YouTube gerade zickt oder ein Video geloescht wurde. Gezielt ausfuehren mit
 *
 *   MUSIC_NETWORK_TESTS=1 npx vitest run tests/music-lookup.network.test.ts
 *
 * Sinnvoll nach jeder Aenderung an links.ts, hints.ts oder lookup.ts - die
 * Antwortformate dieser Dienste sind nicht vertraglich zugesichert.
 */
import { describe, expect, it } from 'vitest';

import { parseMusicLink } from '@/lib/music/links';
import { resolveMusicLink } from '@/lib/music/lookup';

const ENABLED = process.env.MUSIC_NETWORK_TESTS === '1';

describe.skipIf(!ENABLED)('Links gegen die echten Dienste aufloesen', () => {
  it('Apple Music: Album-Link mit ?i= -> Titel und Interpret', async () => {
    const link = parseMusicLink(
      'https://music.apple.com/de/album/kitchen/1443108897?i=1443109064',
    );
    expect(link.kind).toBe('apple-song');

    const result = await resolveMusicLink(link);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.title.toLowerCase()).toContain('kitchen');
    expect(result.value.artist?.toLowerCase()).toContain('cudi');
    expect(result.value.durationMs).toBeGreaterThan(60_000);
    expect(result.value.service).toBe('apple');
  }, 20_000);

  it('YouTube: Titel wird von Beiwerk befreit', async () => {
    const link = parseMusicLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const result = await resolveMusicLink(link);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.artist).toBe('Rick Astley');
    expect(result.value.title).toBe('Never Gonna Give You Up');
    // Darf NICHT mehr enthalten sein:
    expect(result.value.title).not.toMatch(/official|4k|remaster/i);
  }, 20_000);

  it('Deezer: Titel, Interpret und Spieldauer', async () => {
    const link = parseMusicLink('https://www.deezer.com/track/3135556');
    const result = await resolveMusicLink(link);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.title.toLowerCase()).toContain('harder');
    expect(result.value.artist).toBe('Daft Punk');
    expect(result.value.durationMs).toBeGreaterThan(60_000);
  }, 20_000);

  it('SoundCloud: "Titel by Interpret" wird getrennt', async () => {
    const link = parseMusicLink('https://soundcloud.com/forss/flickermood');
    const result = await resolveMusicLink(link);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.title).toBe('Flickermood');
    expect(result.value.artist).toBe('Forss');
  }, 20_000);

  it('verweigert Hosts ausserhalb der Allowlist', async () => {
    // parseMusicLink stuft fremde Hosts bereits als "unsupported" ein - der
    // Server ruft sie damit nie ab.
    const link = parseMusicLink('http://169.254.169.254/latest/meta-data/');
    expect(link.kind).toBe('unsupported');

    const result = await resolveMusicLink(link);
    expect(result.ok).toBe(false);
  }, 10_000);
});
