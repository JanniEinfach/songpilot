import type { Metadata } from 'next';
import Link from 'next/link';

import { LivePoller } from '@/app/dashboard/_components/client-bits';
import { env } from '@/env';
import { requireChannel } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Dashboard',
  robots: { index: false, follow: false },
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { channel } = await requireChannel();
  const isOwner = env.ownerTwitchLogin === channel.twitch_login.toLowerCase();

  return (
    <>
      <header
        style={{
          borderBottom: '1px solid var(--color-line-soft)',
          background: 'oklch(13% 0.018 277 / 0.75)',
          backdropFilter: 'blur(14px)',
          position: 'sticky',
          top: 0,
          zIndex: 10,
        }}
      >
        <div
          className="shell"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            paddingBlock: '0.7rem',
          }}
        >
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span
              aria-hidden
              style={{
                width: '1.9rem',
                height: '1.9rem',
                borderRadius: '9px',
                background: 'linear-gradient(140deg, var(--color-mint), var(--color-grape))',
                display: 'grid',
                placeItems: 'center',
                fontSize: '0.9rem',
              }}
            >
              ♪
            </span>
            <strong style={{ fontFamily: 'var(--font-display)', letterSpacing: '-0.02em' }}>
              SongPilot
            </strong>
          </Link>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            {isOwner && (
              <Link href="/dashboard/admin" className="btn btn--ghost btn--tiny" title="Alle Kanäle">
                Übersicht
              </Link>
            )}
            <Link
              href="/dashboard/setup"
              className="btn btn--ghost btn--tiny"
              title="Spotify verbinden, Overlay einrichten"
            >
              Einrichtung
            </Link>
            {channel.twitch_avatar_url && (
              <img
                src={channel.twitch_avatar_url}
                alt=""
                width={30}
                height={30}
                style={{ borderRadius: '50%' }}
              />
            )}
            <span style={{ fontSize: 'var(--step--1)', color: 'var(--color-ink-2)' }}>
              {channel.twitch_display_name}
            </span>
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="btn btn--ghost btn--tiny">
                Abmelden
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="shell" style={{ paddingBlock: '1.4rem 4rem' }}>
        {children}
      </main>

      <LivePoller intervalMs={6000} />
    </>
  );
}
