const SERVICES = ['Spotify', 'Apple Music', 'YouTube', 'Deezer', 'SoundCloud', 'Tidal'];

function ChatLine({
  user,
  color,
  children,
}: {
  user: string;
  color: string;
  children: React.ReactNode;
}) {
  return (
    <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.7 }}>
      <span style={{ color, fontWeight: 640 }}>{user}</span>
      <span style={{ color: 'var(--color-ink-4)' }}>: </span>
      <span style={{ color: 'var(--color-ink-2)' }}>{children}</span>
    </p>
  );
}

/**
 * Der Ablauf in drei Schritten.
 *
 * Die wichtigste Sektion der Seite: Wer hier nicht versteht, was beim ersten
 * Befehl passiert, liest den Rest nicht mehr. Deshalb echter Chatverlauf statt
 * Symbolbildern - das ist die Oberflaeche, die der Besucher taeglich sieht.
 */
export function Flow() {
  return (
    <section id="ablauf" className="shell" style={{ paddingBottom: 'var(--section)' }}>
      <p className="eyebrow">Der Ablauf</p>
      <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 1.4rem', maxWidth: '20ch' }}>
        Drei Schritte, und niemand muss etwas lernen
      </h2>

      <div className="flow-grid">
        {/* 1 - Der Chat, so wie er wirklich aussieht */}
        <article className="panel" style={{ padding: '1.15rem 1.25rem', display: 'grid', gap: '0.8rem' }}>
          <span className="flow-num">1</span>
          <h3 style={{ fontSize: 'var(--step-1)' }}>Jemand wünscht sich etwas</h3>

          <div
            style={{
              display: 'grid',
              gap: '0.15rem',
              padding: '0.75rem 0.85rem',
              borderRadius: '13px',
              background: 'oklch(9% 0.015 278)',
              border: '1px solid var(--color-line-soft)',
            }}
          >
            <ChatLine user="lenaplays" color="oklch(72% 0.16 190)">
              <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-mint)' }}>
                !sr
              </code>{' '}
              blinding lights
            </ChatLine>
            <ChatLine user="marv_ok" color="oklch(75% 0.15 60)">
              <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-mint)' }}>
                !sr
              </code>{' '}
              <span style={{ color: 'var(--color-ink-4)' }}>music.apple.com/de/song/…</span>
            </ChatLine>
            <ChatLine user="SongPilot" color="oklch(66% 0.2 300)">
              ♪ <strong style={{ color: 'var(--color-ink)' }}>Blinding Lights</strong> – The
              Weeknd · Platz 2 · in ca. 3:40
            </ChatLine>
          </div>

          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-ink-4)' }}>
            Suchbegriff, „Interpret – Titel“ oder Link. Alternativ per Kanalpunkten, ganz ohne
            Befehl.
          </p>
        </article>

        {/* 2 - Die Übersetzung zwischen den Diensten */}
        <article className="panel" style={{ padding: '1.15rem 1.25rem', display: 'grid', gap: '0.8rem' }}>
          <span className="flow-num">2</span>
          <h3 style={{ fontSize: 'var(--step-1)' }}>SongPilot findet den Track</h3>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
            {SERVICES.map((service) => (
              <span key={service} className="badge" style={{ textTransform: 'none', letterSpacing: 0 }}>
                {service}
              </span>
            ))}
          </div>

          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
            Links fremder Dienste werden über deren öffentliche Schnittstellen aufgelöst und in
            Spotify wiedergefunden – anhand von Titel, Interpret und Spieldauer. Die Spieldauer
            entscheidet zuverlässig zwischen Original, Remix und Live-Fassung.
          </p>
        </article>

        {/* 3 - Das Ergebnis */}
        <article className="panel" style={{ padding: '1.15rem 1.25rem', display: 'grid', gap: '0.8rem' }}>
          <span className="flow-num">3</span>
          <h3 style={{ fontSize: 'var(--step-1)' }}>Er läuft – im richtigen Moment</h3>

          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
            SongPilot gibt immer nur den <em>nächsten</em> Song an Spotify weiter – der Rest der
            Warteschlange bleibt bei SongPilot. Deshalb lässt sie sich jederzeit ändern:
            entfernen, vorziehen, leeren – alles wirkt sofort.
          </p>

          <p
            style={{
              margin: 0,
              padding: '0.6rem 0.75rem',
              borderRadius: '11px',
              background: 'oklch(80% 0.17 165 / 0.08)',
              border: '1px solid oklch(80% 0.17 165 / 0.25)',
              fontSize: '0.76rem',
              color: 'var(--color-ink-2)',
            }}
          >
            Genau das können Bots nicht, die direkt in die Spotify-Queue schreiben: dort lässt
            sich nichts mehr entfernen oder umsortieren.
          </p>
        </article>
      </div>
    </section>
  );
}
