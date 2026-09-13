import { SiteFooter } from '@/app/_components/site-footer';
import { appUrl } from '@/env';

// Die Anbieterangaben kommen aus Umgebungsvariablen. Ohne dieses Flag wuerde
// Next die Seite beim Build einfrieren - ein spaeter nachgetragenes
// Impressum erschiene dann erst nach dem naechsten Deployment.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Impressum & Datenschutz',
  description: 'Anbieterkennzeichnung und Datenschutzhinweise für SongPilot.',
};

/**
 * Impressum und Datenschutz.
 *
 * Die Angaben zur Person stehen bewusst NICHT im Code, sondern in
 * Umgebungsvariablen - erfundene Adressdaten waeren schlimmer als fehlende.
 * Fehlen sie, sagt die Seite das offen, statt eine Rechtssicherheit
 * vorzutaeuschen, die es nicht gibt:
 *
 *   LEGAL_NAME     Vor- und Nachname des Betreibers
 *   LEGAL_ADDRESS  ladungsfaehige Anschrift, Zeilen mit | getrennt
 *   LEGAL_EMAIL    Kontaktadresse
 */

function legalField(name: string): string | null {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : null;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'grid', gap: '0.55rem' }}>
      <h2 style={{ fontSize: 'var(--step-1)' }}>{title}</h2>
      <div
        style={{
          fontSize: 'var(--step--1)',
          color: 'var(--color-ink-3)',
          lineHeight: 1.65,
          display: 'grid',
          gap: '0.55rem',
        }}
      >
        {children}
      </div>
    </section>
  );
}

