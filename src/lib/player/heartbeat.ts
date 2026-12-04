import 'server-only';

import { findChannelByTwitchUserId } from '@/lib/db/channels';
import { syncChannel } from '@/lib/player/sync';
import { errorMessage, log } from '@/lib/util/log';

/**
 * Haelt den Player am Laufen, angetrieben vom Chat-Verkehr.
 *
 * Vorgeschichte: Die Warteschlange wurde ausschliesslich von einem offenen
 * Browser bewegt - dem OBS-Overlay oder dem Dashboard. Der serverseitige Cron
 * laeuft auf dem Vercel-Hobby-Tarif nur einmal taeglich, weil feinere
 * Ausdruecke dort beim Deploy hart abgelehnt werden.
 *
 * Wer also ohne Overlay streamte, bei dem ruehrte sich zwischen zwei Wuenschen
 * gar nichts: Ein an Spotify uebergebener Song blieb nach dem Ende haengen,
 * der naechste wurde nie nachgeschoben. In einem echten Stream hat das zu
 * einem 26-Minuten-Stillstand gefuehrt, der von aussen wie ein Ausfall aussah.
 *
 * Der Kniff: Twitch ruft unseren Webhook ohnehin bei JEDER Chat-Nachricht auf.
 * Diese Aufrufe sind also bereits bezahlt - bisher haben wir Nicht-Befehle nur
 * weggeworfen. Jetzt stossen sie nebenbei den Player an. Ein Kanal mit
 * lebendigem Chat haelt sich damit selbst am Laufen, ohne dass irgendwo ein
 * Browser offen sein muss.
 *
 * Zwei Bremsen, damit daraus keine Lastquelle wird:
 *  - eine Sperrzeit pro Kanal (unten), die den Grossteil der Nachrichten
 *    abfaengt, bevor ueberhaupt die Datenbank angefasst wird
 *  - syncChannel selbst liefert aus dem Zwischenspeicher, wenn der Zustand
 *    juenger als ein paar Sekunden ist
 */

/** Wie oft darf eine Chat-Nachricht den Player hoechstens anstossen? */
const THROTTLE_MS = 15_000;

/** Obergrenze, damit die Landkarte nicht unbegrenzt waechst. */
const MAX_ENTRIES = 2_000;

const lastBeat = new Map<string, number>();

export function resetHeartbeat(): void {
  lastBeat.clear();
}

/**
 * @param now Nur fuer Tests uebergeben.
 * @returns true, wenn dieser Aufruf den Player anstossen darf.
 */
export function shouldBeat(broadcasterUserId: string, now: number = Date.now()): boolean {
  const previous = lastBeat.get(broadcasterUserId);
  if (previous !== undefined && now - previous < THROTTLE_MS) return false;

  // Map behaelt die Einfuegereihenfolge: der aelteste Schluessel steht vorn.
  if (lastBeat.size >= MAX_ENTRIES) {
    const oldest = lastBeat.keys().next();
    if (!oldest.done) lastBeat.delete(oldest.value);
  }

  lastBeat.set(broadcasterUserId, now);
  return true;
}

/**
 * Stoesst den Player an, ohne jemals zu werfen.
 *
 * Laeuft in `after()` und darf die Webhook-Antwort unter keinen Umstaenden
 * beeinflussen - Twitch wertet eine langsame oder fehlerhafte Antwort als
 * gescheiterte Zustellung.
 */
export async function beat(broadcasterUserId: string): Promise<void> {
  if (!shouldBeat(broadcasterUserId)) return;

  try {
    const channel = await findChannelByTwitchUserId(broadcasterUserId);
    if (!channel?.spotify_refresh_token_enc) return;

    // Die Einstellungen holt syncChannel selbst - und nur, wenn es wirklich
    // abgleicht. Meist liefert es aus dem Zwischenspeicher, dann waere die
    // Abfrage hier umsonst gewesen.
    await syncChannel(channel);
  } catch (error) {
    log.debug('player.heartbeat.failed', {
      broadcasterUserId,
      error: errorMessage(error),
    });
  }
}
