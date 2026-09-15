import Link from 'next/link';
import { notFound } from 'next/navigation';

import { ChannelCard } from '@/app/dashboard/admin/channel-card';
import { env } from '@/env';
import { requireChannel } from '@/lib/auth';
import { listChannelOverviews } from '@/lib/db/admin';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Betreiber-Übersicht',
  robots: { index: false, follow: false },
};

/**
 * Uebersicht ueber alle Kanaele - nur fuer den Betreiber der Instanz.
 *
 * Zweck ist Diagnose, nicht Fernsteuerung: Wenn jemand meldet "geht nicht",
 * soll sich hier sehen lassen, WO es klemmt, ohne dass man in der Datenbank
 * graben muss. Fremde Einstellungen lassen sich hier bewusst nicht aendern -
 * das ist der Kanal des jeweiligen Streamers, nicht meiner.
 *
 * Geladen werden ausschliesslich ungefaehrliche Spalten. Tokens, Overlay-Token
 * und Spotify-Zugangsdaten kommen gar nicht erst in die Seite.
 *
 * Wer keine Berechtigung hat, bekommt 404 statt "verboten" - eine Seite, deren
 * Existenz man nicht kennt, wird auch nicht ausprobiert.
 */
export default async function AdminPage() {
  const { channel } = await requireChannel();

  const owner = env.ownerTwitchLogin;
  if (!owner || channel.twitch_login.toLowerCase() !== owner) {
    notFound();
  }

  const channels = await listChannelOverviews();

  const live = channels.filter((entry) => entry.isLive).length;
  const withSpotify = channels.filter((entry) => entry.spotifyConnected).length;
  const broken = channels.filter(
    (entry) => !entry.eventsubReady || !entry.spotifyConnected,
  ).length;

  return (
    <div style={{ display: 'grid', gap: '0.9rem' }}>
      <header style={{ display: 'grid', gap: '0.4rem' }}>
        <p className="eyebrow">Betreiber</p>
        <h1 style={{ fontSize: 'var(--step-3)' }}>Alle Kanäle</h1>
        <p style={{ margin: 0, color: 'var(--color-ink-3)', fontSize: 'var(--step--1)' }}>
          Nur zum Nachsehen. Einstellungen fremder Kanäle lassen sich hier nicht ändern –
          das ist der Kanal des jeweiligen Streamers.
        </p>
      </header>

      <div className="stat-grid">
        <Stat label="Kanäle" value={String(channels.length)} />
        <Stat label="gerade live" value={String(live)} />
        <Stat label="mit Spotify" value={`${withSpotify}/${channels.length}`} />
        <Stat label="mit Problem" value={String(broken)} tone={broken > 0 ? 'bad' : undefined} />
      </div>

      {channels.map((entry) => (
        <ChannelCard key={entry.id} channel={entry} />
      ))}

      <p style={{ fontSize: '0.74rem', color: 'var(--color-ink-4)', textAlign: 'center' }}>
        <Link href="/dashboard" style={{ textDecoration: 'underline' }}>
          Zurück zum eigenen Dashboard
        </Link>
        {' · '}
        <a href="/api/health?deep=1" style={{ textDecoration: 'underline' }}>
          Selbsttest der Instanz
        </a>
      </p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'bad' }) {
  return (
    <div
      className="panel"
      style={{ padding: '0.8rem 0.9rem', display: 'grid', gap: '0.15rem' }}
    >
      <span
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: 'var(--step-2)',
          color: tone === 'bad' ? 'var(--color-rose)' : 'var(--color-ink)',
        }}
      >
        {value}
      </span>
      <span style={{ fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>{label}</span>
    </div>
  );
}
