import { OverlayConfigurator } from '@/app/dashboard/_components/client-bits';
import { BlocklistPanel, StatsPanel } from '@/app/dashboard/_components/lists';
import { PlaylistPanel } from '@/app/dashboard/_components/playlist-panel';
import { QueuePanel } from '@/app/dashboard/_components/queue-panel';
import { SettingsForm } from '@/app/dashboard/_components/settings-form';
import { ConnectionPanel, NowPlayingPanel } from '@/app/dashboard/_components/status';
import { BotAccountPanel } from '@/app/dashboard/_components/bot-panel';
import { CoopPanel } from '@/app/dashboard/_components/coop-panel';
import { TrustedPanel } from '@/app/dashboard/_components/trusted-panel';
import { rotateOverlayTokenAction } from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import { SupportCard } from '@/app/_components/support';
import { appUrl, env } from '@/env';
import { requireChannel } from '@/lib/auth';
import { ALL_COMMANDS } from '@/lib/bot/commands';
import { findChannelById } from '@/lib/db/channels';
import { listBlocklist, readStats } from '@/lib/db/misc';
import { countPlaylistTracks } from '@/lib/db/playlist';
import { readBotAccountSummary } from '@/lib/db/bot-account';
import { findCoopSession } from '@/lib/db/coop';
import { listTrustedUsers } from '@/lib/db/trust';
import type { ChannelRow, StatsPayload } from '@/lib/db/types';
import { findPlaying, listPending, listRecentlyPlayed, readNowPlaying } from '@/lib/db/queue';
import { syncChannel } from '@/lib/player/sync';
import { spotifyRedirectUri } from '@/lib/spotify/oauth';
import type { CustomReward } from '@/lib/twitch/helix';
import { listCustomRewards } from '@/lib/twitch/helix';
import { getChannelTwitchToken } from '@/lib/twitch/tokens';
import { errorMessage, log } from '@/lib/util/log';
import { withTimeout } from '@/lib/util/misc';

export const dynamic = 'force-dynamic';

/** Belohnungen laden, aber das Dashboard nie daran aufhaengen. */
async function loadRewards(channel: ChannelRow): Promise<CustomReward[]> {
  try {
    const token = await getChannelTwitchToken(channel);
    if (!token.ok) return [];

    const result = await withTimeout(
      listCustomRewards(token.value, channel.twitch_user_id),
      3000,
      { ok: false as const, error: 'timeout' },
    );

    return result.ok ? result.value : [];
  } catch (error) {
    log.debug('dashboard.rewards.failed', { channelId: channel.id, error: errorMessage(error) });
    return [];
  }
}

/** Ersatzwert, falls die Auswertung nicht geladen werden kann. */
const EMPTY_STATS: StatsPayload = {
  top_requesters: [],
  top_tracks: [],
  totals: { requests: 0, played: 0, skipped: 0, removed: 0, minutes: 0, unique_requesters: 0 },
};

/**
 * Laedt eine Nebensaechlichkeit und faellt bei einem Fehler auf einen
 * Ersatzwert zurueck.
 *
 * Anlass: Kurz nach dem Ausrollen der Koop-Funktion zeigte das Dashboard nur
 * noch "Application error". Ursache war eine einzige fehlgeschlagene Abfrage
 * auf eine frisch angelegte Tabelle, die PostgREST noch nicht im Schema-Cache
 * hatte. In einem Promise.all reisst ein abgelehntes Versprechen alle anderen
 * mit - und damit die ganze Seite.
 *
 * Eine Seitenkarte darf niemals die ganze Seite mitnehmen. Der Kern (was
 * laeuft gerade, was steht in der Queue) bleibt bewusst ungeschuetzt: fehlt
 * der, waere eine halb gerenderte Seite irrefuehrender als ein klarer Fehler.
 */
