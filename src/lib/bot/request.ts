import 'server-only';

import { findUserBlock } from '@/lib/bot/block-rules';
import type { Chatter } from '@/lib/bot/context';
import { mirrorToPartner } from '@/lib/bot/coop-mirror';
import { findFilterReason } from '@/lib/bot/filters';
import type { Translator } from '@/lib/bot/messages';
import {
  effectiveRequestLimit,
  hasModPowers,
  meetsMinRole,
  roleLabelKey,
} from '@/lib/bot/permissions';
import {
  lookupTrack,
  parseTrackInput,
  resolveFailureMessage,
  type ResolveFailure,
} from '@/lib/bot/resolve';
import { loadBlockEntries, type BlockEntryRow } from '@/lib/db/misc';
import { enqueue, listPending, readNowPlaying, setStatus } from '@/lib/db/queue';
import { recordRejection } from '@/lib/db/rejections';
import type { ChannelRow, RequestSource, SettingsRow } from '@/lib/db/types';
import { collectInPlaylist } from '@/lib/player/playlist';
import { syncChannel } from '@/lib/player/sync';
import {
  addToQueue,
  isNoActiveDevice,
  isPremiumRequired,
  toTrackSummary,
  type SpotifyTrack,
  type TrackSummary,
} from '@/lib/spotify/api';
import { refreshLiveStatus } from '@/lib/twitch/live';
import { errorMessage, log } from '@/lib/util/log';
import { formatDuration, formatWait } from '@/lib/util/misc';
import { ok, settle, type Result } from '@/lib/util/result';

export type AddRequestInput = {
  channel: ChannelRow;
  settings: SettingsRow;
  chatter: Chatter;
  /** Rohtext hinter `!sr` (Suchbegriff oder Spotify-Link). */
  input: string;
  source: RequestSource;
  /** Hoehere Zahl = weiter vorne (Channel Points, Dashboard). */
  priority?: number;
  tr: Translator;
};

export type AddRequestOutcome = {
  accepted: boolean;
  reply: string | null;
  itemId: string | null;
  /**
   * Nacharbeit, die die Antwort nicht aufhalten soll: Stream-Playlist,
   * Anstossen des Players, Protokoll der Absage.
   *
   * MUSS vom Aufrufer abgewartet werden - aber erst NACH dem Senden der
   * Antwort. Frueher lief das alles davor, und der Zuschauer wartete auf sein
   * "✅ ... ist auf Platz 3", bis Spotify die Playlist bestaetigt hatte.
   * Wird es gar nicht abgewartet, friert die Laufzeitumgebung die Funktion
   * unter Umstaenden ein, bevor es fertig ist.
   *
   * Lehnt nie ab.
   */
  settled: Promise<void>;
};

function reject(reply: string): AddRequestOutcome {
  return { accepted: false, reply, itemId: null, settled: Promise.resolve() };
}

/**
 * Nimmt einen Songwunsch entgegen.
 *
 * Wird von `!sr`, von Channel-Points-Einlösungen und aus dem Dashboard
 * benutzt, damit alle Wege dieselben Regeln sehen.
 *
 * Huellt den eigentlichen Ablauf ein, um jede Absage festzuhalten. Die
 * Absagen entstehen an rund fuenfzehn Stellen weiter unten; sie dort einzeln
 * zu protokollieren waere fehleranfaellig, und beim naechsten neuen Grund
 * wuerde man es vergessen. Hier kommen alle zusammen.
 */
export async function addRequest(request: AddRequestInput): Promise<AddRequestOutcome> {
  const outcome = await runRequest(request);

  if (outcome.accepted || !outcome.reply) return outcome;

  // Das Protokoll haelt die Absage nicht auf: recordRejection wirft nie und
  // wird vom Aufrufer ueber `settled` abgewartet.
  const recorded = recordRejection({
    channelId: request.channel.id,
    input: request.input,
    reason: outcome.reply,
    requestedBy: request.chatter.displayName || request.chatter.login,
    source: request.source,
  });

  return { ...outcome, settled: recorded };
}

