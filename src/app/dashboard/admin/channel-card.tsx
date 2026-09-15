import type { ChannelOverview } from '@/lib/db/admin';

/** Ein Kanal in der Betreiber-Uebersicht. */
export function ChannelCard({ channel }: { channel: ChannelOverview }) {
  const problems = collectProblems(channel);

  return (
    <section className="panel" style={{ padding: '1.1rem 1.25rem', display: 'grid', gap: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap' }}>
        {channel.avatarUrl && (
          <img src={channel.avatarUrl} alt="" width={32} height={32} style={{ borderRadius: '50%' }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontFamily: 'var(--font-display)' }}>{channel.displayName}</strong>
          <span style={{ color: 'var(--color-ink-4)', fontSize: '0.78rem' }}> @{channel.login}</span>
        </div>
        <a
          className="btn btn--tiny btn--ghost"
          href={`https://twitch.tv/${channel.login}`}
          target="_blank"
          rel="noreferrer"
        >
          Kanal ↗
        </a>
        <span className={`badge ${channel.isLive ? 'badge--ok' : ''}`}>
          <span className="dot" />
          {channel.isLive ? 'live' : 'offline'}
        </span>
      </div>

      {problems.length > 0 && (
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: '0.6rem 0.8rem',
            display: 'grid',
            gap: '0.25rem',
            borderRadius: '11px',
            background: 'oklch(68% 0.19 20 / 0.1)',
            border: '1px solid oklch(68% 0.19 20 / 0.3)',
            fontSize: '0.78rem',
            color: 'var(--color-ink-2)',
          }}
        >
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}

      <div
        style={{
          display: 'grid',
          gap: '0.3rem 1.2rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))',
          fontSize: '0.78rem',
        }}
      >
        <Row label="Chat (EventSub)" value={channel.eventsubReady ? 'aktiv' : 'fehlt'} bad={!channel.eventsubReady} />
        <Row
          label="Spotify"
          value={
            channel.spotifyConnected
              ? `${channel.spotifyName ?? 'verbunden'} · ${channel.spotifyProduct ?? '?'}${channel.ownSpotifyApp ? ' · eigene App' : ''}`
              : 'nicht verbunden'
          }
          bad={!channel.spotifyConnected}
        />
        <Row label="Requests" value={channel.settings?.enabled ? 'an' : 'AUS'} bad={channel.settings?.enabled === false} />
        <Row label="Explicit erlaubt" value={channel.settings?.allow_explicit ? 'ja' : 'nein'} />
        <Row label="Wer darf wünschen" value={channel.settings?.min_role ?? '–'} />
        <Row label="Modus" value={channel.settings?.queue_mode ?? '–'} />
        <Row label="Antworten" value={channel.settings?.reply_mode === 'silent' ? 'STILL' : 'im Chat'} bad={channel.settings?.reply_mode === 'silent'} />
        <Row label="Offline erlaubt" value={channel.settings?.offline_requests ? 'ja' : 'nein'} />
        <Row
          label="Songlänge"
          value={`${channel.settings?.min_song_seconds ?? 0}–${channel.settings?.max_song_seconds ?? 0} s`}
        />
        <Row label="Cooldown" value={`${channel.settings?.cooldown_seconds ?? 0} s`} />
        <Row label="Warteschlange" value={`${channel.queued} offen · ${channel.playedTotal} gespielt`} />
        <Row label="Letzter Wunsch" value={ago(channel.lastRequestAt)} />
        <Row label="Letzter Abgleich" value={ago(channel.lastSyncAt)} />
      </div>

      {channel.eventsubError && (
        <p className="badge badge--bad" style={{ textTransform: 'none', letterSpacing: 0 }}>
          {channel.eventsubError}
        </p>
      )}

      <details>
        <summary style={{ cursor: 'pointer', fontSize: '0.78rem', color: 'var(--color-ink-3)' }}>
          Abgelehnte Wünsche ({channel.rejections.length})
        </summary>

        {channel.rejections.length === 0 ? (
          <p style={{ margin: '0.6rem 0 0', fontSize: '0.76rem', color: 'var(--color-ink-4)' }}>
            Keine Ablehnungen in den letzten sieben Tagen. Wird erst seit dem Einbau
            aufgezeichnet – ältere Fälle fehlen.
          </p>
        ) : (
          <ul
            style={{
              listStyle: 'none',
              margin: '0.6rem 0 0',
              padding: 0,
              display: 'grid',
              gap: '0.35rem',
              fontSize: '0.74rem',
            }}
          >
            {channel.rejections.map((entry) => (
              <li
                key={entry.id}
                style={{
                  padding: '0.4rem 0.6rem',
                  borderRadius: '9px',
                  background: 'oklch(100% 0 0 / 0.03)',
                }}
              >
                <span style={{ color: 'var(--color-ink-4)', fontFamily: 'var(--font-mono)' }}>
                  {new Date(entry.created_at).toLocaleString('de-DE')}
                </span>
                {' · '}
                <strong>{entry.requested_by ?? 'unbekannt'}</strong>
                {': '}
                <code style={{ fontFamily: 'var(--font-mono)' }}>{entry.input}</code>
                <br />
                <span style={{ color: 'var(--color-rose)' }}>{entry.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}

function Row({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
      <span style={{ color: 'var(--color-ink-4)' }}>{label}</span>
      <span style={{ color: bad ? 'var(--color-rose)' : 'var(--color-ink-2)', textAlign: 'right' }}>
        {value}
      </span>
    </div>
  );
}

/** Nennt beim Namen, was diesen Kanal gerade am Arbeiten hindert. */
function collectProblems(channel: ChannelOverview): string[] {
  const problems: string[] = [];

  if (!channel.eventsubReady) {
    problems.push('Chat-Verbindung fehlt – der Bot sieht keine Befehle.');
  }
  if (!channel.spotifyConnected) {
    problems.push('Spotify nicht verbunden – jeder Wunsch wird abgelehnt.');
  } else if (channel.spotifyProduct && channel.spotifyProduct !== 'premium') {
    problems.push(`Spotify-Tarif "${channel.spotifyProduct}" – Wiedergabe steuern geht nur mit Premium.`);
  }
  if (channel.settings?.enabled === false) {
    problems.push('Song-Requests sind ausgeschaltet.');
  }
  if (channel.settings?.reply_mode === 'silent') {
    problems.push('Antworten stehen auf „still" – im Chat erscheint nichts.');
  }

  return problems;
}

function ago(value: string | null): string {
  if (!value) return 'nie';

  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 0) return '–';
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} min`;

  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `vor ${hours} h`;
  return `vor ${Math.floor(hours / 24)} Tagen`;
}
