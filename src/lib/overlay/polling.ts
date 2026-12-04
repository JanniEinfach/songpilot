/**
 * Wann fragt das Overlay das naechste Mal nach?
 *
 * Rein und ohne Browser-Abhaengigkeiten, damit die Regel pruefbar ist. Im
 * Normalfall gilt schlicht das eingestellte Intervall. Interessant sind die
 * Ausnahmen:
 *
 *  - Unbekanntes Token (404): Die Overlay-URL ist veraltet, etwa weil das
 *    Token im Dashboard neu erzeugt wurde. Daran aendert sich nichts, bis
 *    jemand die URL in OBS ersetzt. Frueher fragte das Overlay trotzdem alle
 *    zwei Sekunden weiter - ein vergessenes Overlay kostete so dauerhaft
 *    Funktionsaufrufe und Datenbankabfragen.
 *
 *  - Stoerung (Netzwerk, 5xx): Bei jedem Fehlschlag wird laenger gewartet.
 *    Ein Dienst, der gerade strauchelt, erholt sich nicht schneller, wenn
 *    jedes offene Overlay im Sekundentakt nachhakt.
 */

/** So lange darf ein einzelner Abruf dauern, bevor er abgebrochen wird. */
export const POLL_TIMEOUT_MS = 8_000;

/** Abstand bei unbekanntem Token. */
export const UNKNOWN_TOKEN_DELAY_MS = 60_000;

/** Laenger als das wird auch nach vielen Fehlschlaegen nicht gewartet. */
export const MAX_BACKOFF_MS = 15_000;

export type PollResult =
  | { kind: 'ok' }
  /** HTTP-Fehler mit Statuscode. */
  | { kind: 'http'; status: number }
  /** Netzwerkfehler oder Zeitueberschreitung. */
  | { kind: 'network' };

/**
 * @param baseMs    Das eingestellte Intervall (`?refresh=`).
 * @param failures  Fehlschlaege in Folge, den aktuellen mitgezaehlt.
 */
export function nextPollDelay(baseMs: number, result: PollResult, failures: number): number {
  if (result.kind === 'ok') return baseMs;

  if (result.kind === 'http' && result.status === 404) {
    return Math.max(baseMs, UNKNOWN_TOKEN_DELAY_MS);
  }

  // Verdoppeln pro Fehlschlag, gedeckelt. Der Exponent ist begrenzt, damit
  // eine lange Stoerung nicht in absurde Zahlen laeuft.
  const doubled = baseMs * 2 ** Math.min(Math.max(failures, 1), 5);
  return Math.max(baseMs, Math.min(doubled, MAX_BACKOFF_MS));
}

/**
 * Wie weit ist der Song jetzt?
 *
 * `progressMs` gilt fuer den Moment, in dem der Server Spotify gefragt hat.
 * Bis die Antwort im Overlay ankommt, ist dieser Stand schon gealtert - um bis
 * zu dreieinhalb Sekunden, so lange haelt der Server ihn im Zwischenspeicher.
 * Ohne diesen Anteil lief der Balken hinterher und sprang bei jedem frischen
 * Stand nach vorn.
 *
 * `ageMs` kommt vom Server (seine Uhr gegen seine Uhr), `sinceReceivedMs` vom
 * Overlay (seine Uhr gegen seine Uhr). So spielt es keine Rolle, ob die Uhr im
 * OBS-Rechner falsch geht.
 */
export function elapsedNow(input: {
  progressMs: number;
  durationMs: number;
  isPlaying: boolean;
  /** Alter des Stands beim Ausliefern, vom Server gemessen. */
  ageMs: number;
  /** Zeit seit dem Empfang, vom Overlay gemessen. */
  sinceReceivedMs: number;
}): number {
  const moving = input.isPlaying
    ? Math.max(0, input.ageMs) + Math.max(0, input.sinceReceivedMs)
    : 0;

  const elapsed = Math.max(0, input.progressMs) + moving;
  return input.durationMs > 0 ? Math.min(input.durationMs, elapsed) : elapsed;
}