/** Kompletter Weg eines Song-Requests: Rechte -> Auflösung -> Filter -> Queue. */
async function runRequest(request: AddRequestInput): Promise<AddRequestOutcome> {
  const { channel, settings, chatter, tr } = request;
  const mod = hasModPowers(chatter.flags);
  const prefix = settings.command_prefix;

  // --- 1) Grundsaetzliche Verfuegbarkeit ---------------------------------
  if (!settings.enabled && !mod) return reject(tr('sr.disabled'));

  if (!channel.spotify_refresh_token_enc) {
    return reject(tr('sr.no_spotify', { broadcaster: channel.twitch_login }));
  }

  if (!settings.offline_requests && !channel.is_live && !mod) {
    // Der gespeicherte Status kann veraltet sein - EventSub liefert nur
    // Aenderungen. Bevor wir deshalb ALLE Wuensche abweisen, einmal aktiv
    // nachsehen. Das ist die teuerste Fehlfunktion, die dieser Schalter haben
    // kann, und ein einzelner Helix-Aufruf ist dagegen billig.
    const live = await refreshLiveStatus(channel, 30);
    if (!live) return reject(tr('sr.not_live'));
  }

  if (!mod && !meetsMinRole(chatter.flags, settings.min_role)) {
    return reject(tr('sr.no_permission', { role: tr(roleLabelKey(settings.min_role)) }));
  }

  // --- 2) + 3) Sperrliste laden und Track auflösen - gleichzeitig ---------
  //
  // Beides sind Netzwerkrunden, die nichts voneinander brauchen: die
  // Sperrliste kommt aus der Datenbank, der Track von Spotify. Frueher lief
  // erst die Zuschauer-Sperre, dann die Suche, dann zwei weitere Abfragen fuer
  // Songs und Wortfilter - vier Runden hintereinander, wo zwei nebeneinander
  // reichen.
  //
  // `settle` sorgt dafuer, dass keines der beiden Versprechen unbeobachtet
  // ablehnen kann, falls wir vorher mit einer Absage aussteigen.
  const parsed = parseTrackInput(request.input);

  const blocksPending = mod ? null : settle(loadBlockEntries(channel.id));
  const trackPending: Promise<Result<Result<SpotifyTrack, ResolveFailure>, unknown>> = parsed.ok
    ? settle(lookupTrack(channel, parsed.value))
    : Promise.resolve(ok(parsed));

  let blocks: readonly BlockEntryRow[] = [];

  if (blocksPending) {
    const loaded = await blocksPending;
    if (!loaded.ok) throw loaded.error;
    blocks = loaded.value;

    // Gesperrte Zuschauer bekommen ihre Absage vor jeder anderen - auch vor
    // dem Hinweis auf eine leere Eingabe.
    if (chatter.id && findUserBlock(blocks, { id: chatter.id, login: chatter.login })) {
      return reject(tr('sr.blocked_user', { user: chatter.login }));
    }
  }

  const looked = await trackPending;
  if (!looked.ok) throw looked.error;
  if (!looked.value.ok) return reject(resolveFailureMessage(looked.value.error, tr, prefix));

  const track = looked.value.value;

  const summary = toTrackSummary(track);
  if (!summary) {
    return reject(tr('sr.not_found', { query: parsed.ok ? parsed.value.raw : '' }));
  }

  if (track.is_playable === false) {
    return reject(tr('sr.not_playable', { title: summary.name }));
  }

  // --- 4) Inhaltliche Filter --------------------------------------------
  const filterReply = await applyContentFilters(channel.id, settings, summary, mod, tr, blocks);
  if (filterReply) return reject(filterReply);

  // --- 5) Einreihen (atomar, inkl. Limits) ------------------------------
  const limit = effectiveRequestLimit(
    chatter.flags,
    settings.max_requests_per_user,
    settings.sub_bonus_requests,
  );

  const requestedByName = chatter.displayName || chatter.login;

  let outcome;
  try {
    outcome = await enqueue({
      channelId: channel.id,
      trackId: summary.id,
      trackUri: summary.uri,
      trackName: summary.name,
      artistNames: summary.artistNames,
      albumName: summary.albumName,
      albumImageUrl: summary.albumImageUrl,
      durationMs: summary.durationMs,
      explicit: summary.explicit,
      requestedById: chatter.id,
      requestedByName,
      source: request.source,
      priority: request.priority ?? 0,
      maxPerUser: limit,
      maxQueue: settings.max_queue_length,
      cooldownSeconds: settings.cooldown_seconds,
      duplicateWindowMinutes: settings.duplicate_window_minutes,
      bypassLimits: mod,
    });
  } catch (error) {
    log.error('request.enqueue.failed', { channelId: channel.id, error: errorMessage(error) });
    return reject(tr('sr.error'));
  }

  switch (outcome.result) {
    case 'duplicate':
      return reject(tr('sr.duplicate', { title: summary.name }));
    case 'queue_full':
      return reject(tr('sr.queue_full', { limit: outcome.detail ?? '' }));
    case 'user_limit':
      return reject(
        tr('sr.user_limit', { user: chatter.login, limit: outcome.detail ?? String(limit) }),
      );
    case 'cooldown':
      return reject(tr('sr.cooldown', { user: chatter.login, seconds: outcome.detail ?? '' }));
    case 'ok':
      break;
  }

  const itemId = outcome.item_id;
  const position = outcome.queue_position ?? 1;

  // --- 5b) Koop: Wunsch beim Partner spiegeln ---------------------------
  // Laeuft keine Sitzung, kostet das genau eine schlanke Abfrage. Ein Fehler
  // hier darf den bereits angenommenen Wunsch nie kippen - mirrorToPartner
  // wirft deshalb nie. Gestartet wird sofort, gebraucht wird das Ergebnis erst
  // fuer den Antworttext.
  const mirrorPending = mirrorToPartner({
    channel,
    summary,
    requestedById: chatter.id,
    requestedByName,
    source: request.source,
  });

  // --- 6) Modus "direct": sofort an Spotify ------------------------------
  // Bleibt vor der Antwort, weil ihr Ergebnis die Antwort bestimmt ("kein
  // Geraet aktiv").
  const pushDirectly = settings.queue_mode === 'direct' && itemId !== null;
  let directReply: string | null = null;

  if (pushDirectly) {
    const pushed = await addToQueue(channel, summary.uri);
    if (pushed.ok) {
      await setStatus(itemId, 'pushed', null);
    } else if (isNoActiveDevice(pushed.error)) {
      directReply = tr('sr.no_device', { broadcaster: channel.twitch_login });
    } else if (isPremiumRequired(pushed.error)) {
      directReply = tr('sr.premium_required');
    }
  }

  // --- 7) Nacharbeit: laeuft ab jetzt neben der Antwort her --------------
  const settled = finishAccepted({
    channel,
    settings,
    summary,
    // Queue war leer: sofort synchronisieren, damit der Song direkt anlaeuft
    // und nicht erst beim naechsten Overlay-Herzschlag.
    syncNow: !pushDirectly && position === 1,
  });

  if (directReply) {
    await mirrorPending;
    return { accepted: true, itemId, reply: directReply, settled };
  }

  // --- 8) Antwort bauen --------------------------------------------------
  const [mirror, base] = await Promise.all([
    mirrorPending,
    buildAddedReply({
      channel,
      itemId,
      position,
      summary,
      chatter,
      tr,
      lang: settings.language,
    }),
  ]);

  // Sichtbar machen, dass der Wunsch zusaetzlich nebenan gelandet ist - sonst
  // merkt niemand, dass die Kopplung ueberhaupt laeuft.
  const reply = mirror.mirrored
    ? `${base} ${tr('coop.also_sent', { partner: mirror.partner.twitch_display_name || mirror.partner.twitch_login })}`
    : base;

  log.info('request.accepted', {
    channelId: channel.id,
    itemId,
    position,
    source: request.source,
  });

  return { accepted: true, reply, itemId, settled };
}

