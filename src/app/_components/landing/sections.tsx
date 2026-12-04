import Link from 'next/link';

/** Karte im Bento-Raster. `wide` bekommt anderthalb Spalten. */
function Card({
  kicker,
  title,
  children,
  wide = false,
}: {
  kicker: string;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <article className={`panel ${wide ? 'bento--wide' : ''}`} style={{ padding: '1.2rem 1.25rem' }}>
      <p className="eyebrow">{kicker}</p>
      <h3 style={{ fontSize: 'var(--step-1)', marginBlock: '0.5rem 0.55rem' }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
        {children}
      </p>
    </article>
  );
}

/** Was den Streamer vor seinem eigenen Chat schützt. */
export function ControlSection() {
  return (
    <section id="kontrolle" className="shell" style={{ paddingBottom: 'var(--section)' }}>
      <p className="eyebrow">Kontrolle</p>
      <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 1.4rem', maxWidth: '24ch' }}>
        Dein Chat macht Musik – nicht, was er will
      </h2>

      <div className="bento">
        <Card kicker="Grenzen" title="Limits, die vorher greifen" wide>
          Cooldown pro Person, maximale Wünsche pro Zuschauer, Warteschlangenlänge, kürzeste und
          längste Songdauer, Dopplungssperre über einen Zeitraum deiner Wahl. Subs und VIPs
          bekommen auf Wunsch mehr Wünsche als der Rest.
        </Card>

        <Card kicker="Sperren" title="Was nie wieder laufen soll" wide>
          Sperrlisten für einzelne Songs, ganze Interpreten, Stichwörter im Titel und einzelne
          Zuschauer. Ein <code>!srblock Songname</code> im Chat genügt – gesperrt ist dann jede
          Veröffentlichung des Songs, und was davon schon wartet, fliegt aus der Queue.
        </Card>

        <Card kicker="Rollen" title="Wer überhaupt wünschen darf">
          Von „alle“ bis „nur Moderatoren“, abgestuft über Follower, Subs und VIPs. Getrennt
          einstellbar, ob offline gewünscht werden darf.
        </Card>

        <Card kicker="Vertraute" title="Mod-Rechte ohne Mod zu sein">
          Einzelne Zuschauer bekommen Zugriff auf Skip, Sperrlisten und Queue-Befehle – ohne dass
          du ihnen dein Schwert gibst. Sie können ihre Rechte nicht weitergeben.
        </Card>

        <Card kicker="Abstimmung" title="Vote-Skip statt Streit">
          Der Chat skippt gemeinsam, ab einer Stimmenzahl, die du festlegst. Moderatoren
          überspringen weiterhin sofort.
        </Card>
      </div>
    </section>
  );
}

/** Was im Stream sichtbar ist – und was nach dem Stream übrig bleibt. */
export function StageSection() {
  return (
    <section className="shell" style={{ paddingBottom: 'var(--section)' }}>
      <div className="dash-grid">
        <article className="panel" style={{ padding: 'clamp(1.25rem, 1rem + 1.5vw, 2rem)' }}>
          <p className="eyebrow">Auf dem Stream</p>
          <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 0.7rem' }}>
            Ein Overlay, vier Formen
          </h2>
          <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
            Karte, schmaler Balken, reine Textzeile oder Liste der nächsten Songs. Transparenter
            Hintergrund, Cover, Fortschritt und der Name dessen, der sich den Song gewünscht hat.
            Akzentfarbe und Breite stellst du mit Live-Vorschau ein, kopierst die URL und fügst sie
            in OBS als Browser-Quelle ein.
          </p>
          <p style={{ margin: '0.9rem 0 0', fontSize: '0.76rem', color: 'var(--color-ink-4)' }}>
            Feste Größe: das Overlay springt nicht, wenn ein Songtitel länger ist als der davor.
          </p>
        </article>

        <article className="panel" style={{ padding: 'clamp(1.25rem, 1rem + 1.5vw, 2rem)' }}>
          <p className="eyebrow">Nach dem Stream</p>
          <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 0.7rem' }}>
            Die Playlist des Abends
          </h2>
          <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
            Auf Wunsch landet jeder gewünschte Song automatisch in einer Spotify-Playlist – ohne
            Dopplungen, auf Wunsch eine neue pro Sendung. Dein Chat kann sie mit{' '}
            <code>!playlist</code> jederzeit abrufen.
          </p>
          <p style={{ margin: '0.9rem 0 0', fontSize: '0.76rem', color: 'var(--color-ink-4)' }}>
            So bleibt am Ende nicht nur eine geleerte Queue, sondern etwas zum Weiterhören.
          </p>
        </article>
      </div>
    </section>
  );
}

const COMMANDS: [string, string][] = [
  ['!sr <song>', 'Song wünschen'],
  ['!song', 'Was läuft gerade?'],
  ['!queue', 'Nächste Songs'],
  ['!mysongs', 'Eigene Wünsche'],
  ['!wrongsong', 'Letzten Wunsch zurücknehmen'],
  ['!voteskip', 'Gemeinsam skippen'],
  ['!playlist', 'Playlist des Streams'],
  ['!skip', 'Mods: sofort skippen'],
];

export function CommandsSection() {
  return (
    <section className="shell" style={{ paddingBottom: 'var(--section)' }}>
      <div className="panel" style={{ padding: 'clamp(1.25rem, 1rem + 1.5vw, 2rem)' }}>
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
              <span style={{ fontSize: '0.8rem', color: 'var(--color-ink-3)' }}>{description}</span>
            </li>
          ))}
        </ul>

        <p style={{ margin: '1rem 0 0', fontSize: '0.76rem', color: 'var(--color-ink-4)' }}>
          Über 50 Befehlsnamen inklusive deutscher Schreibweisen. Das Präfix kannst du ändern,
          falls ein anderer Bot im Kanal dieselben Befehle benutzt.
        </p>
      </div>
    </section>
  );
}

