import Link from 'next/link';

import { SiteFooter } from '@/app/_components/site-footer';

export const metadata = {
  title: 'Hilfe – häufige Stolpersteine',
  description:
    'Die häufigsten Probleme bei SongPilot und wie du sie selbst löst: kein aktives Gerät, Spotify-Limit, Overlay bleibt leer, Bot antwortet nicht.',
};

type Entry = {
  symptom: string;
  cause: string;
  fix: React.ReactNode;
};

/**
 * Bewusst nach Symptom sortiert, nicht nach Bauteil.
 * Wer ein Problem hat, weiss nicht, ob es an EventSub oder an Spotify liegt -
 * er weiss nur, was er sieht.
 */
const ENTRIES: Entry[] = [
  {
    symptom: '„Kein aktives Spotify-Gerät“',
    cause:
      'Spotify nimmt Steuerbefehle nur an, wenn irgendwo gerade abgespielt wird. Ein nur geöffneter Client reicht nicht.',
    fix: (
      <>
        Spiel in der Spotify-App einen beliebigen Song an – Handy, Desktop oder Web. Sobald die
        Wiedergabe einmal läuft, findet SongPilot das Gerät. Danach kannst du pausieren.
      </>
    ),
  },
  {
    symptom: '„User not registered in the Developer Dashboard“',
    cause:
      'Das ist Spotifys 25-Nutzer-Grenze für fremde Apps. Nicht dein Fehler und nichts, was sich auf deiner Seite einstellen lässt.',
    fix: (
      <>
        Leg dir in <Link href="/dashboard/setup" style={{ textDecoration: 'underline' }}>der
        Einrichtung</Link> eine eigene Spotify-App an. Das dauert etwa fünf Minuten, hebt das
        Limit vollständig auf und läuft danach über deinen eigenen Zugang.
      </>
    ),
  },
  {
    symptom: 'Der Bot antwortet nicht auf !sr',
    cause:
      'Meistens fehlt die Chat-Verbindung, seltener steht der Wunsch-Modus auf „aus“ oder ein anderer Bot benutzt denselben Befehl.',
    fix: (
      <>
        Im Dashboard unter <strong>Status</strong> muss „Twitch-Chat (EventSub)“ auf
        <em> aktiv</em> stehen. Wenn nicht: <strong>Chat-Verbindung reparieren</strong> klicken.
        Kollidiert der Befehl mit einem anderen Bot, stell in den Einstellungen ein anderes
        Präfix ein.
      </>
    ),
  },
  {
    symptom: 'Das Overlay bleibt leer oder schwarz',
    cause: 'In OBS fehlt die Größe oder der Hintergrund ist nicht transparent.',
    fix: (
      <>
        Browser-Quelle mit Breite 640 und Höhe 180 anlegen. Das Overlay ist von sich aus
        transparent – setz in OBS keinen eigenen Hintergrund darüber. Bleibt es leer, läuft
        gerade nichts: dann hilft die Einstellung „im Leerlauf ausblenden“ nicht, sondern genau
        das Gegenteil.
      </>
    ),
  },
  {
    symptom: 'Wünsche werden abgelehnt, obwohl ich live bin',
    cause:
      'Twitch meldet den Streamstart mit Verzögerung, oder eine Regel greift: Mindestrolle, Cooldown, Songlänge, Sperrliste.',
    fix: (
      <>
        Die Absage im Chat nennt immer den Grund. Steht dort „nicht live“, klick im Dashboard auf
        <strong> Aktualisieren</strong> – der Status wird dann sofort neu bei Twitch abgefragt.
        Dauerhaft lösen kannst du es mit der Einstellung „Wünsche auch offline erlauben“.
      </>
    ),
  },
  {
    symptom: 'Der falsche Song landet in der Queue',
    cause:
      'Bei einem Link aus YouTube, Apple Music oder SoundCloud sucht SongPilot den passenden Track in Spotify. Bei Live-Versionen und Remixen liegt er manchmal daneben.',
    fix: (
      <>
        Sicher ist ein Spotify-Link – der wird direkt übernommen, ohne Suche. Sonst hilft
        „Interpret – Titel“ statt nur des Titels. Mit <code>!wrongsong</code> nimmt der Zuschauer
        seinen letzten Wunsch selbst zurück.
      </>
    ),
  },
  {
    symptom: 'Songs werden gesammelt, aber nicht abgespielt',
    cause: 'Fast immer fehlt Spotify Premium. Die Wiedergabesteuerung ist bei Spotify kostenpflichtig.',
    fix: (
      <>
        Im Dashboard steht dein Tarif unter <strong>Status</strong>. Ohne Premium bleiben Queue,
        Overlay und Playlist nutzbar – nur das automatische Abspielen geht nicht.
      </>
    ),
  },
];

export default function HelpPage() {
  return (
    <main>
      <section className="shell" style={{ paddingBlock: 'clamp(2.5rem, 2rem + 3vw, 4.5rem)' }}>
        <p className="eyebrow">Hilfe</p>
        <h1 style={{ fontSize: 'var(--step-3)', marginBlock: '0.45rem 0.6rem' }}>
          Wenn etwas klemmt
        </h1>
        <p
          style={{
            maxWidth: '58ch',
            color: 'var(--color-ink-3)',
            fontSize: 'var(--step--1)',
            margin: 0,
          }}
        >
          Sieben Dinge gehen erfahrungsgemäß schief. Sechs davon liegen an Spotify oder OBS und
          sind in unter einer Minute behoben.
        </p>

        <div style={{ display: 'grid', gap: '0.7rem', marginTop: '2rem' }}>
          {ENTRIES.map((entry) => (
            <article key={entry.symptom} className="panel" style={{ padding: '1.1rem 1.25rem' }}>
              <h2 style={{ fontSize: 'var(--step-1)' }}>{entry.symptom}</h2>
              <p
                style={{
                  margin: '0.5rem 0 0.7rem',
                  fontSize: '0.78rem',
                  color: 'var(--color-ink-4)',
                }}
              >
                {entry.cause}
              </p>
              <p
                style={{
                  margin: 0,
                  fontSize: 'var(--step--1)',
                  color: 'var(--color-ink-2)',
                  lineHeight: 1.6,
                }}
              >
                {entry.fix}
              </p>
            </article>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '2rem' }}>
          <Link className="btn btn--primary" href="/dashboard/setup">
            Zur Einrichtung
          </Link>
          <Link className="btn btn--ghost" href="/">
            Zur Startseite
          </Link>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
