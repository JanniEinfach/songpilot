import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { findChannelById, getSettings } from '@/lib/db/channels';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  verifySessionToken,
  type SessionPayload,
} from '@/lib/session';
import { appUrl, isTwitchLoginAllowed } from '@/env';
import { settle } from '@/lib/util/result';

/**
 * Liest die Sitzung aus dem Cookie.
 *
 * Steht der Account nicht (mehr) auf der Zugangsliste einer privaten Instanz,
 * zaehlt die Sitzung nicht - auch wenn das Cookie noch 30 Tage gueltig waere.
 * Sonst wuerde das Eintragen von ALLOWED_TWITCH_LOGINS erst Wochen spaeter
 * greifen.
 */
export async function readSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const session = await verifySessionToken(store.get(SESSION_COOKIE)?.value);
  if (session && !isTwitchLoginAllowed(session.twitchLogin)) return null;
  return session;
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(appUrl().startsWith('https://')));
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, '', { ...sessionCookieOptions(false), maxAge: 0 });
}

export type DashboardSession = {
  session: SessionPayload;
  channel: ChannelRow;
  settings: SettingsRow;
};

/**
 * Laedt Kanal + Einstellungen fuer eine Session.
 *
 * Beides gleichzeitig: die Kanal-ID steht bereits in der Session, die zweite
 * Abfrage muss also nicht auf die erste warten.
 *
 * Die Einstellungen sind mit `settle` verpackt, weil `getSettings` fehlende
 * Einstellungen stillschweigend anlegt - und das scheitert fuer einen
 * geloeschten Kanal am Fremdschluessel. Dieser Fehler darf die saubere Antwort
 * "Kanal gibt es nicht mehr" nicht ueberdecken. Gibt es den Kanal dagegen, ist
 * ein Fehler bei den Einstellungen ein echter Fehler und wird geworfen: eine
 * kurze Stoerung der Datenbank darf niemanden abmelden.
 */
async function loadChannelWithSettings(
  channelId: string,
): Promise<{ channel: ChannelRow; settings: SettingsRow } | null> {
  const [channel, settings] = await Promise.all([
    findChannelById(channelId),
    settle(getSettings(channelId)),
  ]);

  if (!channel) return null;
  if (!settings.ok) throw settings.error;

  return { channel, settings: settings.value };
}

/**
 * Laedt Kanal + Einstellungen der aktuellen Session.
 * Fehlt die Session (oder wurde der Kanal geloescht), geht es zum Login.
 *
 * In `cache` gewickelt, weil Layout UND Seite des Dashboards das brauchen.
 * Ohne das liefen bei jedem Aufbau - und das Dashboard laedt sich alle sechs
 * Sekunden neu - dieselben zwei Abfragen doppelt. `cache` gilt nur fuer einen
 * einzelnen Seitenaufbau; zwischen zwei Aufrufen wird nichts aufgehoben.
 */
export const requireChannel = cache(async (): Promise<DashboardSession> => {
  const session = await readSession();
  if (!session) redirect('/login');

  const loaded = await loadChannelWithSettings(session.channelId);

  // Das Cookie kann hier nicht geloescht werden: waehrend eine Seite gerendert
  // wird, laesst Next keine Cookie-Aenderungen zu. Das erledigt der Endpunkt,
  // der danach zum Login weiterleitet (siehe api/auth/reset).
  if (!loaded) redirect('/api/auth/reset');

  return { session, ...loaded };
});

/**
 * Variante fuer Server Actions: wirft statt zu redirecten.
 *
 * Bewusst NICHT in `cache`: eine Action aendert Daten und rendert die Seite
 * im selben Durchlauf neu. Ein hier gemerkter Stand von vor der Aenderung
 * wuerde danach als aktueller Stand angezeigt.
 */
export async function requireChannelOrThrow(): Promise<DashboardSession> {
  const session = await readSession();
  if (!session) throw new Error('Nicht angemeldet.');

  const loaded = await loadChannelWithSettings(session.channelId);
  if (!loaded) throw new Error('Kanal nicht gefunden.');

  return { session, ...loaded };
}
