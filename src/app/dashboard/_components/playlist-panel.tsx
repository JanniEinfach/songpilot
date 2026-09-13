import {
  createPlaylistAction,
  linkPlaylistAction,
  togglePlaylistAction,
  togglePlaylistPerStreamAction,
  unlinkPlaylistAction,
} from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { defaultPlaylistName } from '@/lib/player/playlist';

/**
 * Stream-Playlist.
 *
 * Bewusst ein eigenes Panel statt eines Feldes im Einstellungsformular: die
 * Playlist wird hier tatsaechlich angelegt und verlinkt, das ist mehr als eine
 * Einstellung. Ausserdem soll man den Stand auf einen Blick sehen.
 */
export function PlaylistPanel({
  channel,
  settings,
  trackCount,
  spotifyConnected,
}: {
  channel: ChannelRow;
  settings: SettingsRow;
  trackCount: number;
  spotifyConnected: boolean;
}) {
  const linked = Boolean(settings.playlist_id);
  const collecting = linked && settings.playlist_enabled;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Sammeln</p>
          <h2>Stream-Playlist</h2>
        </div>
        <span className={`badge ${collecting ? 'badge--ok' : linked ? 'badge--warn' : ''}`}>
          <span className="dot" />
          {collecting ? 'sammelt' : linked ? 'pausiert' : 'keine'}
        </span>
      </div>

      <div className="panel-body" style={{ display: 'grid', gap: '0.9rem' }}>
        {!spotifyConnected && (
          <p className="badge badge--warn" style={{ textTransform: 'none', letterSpacing: 0 }}>
            Erst Spotify verbinden – die Playlist entsteht in deinem Spotify-Konto.
          </p>
        )}

        {linked ? (
          <>
            <div
              style={{
                display: 'grid',
                gap: '0.25rem',
                padding: '0.7rem 0.8rem',
                borderRadius: '13px',
                background: 'oklch(100% 0 0 / 0.03)',
                border: '1px solid var(--color-line-soft)',
              }}
            >
              <strong style={{ fontSize: 'var(--step--1)' }}>
                {settings.playlist_name ?? 'Playlist'}
              </strong>
              <span style={{ fontSize: '0.74rem', color: 'var(--color-ink-4)' }}>
                {trackCount} {trackCount === 1 ? 'Titel' : 'Titel'} gesammelt ·{' '}
                {settings.playlist_public ? 'öffentlich' : 'privat'}
              </span>
              {settings.playlist_url && (
                <a
                  href={settings.playlist_url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--color-mint)',
                    textDecoration: 'underline',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  In Spotify öffnen
                </a>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <form action={togglePlaylistAction}>
                <input type="hidden" name="value" value={collecting ? 'off' : 'on'} />
                <SubmitButton className={collecting ? 'btn' : 'btn btn--primary'}>
                  {collecting ? 'Sammeln pausieren' : 'Sammeln fortsetzen'}
                </SubmitButton>
              </form>

              <form action={createPlaylistAction}>
                <input type="hidden" name="public" value={settings.playlist_public ? 'on' : ''} />
                <SubmitButton
                  className="btn btn--ghost"
                  confirm="Neue Playlist anlegen? Die bisherige bleibt in Spotify erhalten, neue Wünsche landen aber in der neuen."
                >
                  Neue Playlist
                </SubmitButton>
              </form>

              <form action={unlinkPlaylistAction}>
                <SubmitButton
                  className="btn btn--danger btn--tiny"
                  confirm="Verknüpfung lösen? Die Playlist selbst bleibt in Spotify bestehen."
                >
                  Verknüpfung lösen
                </SubmitButton>
              </form>
            </div>
          </>
        ) : (
          <>
            <p className="hint" style={{ margin: 0 }}>
              Jeder angenommene Songwunsch landet automatisch in einer Spotify-Playlist –
              praktisch als Rückblick auf den Stream. Dubletten werden übersprungen.
            </p>

            <form action={createPlaylistAction} style={{ display: 'grid', gap: '0.6rem' }}>
              <div className="field">
                <label htmlFor="pl-name">Name der neuen Playlist</label>
                <input
                  id="pl-name"
                  name="name"
                  type="text"
                  defaultValue={defaultPlaylistName(channel, settings.playlist_per_stream)}
                  maxLength={100}
                />
              </div>

              <label className="switch-row">
                <input type="checkbox" name="public" />
                Öffentlich sichtbar (dann können Zuschauer sie abonnieren)
              </label>

              <SubmitButton className="btn btn--primary">Playlist anlegen</SubmitButton>
            </form>

            <details>
              <summary
                style={{ cursor: 'pointer', fontSize: 'var(--step--1)', color: 'var(--color-ink-3)' }}
              >
                Stattdessen eine vorhandene Playlist verwenden
              </summary>
              <form action={linkPlaylistAction} style={{ display: 'flex', gap: '0.4rem', marginTop: '0.7rem' }}>
                <input
                  type="text"
                  name="playlist"
                  placeholder="Playlist-Link oder ID"
                  aria-label="Playlist-Link"
                />
                <SubmitButton className="btn">Verknüpfen</SubmitButton>
              </form>
              <p className="hint" style={{ marginTop: '0.4rem' }}>
                Die Playlist muss deinem verbundenen Spotify-Konto gehören.
              </p>
            </details>
          </>
        )}

        <form action={togglePlaylistPerStreamAction}>
          <input type="hidden" name="value" value={settings.playlist_per_stream ? 'off' : 'on'} />
          <label className="switch-row" style={{ cursor: 'default' }}>
            <input type="checkbox" checked={settings.playlist_per_stream} readOnly />
            Pro Stream eine eigene Playlist anlegen
          </label>
          <div style={{ marginTop: '0.4rem' }}>
            <SubmitButton className="btn btn--tiny btn--ghost">
              {settings.playlist_per_stream ? 'ausschalten' : 'einschalten'}
            </SubmitButton>
          </div>
          <p className="hint" style={{ marginTop: '0.3rem' }}>
            Beim Streamstart entsteht dann automatisch eine frische Playlist mit Datum im Namen.
          </p>
        </form>

        <p className="hint" style={{ margin: 0 }}>
          Im Chat: <code>{settings.command_prefix}playlist</code> zeigt den Link.
          Mods: <code>{settings.command_prefix}playlistneu</code>,{' '}
          <code>{settings.command_prefix}playliston</code> /{' '}
          <code>{settings.command_prefix}playlistoff</code>.
        </p>
      </div>
    </section>
  );
}
