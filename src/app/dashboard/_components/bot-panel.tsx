import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import { disconnectBotAccountAction } from '@/app/dashboard/actions';
import type { BotAccountSummary } from '@/lib/db/bot-account';

const HINTS: Record<string, { text: string; bad?: boolean }> = {
  ok: { text: 'Bot-Account verbunden.' },
  denied: { text: 'Das darf nur der Betreiber der Instanz.', bad: true },
  token: { text: 'Twitch hat kein Token ausgegeben. Bitte nochmal versuchen.', bad: true },
  scopes: {
    text: 'Es wurden nicht alle Rechte erteilt. Beim nächsten Versuch alle Haken stehen lassen.',
    bad: true,
  },
  owneraccount: {
    text:
      'Das war dein eigener Account, nicht der Bot. Melde dich bei Twitch ab (oder nimm ein ' +
      'privates Fenster) und versuch es erneut.',
    bad: true,
  },
  error: { text: 'Unerwarteter Fehler beim Verbinden des Bot-Accounts.', bad: true },
};

/**
 * Der dedizierte Bot-Account.
 *
 * Nur fuer den Betreiber sichtbar: Der Bot ist der einzige Absender, in allen
 * Kanaelen der Instanz. Wer ihn austauschen kann, kann in fremden Chats
 * schreiben - das ist keine Einstellung, die in ein normales Nutzer-Dashboard
 * gehoert.
 *
 * Die Texte hier beschrieben lange einen Zustand, den es nicht mehr gibt: eine
 * Wahl des Absenders pro Kanal und einen Rueckfall auf den Account des
 * Streamers. Beides ist entfallen (siehe twitch/chat.ts). Wer den Bot trennt,
 * schaltet damit die Chat-Antworten fuer alle ab - das muss am Knopf stehen
 * und nicht das Gegenteil.
 */
export function BotAccountPanel({
  account,
  status,
}: {
  account: BotAccountSummary | null;
  status: string | null;
}) {
  const hint = status ? HINTS[status] : undefined;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Instanz</p>
          <h2>Bot-Account</h2>
        </div>
        <span className={`badge ${account ? 'badge--ok' : ''}`}>
          <span className="dot" />
          {account ? 'verbunden' : 'nicht verbunden'}
        </span>
      </div>

      <div className="panel-body" style={{ display: 'grid', gap: '0.8rem' }}>
        {hint && (
          <p
            className={`badge ${hint.bad ? 'badge--bad' : 'badge--ok'}`}
            style={{ textTransform: 'none', letterSpacing: 0, display: 'block', padding: '0.55rem 0.8rem' }}
          >
            {hint.text}
          </p>
        )}

        {account ? (
          <>
            <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-2)' }}>
              Alle Chat-Antworten gehen als{' '}
              <strong>{account.display_name || account.twitch_login}</strong> raus – in jedem
              Kanal dieser Instanz.
            </p>
            <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
              Rechte: {account.scopes.join(', ') || 'unbekannt'}
            </p>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <a className="btn btn--ghost" href="/api/auth/bot/start">
                Anderen Account verbinden
              </a>
              <form action={disconnectBotAccountAction}>
                <SubmitButton
                  className="btn btn--danger"
                  confirm="Bot-Account trennen? Danach antwortet SongPilot in KEINEM Kanal mehr im Chat, bis wieder ein Bot verbunden ist. Wünsche werden weiter angenommen – nur sieht niemand eine Bestätigung."
                >
                  Trennen
                </SubmitButton>
              </form>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 'var(--step--1)', color: 'var(--color-ink-3)', lineHeight: 1.6 }}>
              Ohne Bot-Account antwortet SongPilot <strong>gar nicht</strong> im Chat: Wünsche
              werden angenommen, aber niemand sieht eine Bestätigung oder Absage. Verbinde hier
              einen separaten Twitch-Account – er schreibt dann in allen Kanälen dieser Instanz.
            </p>

            <div>
              <a className="btn btn--primary" href="/api/auth/bot/start">
                Bot-Account verbinden
              </a>
            </div>

            <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-4)' }}>
              Wichtig: Im sich öffnenden Twitch-Fenster muss der <strong>Bot-Account</strong>
              {' '}angemeldet sein, nicht deiner. Am einfachsten in einem privaten Fenster.
              Verbindest du versehentlich dich selbst, weise ich das ab.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
