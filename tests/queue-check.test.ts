import { beforeEach, describe, expect, it } from 'vitest';

import { queueCheckDue, rememberQueueCheck, resetQueueChecks } from '@/lib/player/queue-check';

/**
 * Wann muss bei Spotify nachgefragt werden, ob der uebergebene Song noch in
 * dessen Queue liegt?
 *
 * Seit immer ein Song im Voraus bei Spotify liegt, ist waehrend einer
 * laufenden Warteschlange praktisch immer einer "uebergeben". Die Nachfrage
 * lief dadurch bei JEDEM Abgleich mit - alle paar Sekunden ein zweiter
 * Spotify-Aufruf, dessen Antwort sich nur aendern kann, wenn der Track
 * wechselt oder jemand die Queue in der Spotify-App leert.
 */
describe('queueCheckDue', () => {
  beforeEach(() => resetQueueChecks());

  it('fragt beim ersten Mal nach', () => {
    expect(queueCheckDue('kanal-1', 'item-1', 'track-a', 0)).toBe(true);
  });

  it('fragt nicht erneut, solange sich nichts geaendert hat', () => {
    rememberQueueCheck('kanal-1', 'item-1', 'track-a', 0);

    expect(queueCheckDue('kanal-1', 'item-1', 'track-a', 3_500)).toBe(false);
    expect(queueCheckDue('kanal-1', 'item-1', 'track-a', 59_999)).toBe(false);
  });

  it('fragt sofort nach, wenn der laufende Track wechselt', () => {
    // Genau dann kann der uebergebene Song verschwunden sein: der Streamer hat
    // von Hand weitergedrueckt.
    rememberQueueCheck('kanal-1', 'item-1', 'track-a', 0);

    expect(queueCheckDue('kanal-1', 'item-1', 'track-b', 1_000)).toBe(true);
    expect(queueCheckDue('kanal-1', 'item-1', null, 1_000)).toBe(true);
  });

  it('fragt sofort nach, wenn ein anderer Song uebergeben wurde', () => {
    rememberQueueCheck('kanal-1', 'item-1', 'track-a', 0);

    expect(queueCheckDue('kanal-1', 'item-2', 'track-a', 1_000)).toBe(true);
  });

  it('fragt nach einer Minute auf jeden Fall wieder nach', () => {
    // Faengt ab, was ohne Trackwechsel passiert: Queue in der Spotify-App
    // geleert, Geraet neu gestartet.
    rememberQueueCheck('kanal-1', 'item-1', 'track-a', 0);

    expect(queueCheckDue('kanal-1', 'item-1', 'track-a', 60_000)).toBe(true);
  });

  it('merkt sich Kanaele getrennt', () => {
    rememberQueueCheck('kanal-1', 'item-1', 'track-a', 0);

    expect(queueCheckDue('kanal-2', 'item-1', 'track-a', 1_000)).toBe(true);
  });

  it('bleibt faellig, solange nichts festgehalten wurde', () => {
    // Wird die Nachfrage uebersprungen (Song eben erst uebergeben), darf das
    // nicht als "geprueft" zaehlen - sonst waere der Trackwechsel verbraucht.
    expect(queueCheckDue('kanal-1', 'item-1', 'track-b', 0)).toBe(true);
    expect(queueCheckDue('kanal-1', 'item-1', 'track-b', 5_000)).toBe(true);
  });

  it('waechst nicht unbegrenzt', () => {
    for (let index = 0; index < 5_000; index += 1) {
      rememberQueueCheck(`kanal-${index}`, 'item', 'track', index);
    }

    // Der aelteste Eintrag wurde verdraengt - dort wird einfach neu gefragt.
    expect(queueCheckDue('kanal-0', 'item', 'track', 5_000)).toBe(true);
    expect(queueCheckDue('kanal-4999', 'item', 'track', 5_000)).toBe(false);
  });
});
