import { beforeEach, describe, expect, it } from 'vitest';

import { resetNotices, shouldSendPermissionNotice } from '@/lib/bot/notice';

/**
 * Hintergrund: Ein Moderator tippte !skip und es passierte nichts - keine
 * Reaktion, keine Meldung. Der Befehl wurde stillschweigend verworfen, weil
 * seine Nachricht kein Moderator-Badge trug.
 *
 * Dass abgelehnte Mod-Befehle gar nicht antworteten, machte den Unterschied
 * zwischen "Bot kaputt" und "dir fehlen die Rechte" von aussen unsichtbar.
 * Jetzt gibt es eine Antwort - aber nicht bei jedem Versuch, sonst wird ein
 * Troll mit zwanzig !skip zum Spamwerkzeug.
 */
describe('shouldSendPermissionNotice', () => {
  beforeEach(() => resetNotices());

  it('antwortet beim ersten Versuch', () => {
    expect(shouldSendPermissionNotice('kanal', 'user1', 0)).toBe(true);
  });

  it('schweigt beim zweiten Versuch kurz danach', () => {
    shouldSendPermissionNotice('kanal', 'user1', 0);
    expect(shouldSendPermissionNotice('kanal', 'user1', 5_000)).toBe(false);
  });

  it('antwortet wieder, wenn die Sperrzeit vorbei ist', () => {
    shouldSendPermissionNotice('kanal', 'user1', 0);
    expect(shouldSendPermissionNotice('kanal', 'user1', 61_000)).toBe(true);
  });

  it('behandelt zwei Zuschauer getrennt', () => {
    // Jeder soll den Hinweis einmal bekommen - sonst steht der zweite
    // ratlos da, nur weil jemand anderes drei Sekunden vorher gefragt hat.
    expect(shouldSendPermissionNotice('kanal', 'user1', 0)).toBe(true);
    expect(shouldSendPermissionNotice('kanal', 'user2', 1_000)).toBe(true);
  });

  it('behandelt zwei Kanaele getrennt', () => {
    expect(shouldSendPermissionNotice('kanal-a', 'user1', 0)).toBe(true);
    expect(shouldSendPermissionNotice('kanal-b', 'user1', 1_000)).toBe(true);
  });

  it('kommt ohne Twitch-ID klar', () => {
    // Aus dem Dashboard heraus gibt es keine Chatter-ID.
    expect(shouldSendPermissionNotice('kanal', null, 0)).toBe(true);
    expect(shouldSendPermissionNotice('kanal', null, 1_000)).toBe(false);
  });
});

describe('Speicherverbrauch', () => {
  beforeEach(() => resetNotices());

  it('waechst nicht unbegrenzt', () => {
    // Ohne Obergrenze waere das eine Landkarte aller Zuschauer, die je einen
    // Mod-Befehl versucht haben - in einer langlebigen Instanz ein Leck.
    for (let index = 0; index < 5_000; index += 1) {
      shouldSendPermissionNotice('kanal', `user${index}`, index);
    }

    // Der aelteste Eintrag ist verdraengt worden und darf wieder antworten.
    expect(shouldSendPermissionNotice('kanal', 'user0', 2_000)).toBe(true);
  });
});
