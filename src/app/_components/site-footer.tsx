import Link from 'next/link';

import { SupportLink } from '@/app/_components/support';

/** Fusszeile der oeffentlichen Seiten. Nicht im Dashboard, nicht im Overlay. */
export function SiteFooter() {
  return (
    <footer
      className="shell"
      style={{
        paddingBlock: '2rem 3rem',
        marginTop: 'var(--section)',
        borderTop: '1px solid var(--color-line-soft)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: '1rem 1.4rem',
        flexWrap: 'wrap',
        fontSize: '0.78rem',
        color: 'var(--color-ink-4)',
      }}
    >
      <nav
        aria-label="Fußzeile"
        style={{ display: 'flex', gap: '1.1rem', flexWrap: 'wrap', alignItems: 'baseline' }}
      >
        <Link href="/" style={{ fontWeight: 600, color: 'var(--color-ink-3)' }}>
          SongPilot
        </Link>
        <Link href="/hilfe" style={{ textDecoration: 'underline' }}>
          Hilfe
        </Link>
        <Link href="/rechtliches" style={{ textDecoration: 'underline' }}>
          Impressum &amp; Datenschutz
        </Link>
        <SupportLink />
      </nav>

      <span style={{ maxWidth: '38ch' }}>
        Kein offizielles Produkt von Twitch, Spotify oder Apple. Für die Musikrechte deines
        Streams bist du selbst verantwortlich.
      </span>
    </footer>
  );
}
