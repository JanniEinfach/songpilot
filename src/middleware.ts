import { NextResponse, type NextRequest } from 'next/server';

import { SESSION_COOKIE, verifySessionToken } from '@/lib/session';

/**
 * Middleware erledigt zwei Dinge:
 *  1. nonce-basierte Content-Security-Policy (Next liest die nonce selbst aus
 *     dem Request-Header und haengt sie an seine Script-Tags)
 *  2. Zugangsschutz fuer /dashboard
 */

const DASHBOARD_PREFIX = '/dashboard';

function buildCsp(nonce: string, isDev: boolean): string {
  const scriptSrc = isDev
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://i.scdn.co https://*.scdn.co https://static-cdn.jtvnw.net",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export async function middleware(request: NextRequest) {
  const isDev = process.env.NODE_ENV !== 'production';
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const csp = buildCsp(nonce, isDev);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);

  const { pathname, search } = request.nextUrl;

  if (pathname === DASHBOARD_PREFIX || pathname.startsWith(`${DASHBOARD_PREFIX}/`)) {
    const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);

    if (!session) {
      const loginUrl = new URL('/login', request.url);
      if (pathname !== DASHBOARD_PREFIX) {
        loginUrl.searchParams.set('next', `${pathname}${search}`);
      }
      const redirect = NextResponse.redirect(loginUrl);
      redirect.headers.set('Content-Security-Policy', csp);
      return redirect;
    }
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    /*
     * Statische Assets und das Overlay-State-Polling ausnehmen:
     * Ersteres braucht keine CSP, Letzteres soll so schnell wie moeglich sein.
     */
    '/((?!_next/static|_next/image|favicon.ico|api/twitch/eventsub|api/overlay|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)',
  ],
};
