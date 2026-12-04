import { addBlockAction, removeBlockAction } from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import { describeEntry } from '@/lib/bot/block-rules';
import type { BlocklistRow, QueueItemRow, StatsPayload } from '@/lib/db/types';
import { formatDuration } from '@/lib/util/misc';

const KIND_LABEL: Record<string, string> = {
  track: 'Song',
  artist: 'Interpret',
  user: 'Zuschauer',
  word: 'Wortfilter',
};

/** Rueckmeldungen nach dem Anlegen einer Sperre (siehe addBlockAction). */
const BLOCK_HINTS: Record<string, string> = {
  nichtgefunden:
    'Dazu hat Spotify nichts gefunden – es wurde nichts gesperrt. Probier „Interpret – Titel“, einen Link oder einen Wortfilter.',
  spotify:
    'Zum Suchen eines Songs muss Spotify verbunden sein. Wortfilter und Zuschauer gehen auch ohne.',
};

export function BlocklistPanel({
  entries,
  status = null,
  prefix = '!',
}: {
  entries: BlocklistRow[];
  status?: string | null;
  prefix?: string;
}) {
  const hint = status ? BLOCK_HINTS[status] : undefined;

  return (
    <section className="panel" id="sperrliste">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Sperrliste</p>
          <h2>{entries.length} Einträge</h2>
        </div>
      </div>

      <div className="panel-body">
        <form action={addBlockAction} style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.85rem' }}>
          <select name="kind" defaultValue="track" aria-label="Art der Sperre" style={{ maxWidth: '9rem' }}>
            <option value="track">Song</option>
            <option value="artist">Interpret</option>
            <option value="word">Wortfilter</option>
            <option value="user">Zuschauer</option>
          </select>
          <input
            type="text"
            name="value"
            placeholder="Name oder Link"
            aria-label="Songname, Interpret, Wort oder Zuschauer"
            maxLength={200}
            required
          />
          <SubmitButton className="btn" title="Sperre hinzufügen">
            +
          </SubmitButton>
        </form>

        {hint && (
          <p
            className="badge badge--warn"
            role="status"
            style={{
              display: 'flex',
              padding: '0.5rem 0.75rem',
              marginBottom: '0.85rem',
              textTransform: 'none',
              letterSpacing: 0,
            }}
          >
            {hint}
          </p>
        )}

        {entries.length === 0 ? (
          <p className="empty">Nichts gesperrt.</p>
        ) : (
          <ul className="row-list">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="row"
                style={{ gridTemplateColumns: 'auto 1fr auto' }}
              >
                <span className="badge">{KIND_LABEL[entry.kind] ?? entry.kind}</span>
                <span className="row__title">{describeEntry(entry)}</span>
                <form action={removeBlockAction}>
                  <input type="hidden" name="id" value={entry.id} />
                  <SubmitButton className="btn btn--tiny btn--ghost" title="Sperre entfernen">
                    ✕
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}

        <p className="hint" style={{ marginTop: '0.8rem' }}>
          Song und Interpret sucht SongPilot bei Spotify – ein Name oder Link genügt. Ein gesperrter
          Song gilt für jede Veröffentlichung, nicht nur für eine Ausgabe. Im Chat geht das auch:{' '}
          <code>{prefix}srblock Songname</code> sperrt einen Song, <code>{prefix}srblock song</code>{' '}
          den laufenden, <code>{prefix}srblock artist Name</code> einen Interpreten.
        </p>
      </div>
    </section>
  );
}

export function StatsPanel({
  stats,
  history,
}: {
  stats: StatsPayload;
  history: QueueItemRow[];
}) {
  const totals = stats.totals;

  const cards = [
    { label: 'Requests', value: totals.requests },
    { label: 'Gespielt', value: totals.played },
    { label: 'Geskippt', value: totals.skipped },
    { label: 'Minuten', value: totals.minutes },
    { label: 'Wünscher', value: totals.unique_requesters },
  ];

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Letzte 30 Tage</p>
          <h2>Statistik</h2>
        </div>
      </div>

      <div className="panel-body" style={{ display: 'grid', gap: '1.1rem' }}>
        <div className="stat-grid">
          {cards.map((card) => (
            <div
              key={card.label}
              style={{
                padding: '0.7rem 0.8rem',
                borderRadius: '13px',
                background: 'oklch(100% 0 0 / 0.03)',
                border: '1px solid var(--color-line-soft)',
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-display)',
                  fontSize: 'var(--step-2)',
                  lineHeight: 1,
                }}
              >
                {card.value}
              </p>
              <p style={{ margin: '0.2rem 0 0', fontSize: '0.7rem', color: 'var(--color-ink-4)' }}>
                {card.label}
              </p>
            </div>
          ))}
        </div>

        <div className="dash-grid" style={{ gap: '1.1rem' }}>
          <div>
            <p className="eyebrow" style={{ marginBottom: '0.5rem' }}>
              Top-Wünscher
            </p>
            {stats.top_requesters.length === 0 ? (
              <p className="empty" style={{ padding: '0.6rem 0' }}>
                Noch keine Daten.
              </p>
            ) : (
              <ol style={{ margin: 0, paddingLeft: '1.1rem', fontSize: 'var(--step--1)' }}>
                {stats.top_requesters.map((entry) => (
                  <li key={entry.name} style={{ color: 'var(--color-ink-2)' }}>
                    {entry.name}{' '}
                    <span style={{ color: 'var(--color-ink-4)' }}>· {entry.plays}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div>
            <p className="eyebrow" style={{ marginBottom: '0.5rem' }}>
              Top-Songs
            </p>
            {stats.top_tracks.length === 0 ? (
              <p className="empty" style={{ padding: '0.6rem 0' }}>
                Noch keine Daten.
              </p>
            ) : (
              <ol style={{ margin: 0, paddingLeft: '1.1rem', fontSize: 'var(--step--1)' }}>
                {stats.top_tracks.map((entry) => (
                  <li key={`${entry.title}-${entry.artist}`} style={{ color: 'var(--color-ink-2)' }}>
                    {entry.title}{' '}
                    <span style={{ color: 'var(--color-ink-4)' }}>
                      · {entry.artist} · {entry.plays}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <div>
          <p className="eyebrow" style={{ marginBottom: '0.5rem' }}>
            Zuletzt gelaufen
          </p>
          {history.length === 0 ? (
            <p className="empty" style={{ padding: '0.6rem 0' }}>
              Noch nichts abgespielt.
            </p>
          ) : (
            <ul className="row-list">
              {history.map((item) => (
                <li key={item.id} className="row" style={{ gridTemplateColumns: '2.6rem 1fr auto' }}>
                  {item.album_image_url ? (
                    <img className="row__cover" src={item.album_image_url} alt="" width={42} height={42} />
                  ) : (
                    <span className="row__cover" aria-hidden />
                  )}
                  <span style={{ minWidth: 0 }}>
                    <span className="row__title">{item.track_name}</span>
                    <span className="row__meta">
                      {item.artist_names}
                      {item.requested_by_name ? ` · @${item.requested_by_name}` : ''}
                    </span>
                  </span>
                  <span className="row__meta" style={{ whiteSpace: 'nowrap' }}>
                    {item.status === 'skipped' ? 'geskippt' : formatDuration(item.duration_ms)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