async function optional<T>(label: string, load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  } catch (error) {
    log.warn('dashboard.panel.failed', { panel: label, error: errorMessage(error) });
    return fallback;
  }
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { channel, settings } = await requireChannel();
  const query = await searchParams;
  const spotifyStatus = typeof query.spotify === 'string' ? query.spotify : null;
  const botStatus = typeof query.bot === 'string' ? query.bot : null;
  const blockStatus = typeof query.sperre === 'string' ? query.sperre : null;

  // Das offene Dashboard treibt den Player-Sync mit an - genau wie das
  // OBS-Overlay. Der LivePoller rendert alle paar Sekunden neu; die
  // Frischhaltegrenze in syncChannel (3,5 s) verhindert, dass daraus mehr
  // Spotify-Aufrufe werden als noetig.
  //
  // Ohne diesen Aufruf zeigte das Dashboard den zuletzt gespeicherten Stand -
  // bei geschlossenem Overlay also beliebig alte Daten. Genau das ist beim
  // Abnahmetest aufgefallen.
  try {
    await syncChannel(channel, { settings });
  } catch (error) {
    log.warn('dashboard.sync.failed', { channelId: channel.id, error: errorMessage(error) });
  }

  const [
    snapshot,
    pending,
    playingItem,
    blocklist,
    stats,
    history,
    rewards,
    playlistTracks,
    trustedUsers,
    coopSession,
  ] = await Promise.all([
    readNowPlaying(channel.id),
    listPending(channel.id, 50),
    findPlaying(channel.id),
    optional('blocklist', () => listBlocklist(channel.id), []),
    optional('stats', () => readStats(channel.id, 30), EMPTY_STATS),
    optional('history', () => listRecentlyPlayed(channel.id, 6), []),
    loadRewards(channel),
    optional('playlist', () => (settings.playlist_id ? countPlaylistTracks(settings.playlist_id) : Promise.resolve(0)), 0),
    optional('trusted', () => listTrustedUsers(channel.id), []),
    optional('coop', () => findCoopSession(channel.id), null),
  ]);

  // Der Partnerkanal wird nur nachgeladen, wenn es ueberhaupt eine Sitzung
  // gibt - ohne Kopplung kostet das gar nichts.
  const coopPartner = coopSession
    ? await optional('coop-partner', () => findChannelById(coopSession.partnerChannelId), null)
    : null;

  const remainingMs =
    snapshot?.is_playing && snapshot.duration_ms
      ? Math.max(0, snapshot.duration_ms - (snapshot.progress_ms ?? 0))
      : 0;

  const base = appUrl();
  const isOwner = env.ownerTwitchLogin === channel.twitch_login.toLowerCase();

  // Der Bot gehoert der Instanz, nicht dem Kanal - nur der Betreiber sieht ihn.
  // Ob ein Bot-Account existiert, muss JEDER Streamer sehen - davon haengt ab,
  // ob er "Bot-Account" als Absender waehlen kann. Verwalten darf ihn nur der
  // Betreiber. Geladen wird bewusst die geheimnisfreie Sicht.
  const botAccount = await optional('bot-account', () => readBotAccountSummary(), null);
  const hasBotAccount = Boolean(botAccount) || Boolean(env.botTwitchRefreshToken);

  return (
    <div style={{ display: 'grid', gap: '0.9rem' }}>
      <div className="dash-grid">
        <NowPlayingPanel snapshot={snapshot} playingItem={playingItem} settings={settings} />
        <ConnectionPanel
          channel={channel}
          spotifyStatus={spotifyStatus}
          hasPlatformApp={Boolean(env.spotifyClientId && env.spotifyClientSecret)}
          hasBotAccount={hasBotAccount}
          botName={botAccount?.display_name ?? botAccount?.twitch_login ?? null}
          redirectUri={spotifyRedirectUri()}
        />
      </div>

      <div className="dash-grid">
        <QueuePanel items={pending} aheadMs={remainingMs} />

        <section className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">OBS</p>
              <h2>Overlay</h2>
            </div>
            <form action={rotateOverlayTokenAction}>
              <SubmitButton
                className="btn btn--tiny btn--ghost"
                confirm="Neues Token erzeugen? Die alte Overlay-URL funktioniert danach nicht mehr."
              >
                Token neu
              </SubmitButton>
            </form>
          </div>
          <div className="panel-body">
            <OverlayConfigurator baseUrl={base} token={channel.overlay_token} />
          </div>
        </section>
      </div>

      <SettingsForm
        settings={settings}
        rewards={rewards}
      />

      <div className="dash-grid">
        <StatsPanel stats={stats} history={history} />

        <div style={{ display: 'grid', gap: '0.9rem' }}>
          <PlaylistPanel
            channel={channel}
            settings={settings}
            trackCount={playlistTracks}
            spotifyConnected={Boolean(channel.spotify_refresh_token_enc)}
          />
          <BlocklistPanel
            entries={blocklist}
            status={blockStatus}
            prefix={settings.command_prefix}
          />
          <TrustedPanel users={trustedUsers} prefix={settings.command_prefix} />
          <CoopPanel session={coopSession} partner={coopPartner} />
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Referenz</p>
            <h2>Chat-Befehle</h2>
          </div>
          <span className="badge">Prefix {settings.command_prefix}</span>
        </div>
        <div className="panel-body">
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: '0.3rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))',
            }}
          >
            {ALL_COMMANDS.map((command) => (
              <li key={command.names[0]} style={{ fontSize: '0.78rem' }}>
                <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-mint)' }}>
                  {settings.command_prefix}
                  {command.names[0]}
                </code>
                {command.modOnly && (
                  <span style={{ marginLeft: '0.35rem', fontSize: '0.66rem', color: 'var(--color-amber)' }}>
                    MOD
                  </span>
                )}
                {command.names.length > 1 && (
                  <span style={{ color: 'var(--color-ink-4)' }}>
                    {' '}
                    · auch {command.names.slice(1, 4).join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {isOwner && <BotAccountPanel account={botAccount} status={botStatus} />}

      <SupportCard compact />

      {isOwner && (
        <p style={{ fontSize: '0.74rem', color: 'var(--color-ink-4)', textAlign: 'center' }}>
          Instanz-Check:{' '}
          <a href="/api/health" style={{ textDecoration: 'underline' }}>
            /api/health
          </a>
        </p>
      )}
    </div>
  );
}