/**
 * Was nach einem angenommenen Wunsch noch zu tun ist, die Antwort aber nicht
 * aufhalten darf.
 *
 * Erst der Player, dann die Playlist: Ein Song, der eine Sekunde spaeter
 * anlaeuft, faellt auf - eine Playlist-Zeile, die eine Sekunde spaeter
 * erscheint, nicht. Bewusst nacheinander und nicht gleichzeitig: beide
 * brauchen das Spotify-Token, und zwei parallele Erneuerungen wuerden sich an
 * der Sperre gegenseitig ausbremsen.
 *
 * Lehnt nie ab: eine nicht geschriebene Playlist-Zeile darf niemals einen
 * angenommenen Wunsch kippen.
 */
async function finishAccepted(input: {
  channel: ChannelRow;
  settings: SettingsRow;
  summary: TrackSummary;
  syncNow: boolean;
}): Promise<void> {
  const { channel, settings, summary, syncNow } = input;

  if (syncNow) {
    try {
      await syncChannel(channel, { force: true, settings });
    } catch (error) {
      log.warn('request.sync.failed', { channelId: channel.id, error: errorMessage(error) });
    }
  }

  try {
    await collectInPlaylist(channel, settings, {
      id: summary.id,
      uri: summary.uri,
      name: summary.name,
    });
  } catch (error) {
    log.warn('request.playlist.failed', { channelId: channel.id, error: errorMessage(error) });
  }
}