export default function LegalPage() {
  const name = legalField('LEGAL_NAME');
  const address = legalField('LEGAL_ADDRESS');
  const email = legalField('LEGAL_EMAIL');
  const complete = Boolean(name && address && email);

  return (
    <main>
      <section
        className="shell"
        style={{ paddingBlock: 'clamp(2.5rem, 2rem + 3vw, 4.5rem)', maxWidth: '48rem' }}
      >
        <p className="eyebrow">Rechtliches</p>
        <h1 style={{ fontSize: 'var(--step-3)', marginBlock: '0.45rem 1.8rem' }}>
          Impressum &amp; Datenschutz
        </h1>

        <div style={{ display: 'grid', gap: '2rem' }}>
          <Section title="Anbieter">
            {complete ? (
              <address style={{ fontStyle: 'normal' }}>
                {name}
                <br />
                {address?.split('|').map((line) => (
                  <span key={line}>
                    {line.trim()}
                    <br />
                  </span>
                ))}
                <a href={`mailto:${email}`} style={{ textDecoration: 'underline' }}>
                  {email}
                </a>
              </address>
            ) : (
              <p
                className="badge badge--warn"
                style={{ textTransform: 'none', letterSpacing: 0, display: 'block', padding: '0.7rem 0.9rem' }}
              >
                Die Anbieterangaben sind noch nicht hinterlegt. Solange hier keine
                ladungsfähige Anschrift steht, darf dieses Angebot nicht öffentlich beworben
                werden (§ 5 DDG). Zu setzen sind die Umgebungsvariablen{' '}
                <code>LEGAL_NAME</code>, <code>LEGAL_ADDRESS</code> und <code>LEGAL_EMAIL</code>.
              </p>
            )}
          </Section>

          <Section title="Was SongPilot speichert">
            <p style={{ margin: 0 }}>
              Für jeden verbundenen Kanal werden gespeichert: Twitch-Benutzername, Anzeigename,
              Twitch-Benutzer-ID und Profilbild-Adresse, die Zugangstoken für Twitch und
              Spotify, dein Spotify-Anzeigename und Tarif sowie deine Einstellungen.
            </p>
            <p style={{ margin: 0 }}>
              Zu jedem Songwunsch werden Titel, Interpret, Zeitpunkt sowie Anzeigename und
              Twitch-ID des Wünschenden gespeichert. Das ist nötig, damit Limits, Cooldowns und
              <code> !wrongsong</code> überhaupt funktionieren können.
            </p>
            <p style={{ margin: 0 }}>
              Zugangstoken liegen verschlüsselt (AES-256-GCM) in der Datenbank. Sie werden nie
              an den Browser ausgeliefert und nie an Dritte weitergegeben.
            </p>
          </Section>

          <Section title="Wer sonst Daten verarbeitet">
            <p style={{ margin: 0 }}>
              Betrieb der Anwendung: Vercel Inc. · Datenbank: Supabase Inc. · Chat und
              Anmeldung: Twitch (Amazon) · Wiedergabe: Spotify AB. Beim Auflösen von Links
              werden je nach Dienst Apple, YouTube, Deezer oder SoundCloud abgefragt – dabei
              wird ausschließlich die öffentliche Kennung des Titels übermittelt, keine Angaben
              zur Person.
            </p>
          </Section>

          <Section title="Rechtsgrundlage und Dauer">
            <p style={{ margin: 0 }}>
              Verarbeitet wird zur Erfüllung des Nutzungsverhältnisses (Art. 6 Abs. 1 lit. b
              DSGVO) sowie auf Grundlage berechtigter Interessen am Missbrauchsschutz (lit. f).
              Songwünsche und Verlaufsdaten werden automatisch nach 60 Tagen gelöscht.
            </p>
          </Section>

          <Section title="Deine Rechte">
            <p style={{ margin: 0 }}>
              Du kannst Auskunft, Berichtigung, Löschung und Datenübertragbarkeit verlangen und
              dich bei einer Aufsichtsbehörde beschweren. Die Spotify-Verbindung trennst du
              jederzeit selbst im Dashboard; damit werden die gespeicherten Spotify-Token
              gelöscht. Für die vollständige Löschung deines Kanals genügt eine Nachricht
              {email ? (
                <>
                  {' '}
                  an{' '}
                  <a href={`mailto:${email}`} style={{ textDecoration: 'underline' }}>
                    {email}
                  </a>
                </>
              ) : (
                ' an den Anbieter'
              )}
              .
            </p>
          </Section>

          <Section title="Cookies">
            <p style={{ margin: 0 }}>
              Es wird genau ein Cookie gesetzt: <code>sp_session</code>, ein signiertes
              Anmeldekennzeichen mit 30 Tagen Laufzeit. Kein Tracking, keine Analyse, keine
              Werbenetzwerke. Deshalb gibt es hier auch kein Einwilligungsbanner.
            </p>
          </Section>

          <Section title="Haftung und Musikrechte">
            <p style={{ margin: 0 }}>
              SongPilot ist ein kostenloses, privat betriebenes Werkzeug ohne Zusicherung von
              Verfügbarkeit. Ob Musik in deinem Stream gespielt werden darf, richtet sich nach
              deinen Vereinbarungen mit Twitch, Spotify und den Rechteinhabern – dafür bist
              allein du verantwortlich. SongPilot steht in keiner Verbindung zu Twitch, Spotify
              oder Apple.
            </p>
          </Section>

          <Section title="Trinkgeld">
            <p style={{ margin: 0 }}>
              Beträge über den Trinkgeld-Knopf sind freiwillige Zuwendungen ohne
              Gegenleistung. Sie sind kein Kaufpreis und kein Abonnement, schalten keine
              Funktionen frei und begründen keinen Anspruch auf Support, Wartung oder
              Verfügbarkeit. Es entsteht dadurch kein Vertragsverhältnis. Eine
              Spendenquittung kann nicht ausgestellt werden.
            </p>
          </Section>
        </div>

        <p style={{ marginTop: '2.5rem', fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
          Gilt für {appUrl().replace(/^https?:\/\//, '')}. Kein Ersatz für eine
          Rechtsberatung.
        </p>
      </section>

      <SiteFooter />
    </main>
  );
}
