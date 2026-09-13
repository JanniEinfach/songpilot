import { supportTiers, supportUrl } from '@/lib/support';

/**
 * Trinkgeld.
 *
 * Die Wortwahl ist keine Kosmetik, sondern der Unterschied zwischen einer
 * freiwilligen Zuwendung und einem Verkauf. Sobald ein Betrag an eine konkrete
 * Leistung gekoppelt ist - Freischaltung, Vorrang, Extras - ist es Entgelt,
 * mit allem was daran haengt. Deshalb halten wir hier drei Regeln ein:
 *
 *  1. Keine Gegenleistung. Kein Badge, keine Extras, keine Prioritaet.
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
        <p className="eyebrow">Trinkgeld</p>
        <h2
          style={{
            fontSize: compact ? 'var(--step-1)' : 'var(--step-2)',
            marginBlock: '0.45rem 0.5rem',
          }}
        >
          Ein Trinkgeld dalassen
        </h2>
        <p
          style={{
            margin: 0,
            maxWidth: '52ch',
            fontSize: 'var(--step--1)',
            color: 'var(--color-ink-3)',
          }}
        >
          Genau wie im Lokal: freiwillig, hinterher, und nur wenn es dir gefallen hat.
          SongPilot läuft vollständig ohne – ein Trinkgeld schaltet nichts frei und
          ändert für dich gar nichts. Es landet direkt bei mir und deckt Betrieb und
          Weiterentwicklung.
        </p>
      </div>

      {/* Eine Kachel je Stufe statt Knopf plus separater Erklaerliste: der
          Betrag stand sonst zweimal da, einmal im Knopf und einmal darunter. */}
      <div className="support-grid">
        {tiers.map((tier, index) => (
          <a key={tier.amount} className="support-tier" href={tier.href} {...LINK_PROPS}>
            <span className="support-tier__amount">{tier.amount} €</span>
            <span className="support-tier__label">{tier.label}</span>
            <span className="support-tier__note">{tier.note}</span>
            {index === 1 && <span className="support-tier__mark" aria-hidden />}
          </a>
        ))}
      </div>

      <div>
        <a className="btn btn--ghost btn--tiny" href={base} {...LINK_PROPS}>
          Anderer Betrag
        </a>
      </div>

      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
        Kein Kaufpreis, kein Abo, keine Gegenleistung – alle Funktionen bleiben für alle
        offen, mit und ohne Trinkgeld.
      </p>
    </section>
  );
}

/** Ein Wort fuer die Fusszeile - unaufdringlich, aber dauerhaft erreichbar. */
export function SupportLink() {
  const base = supportUrl();
  if (!base) return null;

  return (
    <a href={base} {...LINK_PROPS} style={{ textDecoration: 'underline' }}>
      Trinkgeld dalassen
    </a>
  );
}
