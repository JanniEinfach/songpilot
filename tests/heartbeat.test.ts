import { beforeEach, describe, expect, it } from 'vitest';

import { resetHeartbeat, shouldBeat } from '@/lib/player/heartbeat';

/**
 * Hintergrund: Die Warteschlange bewegte sich nur, solange irgendwo ein
 * Browser offen war - OBS-Overlay oder Dashboard. Der serverseitige Cron
 * laeuft auf dem Vercel-Hobby-Tarif nur einmal taeglich.
 *
 * In einem echten Stream hat das zu einem 26-minuetigen Stillstand gefuehrt:
 * Ein uebergebener Song lief aus, der naechste wurde nie nachgeschoben, und
 * von aussen sah es aus wie ein Ausfall des Bots.
 *
 * Seitdem stossen Chat-Nachrichten den Player an. Damit daraus in einem
 * lebhaften Chat keine Lastquelle wird, greift vorher diese Bremse - und zwar
 * bevor ueberhaupt die Datenbank angefasst wird.
 */
describe('shouldBeat', () => {
  beforeEach(() => resetHeartbeat());

  it('laesst die erste Nachricht durch', () => {
    expect(shouldBeat('kanal-1', 0)).toBe(true);
  });

  it('bremst die folgenden Nachrichten', () => {
    shouldBeat('kanal-1', 0);

    expect(shouldBeat('kanal-1', 1_000)).toBe(false);
    expect(shouldBeat('kanal-1', 9_000)).toBe(false);
    expect(shouldBeat('kanal-1', 14_999)).toBe(false);
  });

  it('laesst nach der Sperrzeit wieder durch', () => {
    shouldBeat('kanal-1', 0);
    expect(shouldBeat('kanal-1', 15_000)).toBe(true);
  });

  it('bremst Kanaele getrennt', () => {
    // Ein voller Chat in einem Kanal darf einen anderen nicht ausbremsen.
    expect(shouldBeat('kanal-1', 0)).toBe(true);
    expect(shouldBeat('kanal-2', 0)).toBe(true);
  });

  it('haelt bei Dauerfeuer das Intervall ein', () => {
    // 600 Nachrichten in 60 Sekunden - so sieht ein lebhafter Chat aus.
    let durch = 0;
    for (let ms = 0; ms < 60_000; ms += 100) {
      if (shouldBeat('kanal-1', ms)) durch += 1;
    }

    // 60 Sekunden / 15 Sekunden Sperrzeit = 4 Durchlaeufe.
    expect(durch).toBe(4);
  });

  it('waechst nicht unbegrenzt', () => {
    for (let index = 0; index < 5_000; index += 1) {
      shouldBeat(`kanal-${index}`, index);
    }

    // Der aelteste Eintrag wurde verdraengt und darf wieder durch.
    expect(shouldBeat('kanal-0', 1_000)).toBe(true);
  });
});
