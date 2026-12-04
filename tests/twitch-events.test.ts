import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import type { RedemptionEvent } from '@/lib/twitch/events';
import { err, ok, settle } from '@/lib/util/result';

/**
 * Ereignisse von Twitch - hier vor allem Channel-Points-Einloesungen.
 *
 * Festgehalten wird ein Fehler, der im Betrieb unsichtbar war: Die
 * Rueckbuchung abgelehnter Wuensche war dokumentiert, ist aber nie passiert.
 * Twitch verlangt dafuer ein Recht, das bei der Anmeldung gar nicht angefragt
 * wird - und das Ergebnis des Aufrufs wurde verworfen, ohne es zu pruefen.
 */

const warnings: { message: string; ctx: Record<string, unknown> }[] = [];

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn((message: string, ctx: Record<string, unknown> = {}) => {
      warnings.push({ message, ctx });
    }),
    error: vi.fn(),
  },
}));

const order: string[] = [];

const channels = { find: vi.fn(), settings: vi.fn() };
vi.mock('@/lib/db/channels', () => ({
  findChannelByTwitchUserId: (...args: unknown[]) => channels.find(...args),
  getSettings: (...args: unknown[]) => channels.settings(...args),
  updateChannel: vi.fn(),
}));

const requests = { add: vi.fn() };
vi.mock('@/lib/bot/request', () => ({
  addRequest: (...args: unknown[]) => requests.add(...args),
}));

const router = { dispatch: vi.fn(async () => ({ handled: true })) };
vi.mock('@/lib/bot/router', () => ({
  dispatchMessage: (...args: unknown[]) => router.dispatch(...(args as [])),
}));

vi.mock('@/lib/twitch/chat', () => ({
  replyInChat: vi.fn(async () => {
    order.push('antwort');
    return true;
  }),
}));

const helix = { resolve: vi.fn() };
vi.mock('@/lib/twitch/helix', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/twitch/helix')>()),
  resolveRedemption: (...args: unknown[]) => helix.resolve(...args),
}));

const tokens = { channel: vi.fn() };
vi.mock('@/lib/twitch/tokens', () => ({
  getChannelTwitchToken: (...args: unknown[]) => tokens.channel(...args),
}));

vi.mock('@/lib/db/coop', () => ({ endCoop: vi.fn(), findCoopSession: vi.fn(async () => null) }));
vi.mock('@/lib/db/queue', () => ({ clearQueue: vi.fn(async () => 0) }));
vi.mock('@/lib/player/playlist', () => ({ rotatePlaylistForStream: vi.fn() }));

const { handleChatMessage, handleRedemption } = await import('@/lib/twitch/events');

function channel(scopes: string[]): ChannelRow {
  return {
    id: 'kanal-1',
    twitch_user_id: '123',
    twitch_login: 'teststreamer',
    twitch_scopes: scopes,
  } as unknown as ChannelRow;
}

const READ_ONLY = ['user:read:chat', 'channel:read:redemptions'];
const CAN_MANAGE = [...READ_ONLY, 'channel:manage:redemptions'];

const settings = {
  channel_points_enabled: true,
  channel_points_reward_id: null,
  language: 'de',
  command_prefix: '!',
} as unknown as SettingsRow;

const redemption: RedemptionEvent = {
  id: 'einloesung-1',
  broadcaster_user_id: '123',
  user_id: 'u1',
  user_login: 'zuschauer',
  user_name: 'Zuschauer',
  user_input: 'deepthroat',
  reward: { id: 'belohnung-1', title: 'Songwunsch', cost: 500 },
};

function outcome(accepted: boolean, settled: Promise<void> = Promise.resolve()) {
  return {
    accepted,
    reply: accepted ? '✅ läuft als nächstes' : 'Nichts gefunden',
    itemId: accepted ? 'item-1' : null,
    settled,
  };
}

beforeEach(() => {
  warnings.length = 0;
  order.length = 0;

  channels.find.mockReset().mockResolvedValue(channel(READ_ONLY));
  channels.settings.mockReset().mockResolvedValue(settings);
  requests.add.mockReset().mockResolvedValue(outcome(true));
  router.dispatch.mockClear();
  helix.resolve.mockReset().mockResolvedValue(ok(true));
  tokens.channel.mockReset().mockResolvedValue(ok('twitch-token'));
});

describe('Einloesung ohne das noetige Recht', () => {
  it('ruft Twitch gar nicht erst auf - der Versuch waere ein sicherer Fehlschlag', async () => {
    requests.add.mockResolvedValue(outcome(false));

    await handleRedemption(redemption);

    expect(helix.resolve).not.toHaveBeenCalled();
    expect(tokens.channel).not.toHaveBeenCalled();
  });

  it('haelt fest, dass ein abgelehnter Wunsch offen bleibt', async () => {
    requests.add.mockResolvedValue(outcome(false));

    await handleRedemption(redemption);

    expect(warnings).toEqual([
      {
        message: 'events.redemption.unresolved',
        ctx: {
          channelId: 'kanal-1',
          redemptionId: 'einloesung-1',
          accepted: false,
          reason: 'scope_missing',
        },
      },
    ]);
  });

  it('schweigt bei einem angenommenen Wunsch - da kostet es niemanden etwas', async () => {
    await handleRedemption(redemption);

    expect(warnings).toEqual([]);
  });
});

