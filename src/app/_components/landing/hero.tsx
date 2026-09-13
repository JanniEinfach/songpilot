import Link from 'next/link';

import { OverlayPreview } from '@/app/_components/landing/overlay-preview';

/**
 * Hero.
 *
 * Die Kernaussage steht bewusst als Ergebnis da, nicht als Funktionsliste:
 * Wer von einem Tweet kommt, hat drei Sekunden und eine Frage - was macht das
 * Ding? Die Beweise kommen danach.
 */
export function Hero({ loggedIn }: { loggedIn: boolean }) {
  return (
    <section className="shell" style={{ paddingBlock: 'clamp(2.5rem, 2rem + 5vw, 6rem)' }}>
      <div className="hero-grid">
        <div>
          <p className="eyebrow">Twitch · Spotify · OBS</p>

          {/* Eigene Groesse statt --step-4: bei voller Groesse laeuft die
              Zeile "Dein Chat wuenscht" um und die Ueberschrift braucht fuenf
              Zeilen - der Knopf rutscht dann unter die Falz. */}
          <h1
            style={{
              fontSize: 'clamp(2.5rem, 1.5rem + 3.6vw, 4.3rem)',
              marginBlock: '0.3em 0.45em',
            }}
          >
            Dein Chat wünscht sich Songs.
            <br />
            {/* Geschuetztes Leerzeichen: sonst bleibt "ab." als einzelnes
                Wort in der letzten Zeile stehen. */}
            <span style={{ color: 'var(--color-mint)' }}>
              SongPilot spielt sie{'\u00a0'}ab.
            </span>
          </h1>

          <p
            style={{
              maxWidth: '48ch',
              fontSize: 'var(--step-1)',
              color: 'var(--color-ink-2)',
              lineHeight: 1.5,
              margin: 0,
            }}
          >
            Ein <code style={{ fontFamily: 'var(--font-mono)' }}>!sr</code> im Chat – und der Song
            landet punktgenau in deiner Spotify-Wiedergabe. Auch aus Apple-Music-, YouTube- oder
            SoundCloud-Links. Mit Overlay für OBS, Limits gegen Chaos und einer Queue, die du
            wirklich steuerst.
          </p>

          <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', marginTop: '2rem' }}>
            {loggedIn ? (
              <Link className="btn btn--primary" href="/dashboard">
                Zum Dashboard
              </Link>
            ) : (
              <Link className="btn btn--twitch" href="/login">
                Kostenlos mit Twitch starten
              </Link>
            )}
            <a className="btn btn--ghost" href="#ablauf">
              So läuft es ab
            </a>
          </div>

          <ul
            style={{
              listStyle: 'none',
              margin: '1.3rem 0 0',
              padding: 0,
              display: 'flex',
              gap: '0.4rem 1.2rem',
              flexWrap: 'wrap',
              fontSize: '0.76rem',
              color: 'var(--color-ink-4)',
            }}
          >
            <li>Kostenlos, ohne Konto bei Dritten</li>
            <li>Keine Installation</li>
            <li>Spotify Premium nötig</li>
          </ul>
        </div>

        <OverlayPreview />
      </div>
    </section>
  );
}
