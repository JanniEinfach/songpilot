import 'server-only';

import { getSettings, markSynced } from '@/lib/db/channels';
import {
  advance,
  readHandoverState,
  readNowPlaying,
  setStatus,
  writeNowPlaying,
} from '@/lib/db/queue';
import type { ChannelRow, NowPlayingRow, QueueItemRow, SettingsRow } from '@/lib/db/types';
import {
  getPlayerState,
  getUserQueue,
  isNotConnected,
  isPremiumRequired,
  isRateLimited,
  type SpotifyEpisode,
  type SpotifyPlayerState,
  type SpotifyTrack,
} from '@/lib/spotify/api';
import { PLAYER_SNAPSHOT_TTL_MS } from '@/lib/spotify/config';
import { pushNext } from '@/lib/player/push';
import { queueCheckDue, rememberQueueCheck } from '@/lib/player/queue-check';
import { refreshLiveStatus } from '@/lib/twitch/live';
import { errorMessage, log } from '@/lib/util/log';

/**
 * So lange bekommt ein eben uebergebener Song Zeit, in Spotifys Queue
 * aufzutauchen, bevor sein Fehlen dort etwas bedeutet.
 */
const PUSH_SETTLE_MS = 20_000;

/**
 * Ab diesem Alter gilt eine Uebergabe als verdaechtig alt. Die Datenbank gibt
 * sie nach einer Stunde von sich aus auf (sp_claim_next) - dafuer muss die
 * Funktion aber aufgerufen werden, auch wenn noch ein Song als uebergeben gilt.
 */
const PUSH_STALE_MS = 55 * 60_000;

export type SyncOutcome = {
  snapshot: NowPlayingRow | null;
  playingItem: QueueItemRow | null;
  fromCache: boolean;
};

function isTrack(item: SpotifyTrack | SpotifyEpisode | null): item is SpotifyTrack {
  return item?.type === 'track';
}

