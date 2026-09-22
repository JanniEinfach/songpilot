import { supportUrl } from '@/lib/support';

/**
 * Trinkgeld - ein Knopf, direkt zum Zahlungslink.
 *
 * Bewusst ohne Betragsstufen. Vorschlaege wie "3 EUR / 7 EUR / 15 EUR" sehen
 * nach Preisliste aus, und genau dieser Eindruck macht aus einer freiwilligen
 * Zuwendung ein Entgelt. Wie viel es ist, entscheidet man drueben selbst.
 *
 * Zwei weitere Regeln, die diese Komponente einhaelt:
 *  1. Keine Gegenleistung. Kein Badge, keine Extras, keine Prioritaet.
 *  2. Niemals im Overlay. Was in OBS liegt, geht auf den Stream.
 * Ohne SUPPORT_URL faellt sie rueckstandslos weg.
 */

const LINK_PROPS = { target: '_blank', rel: 'noopener noreferrer' } as const;

export function SupportCard({ compact = false }: { compact?: boolean }) {
  const base = supportUrl();
  if (!base) return null;

  return (
    <section
      className="panel"
      style={{
        padding: compact ? '1.05rem 1.15rem' : 'clamp(1.25rem, 1rem + 1.5vw, 2rem)',
        display: 'grid',
        gap: '0.85rem',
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
          ändert für dich gar nichts.
        </p>
      </div>

      <div>
        <a className="btn btn--primary" href={base} {...LINK_PROPS}>
          Trinkgeld geben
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
