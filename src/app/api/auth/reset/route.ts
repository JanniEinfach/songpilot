import { NextResponse } from 'next/server';

import { appUrl } from '@/env';
import { clearSessionCookie, readSession } from '@/lib/auth';
import { findChannelById } from '@/lib/db/channels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Raeumt eine Sitzung ab, deren Kanal es nicht mehr gibt.
 *
 * Warum ein eigener Endpunkt? Das Dashboard hat das frueher selbst versucht:
 * beim Rendern das Cookie loeschen und zum Login weiterleiten. Next erlaubt
 * das Aendern von Cookies aber nur in Route Handlern und Server Actions, nicht
 * waehrend eine Seite gerendert wird - der Versuch warf einen Fehler. Wer zu
 * einem geloeschten Kanal noch ein gueltiges Cookie hatte, sah deshalb statt
 * der Anmeldeseite dauerhaft eine Fehlerseite.
 *
 * Nur weiterzuleiten, ohne das Cookie zu loeschen, waere eine Endlosschleife:
 * die Login-Seite schickt jeden mit gueltigem Cookie zurueck ins Dashboard.
 *
 * Der Endpunkt meldet niemanden ab, dessen Kanal existiert. Die Abmeldung ist
 * bewusst nur per POST moeglich, damit ein fremdes <img src> niemanden
 * ausloggt - das soll hier nicht durch die Hintertuer wieder moeglich werden.
 */
export async function GET() {
  const session = await readSession();

  if (session) {
    const channel = await findChannelById(session.channelId);
    if (channel) return NextResponse.redirect(`${appUrl()}/dashboard`);
  }

  await clearSessionCookie();
  return NextResponse.redirect(`${appUrl()}/login?error=session`);
}
