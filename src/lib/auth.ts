import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { findChannelById, getSettings } from '@/lib/db/channels';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  verifySessionToken,
  type SessionPayload,
} from '@/lib/session';
import { appUrl } from '@/env';

export async function readSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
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
 * Laedt Kanal + Einstellungen der aktuellen Session.
 * Fehlt die Session (oder wurde der Kanal geloescht), geht es zum Login.
 */
export async function requireChannel(): Promise<DashboardSession> {
  const session = await readSession();
  if (!session) redirect('/login');

  const channel = await findChannelById(session.channelId);
  if (!channel) {
    await clearSessionCookie();
    redirect('/login?error=session');
  }

  const settings = await getSettings(channel.id);
  return { session, channel, settings };
}

/** Variante fuer Server Actions: wirft statt zu redirecten. */
export async function requireChannelOrThrow(): Promise<DashboardSession> {
  const session = await readSession();
  if (!session) throw new Error('Nicht angemeldet.');

  const channel = await findChannelById(session.channelId);
  if (!channel) throw new Error('Kanal nicht gefunden.');

  const settings = await getSettings(channel.id);
  return { session, channel, settings };
}