describe('Einloesung mit dem noetigen Recht', () => {
  beforeEach(() => {
    channels.find.mockResolvedValue(channel(CAN_MANAGE));
  });

  it('gibt die Punkte zurueck, wenn der Wunsch abgelehnt wurde', async () => {
    requests.add.mockResolvedValue(outcome(false));

    await handleRedemption(redemption);

    expect(helix.resolve).toHaveBeenCalledWith({
      token: 'twitch-token',
      broadcasterId: '123',
      rewardId: 'belohnung-1',
      redemptionId: 'einloesung-1',
      status: 'CANCELED',
    });
    expect(warnings).toEqual([]);
  });

  it('markiert einen angenommenen Wunsch als erfuellt', async () => {
    await handleRedemption(redemption);

    expect(helix.resolve).toHaveBeenCalledWith(expect.objectContaining({ status: 'FULFILLED' }));
  });

  it('meldet, wenn Twitch die Rueckgabe ablehnt, statt es zu verschlucken', async () => {
    // So antwortet Twitch bei einer Belohnung, die nicht von dieser App
    // angelegt wurde. Vorher fiel das nirgends auf.
    requests.add.mockResolvedValue(outcome(false));
    helix.resolve.mockResolvedValue(
      err({ status: 403, message: 'The ID in the Client-Id header must match' }),
    );

    await handleRedemption(redemption);

    expect(warnings[0]).toMatchObject({
      message: 'events.redemption.unresolved',
      ctx: { reason: 'rejected_by_twitch', status: 403, accepted: false },
    });
  });

  it('meldet ein fehlendes Token', async () => {
    requests.add.mockResolvedValue(outcome(false));
    tokens.channel.mockResolvedValue(err('Twitch-Anmeldung abgelaufen.'));

    await handleRedemption(redemption);

    expect(helix.resolve).not.toHaveBeenCalled();
    expect(warnings[0]?.ctx).toMatchObject({ reason: 'no_token' });
  });
});

describe('Ablauf einer Einloesung', () => {
  it('antwortet, bevor es auf die Nacharbeit wartet', async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => {
      release = () => {
        order.push('nacharbeit');
        resolve();
      };
    });
    requests.add.mockResolvedValue(outcome(true, slow));

    const pending = handleRedemption(redemption);
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(order).toEqual(['antwort']);

    release();
    await pending;
    expect(order).toEqual(['antwort', 'nacharbeit']);
  });

  it('reicht den Wunsch mit Vorrang weiter', async () => {
    await handleRedemption(redemption);

    expect(requests.add).toHaveBeenCalledWith(
      expect.objectContaining({ input: 'deepthroat', source: 'channel_points', priority: 10 }),
    );
  });

  it('beachtet nur die ausgewaehlte Belohnung', async () => {
    channels.settings.mockResolvedValue({ ...settings, channel_points_reward_id: 'andere' });

    await handleRedemption(redemption);

    expect(requests.add).not.toHaveBeenCalled();
  });

  it('tut nichts, wenn Channel Points abgeschaltet sind', async () => {
    channels.settings.mockResolvedValue({ ...settings, channel_points_enabled: false });

    await handleRedemption(redemption);

    expect(requests.add).not.toHaveBeenCalled();
  });
});

describe('Vorab geladener Kanal', () => {
  const event = {
    broadcaster_user_id: '123',
    chatter_user_id: 'u1',
    chatter_user_login: 'zuschauer',
    chatter_user_name: 'Zuschauer',
    message_id: 'm1',
    message: { text: '!sr deepthroat' },
    badges: [],
  };

  it('wird benutzt, statt den Kanal ein zweites Mal abzufragen', async () => {
    await handleChatMessage(event, settle(Promise.resolve(channel(READ_ONLY))));

    expect(channels.find).not.toHaveBeenCalled();
    expect(router.dispatch).toHaveBeenCalledTimes(1);
  });

  it('fragt selbst ab, wenn nichts mitgegeben wurde', async () => {
    await handleChatMessage(event);

    expect(channels.find).toHaveBeenCalledWith('123');
  });

  it('ignoriert Nachrichten aus unbekannten Kanaelen', async () => {
    await handleChatMessage(event, settle(Promise.resolve(null)));

    expect(router.dispatch).not.toHaveBeenCalled();
  });

  it('reicht einen Fehler der Abfrage weiter, statt ihn zu verschlucken', async () => {
    const failed = settle(Promise.reject<ChannelRow | null>(new Error('DB weg')));

    await expect(handleChatMessage(event, failed)).rejects.toThrow('DB weg');
  });
});
