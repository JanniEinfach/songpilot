import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetNotices } from '@/lib/bot/notice';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';

// Chat und Datenbank werden ersetzt: hier geht es allein um die Rechtelogik.
const sent: { text: string }[] = [];

vi.mock('@/lib/twitch/chat', () => ({
  replyInChat: vi.fn(async (_c: unknown, _s: unknown, text: string) => {
    sent.push({ text });
  }),
}));

const trusted = new Set<string>();
vi.mock('@/lib/db/trust', () => ({
  isTrustedUser: vi.fn(async (_channelId: string, userId: string) => trusted.has(userId)),
}));

const { dispatchMessage } = await import('@/lib/bot/router');

const channel = { id: 'kanal-1', twitch_login: 'teststreamer' } as unknown as ChannelRow;
const settings = { command_prefix: '!', language: 'de' } as unknown as SettingsRow;

function chatter(overrides: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    login: 'zuschauer',
    displayName: 'Zuschauer',
    flags: {
      isBroadcaster: false,
      isModerator: false,
      isVip: false,
      isSubscriber: false,
      isFollower: false,
      isTrusted: false,
      ...(overrides.flags as object ?? {}),
    },
    ...overrides,
  };
}

async function send(message: string, who = chatter()) {
  return dispatchMessage({
    channel,
    settings,
    chatter: who as never,
    message,
    messageId: 'm1',
  });
}

beforeEach(() => {
  sent.length = 0;
  trusted.clear();
  resetNotices();
});

/**
 * Der Ausloeser: Ein Moderator tippte !skip und bekam keinerlei Reaktion.
 * Die Ursache lag nicht im Skip, sondern darin, dass abgelehnte Mod-Befehle
 * voellig stumm blieben - von aussen nicht von einem Ausfall zu unterscheiden.
 */
describe('Abgelehnte Mod-Befehle antworten', () => {
  it('sagt einem Zuschauer, dass !skip Moderatoren vorbehalten ist', async () => {
    const result = await send('!skip');

    expect(result.handled).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('Moderatoren');
    expect(sent[0]!.text).toContain('!skip');
  });

  it('nennt den Zuschauer beim Namen', async () => {
    await send('!clearqueue');
    expect(sent[0]!.text).toContain('@Zuschauer');
  });

  it('nennt den tatsaechlich getippten Alias, nicht den kanonischen Namen', async () => {
    // Wer "!next" tippt, soll nicht ueber "!skip" belehrt werden.
    await send('!next');
    expect(sent[0]!.text).toContain('!next');
  });

  it('wiederholt sich nicht bei Spam', async () => {
    await send('!skip');
    await send('!skip');
    await send('!skip');

    expect(sent).toHaveLength(1);
  });

  it('schweigt weiterhin bei unbekannten Befehlen', async () => {
    // In vielen Kanaelen laufen weitere Bots mit demselben Prefix - auf
    // deren Befehle darf SongPilot nicht antworten.
    const result = await send('!lurk');

    expect(result.handled).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('schweigt bei Nachrichten ohne Prefix', async () => {
    await send('skip mal bitte');
    expect(sent).toHaveLength(0);
  });
});

describe('Berechtigte kommen weiterhin durch', () => {
  it('haelt einen Moderator nicht auf', async () => {
    const result = await send('!skip', chatter({ flags: { isModerator: true } }));

    // Der Befehl wird ausgefuehrt (und scheitert hier an den Attrappen),
    // aber er wird nicht wegen fehlender Rechte abgewiesen.
    expect(result.handled).toBe(true);
    expect(sent.some((m) => m.text.includes('Moderatoren können'))).toBe(false);
  });

  it('haelt einen freigeschalteten Vertrauten nicht auf', async () => {
    trusted.add('u1');
    const result = await send('!skip');

    expect(result.handled).toBe(true);
  });
});

describe('Rechtevergabe bleibt echten Moderatoren vorbehalten', () => {
  it('weist einen Vertrauten bei !srtrust ab und sagt auch warum', async () => {
    trusted.add('u1');
    const result = await send('!srtrust jemand');

    expect(result.handled).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('echte Twitch-Moderatoren');
  });

  it('laesst einen echten Moderator durch', async () => {
    const result = await send('!srtrust jemand', chatter({ flags: { isModerator: true } }));
    expect(result.handled).toBe(true);
  });
});
