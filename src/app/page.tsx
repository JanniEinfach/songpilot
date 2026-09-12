import Link from 'next/link';

import { readSession } from '@/lib/auth';

const FEATURES = [
  {
    kicker: '01',
    title: 'Chat rein, Spotify raus',
    body:
      '!sr funktioniert mit Suchbegriff, "Artist - Titel" oder Spotify-Link. ' +
      'Der Song landet punktgenau vor Ende des laufenden Tracks in der Spotify-Queue.',
  },
  {
    kicker: '02',
    title: 'Queue, die du wirklich steuerst',
    body:
      'Spotify kann nichts aus der eigenen Queue entfernen. SongPilot hält die ' +
      'Reihenfolge selbst – deshalb funktionieren remove, vorziehen und leeren echt.',
  },
  {
    kicker: '03',
    title: 'Overlay in vier Varianten',
    body:
      'Card, Balken, Textzeile oder Queue-Liste. Transparent, mit Cover, ' +
      'Fortschritt und Wunsch-von-Anzeige. Als Browser-Quelle in OBS einfügen.',
  },
  {
    kicker: '04',
    title: 'Limits gegen Chaos',
    body:
      'Cooldown, Requests pro Zuschauer, Songlänge, Duplikate, Explicit-Filter, ' +
      'Sub-/VIP-Bonus, Sperrlisten für Songs, Artists und Zuschauer.',
  },
  {
    kicker: '05',
    title: 'Channel Points & Vote-Skip',
    body:
      'Belohnung einlösen statt Command tippen. Zuschauer können gemeinsam ' +
      'skippen, Mods sofort – per Chat oder Dashboard-Knopf.',
  },
  {
    kicker: '06',
    title: 'Mehrere Streamer, eine Instanz',
    body:
      'Jeder Kanal bekommt eigene Einstellungen, eigenes Overlay-Token und ' +
      'eigene Spotify-Verbindung. Alle Tokens verschlüsselt in Supabase.',
  },
];

const COMMANDS = [
  ['!sr <song>', 'Song wünschen'],
  ['!song', 'Was läuft gerade?'],
  ['!queue', 'Nächste Songs'],
  ['!mysongs', 'Eigene Wünsche'],
  ['!wrongsong', 'Letzten Wunsch zurücknehmen'],
  ['!voteskip', 'Gemeinsam skippen'],
  ['!skip', 'Mods: sofort skippen'],
  ['!sron / !sroff', 'Mods: Requests an/aus'],
];

export default async function LandingPage() {
  const session = await readSession();

  return (
    <main>
      {/* ---------------- Hero: bewusst asymmetrisch, kein zentrierter Standard-Held ------ */}
      <section className="shell" style={{ paddingBlock: 'clamp(3rem, 2rem + 6vw, 6.5rem)' }}>
        <div
          style={{
            display: 'grid',
            gap: 'clamp(2rem, 1rem + 4vw, 4rem)',
            gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 0.85fr)',
            alignItems: 'end',
          }}
          className="hero-grid"
        >
          <div>
            <p className="eyebrow">Twitch · Spotify · OBS</p>
            <h1 style={{ fontSize: 'var(--step-4)', marginBlock: '0.35em 0.5em' }}>
              Song-Requests,
              <br />
              <span style={{ color: 'var(--color-mint)' }}>die nicht im Weg stehen.</span>
            </h1>
            <p
              style={{
                maxWidth: '46ch',
                fontSize: 'var(--step-1)',
                color: 'var(--color-ink-2)',
                lineHeight: 1.5,
              }}
            >
              Dein Chat tippt <code style={{ fontFamily: 'var(--font-mono)' }}>!sr</code>, der Song
              landet in deiner Spotify-Queue und das Overlay zeigt live, was läuft – inklusive
              Wunsch-von-Namen.
            </p>

            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', marginTop: '2rem' }}>
              {session ? (
                <Link className="btn btn--primary" href="/dashboard">
                  Zum Dashboard
                </Link>
              ) : (
                <Link className="btn btn--twitch" href="/login">
                  Mit Twitch verbinden
                </Link>
              )}
              <a className="btn btn--ghost" href="#features">
                Was drin ist
              </a>
            </div>

            <p style={{ marginTop: '1.1rem', fontSize: '0.78rem', color: 'var(--color-ink-4)' }}>
              Benötigt Spotify Premium für die Wiedergabesteuerung.
            </p>
          </div>

          {/* Overlay-Vorschau als Objekt, nicht als Screenshot-Platzhalter */}
          <div
            className="panel"
            style={{
              padding: '1.1rem',
              transform: 'rotate(-1.4deg)',
              boxShadow: 'var(--shadow-deep)',
            }}
          >
            <p className="eyebrow" style={{ marginBottom: '0.8rem' }}>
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
                style={{
                  width: '4.4rem',
                  height: '4.4rem',
                  borderRadius: '12px',
                  background:
                    'linear-gradient(140deg, oklch(66% 0.2 300), oklch(72% 0.16 190))',
                }}
                aria-hidden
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
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-ink-3)' }}>
                  Daft Punk
                </p>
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
        </div>
      </section>

      {/* ---------------- Features als Bento mit unterschiedlichen Gewichten ------------- */}
      <section id="features" className="shell" style={{ paddingBottom: 'var(--section)' }}>
        <h2 style={{ fontSize: 'var(--step-2)', marginBottom: '1.4rem' }}>
          Alles, was ein Song-Request-Bot 2026 können muss
        </h2>

        <div
          style={{
            display: 'grid',
            gap: '0.9rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 19rem), 1fr))',
          }}
        >
          {FEATURES.map((feature, index) => (
            <article
              key={feature.kicker}
              className="panel"
              style={{
                padding: '1.25rem',
                // Rhythmus statt uniformem Grid: jede dritte Karte greift weiter.
                gridColumn: index % 3 === 0 ? 'span 1' : undefined,
              }}
            >
              <p className="eyebrow">{feature.kicker}</p>
              <h3 style={{ fontSize: 'var(--step-1)', marginBlock: '0.5rem 0.5rem' }}>
                {feature.title}
              </h3>
              <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
                {feature.body}
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------- Commands ------------------------------------------------------- */}
      <section className="shell" style={{ paddingBottom: 'var(--section)' }}>
        <div
          className="panel"
          style={{ padding: 'clamp(1.25rem, 1rem + 1.5vw, 2rem)' }}
        >
          <p className="eyebrow">Chat-Befehle</p>
          <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 1.2rem' }}>
            Kurz, tippbar, deutsch oder englisch
          </h2>

          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: '0.4rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 17rem), 1fr))',
            }}
          >
            {COMMANDS.map(([command, description]) => (
              <li
                key={command}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '0.7rem',
                  padding: '0.5rem 0.65rem',
                  borderRadius: '11px',
                  background: 'oklch(100% 0 0 / 0.025)',
                }}
              >
                <code
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.78rem',
                    color: 'var(--color-mint)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {command}
                </code>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-ink-3)' }}>
                  {description}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer
        className="shell"
        style={{
          paddingBottom: '3rem',
          display: 'flex',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
          fontSize: '0.78rem',
          color: 'var(--color-ink-4)',
        }}
      >
        <span>SongPilot · selbst gehostet auf Vercel + Supabase</span>
        <span>Kein offizielles Produkt von Twitch oder Spotify.</span>
      </footer>
    </main>
  );
}
