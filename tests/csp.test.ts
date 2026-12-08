import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { middleware } from '@/middleware';

/**
 * `upgrade-insecure-requests` schreibt jede Datei der Seite auf https:// um.
 * Auf Vercel richtig - lokal mit `npm start` (http://127.0.0.1:3000 oder eine
 * Adresse im Heimnetz) bliebe die Seite dadurch ohne Skripte und Styles.
 */

afterEach(() => {
  vi.unstubAllEnvs();
});

async function csp(url: string, headers?: Record<string, string>): Promise<string> {
  const response = await middleware(new NextRequest(url, { headers }));
  return response.headers.get('content-security-policy') ?? '';
}

describe('Content-Security-Policy', () => {
  it('erzwingt HTTPS fuer Unterressourcen, wenn die Seite per HTTPS kommt', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await csp('https://songpilot.example.com/')).toContain('upgrade-insecure-requests');
  });

  it('erkennt HTTPS auch hinter einem Proxy', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await csp('http://127.0.0.1:3000/', { 'x-forwarded-proto': 'https' })).toContain(
      'upgrade-insecure-requests',
    );
  });

  it('laesst lokales HTTP funktionieren', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await csp('http://127.0.0.1:3000/')).not.toContain('upgrade-insecure-requests');
    expect(await csp('http://192.168.1.20:3000/')).not.toContain('upgrade-insecure-requests');
  });

  it('behaelt die strenge Skript-Regel mit Nonce im Betrieb', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const policy = await csp('http://127.0.0.1:3000/');
    expect(policy).toMatch(/script-src 'self' 'nonce-[a-f0-9]+' 'strict-dynamic'/);
    expect(policy).not.toContain('unsafe-eval');
  });
});