/**
 * Die Einrichtung ehrlich erklaeren.
 *
 * Diese Sektion beschoenigt die Spotify-Huerde bewusst nicht: wer sie erst nach
 * der Anmeldung entdeckt, fuehlt sich vorgefuehrt und ist weg. Wer sie vorher
 * liest, haelt sie fuer das, was sie ist - fuenf Minuten einmalig.
 */
export function SetupSection({ loggedIn }: { loggedIn: boolean }) {
  return (
    <section id="einrichtung" className="shell" style={{ paddingBottom: 'var(--section)' }}>
      <div
        className="panel"
        style={{
          padding: 'clamp(1.4rem, 1rem + 2vw, 2.5rem)',
          display: 'grid',
          gap: '1.4rem',
          borderColor: 'oklch(80% 0.17 165 / 0.25)',
        }}
      >
        <div>
          <p className="eyebrow">Einrichtung</p>
          <h2 style={{ fontSize: 'var(--step-2)', marginBlock: '0.5rem 0.7rem', maxWidth: '22ch' }}>
            Einmal fünf Minuten – dann nie wieder
          </h2>
          <p
            style={{
              margin: 0,
              maxWidth: '60ch',
              fontSize: 'var(--step--1)',
              color: 'var(--color-ink-3)',
              lineHeight: 1.65,
            }}
          >
            Spotify erlaubt fremden Apps nur 25 Nutzer. Statt dich auf eine Warteliste zu setzen,
            richtet SongPilot deinen eigenen Spotify-Zugang ein. Der Assistent zeigt dir jeden Wert
            kopierfertig an – du musst nichts abtippen und nichts verstehen. Dafür gilt für dich
            kein Limit, und deine Spotify-Daten laufen über deinen Zugang statt über meinen.
          </p>
        </div>

        <ol
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: '0.5rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))',
          }}
        >
          {[
            ['01', 'Mit Twitch anmelden'],
            ['02', 'Spotify-App anlegen', 'geführt, mit Kopierfeldern'],
            ['03', 'Spotify verbinden'],
            ['04', 'Overlay in OBS einfügen', 'optional'],
          ].map(([step, title, note]) => (
            <li
              key={step}
              style={{
                padding: '0.7rem 0.8rem',
                borderRadius: '13px',
                background: 'oklch(100% 0 0 / 0.03)',
                border: '1px solid var(--color-line-soft)',
              }}
            >
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.68rem',
                  color: 'var(--color-mint)',
                }}
              >
                {step}
              </span>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', fontWeight: 560 }}>{title}</p>
              {note && (
                <p style={{ margin: '0.15rem 0 0', fontSize: '0.7rem', color: 'var(--color-ink-4)' }}>
                  {note}
                </p>
              )}
            </li>
          ))}
        </ol>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <Link className={loggedIn ? 'btn btn--primary' : 'btn btn--twitch'} href={loggedIn ? '/dashboard/setup' : '/login'}>
            {loggedIn ? 'Einrichtung fortsetzen' : 'Kostenlos mit Twitch starten'}
          </Link>
          <Link className="btn btn--ghost" href="/hilfe">
            Was schiefgehen kann
          </Link>
          <span style={{ fontSize: '0.74rem', color: 'var(--color-ink-4)' }}>
            Spotify Premium nötig – das verlangt Spotify für die Wiedergabesteuerung, nicht ich.
          </span>
        </div>
      </div>
    </section>
  );
}
