import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommandSpec } from '@/lib/bot/context';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';

/**
 * Erst antworten, dann aufraeumen.
 *
 * Ein Befehl darf Arbeit anmelden, die nach der Chat-Antwort fertig wird
 * (`ctx.defer`). Zwei Zusagen gehoeren dazu: die Antwort geht vorher raus, und
 * der Aufruf kehrt erst zurueck, wenn die Arbeit durch ist - sonst friert die
 * Laufzeitumgebung die Funktion ein, bevor sie fertig wurde.
 */

vi.mock('@/lib/util/log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/util/log')>()),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const events: string[] = [];

vi.mock('@/lib/twitch/chat', () => ({
  replyInChat: vi.fn(async () => {
    // Echte Wartezeit wie bei einem Netzwerkaufruf: nur so zeigt sich, ob in
    // der Luecke zwischen Anmelden und Abwarten etwas unbeobachtet scheitert.
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push('antwort');
  }),
}));

vi.mock('@/lib/db/trust', () => ({ isTrustedUser: vi.fn(async () => false) }));

const registry = new Map<string, CommandSpec>();

vi.mock('@/lib/bot/commands', () => ({
  findCommand: (name: string) => registry.get(name) ?? null,
}));

const { dispatchMessage } = await import('@/lib/bot/router');

const channel = { id: 'kanal-1', twitch_login: 'teststreamer' } as unknown as ChannelRow;
const settings = { command_prefix: '!', language: 'de' } as unknown as SettingsRow;

const viewer = {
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
  },
};

function send(message: string) {
  return dispatchMessage({ channel, settings, chatter: viewer, message, messageId: 'm1' });
}

function later(label: string, ms = 15): Promise<void> {
  return new Promise((resolve) =>
    setTimeout(() => {
      events.push(label);
      resolve();
    }, ms),
  );
}

beforeEach(() => {
  events.length = 0;
  registry.clear();
});

describe('Angemeldete Nacharbeit', () => {
  it('laeuft weiter, waehrend die Antwort schon gesendet wird', async () => {
    registry.set('probe', {
      names: ['probe'],
      handler: async (ctx) => {
        ctx.defer(later('nacharbeit'));
        events.push('befehl');
        return 'fertig';
      },
    });

    await send('!probe');

    expect(events).toEqual(['befehl', 'antwort', 'nacharbeit']);
  });

  it('wird abgewartet, bevor der Aufruf zurueckkehrt', async () => {
    registry.set('probe', {
      names: ['probe'],
      handler: async (ctx) => {
        ctx.defer(later('erste', 10));
        ctx.defer(later('zweite', 25));
        return 'fertig';
      },
    });

    await send('!probe');

    expect(events).toContain('erste');
    expect(events).toContain('zweite');
  });

  it('darf scheitern, ohne den Befehl mitzureissen', async () => {
    registry.set('probe', {
      names: ['probe'],
      handler: async (ctx) => {
        ctx.defer(Promise.reject(new Error('Playlist weg')));
        ctx.defer(later('trotzdem'));
        return 'fertig';
      },
    });

    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    const outcome = await send('!probe');
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);

    expect(outcome).toMatchObject({ handled: true, reply: 'fertig' });
    expect(events).toEqual(['antwort', 'trotzdem']);
    // Die Aufgabe scheitert, BEVOR die Antwort gesendet ist. Ohne sofortigen
    // Abnehmer waere das ein unbehandelter Fehler - in Node das Ende des
    // Prozesses.
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('wird auch abgewartet, wenn der Befehl keine Antwort hat', async () => {
    registry.set('still', {
      names: ['still'],
      handler: async (ctx) => {
        ctx.defer(later('nacharbeit'));
        return null;
      },
    });

    await send('!still');

    expect(events).toEqual(['nacharbeit']);
  });

  it('wird auch abgewartet, wenn der Befehl danach abstuerzt', async () => {
    registry.set('kaputt', {
      names: ['kaputt'],
      handler: async (ctx) => {
        ctx.defer(later('nacharbeit'));
        throw new Error('peng');
      },
    });

    const outcome = await send('!kaputt');

    // Der Absturz wird wie bisher zu einer hoeflichen Fehlermeldung.
    expect(outcome.reply).toBe('Da ist etwas schiefgelaufen. Bitte nochmal probieren.');
    expect(events).toEqual(['antwort', 'nacharbeit']);
  });
});
