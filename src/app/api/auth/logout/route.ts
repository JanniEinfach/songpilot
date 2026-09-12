import { NextResponse } from 'next/server';

import { appUrl } from '@/env';
import { clearSessionCookie } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Abmelden. Bewusst nur POST, damit ein fremdes <img src> niemanden ausloggt.
 * Das Formular im Dashboard ist eine Server-Action-freie HTML-POST-Form.
 */
export async function POST() {
  await clearSessionCookie();
  return NextResponse.redirect(`${appUrl()}/`, { status: 303 });
}
