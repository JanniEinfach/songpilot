import {
  addSongAction,
  clearQueueAction,
  promoteQueueItemAction,
  removeQueueItemAction,
} from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import type { QueueItemRow } from '@/lib/db/types';
import { formatDuration, formatWait } from '@/lib/util/misc';

const SOURCE_LABEL: Record<string, string> = {
  chat: 'Chat',
  channel_points: 'Punkte',
  dashboard: 'Manuell',
  api: 'API',
};

export function QueuePanel({
  items,
  aheadMs,
}: {
  items: QueueItemRow[];
  /** Restzeit des laufenden Tracks, damit die Wartezeit realistisch ist. */
  aheadMs: number;
}) {
  let cumulative = aheadMs;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Warteschlange</p>
          <h2>
            {items.length} {items.length === 1 ? 'Song' : 'Songs'}
          </h2>
        </div>

        {items.length > 0 && (
          <form action={clearQueueAction}>
            <SubmitButton className="btn btn--danger btn--tiny" confirm="Ganze Queue leeren?">
              Leeren
            </SubmitButton>
          </form>
        )}
      </div>

      <div className="panel-body">
        <form
          action={addSongAction}
          style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.85rem' }}
        >
          <input
            type="text"
            name="query"
            placeholder="Song manuell einreihen (Suche oder Spotify-Link)"
            aria-label="Song manuell einreihen"
          />
          <SubmitButton className="btn btn--primary">+</SubmitButton>
        </form>

        {items.length === 0 ? (
          <p className="empty">Nichts in der Queue. Der Chat ist dran. 🎤</p>
        ) : (
          <ol className="row-list">
            {items.map((item, index) => {
              const waitMs = cumulative;
              cumulative += item.duration_ms;

              return (
                <li key={item.id} className="row">
                  <span className="row__index">{index + 1}</span>

                  {item.album_image_url ? (
                    <img className="row__cover" src={item.album_image_url} alt="" width={42} height={42} />
                  ) : (
                    <span className="row__cover" aria-hidden />
                  )}

                  <span style={{ minWidth: 0 }}>
                    <span className="row__title">
                      {item.track_name}
                      {item.status === 'pushed' && (
                        <span
                          style={{
                            marginLeft: '0.4rem',
                            fontSize: '0.66rem',
                            color: 'var(--color-mint)',
                            fontFamily: 'var(--font-mono)',
                          }}
                        >
                          NÄCHSTER
                        </span>
                      )}
                    </span>
                    <span className="row__meta">
                      {item.artist_names} · {formatDuration(item.duration_ms)} ·{' '}
                      {item.requested_by_name ? `@${item.requested_by_name}` : SOURCE_LABEL[item.source]} ·
                      in {formatWait(waitMs)}
                      {item.priority > 0 ? ' · ⭐' : ''}
                    </span>
                  </span>

                  <span className="row__actions">
                    {item.status === 'queued' && index > 0 && (
                      <form action={promoteQueueItemAction}>
                        <input type="hidden" name="itemId" value={item.id} />
                        <SubmitButton className="btn btn--tiny btn--ghost" title="Nach vorne holen">
                          ↑
                        </SubmitButton>
                      </form>
                    )}
                    <form action={removeQueueItemAction}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <SubmitButton className="btn btn--tiny btn--danger" title="Entfernen">
                        ✕
                      </SubmitButton>
                    </form>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
