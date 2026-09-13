/** Ein nummerierter Schritt des Einrichtungs-Assistenten. */
export function SetupStep({
  index,
  title,
  done,
  optional = false,
  children,
}: {
  index: number;
  title: string;
  done: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className="panel"
      style={{
        padding: '1.15rem 1.25rem',
        // Erledigtes tritt zurueck, ohne zu verschwinden: man soll sehen,
        // was man schon geschafft hat, aber nicht davon abgelenkt werden.
        borderColor: done ? 'oklch(80% 0.17 165 / 0.35)' : 'var(--color-line-soft)',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'auto 1fr auto',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '0.85rem',
        }}
      >
        <span
          aria-hidden
          style={{
            width: '1.85rem',
            height: '1.85rem',
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.78rem',
            fontWeight: 600,
            color: done ? 'oklch(16% 0.04 165)' : 'var(--color-ink-3)',
            background: done ? 'var(--color-mint)' : 'oklch(100% 0 0 / 0.05)',
            border: done ? 'none' : '1px solid var(--color-line)',
          }}
        >
          {done ? '✓' : index}
        </span>

        <h2 style={{ fontSize: 'var(--step-1)' }}>{title}</h2>

        {optional && <span className="badge">optional</span>}
        {done && !optional && (
          <span className="badge badge--ok">
            <span className="dot" />
            fertig
          </span>
        )}
      </div>

      {children}
    </section>
  );
}
