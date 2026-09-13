/**
 * Nachbau des OBS-Overlays als echtes Element - kein Screenshot.
 *
 * Grund: ein Bild altert, sobald sich das Overlay aendert, und laedt zusaetzlich.
 * Dieser Nachbau nutzt dieselben Design-Token wie das echte Overlay und bleibt
 * dadurch automatisch stimmig. Der leichte Winkel nimmt der Seite die
 * Katalog-Anmutung.
 */
export function OverlayPreview() {
  return (
    <div style={{ display: 'grid', gap: '0.75rem', alignContent: 'end' }}>
      <div
        className="panel"
        style={{
          padding: '1.05rem',
          transform: 'rotate(-1.4deg)',
          boxShadow: 'var(--shadow-deep)',
        }}
      >
        <p className="eyebrow" style={{ marginBottom: '0.75rem' }}>
          OBS Browser-Quelle
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '4.4rem 1fr',
            gap: '0.9rem',
            alignItems: 'center',
          }}
        >
          <div
            aria-hidden
            style={{
              width: '4.4rem',
              height: '4.4rem',
              borderRadius: '12px',
              background: 'linear-gradient(140deg, oklch(66% 0.2 300), oklch(72% 0.16 190))',
            }}
          />
          <div style={{ minWidth: 0 }}>
            <p
              style={{
                margin: 0,
                fontWeight: 620,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              One More Time
            </p>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-ink-3)' }}>Daft Punk</p>
            <p
              style={{
                margin: '0.35rem 0 0',
                fontSize: '0.72rem',
                color: 'var(--color-mint)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              Wunsch von @chatterin
            </p>
          </div>
        </div>

        <div
          style={{
            marginTop: '0.95rem',
            height: '3px',
            borderRadius: '99px',
            background: 'oklch(100% 0 0 / 0.12)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '38%',
              height: '100%',
              background: 'var(--color-mint)',
              borderRadius: '99px',
            }}
          />
        </div>
      </div>

      <p
        style={{
          margin: 0,
          paddingInline: '0.4rem',
          fontSize: '0.72rem',
          color: 'var(--color-ink-4)',
          textAlign: 'right',
        }}
      >
        Vier Layouts, freie Akzentfarbe, transparenter Hintergrund.
      </p>
    </div>
  );
}
