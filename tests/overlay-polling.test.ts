import { describe, expect, it } from 'vitest';

import {
  elapsedNow,
  MAX_BACKOFF_MS,
  nextPollDelay,
  UNKNOWN_TOKEN_DELAY_MS,
} from '@/lib/overlay/polling';

describe('nextPollDelay', () => {
  it('haelt im Normalfall das eingestellte Intervall', () => {
    expect(nextPollDelay(2000, { kind: 'ok' }, 0)).toBe(2000);
    expect(nextPollDelay(5000, { kind: 'ok' }, 0)).toBe(5000);
  });

  it('fragt bei unbekanntem Token nur noch selten nach', () => {
    // Die URL ist veraltet (Token im Dashboard neu erzeugt). Das aendert sich
    // nicht, bis jemand sie in OBS ersetzt - alle zwei Sekunden zu fragen
    // kostet nur.
    expect(nextPollDelay(2000, { kind: 'http', status: 404 }, 1)).toBe(UNKNOWN_TOKEN_DELAY_MS);
    expect(nextPollDelay(2000, { kind: 'http', status: 404 }, 50)).toBe(UNKNOWN_TOKEN_DELAY_MS);
  });

  it('wartet nach Fehlschlaegen schrittweise laenger', () => {
    const erster = nextPollDelay(2000, { kind: 'network' }, 1);
    const zweiter = nextPollDelay(2000, { kind: 'network' }, 2);
    const dritter = nextPollDelay(2000, { kind: 'http', status: 503 }, 3);

    expect(erster).toBe(4000);
    expect(zweiter).toBe(8000);
    expect(dritter).toBe(MAX_BACKOFF_MS);
  });

  it('wartet nie laenger als die Obergrenze', () => {
    expect(nextPollDelay(2000, { kind: 'network' }, 1000)).toBe(MAX_BACKOFF_MS);
  });

  it('wird durch Fehler nie schneller als eingestellt', () => {
    // Bei einem langen Intervall liegt die Obergrenze darunter - dann gilt
    // weiterhin das Intervall.
    expect(nextPollDelay(15000, { kind: 'network' }, 3)).toBe(15000);
  });

  it('kommt mit unsinnigen Zaehlerstaenden klar', () => {
    expect(nextPollDelay(2000, { kind: 'network' }, 0)).toBe(4000);
    expect(nextPollDelay(2000, { kind: 'network' }, -5)).toBe(4000);
  });
});

describe('elapsedNow', () => {
  const song = { progressMs: 60_000, durationMs: 200_000, isPlaying: true };

  it('rechnet das Alter des Stands mit ein', () => {
    // Der Server hat Spotify vor 3 s gefragt, die Antwort kam vor 1 s an:
    // der Song ist 4 s weiter als `progressMs`.
    expect(elapsedNow({ ...song, ageMs: 3000, sinceReceivedMs: 1000 })).toBe(64_000);
  });

  it('bleibt stehen, wenn pausiert ist', () => {
    expect(elapsedNow({ ...song, isPlaying: false, ageMs: 3000, sinceReceivedMs: 9000 })).toBe(60_000);
  });

  it('laeuft nicht ueber das Songende hinaus', () => {
    expect(elapsedNow({ ...song, ageMs: 0, sinceReceivedMs: 500_000 })).toBe(200_000);
  });

  it('laesst sich von einer falsch gehenden Uhr nicht rueckwaerts schicken', () => {
    expect(elapsedNow({ ...song, ageMs: -5000, sinceReceivedMs: -2000 })).toBe(60_000);
  });

  it('kommt ohne bekannte Dauer aus', () => {
    expect(elapsedNow({ ...song, durationMs: 0, ageMs: 1000, sinceReceivedMs: 1000 })).toBe(62_000);
  });
});