function snapshotFromPlayer(
  channelId: string,
  state: SpotifyPlayerState | null,
): Partial<NowPlayingRow> & { channel_id: string } {
  if (!state || !state.item) {
    return {
      channel_id: channelId,
      is_playing: false,
      item_type: null,
      track_id: null,
      track_uri: null,
      track_name: null,
      artist_names: null,
      album_name: null,
      album_image_url: null,
      duration_ms: null,
      progress_ms: null,
      device_name: state?.device?.name ?? null,
      volume_percent: state?.device?.volume_percent ?? null,
      shuffle: state?.shuffle_state ?? null,
      error_code: null,
      error_message: null,
    };
  }

  const item = state.item;

  if (isTrack(item)) {
    const images = [...item.album.images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    return {
      channel_id: channelId,
      is_playing: state.is_playing,
      item_type: 'track',
      track_id: item.id,
      track_uri: item.uri,
      track_name: item.name,
      artist_names: item.artists.map((artist) => artist.name).join(', '),
      album_name: item.album.name,
      album_image_url: images[0]?.url ?? null,
      duration_ms: item.duration_ms,
      progress_ms: state.progress_ms ?? 0,
      device_name: state.device?.name ?? null,
      volume_percent: state.device?.volume_percent ?? null,
      shuffle: state.shuffle_state,
      error_code: null,
      error_message: null,
    };
  }

  // Podcast-Episode: anzeigen, aber nicht in die Queue-Buchhaltung nehmen.
  const episode = item;
  return {
    channel_id: channelId,
    is_playing: state.is_playing,
    item_type: 'episode',
    track_id: null,
    track_uri: episode.uri,
    track_name: episode.name,
    artist_names: episode.show?.name ?? 'Podcast',
    album_name: episode.show?.name ?? null,
    album_image_url: episode.images?.[0]?.url ?? null,
    duration_ms: episode.duration_ms,
    progress_ms: state.progress_ms ?? 0,
    device_name: state.device?.name ?? null,
    volume_percent: state.device?.volume_percent ?? null,
    shuffle: state.shuffle_state,
    error_code: null,
    error_message: null,
  };
}

function isFresh(snapshot: NowPlayingRow | null): boolean {
  if (!snapshot) return false;
  const age = Date.now() - Date.parse(snapshot.fetched_at);
  return Number.isFinite(age) && age >= 0 && age < PLAYER_SNAPSHOT_TTL_MS;
}

/**
 * Herzschlag des Players.
 *
 * Wird aufgerufen von:
 *  - dem OBS-Overlay (alle ~2s, solange der Stream laeuft)
 *  - dem Dashboard (solange es offen ist)
 *  - dem Vercel-Cron (Minutentakt, als Netz und doppelter Boden)
 *
 * Aufgaben:
 *  1. Spotify-Zustand holen (mit Cache, damit Rate-Limits nicht reissen)
 *  2. Trackwechsel erkennen und unsere Queue nachziehen
 *  3. "pushed" Songs verifizieren, die der Streamer manuell weggeskippt hat
 *  4. Rechtzeitig den naechsten Song an Spotify uebergeben
 */
export async function syncChannel(
  channel: ChannelRow,
  options: {
    force?: boolean;
    /**
     * Einstellungen des Kanals, falls der Aufrufer sie schon hat - oder gerade
     * laedt. Ein Versprechen wird nur abgewartet, wenn wirklich abgeglichen
     * wird; liefert der Zwischenspeicher, bleibt es unberuehrt.
     */
    settings?: SettingsRow | Promise<SettingsRow>;
  } = {},
): Promise<SyncOutcome> {
  const cached = await readNowPlaying(channel.id);

  if (!options.force && isFresh(cached)) {
    return { snapshot: cached, playingItem: null, fromCache: true };
  }

  // Live-Status nebenbei abgleichen (hoechstens einmal pro Minute). Faellt er
  // aus, bleibt der bisherige Wert stehen - der Player-Sync darf daran nie
  // scheitern. Laeuft neben der Spotify-Abfrage her: beide wissen nichts
  // voneinander, und nacheinander kostete es eine Netzwerkrunde mehr.
  const liveRefreshed = refreshLiveStatus(channel).then(
    () => undefined,
    (error: unknown) => {
      log.debug('player.live.refresh.failed', { channelId: channel.id, error: errorMessage(error) });
    },
  );

  if (!channel.spotify_refresh_token_enc) {
    const row = {
      channel_id: channel.id,
      is_playing: false,
      error_code: 'not_connected',
      error_message: 'Spotify ist nicht verbunden.',
    };
    await Promise.all([writeNowPlaying(row), liveRefreshed]);
    return { snapshot: { ...(cached ?? emptySnapshot(channel.id)), ...row }, playingItem: null, fromCache: false };
  }

  const [settings, playerResult] = await Promise.all([
    options.settings ?? getSettings(channel.id),
    getPlayerState(channel),
    liveRefreshed,
  ]);

  if (!playerResult.ok) {
    const error = playerResult.error;

    // Rate-Limit: alten Snapshot behalten, sonst flackert das Overlay.
    if (isRateLimited(error)) {
      log.warn('player.rate_limited', { channelId: channel.id });
      return { snapshot: cached, playingItem: null, fromCache: true };
    }

    const code = isNotConnected(error)
      ? 'not_connected'
      : isPremiumRequired(error)
        ? 'premium_required'
        : `http_${error.status}`;

    await writeNowPlaying({
      channel_id: channel.id,
      is_playing: false,
      error_code: code,
      error_message: error.message.slice(0, 240),
    });

    return {
      snapshot: { ...(cached ?? emptySnapshot(channel.id)), error_code: code, error_message: error.message },
      playingItem: null,
      fromCache: false,
    };
  }

  const state = playerResult.value;
  const snapshot = snapshotFromPlayer(channel.id, state);
  const currentTrackId = snapshot.item_type === 'track' ? (snapshot.track_id ?? null) : null;

  // 2) Queue-Buchhaltung nachziehen.
  let playingItem: QueueItemRow | null = null;
  try {
    playingItem = await advance(channel.id, currentTrackId);
  } catch (error) {
    log.warn('player.advance.failed', { channelId: channel.id, error: errorMessage(error) });
  }

  // 3) Uebergebenen Song verifizieren: hat der Streamer ihn manuell weggeskippt?
  //
  // Die Nachfrage bei Spotify laeuft nicht mehr bei jedem Abgleich, sondern
  // nur, wenn sich seit der letzten Antwort etwas geaendert haben kann
  // (siehe queue-check.ts).
  const { pushed, hasQueued } = await readHandoverState(channel.id);
  const pushedAgeMs = pushed?.pushed_at ? Date.now() - Date.parse(pushed.pushed_at) : 0;
  let pushedVanished = false;

  if (
    pushed &&
    pushed.track_id !== currentTrackId &&
    pushedAgeMs > PUSH_SETTLE_MS &&
    queueCheckDue(channel.id, pushed.id, currentTrackId)
  ) {
    const queueResult = await getUserQueue(channel);
    if (queueResult.ok) {
      const stillQueued = queueResult.value.queue.some((track) => track.id === pushed.track_id);
      if (stillQueued) {
        rememberQueueCheck(channel.id, pushed.id, currentTrackId);
      } else {
        await setStatus(pushed.id, 'skipped', 'nicht mehr in der Spotify-Queue');
        pushedVanished = true;
        log.info('player.pushed.vanished', { channelId: channel.id, itemId: pushed.id });
      }
    }
  }

  // 4) Naechsten Song rechtzeitig uebergeben.
  // Bewusst OHNE Pruefung auf `settings.enabled`.
  //
  // Der Schalter heisst "Song-Requests aktiv" und bedeutet: keine NEUEN
  // Wuensche. Frueher hielt er zusaetzlich die Wiedergabe an - wer mitten im
  // Stream die Wuensche schloss, bei dem blieb auch die Musik stehen. Das sah
  // aus wie ein Ausfall und ist genau so einmal gemeldet worden.
  //
  // Geprueft wird `enabled` deshalb nur noch beim Annehmen (siehe addRequest).
  // 4) Spotify immer genau EINEN Song im Voraus geben.
  //
  // Frueher wurde erst kurz vor Songende uebergeben. Das setzte voraus, dass
  // in genau diesem Fenster jemand nachsieht - und genau daran ist es
  // gescheitert: Lief kein Overlay und schrieb niemand im Chat, endete der
  // Song ins Leere und es blieb still.
  //
  // Jetzt liegt der naechste Song schon bei Spotify, sobald der aktuelle
  // laeuft. Spotify spielt dann von selbst weiter, auch wenn uns eine Weile
  // niemand aufweckt. Das Nachsehen entscheidet nur noch ueber die
  // Buchhaltung (Overlay, Position), nicht mehr ueber die Musik.
  //
  // Preis: Der eine bereits uebergebene Song laesst sich nicht mehr
  // zurueckholen. Das war aber schon immer so - sp_clear_queue und
  // sp_remove_last fassen ohnehin nur 'queued' an, nie 'pushed'. Neu ist
  // allein, dass dieses Fenster nun so lang ist wie der laufende Song statt
  // ein paar Sekunden. Der Rest der Warteschlange bleibt frei bearbeitbar.
  if (settings.queue_mode === 'managed') {
    // Ohne aktives Geraet antwortet Spotify auf /me/player mit 204
    // (state = null). Ein Push wuerde dann garantiert scheitern - den Aufruf
    // sparen wir uns und melden es stattdessen ans Overlay.
    if (state === null) {
      snapshot.error_code = 'no_active_device';
      snapshot.error_message = 'Kein aktives Spotify-Geraet.';
    } else {
      // Liegt schon ein Song bei Spotify, gibt es nichts zu uebergeben - die
      // Reservierung in der Datenbank (sp_claim_next) gaebe ohnehin nichts
      // heraus. Frueher wurde sie trotzdem bei jedem Abgleich aufgerufen:
      // eine Datenbankrunde fuer ein garantiertes "nichts zu tun". Dasselbe
      // gilt, wenn gar nichts wartet.
      //
      // Ausnahme ist eine verdaechtig alte Uebergabe: die raeumt nur
      // sp_claim_next selbst ab, also muss es dann aufgerufen werden - auch
      // wenn dahinter nichts wartet.
      const stalePush = pushed !== null && pushedAgeMs >= PUSH_STALE_MS;
      const slotTaken = pushed !== null && !pushedVanished && !stalePush;

      if (stalePush || (!slotTaken && hasQueued)) {
        const outcome = await pushNext(channel, state.device?.id ?? undefined);
        if (outcome.reason === 'no_device') {
          snapshot.error_code = 'no_active_device';
          snapshot.error_message = 'Kein aktives Spotify-Geraet.';
        } else if (outcome.reason === 'premium') {
          snapshot.error_code = 'premium_required';
          snapshot.error_message = 'Spotify Premium erforderlich.';
        }
      }
    }
  }

  if (playingItem) {
    snapshot.queue_item_id = playingItem.id;
    snapshot.requested_by_name = playingItem.requested_by_name;
  } else {
    snapshot.queue_item_id = null;
    snapshot.requested_by_name = null;
  }

  await Promise.all([writeNowPlaying(snapshot), markSynced(channel.id)]);

  const merged: NowPlayingRow = {
    ...emptySnapshot(channel.id),
    ...cached,
    ...snapshot,
    fetched_at: new Date().toISOString(),
  } as NowPlayingRow;

  return { snapshot: merged, playingItem, fromCache: false };
}

export function emptySnapshot(channelId: string): NowPlayingRow {
  return {
    channel_id: channelId,
    is_playing: false,
    item_type: null,
    track_id: null,
    track_uri: null,
    track_name: null,
    artist_names: null,
    album_name: null,
    album_image_url: null,
    duration_ms: null,
    progress_ms: null,
    device_name: null,
    volume_percent: null,
    shuffle: null,
    queue_item_id: null,
    requested_by_name: null,
    fetched_at: new Date(0).toISOString(),
    error_code: null,
    error_message: null,
  };
}
