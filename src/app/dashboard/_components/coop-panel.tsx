import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import { endCoopAction, inviteCoopAction, respondCoopAction } from '@/app/dashboard/actions';
import type { CoopView } from '@/lib/db/coop';
import type { ChannelRow } from '@/lib/db/types';

/**
 * Gemeinsame Song-Requests.
 *
 * Die Oberflaeche macht drei Dinge bewusst deutlich, weil sie sonst zu
 * Missverstaendnissen im laufenden Stream fuehren:
 *
 *  1. Es ist eine Zusatzfunktion und standardmaessig aus.
 *  2. Sie endet mit dem Stream und muss danach neu eingeschaltet werden.
 *  3. Abschalten wirkt sofort fuer beide - das steht direkt am Knopf.
 */
export function CoopPanel({
  session,
  partner,
}: {
  session: CoopView | null;
  partner: ChannelRow | null;
}) {
  const partnerName = partner?.twitch_display_name || partner?.twitch_login || 'dem Partner';

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Zusatzfunktion</p>
          <h2>Gemeinsame Requests</h2>
        </div>
        <span className={`badge ${session?.active ? 'badge--ok' : ''}`}>
          <span className="dot" />
          {session?.active ? 'aktiv' : session ? 'wartet' : 'aus'}
        </span>
      </div>

      <div className="panel-body" style={{ display: 'grid', gap: '0.85rem' }}>
        {!session && <CoopInvite />}

        {session && !session.active && (
          <CoopPending session={session} partnerName={partnerName} />
        )}

        {session?.active && <CoopActive partnerName={partnerName} />}
      </div>
    </section>
  );
}

function CoopInvite() {
  return (
    <>
      <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
        Sendet ihr zu zweit? Dann könnt ihr eure Warteschlangen koppeln: Ein{' '}
        <code>!sr</code> in seinem Chat landet zusätzlich bei dir – und umgekehrt. Jeder spielt
        dabei weiter über sein eigenes Spotify.
      </p>

      <form action={inviteCoopAction} style={{ display: 'grid', gap: '0.5rem' }}>
        <div className="field">
          <label htmlFor="coop-login">Twitch-Name des Partners</label>
          <input
            id="coop-login"
            name="login"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="z. B. seinname"
          />
          <span className="hint">
            Er muss SongPilot selbst einmal mit Twitch verbunden haben und die Einladung in
            seinem Dashboard annehmen.
          </span>
        </div>
        <div>
          <SubmitButton className="btn">Einladen</SubmitButton>
        </div>
      </form>

      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
        Standardmäßig aus. Die Kopplung endet automatisch, sobald einer von euch offline geht –
        danach müsst ihr sie neu einschalten.
      </p>
    </>
  );
}

function CoopPending({ session, partnerName }: { session: CoopView; partnerName: string }) {
  if (session.invitedByMe) {
    return (
      <>
        <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-2)' }}>
          Einladung an <strong>{partnerName}</strong> ist raus. Sobald er in seinem Dashboard
          zustimmt, läuft die Kopplung.
        </p>
        <form action={endCoopAction}>
          <SubmitButton className="btn btn--ghost">Einladung zurückziehen</SubmitButton>
        </form>
      </>
    );
  }

  return (
    <>
      <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-2)' }}>
        <strong>{partnerName}</strong> möchte die Song-Requests mit dir koppeln. Nimmst du an,
        landen ab sofort seine Wünsche auch in deiner Queue – und deine in seiner.
      </p>

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <form action={respondCoopAction}>
          <input type="hidden" name="accept" value="true" />
          <SubmitButton className="btn btn--primary">Annehmen</SubmitButton>
        </form>
        <form action={respondCoopAction}>
          <input type="hidden" name="accept" value="false" />
          <SubmitButton className="btn btn--ghost">Ablehnen</SubmitButton>
        </form>
      </div>

      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
        Deine Sperrlisten gelten weiter: Was du gesperrt hast, kommt auch über die Kopplung
        nicht durch.
      </p>
    </>
  );
}

function CoopActive({ partnerName }: { partnerName: string }) {
  return (
    <>
      <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-2)' }}>
        Gekoppelt mit <strong>{partnerName}</strong>. Wünsche aus beiden Chats landen in beiden
        Warteschlangen.
      </p>

      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: '0.25rem',
          fontSize: '0.74rem',
          color: 'var(--color-ink-4)',
        }}
      >
        <li>Ihr spielt getrennt – nach ein paar Songs seid ihr nicht mehr an derselben Stelle.</li>
        <li>Skip, Pause und Lautstärke wirken nur bei dir.</li>
        <li>Endet automatisch, sobald einer offline geht.</li>
      </ul>

      <form action={endCoopAction}>
        <SubmitButton
          className="btn btn--danger"
          confirm="Gemeinsame Requests beenden? Das gilt sofort für euch beide."
        >
          Beenden (für beide)
        </SubmitButton>
      </form>
    </>
  );
}
