/**
 * Wann lohnt die Nachfrage bei Spotify, ob der uebergebene Song noch in
 * dessen Queue liegt?
 *
 * Vorgeschichte: Der Abgleich prueft, ob der Streamer den uebergebenen Song
 * von Hand weggedrueckt hat - dann ist er aus Spotifys Queue verschwunden und
 * der naechste muss nachgeschoben werden. Diese Pruefung kostet einen eigenen
 * Spotify-Aufruf.
 *
 * Solange der naechste Song erst kurz vor Songende uebergeben wurde, fiel das
 * nicht ins Gewicht. Seit immer ein Song im Voraus bei Spotify liegt, ist
 * waehrend einer laufenden Warteschlange praktisch immer einer "uebergeben" -
 * und die Nachfrage lief bei jedem Abgleich mit, bei offenem Overlay alle
 * paar Sekunden. Das verdoppelte die Spotify-Aufrufe, obwohl sich die Antwort
 * nur aendern kann, wenn der Track wechselt oder jemand die Queue in der
 * Spotify-App leert.
 *
 * Deshalb wird jetzt gemerkt, fuer welchen Zustand die Antwort "liegt noch
 * dort" lautete. Nachgefragt wird erst wieder, wenn sich dieser Zustand
 * aendert - oder nach einer Minute, als Netz fuer alles, was ohne Trackwechsel
 * passiert.
 *
 * Bewusst nur im Arbeitsspeicher: Eine andere Instanz weiss davon nichts und
 * fragt einfach einmal mehr nach. Das ist eine Ersparnis, kein Zustand, auf
 * den sich etwas verlaesst.
 */

/** Spaetestens so oft wird auch ohne Aenderung nachgefragt. */
const RECHECK_MS = 60_000;

/** Obergrenze, damit die Landkarte nicht unbegrenzt waechst. */
const MAX_ENTRIES = 2_000;

type Checked = {
  /** Der Eintrag, der bei der Nachfrage als uebergeben galt. */
  pushedId: string;
  /** Der Track, der dabei lief. */
  trackId: string | null;
  at: number;
};

const lastChecked = new Map<string, Checked>();

export function resetQueueChecks(): void {
  lastChecked.clear();
}

/**
 * @param now Nur fuer Tests uebergeben.
 * @returns true, wenn Spotify (wieder) gefragt werden sollte.
 */
export function queueCheckDue(
  channelId: string,
  pushedId: string,
  currentTrackId: string | null,
  now: number = Date.now(),
): boolean {
  const last = lastChecked.get(channelId);
  if (!last) return true;

  if (last.pushedId !== pushedId) return true;
  if (last.trackId !== currentTrackId) return true;

  return now - last.at >= RECHECK_MS;
}

/**
 * Haelt fest: fuer diesen Zustand lag der Song noch bei Spotify.
 *
 * Nur nach einer tatsaechlichen Antwort aufrufen. Eine uebersprungene oder
 * gescheiterte Nachfrage darf nicht als "geprueft" zaehlen - sonst waere der
 * Trackwechsel verbraucht, der sie ausgeloest haette.
 *
 * @param now Nur fuer Tests uebergeben.
 */
export function rememberQueueCheck(
  channelId: string,
  pushedId: string,
  currentTrackId: string | null,
  now: number = Date.now(),
): void {
  // Map behaelt die Einfuegereihenfolge: der aelteste Schluessel steht vorn.
  // Vorher entfernen, damit ein aktualisierter Kanal ans Ende rueckt.
  lastChecked.delete(channelId);

  if (lastChecked.size >= MAX_ENTRIES) {
    const oldest = lastChecked.keys().next();
    if (!oldest.done) lastChecked.delete(oldest.value);
  }

  lastChecked.set(channelId, { pushedId, trackId: currentTrackId, at: now });
}
