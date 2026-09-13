import {
  disconnectSpotifyAction,
  playbackAction,
  refreshStateAction,
  repairEventSubAction,
  saveByoSpotifyAction,
  skipAction,
  toggleEnabledAction,
} from '@/app/dashboard/actions';
import Link from 'next/link';

import { CopyField } from '@/app/_components/copy-field';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import type { ChannelRow, NowPlayingRow, QueueItemRow, SettingsRow } from '@/lib/db/types';
import { formatDuration } from '@/lib/util/misc';

const SPOTIFY_HINTS: Record<string, string> = {
  ok: 'Spotify verbunden.',
  denied: 'Du hast den Zugriff bei Spotify abgelehnt.',
  state: 'Die Verknüpfung konnte nicht verifiziert werden. Bitte nochmal versuchen.',
  token: 'Spotify hat kein Token ausgegeben. Zugangsdaten prüfen.',
  noapp: 'Noch keine Spotify-App hinterlegt – der Einrichtungs-Assistent führt dich durch.',
  nopremium: 'Achtung: Dieses Spotify-Konto ist kein Premium. Wiedergabesteuerung geht damit nicht.',
  error: 'Unerwarteter Fehler bei der Spotify-Verknüpfung.',
};

export function NowPlayingPanel({
  snapshot,
  playingItem,
  settings,
}: {
  snapshot: NowPlayingRow | null;
  playingItem: QueueItemRow | null;
  settings: SettingsRow;
}) {
  const hasTrack = Boolean(snapshot?.track_name);
  const progress =
    snapshot?.duration_ms && snapshot.duration_ms > 0
      ? Math.min(1, (snapshot.progress_ms ?? 0) / snapshot.duration_ms)
      : 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Jetzt läuft</p>
          <h2>{hasTrack ? snapshot?.track_name : 'Stille'}</h2>
        </div>
        <form action={toggleEnabledAction}>
          <input type="hidden" name="value" value={settings.enabled ? 'off' : 'on'} />
          <SubmitButton className={settings.enabled ? 'btn btn--primary' : 'btn'}>
            {settings.enabled ? 'Requests AN' : 'Requests AUS'}
          </SubmitButton>
        </form>
      </div>

      <div className="panel-body">
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '1rem' }}>
          {snapshot?.album_image_url ? (
            <img
              src={snapshot.album_image_url}
              alt=""
              width={92}
              height={92}
              style={{ borderRadius: '12px', objectFit: 'cover' }}
            />
          ) : (
            <div
              style={{
                width: 92,
                height: 92,
                borderRadius: '12px',
                background: 'var(--color-surface-3)',
              }}
              aria-hidden
            />
          )}

          <div style={{ minWidth: 0, display: 'grid', gap: '0.3rem', alignContent: 'center' }}>
            <p style={{ margin: 0, color: 'var(--color-ink-2)' }}>
              {snapshot?.artist_names ?? 'Kein Track im Spotify-Player'}
            </p>

            {(playingItem?.requested_by_name ?? snapshot?.requested_by_name) && (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-mint)' }}>
                Wunsch von @{playingItem?.requested_by_name ?? snapshot?.requested_by_name}
              </p>
            )}

            <div
              style={{
                height: '4px',
                borderRadius: '99px',
                background: 'oklch(100% 0 0 / 0.12)',
                overflow: 'hidden',
                marginTop: '0.3rem',
              }}
            >
              <div
                style={{
                  width: `${(progress * 100).toFixed(1)}%`,
                  height: '100%',
                  background: 'var(--color-mint)',
                }}
              />
            </div>

            <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--color-ink-4)' }}>
              {formatDuration(snapshot?.progress_ms ?? 0)} / {formatDuration(snapshot?.duration_ms ?? 0)}
              {snapshot?.device_name ? ` · ${snapshot.device_name}` : ''}
              {typeof snapshot?.volume_percent === 'number' ? ` · ${snapshot.volume_percent}%` : ''}
            </p>
          </div>
        </div>

        {snapshot?.error_message && (
          <p className="badge badge--warn" style={{ marginTop: '0.9rem', textTransform: 'none', letterSpacing: 0 }}>
            {snapshot.error_message}
          </p>
        )}

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '1rem' }}>
          <form action={skipAction}>
            <SubmitButton className="btn">Skip ⏭</SubmitButton>
          </form>
          <form action={playbackAction}>
            <input type="hidden" name="playing" value={snapshot?.is_playing ? 'false' : 'true'} />
            <SubmitButton className="btn">{snapshot?.is_playing ? 'Pause ⏸' : 'Play ▶'}</SubmitButton>
          </form>
          <form action={refreshStateAction}>
            <SubmitButton className="btn btn--ghost">Neu laden</SubmitButton>
          </form>
        </div>
      </div>
    </section>
  );
}

