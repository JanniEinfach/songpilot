import Link from 'next/link';

import { CopyField } from '@/app/_components/copy-field';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import { saveByoSpotifyAction } from '@/app/dashboard/actions';
import { appUrl, hasPlatformSpotifyApp } from '@/env';
import { requireChannel } from '@/lib/auth';
import { spotifyRedirectUri } from '@/lib/spotify/oauth';
import { SetupStep } from '@/app/dashboard/setup/step';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Einrichten',
  robots: { index: false, follow: false },
};

/**
 * Gefuehrte Einrichtung.
 *
 * Hintergrund: Spotify laesst eine App im Development-Mode nur 25 Nutzer
 * bedienen, und jeder einzelne muesste per E-Mail freigeschaltet werden. Fuer
 * ein offenes Angebot ist das keine Grundlage. Deshalb ist der Normalweg die
 * eigene Spotify-App des Streamers - unbegrenzt, sofort, ohne Freigabe durch
 * uns. Die Huerde daran ist nicht die Technik, sondern dass man nicht weiss,
 * was wohin gehoert. Genau das loest diese Seite: jeder Wert steht kopierbar da.
 */
export default async function SetupPage() {
  const { channel, settings } = await requireChannel();

  const redirectUri = spotifyRedirectUri();
  const overlayUrl = `${appUrl()}/overlay/${channel.overlay_token}`;

  const hasOwnApp = Boolean(channel.spotify_client_id_enc);
  const spotifyConnected = Boolean(channel.spotify_refresh_token_enc);
  const premium = channel.spotify_product === 'premium';
  const platformApp = hasPlatformSpotifyApp();

  // Schritt 2 darf uebersprungen werden, solange eine Plattform-App existiert
  // und der Streamer noch in deren 25 Plaetze passt.
  const appStepDone = hasOwnApp;

  // Fortschritt ehrlich zaehlen. Frueher stand hier "4 von 4", obwohl Schritt 2
  // offen war - Schritt 4 wurde als erledigt mitgezaehlt, obwohl wir gar nicht
  // wissen koennen, ob das Overlay in OBS liegt. Eine Anzeige, die faelschlich
  // "fertig" meldet, ist schlimmer als gar keine.
  //
  // Schritt 2 gilt als erledigt, wenn entweder eine eigene App hinterlegt ist
  // oder die Verbindung ueber die Plattform-App nachweislich funktioniert -
  // dann war er schlicht nicht noetig.
  const appStepSettled = hasOwnApp || (platformApp && spotifyConnected);
  const steps = [true, appStepSettled, spotifyConnected];
  const done = steps.filter(Boolean).length;
  const allDone = done === steps.length;

  return (
    <div style={{ display: 'grid', gap: '0.9rem', maxWidth: '52rem' }}>
      <header style={{ display: 'grid', gap: '0.4rem' }}>
        <p className="eyebrow">
          {allDone ? 'Einrichtung · fertig' : `Einrichtung · ${done} von ${steps.length} erledigt`}
        </p>
        <h1 style={{ fontSize: 'var(--step-3)' }}>
          {allDone ? 'Alles verbunden' : 'In fünf Minuten sendebereit'}
        </h1>
        <p style={{ margin: 0, color: 'var(--color-ink-3)', fontSize: 'var(--step--1)' }}>
          {allDone
            ? 'Songwünsche funktionieren. Hier unten steht, was du sonst noch einrichten kannst.'
            : 'Jeder Wert unten ist kopierbar. Du musst nichts abtippen und nichts verstehen – nur einfügen.'}
        </p>
      </header>

      <SetupStep index={1} title="Twitch verbunden" done>
        <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
          Angemeldet als <strong>{channel.twitch_display_name}</strong>. SongPilot liest deinen
          Chat über die offizielle Twitch-Schnittstelle mit und antwortet dort.
        </p>
      </SetupStep>

      <SetupStep
        index={2}
        title="Eigene Spotify-App anlegen"
        done={appStepDone}
        optional={platformApp && !hasOwnApp}
      >
        <p style={{ marginTop: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
          Spotify erlaubt einer fremden App nur 25 Nutzer. Mit einer eigenen App gilt das
          Limit für dich nicht – und deine Spotify-Daten laufen über deinen eigenen Zugang,
          nicht über meinen.
          {platformApp && !hasOwnApp && (
            <>
              {' '}
              <strong style={{ color: 'var(--color-ink-2)' }}>
                Du kannst diesen Schritt zunächst überspringen
              </strong>{' '}
              und direkt zu Schritt 3 gehen. Wenn Spotify dich dort abweist, sind die 25 Plätze
              belegt – dann komm hierher zurück.
            </>
          )}
        </p>

        <ol
          style={{
            margin: '0.9rem 0 0',
            paddingLeft: '1.1rem',
            display: 'grid',
            gap: '0.75rem',
            fontSize: 'var(--step--1)',
            color: 'var(--color-ink-2)',
          }}
        >
          <li>
            <a
              className="btn btn--tiny"
              href="https://developer.spotify.com/dashboard/create"
              target="_blank"
              rel="noreferrer"
            >
              Spotify-Dashboard öffnen ↗
            </a>
            <span style={{ marginLeft: '0.5rem', color: 'var(--color-ink-4)' }}>
              Mit deinem normalen Spotify-Konto anmelden.
            </span>
          </li>

          <li>
            Name und Beschreibung frei wählen (z.&nbsp;B. „SongPilot für{' '}
            {channel.twitch_login}“).
          </li>

          <li>
            <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.35rem' }}>
              <CopyField
                label="Redirect URI – exakt so einfügen"
                value={redirectUri}
                hint="Im Spotify-Formular auf „Add“ klicken, sonst wird sie nicht gespeichert."
              />
            </div>
          </li>

          <li>
            Bei „Which API/SDKs are you planning to use?“ <strong>Web API</strong> ankreuzen,
            Bedingungen bestätigen, speichern.
          </li>

          <li>
            In den Einstellungen der neuen App auf <strong>„View client secret“</strong> klicken
            und beide Werte unten einfügen.
          </li>
        </ol>

        <form
          action={saveByoSpotifyAction}
          style={{ display: 'grid', gap: '0.6rem', marginTop: '1rem' }}
        >
          <div className="field">
            <label htmlFor="setup-id">Client ID</label>
            <input
              id="setup-id"
              name="spotify_client_id"
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder={hasOwnApp ? '•••• gespeichert' : '32 Zeichen, Buchstaben und Ziffern'}
            />
          </div>
          <div className="field">
            <label htmlFor="setup-secret">Client Secret</label>
            <input
              id="setup-secret"
              name="spotify_client_secret"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={hasOwnApp ? '•••• gespeichert' : 'nicht weitergeben'}
            />
            <span className="hint">
              Wird verschlüsselt gespeichert und nie an den Browser zurückgegeben.
            </span>
          </div>

          <div>
            <SubmitButton className="btn btn--primary">
              {hasOwnApp ? 'Zugangsdaten ersetzen' : 'Zugangsdaten speichern'}
            </SubmitButton>
            {hasOwnApp && (
              <span
                style={{
                  marginLeft: '0.6rem',
                  fontSize: '0.72rem',
                  color: 'var(--color-ink-4)',
                }}
              >
                Beide Felder leer lassen und speichern entfernt die eigene App wieder.
              </span>
            )}
          </div>
        </form>
      </SetupStep>

      <SetupStep index={3} title="Spotify verbinden" done={spotifyConnected}>
        {spotifyConnected ? (
          <div style={{ display: 'grid', gap: '0.6rem' }}>
            <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
              Verbunden als <strong>{channel.spotify_display_name ?? 'Spotify-Konto'}</strong>
              {hasOwnApp ? ' über deine eigene App.' : '.'}
            </p>
            {!premium && (
              <p className="badge badge--warn" style={{ textTransform: 'none', letterSpacing: 0 }}>
                Dein Konto meldet „{channel.spotify_product ?? 'unbekannt'}“. Zum Steuern der
                Wiedergabe verlangt Spotify Premium – ohne Premium kann SongPilot Wünsche zwar
                sammeln und anzeigen, aber nicht abspielen.
              </p>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '0.7rem' }}>
            <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
              Jetzt den Zugriff erlauben. Spotify fragt dich nach Wiedergabe- und
              Playlist-Rechten – beides braucht SongPilot zum Abspielen und für die
              Stream-Playlist.
            </p>
            <div>
              <a className="btn btn--primary" href="/api/auth/spotify/start">
                Spotify verbinden
              </a>
            </div>
            <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--color-ink-4)' }}>
              Fehlermeldung „User not registered in the Developer Dashboard“? Dann sind die 25
              Plätze belegt – leg in Schritt 2 eine eigene App an.
            </p>
          </div>
        )}
      </SetupStep>

      <SetupStep index={4} title="Overlay in OBS einbauen" done={false} optional>
        <div style={{ display: 'grid', gap: '0.7rem' }}>
          <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
            In OBS: <strong>Quellen → + → Browser</strong>, die URL einfügen, Breite 640,
            Höhe 180.
          </p>
          <CopyField
            label="Overlay-URL (geheim halten)"
            value={overlayUrl}
            hint="Wer diese URL hat, sieht deinen laufenden Song. Im Dashboard kannst du sie jederzeit neu erzeugen."
          />
          <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--color-ink-4)' }}>
            Layout, Farbe und Größe stellst du im Dashboard ein – mit Live-Vorschau.
          </p>
        </div>
      </SetupStep>

      <section className="panel" style={{ padding: '1.15rem 1.25rem', display: 'grid', gap: '0.7rem' }}>
        <div>
          <p className="eyebrow">Probe</p>
          <h2 style={{ fontSize: 'var(--step-1)', marginBlock: '0.4rem 0.3rem' }}>
            Der erste Wunsch
          </h2>
          <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
            Spotify auf irgendeinem Gerät starten (damit ein aktives Gerät existiert), dann in
            deinem Chat tippen:
          </p>
        </div>
        <code
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.9rem',
            color: 'var(--color-mint)',
            background: 'oklch(100% 0 0 / 0.04)',
            padding: '0.6rem 0.8rem',
            borderRadius: '11px',
          }}
        >
          {settings.command_prefix}sr Daft Punk - One More Time
        </code>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link className="btn btn--primary" href="/dashboard">
            Zum Dashboard
          </Link>
          <Link className="btn btn--ghost" href="/hilfe">
            Wenn etwas klemmt
          </Link>
        </div>
      </section>
    </div>
  );
}