/**
 * Uebersetzt das Pruefergebnis in eine Absage fuer den Chat.
 *
 * Die Pruefung selbst steht in `findFilterReason` - sie wird auch beim
 * Spiegeln in eine Koop-Queue gebraucht, und dort gibt es niemanden, dem man
 * antworten koennte.
 */
async function applyContentFilters(
  channelId: string,
  settings: SettingsRow,
  summary: TrackSummary,
  mod: boolean,
  tr: Translator,
  blocks: readonly BlockEntryRow[],
): Promise<string | null> {
  if (mod) return null;

  const reason = await findFilterReason(channelId, settings, summary, blocks);
  if (!reason) return null;

  switch (reason.kind) {
    case 'too_long':
      return tr('sr.too_long', {
        title: summary.name,
        length: formatDuration(summary.durationMs),
        max: formatDuration(reason.max * 1000),
      });
    case 'too_short':
      return tr('sr.too_short', {
        title: summary.name,
        length: formatDuration(summary.durationMs),
        min: formatDuration(reason.min * 1000),
      });
    case 'explicit':
      return tr('sr.explicit_blocked', { title: summary.name });
    case 'blocked_artist':
      return tr('sr.blocked_artist', { artist: reason.label });
    case 'blocked_track':
    case 'blocked_word':
      return tr('sr.blocked_track', { title: summary.name });
  }
}

/** Bestaetigung inkl. Position und geschaetzter Wartezeit. */
async function buildAddedReply(input: {
  channel: ChannelRow;
  itemId: string | null;
  position: number;
  summary: TrackSummary;
  chatter: Chatter;
  tr: Translator;
  lang: 'de' | 'en';
}): Promise<string> {
  const { channel, itemId, position, summary, chatter, tr, lang } = input;

  if (position <= 1) {
    return tr('sr.added_next', {
      title: summary.name,
      artist: summary.artistNames,
      user: chatter.displayName || chatter.login,
    });
  }

  let waitMs = 0;
  try {
    const [pending, snapshot] = await Promise.all([
      listPending(channel.id, 60),
      readNowPlaying(channel.id),
    ]);

    const index = itemId ? pending.findIndex((entry) => entry.id === itemId) : position - 1;
    const ahead = index >= 0 ? pending.slice(0, index) : pending.slice(0, position - 1);
    waitMs = ahead.reduce((total, entry) => total + entry.duration_ms, 0);

    if (snapshot?.is_playing && snapshot.duration_ms) {
      waitMs += Math.max(0, snapshot.duration_ms - (snapshot.progress_ms ?? 0));
    }
  } catch {
    waitMs = 0;
  }

  return tr('sr.added', {
    title: summary.name,
    artist: summary.artistNames,
    position,
    wait: formatWait(waitMs, lang),
    user: chatter.displayName || chatter.login,
  });
}
