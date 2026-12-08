import Link from 'next/link';
import { redirect } from 'next/navigation';

import { readSession } from '@/lib/auth';
import { TWITCH_STREAMER_SCOPES } from '@/lib/twitch/config';

const ERRORS: Record<string, string> = {
  session: 'Deine Sitzung ist abgelaufen. Bitte melde dich neu an.',
  state:
    'Die Anmeldung konnte nicht verifiziert werden. Bitte nochmal versuchen – im selben Browser, in dem du sie gestartet hast.',
  notallowed:
    'Diese SongPilot-Instanz ist privat. Dein Twitch-Account ist hier nicht freigeschaltet.',
  denied: 'Du hast den Zugriff bei Twitch abgelehnt.',
  token: 'Twitch hat kein Token ausgegeben. Bitte nochmal versuchen.',
  config: 'Die App ist nicht vollständig konfiguriert. Details unter /api/health.',
  database:
    'Die Datenbank ist noch nicht bereit – wahrscheinlich fehlen die Migrationen. Details unter /api/health.',
};

/** Bei diesen Fehlern hilft der Selbsttest weiter. */
const SHOW_HEALTH_LINK = new Set(['config', 'database']);

const SCOPE_EXPLAIN: Record<string, string> = {
  'user:read:chat': 'Chat mitlesen, um !sr zu erkennen',
  'user:write:chat': 'Antworten in deinen Chat schreiben',
  'user:bot': 'Erlaubt den Betrieb als Bot-Account',
  'channel:bot': 'Erlaubt optional einen separaten Bot-Account',
  'channel:read:redemptions': 'Channel-Points-Einlösungen als Song-Request',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await readSession();
  if (session) redirect('/dashboard');

  const params = await searchParams;
  const errorKey = typeof params.error === 'string' ? params.error : null;
  const next = typeof params.next === 'string' ? params.next : null;

  const startUrl = next
    ? `/api/auth/twitch/start?next=${encodeURIComponent(next)}`
    : '/api/auth/twitch/start';

  return (
    <main
      className="shell"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        paddingBlock: '3rem',
      }}
    >
      <div className="panel" style={{ padding: 'clamp(1.5rem, 1rem + 2vw, 2.5rem)', maxWidth: '34rem' }}>
        <p className="eyebrow">Schritt 1 von 2</p>
        <h1 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 0.75rem' }}>
          Mit Twitch anmelden
        </h1>
        <p style={{ color: 'var(--color-ink-3)', fontSize: 'var(--step--1)', marginTop: 0 }}>
          SongPilot liest deinen Chat über Twitch EventSub und antwortet über die offizielle
          Chat-API. Spotify verbindest du danach im Dashboard.
        </p>

        {errorKey && (
          <div style={{ marginBlock: '1rem' }}>
            <p
              className="badge badge--bad"
              style={{ display: 'flex', padding: '0.5rem 0.75rem', textTransform: 'none', letterSpacing: 0 }}
            >
              {ERRORS[errorKey] ?? 'Unbekannter Fehler bei der Anmeldung.'}
            </p>
            {SHOW_HEALTH_LINK.has(errorKey) && (
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.78rem', color: 'var(--color-ink-4)' }}>
                <a href="/api/health" style={{ textDecoration: 'underline' }}>
                  /api/health
                </a>{' '}
                zeigt genau, was fehlt – ohne Geheimnisse auszugeben.
              </p>
            )}
          </div>
        )}

        <a className="btn btn--twitch" href={startUrl} style={{ marginTop: '1.2rem', width: '100%' }}>
          Weiter zu Twitch
        </a>

        <div style={{ marginTop: '1.6rem' }}>
          <p className="eyebrow" style={{ marginBottom: '0.55rem' }}>
            Diese Rechte werden angefragt
          </p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.35rem' }}>
            {TWITCH_STREAMER_SCOPES.map((scope) => (
              <li
                key={scope}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'auto 1fr',
                  gap: '0.6rem',
                  alignItems: 'baseline',
                  fontSize: '0.78rem',
                }}
              >
                <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-mint)' }}>
                  {scope}
                </code>
                <span style={{ color: 'var(--color-ink-4)' }}>{SCOPE_EXPLAIN[scope] ?? ''}</span>
              </li>
            ))}
          </ul>
        </div>

        <p style={{ marginTop: '1.6rem', fontSize: '0.78rem', color: 'var(--color-ink-4)' }}>
          <Link href="/" style={{ textDecoration: 'underline' }}>
            Zurück zur Startseite
          </Link>
        </p>
      </div>
    </main>
  );
}