export function ConnectionPanel({
  channel,
  spotifyStatus,
  hasPlatformApp,
  hasBotAccount,
  botName,
  redirectUri,
}: {
  channel: ChannelRow;
  spotifyStatus: string | null;
  hasPlatformApp: boolean;
  hasBotAccount: boolean;
  /** Anzeigename des Bot-Accounts der Instanz, falls verbunden. */
  botName: string | null;
  /** Absolut, nicht relativ: der Wert wird 1:1 bei Spotify eingetragen. */
  redirectUri: string;
}) {
  const spotifyConnected = Boolean(channel.spotify_refresh_token_enc);
  const premium = channel.spotify_product === 'premium';
  const byo = Boolean(channel.spotify_client_id_enc);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Verbindungen</p>
          <h2>Status</h2>
        </div>
      </div>

      <div className="panel-body" style={{ display: 'grid', gap: '0.9rem' }}>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.45rem' }}>
          <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
            <span style={{ fontSize: 'var(--step--1)' }}>Twitch-Chat (EventSub)</span>
            <span className={`badge ${channel.eventsub_ready ? 'badge--ok' : 'badge--bad'}`}>
              <span className="dot" />
              {channel.eventsub_ready ? 'aktiv' : 'fehlt'}
            </span>
          </li>
          <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
            <span style={{ fontSize: 'var(--step--1)' }}>Spotify</span>
            <span className={`badge ${spotifyConnected ? 'badge--ok' : 'badge--bad'}`}>
              <span className="dot" />
              {spotifyConnected ? (channel.spotify_display_name ?? 'verbunden') : 'nicht verbunden'}
            </span>
          </li>
          {spotifyConnected && (
            <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
              <span style={{ fontSize: 'var(--step--1)' }}>Spotify-Tarif</span>
              <span className={`badge ${premium ? 'badge--ok' : 'badge--warn'}`}>
                <span className="dot" />
                {channel.spotify_product ?? 'unbekannt'}
              </span>
            </li>
          )}
          <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
            <span style={{ fontSize: 'var(--step--1)' }}>Stream</span>
            <span className={`badge ${channel.is_live ? 'badge--ok' : ''}`}>
              <span className="dot" />
              {channel.is_live ? 'live' : 'offline'}
            </span>
          </li>
          <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
            <span style={{ fontSize: 'var(--step--1)' }}>Antworten als</span>
            <span className={`badge ${hasBotAccount ? '' : 'badge--bad'}`}>
              <span className="dot" />
              {hasBotAccount ? (botName ?? 'Bot-Account') : 'kein Bot'}
            </span>
          </li>
        </ul>

        {!hasBotAccount && (
          <p
            className="badge badge--bad"
            style={{ textTransform: 'none', letterSpacing: 0, display: 'block', padding: '0.6rem 0.8rem' }}
          >
            Es ist kein Bot-Account verbunden – SongPilot antwortet deshalb nicht im Chat.
            Wünsche werden weiter angenommen und im Overlay angezeigt.
          </p>
        )}

        {channel.eventsub_error && (
          <p className="badge badge--bad" style={{ textTransform: 'none', letterSpacing: 0 }}>
            {channel.eventsub_error}
          </p>
        )}

        {spotifyStatus && SPOTIFY_HINTS[spotifyStatus] && (
          <p
            className={`badge ${spotifyStatus === 'ok' ? 'badge--ok' : 'badge--warn'}`}
            style={{ textTransform: 'none', letterSpacing: 0 }}
          >
            {SPOTIFY_HINTS[spotifyStatus]}
          </p>
        )}

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {spotifyConnected ? (
            <>
              <a className="btn btn--ghost" href="/api/auth/spotify/start">
                Spotify neu verbinden
              </a>
              <form action={disconnectSpotifyAction}>
                <SubmitButton className="btn btn--danger" confirm="Spotify wirklich trennen?">
                  Trennen
                </SubmitButton>
              </form>
            </>
          ) : (
            <a className="btn btn--primary" href="/api/auth/spotify/start">
              Spotify verbinden
            </a>
          )}

          {!channel.eventsub_ready && (
            <form action={repairEventSubAction}>
              <SubmitButton className="btn">Chat-Verbindung reparieren</SubmitButton>
            </form>
          )}
        </div>

        {/* Eigene Spotify-App. Fuer neue Kanaele ist das der Normalweg, weil
            Spotifys Development-Mode nur 25 Nutzer der Plattform-App zulaesst.
            Deshalb steht der Assistent vorne und das Formular dahinter. */}
        {!spotifyConnected && (
          <Link
            className="btn btn--primary"
            href="/dashboard/setup"
            style={{ justifyContent: 'space-between' }}
          >
            <span>Einrichtung öffnen</span>
            <span aria-hidden style={{ opacity: 0.7 }}>→</span>
          </Link>
        )}

        <details style={{ marginTop: '0.3rem' }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}>
            Eigene Spotify-App {byo ? '(aktiv)' : hasPlatformApp ? '(optional)' : '(erforderlich)'}
          </summary>

          <div style={{ display: 'grid', gap: '0.7rem', marginTop: '0.8rem' }}>
            <p className="hint" style={{ margin: 0 }}>
              Spotify erlaubt einer App im Development-Mode nur 25 Nutzer. Mit eigenen
              Zugangsdaten aus dem{' '}
              <a
                href="https://developer.spotify.com/dashboard"
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'underline' }}
              >
                Spotify-Dashboard
              </a>{' '}
              gilt das Limit für dich nicht. Schritt für Schritt erklärt die{' '}
              <Link href="/dashboard/setup" style={{ textDecoration: 'underline' }}>
                Einrichtung
              </Link>
              .
            </p>

            <CopyField
              label="Redirect URI (bei Spotify eintragen)"
              value={redirectUri}
              hint="Muss exakt übereinstimmen – im Spotify-Formular auf „Add“ klicken."
            />

            <form action={saveByoSpotifyAction} style={{ display: 'grid', gap: '0.6rem' }}>
              <div className="field">
                <label htmlFor="byo-id">Client ID</label>
                <input
                  id="byo-id"
                  name="spotify_client_id"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={byo ? '•••• gespeichert' : ''}
                />
              </div>
              <div className="field">
                <label htmlFor="byo-secret">Client Secret</label>
                <input
                  id="byo-secret"
                  name="spotify_client_secret"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={byo ? '•••• gespeichert' : ''}
                />
              </div>

              <SubmitButton className="btn">
                {byo ? 'Zugangsdaten ersetzen (beide leer = entfernen)' : 'Zugangsdaten speichern'}
              </SubmitButton>
            </form>
          </div>
        </details>
      </div>
    </section>
  );
}
