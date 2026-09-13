/**
 * Wann darf SongPilot auf einen abgelehnten Mod-Befehl antworten?
 *
 * Vorgeschichte: Abgelehnte Mod-Befehle liefen komplett stumm ins Leere. Wer
 * !skip tippte und nichts bekam, konnte nicht unterscheiden, ob der Bot kaputt
 * ist oder ihm schlicht die Rechte fehlen. Genau daran ist einmal eine halbe
 * Stunde Fehlersuche draufgegangen.
 *
 * Einfach immer zu antworten ist aber auch keine Loesung: zwanzig !skip von
 * einem Troll waeren dann zwanzig Bot-Nachrichten. Deshalb bekommt jeder
 * Zuschauer den Hinweis hoechstens einmal pro Minute.
 *
 * Bewusst nur im Arbeitsspeicher, ohne Datenbank: In einer serverlosen
 * Umgebung teilen sich nicht alle Instanzen diesen Zustand, ein Ausreisser
 * kommt also gelegentlich durch. Das ist hier in Ordnung - es geht um
 * Daempfung, nicht um eine harte Grenze, und dafuer waere eine DB-Runde bei
 * jedem abgelehnten Befehl zu teuer.
 */

const COOLDOWN_MS = 60_000;

/** Obergrenze, damit die Landkarte nicht unbegrenzt waechst. */
const MAX_ENTRIES = 2_000;

const lastNotice = new Map<string, number>();

export function resetNotices(): void {
  lastNotice.clear();
}

/**
 * @param now Nur fuer Tests uebergeben; sonst die aktuelle Zeit.
 */
export function shouldSendPermissionNotice(
  channelId: string,
  chatterId: string | null,
  now: number = Date.now(),
): boolean {
  const key = `${channelId}:${chatterId ?? 'anonym'}`;
  const previous = lastNotice.get(key);

  if (previous !== undefined && now - previous < COOLDOWN_MS) {
    return false;
  }

  // Map behaelt die Einfuegereihenfolge: der aelteste Schluessel steht vorn.
  if (lastNotice.size >= MAX_ENTRIES) {
    const oldest = lastNotice.keys().next();
    if (!oldest.done) lastNotice.delete(oldest.value);
  }

  lastNotice.set(key, now);
  return true;
}
