import { addTrustedAction, removeTrustedAction } from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import type { TrustedUser } from '@/lib/db/trust';

/**
 * Vertraute: Zuschauer, die die Mod-Befehle nutzen dürfen, ohne auf Twitch
 * Moderator zu sein.
 */
export function TrustedPanel({
  users,
  prefix,
}: {
  users: TrustedUser[];
  prefix: string;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Rechte</p>
          <h2>Vertraute</h2>
        </div>
        <span className="badge">{users.length}</span>
      </div>

      <div className="panel-body">
        <p className="hint" style={{ marginTop: 0 }}>
          Diese Zuschauer dürfen die Mod-Befehle von SongPilot nutzen –{' '}
          <code>{prefix}skip</code>, <code>{prefix}clearqueue</code>,{' '}
          <code>{prefix}srblock</code> und so weiter. Twitch-Moderationsrechte bekommen sie
          dadurch <strong>nicht</strong>.
        </p>

        <form
          action={addTrustedAction}
          style={{ display: 'flex', gap: '0.4rem', marginBlock: '0.85rem' }}
        >
          <input
            type="text"
            name="login"
            placeholder="Twitch-Name"
            aria-label="Twitch-Name freischalten"
            autoComplete="off"
          />
          <SubmitButton className="btn">Freischalten</SubmitButton>
        </form>

        {users.length === 0 ? (
          <p className="empty">Niemand zusätzlich freigeschaltet.</p>
        ) : (
          <ul className="row-list">
            {users.map((user) => (
              <li
                key={user.twitch_user_id}
                className="row"
                style={{ gridTemplateColumns: '1fr auto' }}
              >
                <span style={{ minWidth: 0 }}>
                  <span className="row__title">{user.display_name ?? user.twitch_login}</span>
                  <span className="row__meta">
                    @{user.twitch_login}
                    {user.added_by ? ` · freigeschaltet von ${user.added_by}` : ''}
                  </span>
                </span>
                <form action={removeTrustedAction}>
                  <input type="hidden" name="twitchUserId" value={user.twitch_user_id} />
                  <SubmitButton className="btn btn--tiny btn--danger" title="Freischaltung entziehen">
                    ✕
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}

        <p className="hint" style={{ marginTop: '0.8rem' }}>
          Im Chat geht das auch: <code>{prefix}srtrust name</code> und{' '}
          <code>{prefix}sruntrust name</code> – allerdings nur für{' '}
          <strong>echte Moderatoren</strong> und dich. Vertraute können keine weiteren
          Vertrauten ernennen, sonst wäre die Freischaltung nicht mehr kontrollierbar.
          Wer freigeschaltet ist, sieht <code>{prefix}srtrusted</code>.
        </p>
      </div>
    </section>
  );
}
