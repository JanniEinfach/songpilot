import { supportTiers, supportUrl } from '@/lib/support';

/**
 * "SongPilot unterstuetzen".
 *
 * Drei Regeln, die diese Komponente absichtlich einhaelt:
 *  1. Keine Gegenleistung. Kein Badge, keine Extras, keine Prioritaet - sonst
 *     waere es kein freiwilliger Beitrag mehr, sondern ein Verkauf.
 *  2. Niemals im Overlay. Was in OBS liegt, geht auf den Stream.
 *  3. Faellt vollstaendig weg, wenn SUPPORT_URL nicht gesetzt ist.
 */

const LINK_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;

export function SupportCard({ compact = false }: { compact?: boolean }) {
  const base = supportUrl();
  const tiers = supportTiers();
  if (!base) return null;

  return (
    <section
      className="panel"
      style={{
        padding: compact ? '1.05rem 1.15rem' : 'clamp(1.25rem, 1rem + 1.5vw, 2rem)',
        display: 'grid',
        gap: '0.9rem',
      }}
    >
      <div>
        <p className="eyebrow">Freiwillig</p>
        <h2
          style={{
            fontSize: compact ? 'var(--step-1)' : 'var(--step-2)',
            marginBlock: '0.45rem 0.5rem',
          }}
        >
          SongPilot unterstützen
        </h2>
        <p
          style={{
            margin: 0,
            maxWidth: '52ch',
            fontSize: 'var(--step--1)',
            color: 'var(--color-ink-3)',
          }}
        >
          SongPilot ist kostenlos und bleibt es. Wenn es dir Arbeit abnimmt, hilft ein Beitrag
          beim Betrieb und bei der Weiterentwicklung.
        </p>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {tiers.map((tier, index) => (
          <a
            key={tier.amount}
            className={`btn ${index === 1 ? 'btn--primary' : ''}`}
            href={tier.href}
            {...LINK_PROPS}
          >
            <span style={{ fontFamily: 'var(--font-mono)' }}>{tier.amount} €</span>
            <span style={{ opacity: 0.75, fontWeight: 500 }}>{tier.label}</span>
          </a>
        ))}
        <a className="btn btn--ghost" href={base} {...LINK_PROPS}>
          Anderer Betrag
        </a>
      </div>

      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: '0.2rem',
          fontSize: '0.74rem',
          color: 'var(--color-ink-4)',
        }}
      >
        {tiers.map((tier) => (
          <li key={tier.amount}>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-ink-3)' }}>
              {tier.amount} €
            </span>{' '}
            {tier.note}
          </li>
        ))}
      </ul>

      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
        Ohne Gegenleistung: alle Funktionen bleiben für alle offen, mit und ohne Beitrag.
      </p>
    </section>
  );
}

/** Ein Satz fuer die Fusszeile - unaufdringlich, aber dauerhaft erreichbar. */
export function SupportLink() {
  const base = supportUrl();
  if (!base) return null;

  return (
    <a href={base} {...LINK_PROPS} style={{ textDecoration: 'underline' }}>
      SongPilot unterstützen
    </a>
  );
}
