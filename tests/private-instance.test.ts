import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { configReport, env, isTwitchLoginAllowed } from '@/env';

/**
 * ALLOWED_TWITCH_LOGINS macht aus einer selbst betriebenen Instanz eine
 * private: Ohne die Liste koennte sich jeder mit dem Link anmelden und den
 * Bot-Account des Betreibers in seinem eigenen Chat schreiben lassen.
 */
const KEYS = ['ALLOWED_TWITCH_LOGINS', 'OWNER_TWITCH_LOGIN', 'CRON_SECRET'];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const key of KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('ALLOWED_TWITCH_LOGINS', () => {
  it('ist ohne Wert offen - wie bisher', () => {
    expect(env.allowedTwitchLogins).toBeNull();
    expect(isTwitchLoginAllowed('irgendwer')).toBe(true);
  });

  it('behandelt einen leeren Wert wie "nicht gesetzt"', () => {
    process.env.ALLOWED_TWITCH_LOGINS = ' , ;  ';
    expect(env.allowedTwitchLogins).toBeNull();
  });

  it('versteht Komma, Semikolon, Leerzeichen, @ und Grossschreibung', () => {
    process.env.ALLOWED_TWITCH_LOGINS = ' @JanniEinfach, freund_1;  Dritter ';
    expect(env.allowedTwitchLogins).toEqual(['jannieinfach', 'freund_1', 'dritter']);
  });

  it('laesst nur die genannten Accounts herein', () => {
    process.env.ALLOWED_TWITCH_LOGINS = 'jannieinfach,freund_1';
    expect(isTwitchLoginAllowed('JanniEinfach')).toBe(true);
    expect(isTwitchLoginAllowed('freund_1')).toBe(true);
    expect(isTwitchLoginAllowed('fremder')).toBe(false);
    expect(isTwitchLoginAllowed('')).toBe(false);
  });

  it('sperrt den Betreiber nie aus', () => {
    process.env.ALLOWED_TWITCH_LOGINS = 'freund_1';
    process.env.OWNER_TWITCH_LOGIN = 'JanniEinfach';
    expect(isTwitchLoginAllowed('jannieinfach')).toBe(true);
    expect(isTwitchLoginAllowed('fremder')).toBe(false);
  });

  it('vergleicht exakt, nicht als Teilstring', () => {
    process.env.ALLOWED_TWITCH_LOGINS = 'janni';
    expect(isTwitchLoginAllowed('janni2')).toBe(false);
    expect(isTwitchLoginAllowed('xjanni')).toBe(false);
  });
});

describe('Selbsttest', () => {
  it('meldet ein fehlendes CRON_SECRET', () => {
    const report = Object.fromEntries(configReport().map((entry) => [entry.key, entry.ok]));
    expect(report.CRON_SECRET).toBe(false);

    process.env.CRON_SECRET = 'gesetzt';
    const again = Object.fromEntries(configReport().map((entry) => [entry.key, entry.ok]));
    expect(again.CRON_SECRET).toBe(true);
  });
});
