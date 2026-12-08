'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';

import { appUrl, env } from '@/env';
import { requireChannelOrThrow } from '@/lib/auth';
import { blockByInput } from '@/lib/bot/blocking';
import { translator } from '@/lib/bot/messages';
import { addRequest } from '@/lib/bot/request';
import { encryptSecret } from '@/lib/crypto';
import { rotateOverlayToken, updateChannel, updateSettings } from '@/lib/db/channels';
import { deleteBotAccount } from '@/lib/db/bot-account';
import { endCoop, findChannelForCoop, inviteCoop, respondCoop } from '@/lib/db/coop';
import { removeBlock } from '@/lib/db/misc';
import { clearQueue, findItem, promote, setStatus } from '@/lib/db/queue';
import { addTrustedUser, removeTrustedUser } from '@/lib/db/trust';
import type { BlockKind, SettingsRow } from '@/lib/db/types';
import { skipCurrent, togglePlayback } from '@/lib/player/controls';
import {
  createStreamPlaylist,
  linkStreamPlaylist,
  unlinkStreamPlaylist,
} from '@/lib/player/playlist';
import { syncChannel } from '@/lib/player/sync';
import { parsePlaylistId } from '@/lib/spotify/parse';
import { disconnectSpotify } from '@/lib/spotify/tokens';
import { ALLOWED_PREFIXES } from '@/lib/twitch/config';
import { ensureSubscriptions } from '@/lib/twitch/eventsub';
import { getUserByLogin } from '@/lib/twitch/helix';
import { appToken, clearBotCache } from '@/lib/twitch/tokens';
import { refreshLiveStatus } from '@/lib/twitch/live';
import { errorMessage, log } from '@/lib/util/log';

const REFRESH_PATH = '/dashboard';

function refresh(): void {
  revalidatePath(REFRESH_PATH);
}

function checkbox(form: FormData, name: string): boolean {
  const value = form.get(name);
  return value === 'on' || value === 'true' || value === '1';
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Liest einen Schalter, der seinen Zielzustand mitschickt (`value=on|off`).
 * Fehlt die Angabe, wird der aktuelle Zustand umgekehrt.
 */
function explicitSwitch(form: FormData, current: boolean): boolean {
  const value = form.get('value');
  if (value === 'on') return true;
  if (value === 'off') return false;
  return !current;
}

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

export async function toggleEnabledAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  const next = explicitSwitch(form, settings.enabled);

  await updateSettings(channel.id, { enabled: next });
  log.info('settings.enabled.changed', {
    channelId: channel.id,
    enabled: next,
    via: 'dashboard:toggle',
    by: channel.twitch_login,
  });
  refresh();
}

export async function removeQueueItemAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  const itemId = text(form, 'itemId');
  if (!itemId) return;

  // Zwingend: der Eintrag muss zu DIESEM Kanal gehoeren. Sonst koennte man
  // mit einer fremden ID in anderen Queues aufraeumen.
  const item = await findItem(channel.id, itemId);
  if (!item) return;

  await setStatus(item.id, 'removed', 'dashboard');
  refresh();
}

export async function promoteQueueItemAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  const itemId = text(form, 'itemId');
  if (!itemId) return;

  await promote(channel.id, itemId);
  refresh();
}

export async function clearQueueAction(): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  await clearQueue(channel.id, 'dashboard');
  refresh();
}

export async function skipAction(): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  const result = await skipCurrent(channel, settings);
  if (!result.ok) log.warn('dashboard.skip.failed', { channelId: channel.id, error: result.error });
  refresh();
}

export async function playbackAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  const playing = form.get('playing') === 'true';

  await togglePlayback(channel, playing);
  refresh();
}

export async function refreshStateAction(): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  try {
    await refreshLiveStatus(channel, 0);
    await syncChannel(channel, { force: true, settings });
  } catch (error) {
    log.warn('dashboard.sync.failed', { channelId: channel.id, error: errorMessage(error) });
  }
  refresh();
}

/** Song aus dem Dashboard einreihen - umgeht Cooldown und Limits. */
export async function addSongAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  const query = text(form, 'query');
  if (query.length === 0) return;

  const outcome = await addRequest({
    channel,
    settings,
    chatter: {
      id: null,
      login: channel.twitch_login,
      displayName: channel.twitch_display_name,
      flags: {
        isBroadcaster: true,
        isModerator: true,
        isVip: false,
        isSubscriber: true,
        isFollower: true,
        // Aus dem Dashboard heraus ist der Streamer selbst am Werk.
        isTrusted: false,
      },
    },
    input: query,
    source: 'dashboard',
    priority: 5,
    tr: translator(settings.language),
  });

  // Hier gibt es keine Chat-Antwort, die vorgehen muesste: erst wenn der
  // Player angestossen ist, zeigt das neu geladene Dashboard den Song.
  await outcome.settled;

  refresh();
}

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  enabled: z.boolean(),
  language: z.enum(['de', 'en']),
  command_prefix: z.enum(ALLOWED_PREFIXES),
  max_requests_per_user: z.number().int().min(0).max(50),
  max_queue_length: z.number().int().min(0).max(500),
  max_song_seconds: z.number().int().min(30).max(3600),
  min_song_seconds: z.number().int().min(0).max(3600),
  cooldown_seconds: z.number().int().min(0).max(3600),
  duplicate_window_minutes: z.number().int().min(0).max(10080),
  allow_explicit: z.boolean(),
  min_role: z.enum(['viewer', 'follower', 'subscriber', 'vip', 'moderator']),
  sub_bonus_requests: z.number().int().min(0).max(50),
  offline_requests: z.boolean(),
  vote_skip_enabled: z.boolean(),
  vote_skip_votes: z.number().int().min(1).max(1000),
  queue_mode: z.enum(['managed', 'direct']),
  allow_volume_command: z.boolean(),
  reply_mode: z.enum(['chat', 'silent']),
  channel_points_enabled: z.boolean(),
  channel_points_reward_id: z.string().max(64).nullable(),
});

function int(form: FormData, name: string, fallback: number): number {
  const parsed = Number.parseInt(text(form, name), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export async function saveSettingsAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();

  const candidate = {
    enabled: checkbox(form, 'enabled'),
    language: text(form, 'language') || settings.language,
    command_prefix: text(form, 'command_prefix') || settings.command_prefix,
    max_requests_per_user: int(form, 'max_requests_per_user', settings.max_requests_per_user),
    max_queue_length: int(form, 'max_queue_length', settings.max_queue_length),
    max_song_seconds: int(form, 'max_song_seconds', settings.max_song_seconds),
    min_song_seconds: int(form, 'min_song_seconds', settings.min_song_seconds),
    cooldown_seconds: int(form, 'cooldown_seconds', settings.cooldown_seconds),
    duplicate_window_minutes: int(form, 'duplicate_window_minutes', settings.duplicate_window_minutes),
    allow_explicit: checkbox(form, 'allow_explicit'),
    min_role: text(form, 'min_role') || settings.min_role,
    sub_bonus_requests: int(form, 'sub_bonus_requests', settings.sub_bonus_requests),
    offline_requests: checkbox(form, 'offline_requests'),
    vote_skip_enabled: checkbox(form, 'vote_skip_enabled'),
    vote_skip_votes: int(form, 'vote_skip_votes', settings.vote_skip_votes),
    queue_mode: text(form, 'queue_mode') || settings.queue_mode,
    allow_volume_command: checkbox(form, 'allow_volume_command'),
    reply_mode: text(form, 'reply_mode') || settings.reply_mode,
    channel_points_enabled: checkbox(form, 'channel_points_enabled'),
    channel_points_reward_id: text(form, 'channel_points_reward_id') || null,
  };

  const parsed = settingsSchema.safeParse(candidate);
  if (!parsed.success) {
    log.warn('dashboard.settings.invalid', {
      channelId: channel.id,
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    });
    throw new Error(
      'Ungültige Eingabe: ' +
        parsed.error.issues.map((issue) => issue.path.join('.')).join(', '),
    );
  }

  const next = parsed.data as Partial<SettingsRow>;
  const updated = await updateSettings(channel.id, next);

  // Channel-Points-Webhook nur neu aufsetzen, wenn sich etwas geaendert hat.
  const pointsChanged =
    settings.channel_points_enabled !== updated.channel_points_enabled ||
    settings.channel_points_reward_id !== updated.channel_points_reward_id;

  if (pointsChanged) {
    const result = await ensureSubscriptions(channel, updated);
    if (!result.ok) {
      log.warn('dashboard.eventsub.failed', { channelId: channel.id, error: result.error });
    }
  }

  refresh();
}

// ---------------------------------------------------------------------------
// Verbindungen
// ---------------------------------------------------------------------------

export async function repairEventSubAction(): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  const result = await ensureSubscriptions(channel, settings);

  if (!result.ok) {
    await updateChannel(channel.id, { eventsub_ready: false, eventsub_error: result.error });
  }

  // Gelegenheit nutzen: den Live-Status gleich mit abgleichen.
  try {
    await refreshLiveStatus(channel, 0);
  } catch (error) {
    log.debug('dashboard.live.refresh.failed', { error: errorMessage(error) });
  }

  refresh();
}

export async function rotateOverlayTokenAction(): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  await rotateOverlayToken(channel.id);
  refresh();
}

export async function disconnectSpotifyAction(): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  await disconnectSpotify(channel.id);
  refresh();
}

/** Eigene Spotify-App des Streamers (umgeht das 25-Nutzer-Limit). */
export async function saveByoSpotifyAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const clientId = text(form, 'spotify_client_id');
  const clientSecret = text(form, 'spotify_client_secret');

  if (clientId.length === 0 && clientSecret.length === 0) {
    // Beide leer = BYO entfernen, zurueck zur Plattform-App.
    await updateChannel(channel.id, {
      spotify_client_id_enc: null,
      spotify_client_secret_enc: null,
    });
    await disconnectSpotify(channel.id);
    refresh();
    return;
  }

  if (!/^[a-f0-9]{32}$/i.test(clientId) || clientSecret.length < 20) {
    throw new Error('Client-ID oder Secret sieht nicht nach Spotify-Zugangsdaten aus.');
  }

  await updateChannel(channel.id, {
    spotify_client_id_enc: encryptSecret(clientId),
    spotify_client_secret_enc: encryptSecret(clientSecret),
  });

  // Alte Tokens gehoeren zur alten App und sind damit wertlos.
  await disconnectSpotify(channel.id);
  refresh();
}

// ---------------------------------------------------------------------------
// Sperrliste
// ---------------------------------------------------------------------------

const blockKinds: BlockKind[] = ['track', 'artist', 'user', 'word'];

/** Anker der Sperrliste - dorthin fuehrt jede Rueckmeldung zurueck. */
const BLOCKLIST_ANCHOR = 'sperrliste';

/**
 * Sperre aus dem Dashboard anlegen.
 *
 * Geht ueber dieselbe Funktion wie `!srblock` im Chat: ein Songname oder Link
 * genuegt, SongPilot sucht den Song bzw. Interpreten selbst. Vorher verlangte
 * dieses Formular eine "Song-ID" und eine "Artist-ID" - Werte, die kein
 * Streamer kennt. Wer stattdessen den Namen eintrug, bekam einen Eintrag, der
 * nie gegriffen hat.
 *
 * Die Rueckmeldung laeuft ueber die Adresse (`?sperre=...`), wie bei der
 * Spotify-Verknuepfung auch: so braucht das Formular kein eigenes Skript.
 */
export async function addBlockAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const kind = text(form, 'kind') as BlockKind;
  const value = text(form, 'value');

  if (!blockKinds.includes(kind) || value.length === 0 || value.length > 200) return;

  const result = await blockByInput(channel, { kind, value });
  refresh();

  // `redirect` beendet die Action - deshalb steht es ausserhalb jedes try.
  // Ohne Hinweis geht es auf die saubere Adresse zurueck, damit eine alte
  // Fehlermeldung nach einem erfolgreichen Versuch nicht stehen bleibt.
  const status =
    result.status === 'not_found' ? 'nichtgefunden' : result.status === 'no_spotify' ? 'spotify' : null;

  redirect(status ? `${REFRESH_PATH}?sperre=${status}#${BLOCKLIST_ANCHOR}` : `${REFRESH_PATH}#${BLOCKLIST_ANCHOR}`);
}

export async function removeBlockAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  const id = text(form, 'id');
  if (!id) return;

  await removeBlock(channel.id, id);
  refresh();
}

// ---------------------------------------------------------------------------
// Stream-Playlist
// ---------------------------------------------------------------------------

/** Legt per Klick eine neue Playlist im Spotify-Konto des Streamers an. */
export async function createPlaylistAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();

  const name = text(form, 'name');
  const isPublic = checkbox(form, 'public');

  const created = await createStreamPlaylist(channel, settings, {
    name: name.length > 0 ? name : undefined,
    isPublic,
  });

  if (!created.ok) throw new Error(`Playlist konnte nicht angelegt werden: ${created.error}`);
  refresh();
}

/** Verknüpft eine bereits vorhandene Playlist. */
export async function linkPlaylistAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const playlistId = parsePlaylistId(text(form, 'playlist'));
  if (!playlistId) {
    throw new Error('Das sieht nicht nach einer Spotify-Playlist aus. Link oder ID einfügen.');
  }

  const linked = await linkStreamPlaylist(channel, playlistId);
  if (!linked.ok) throw new Error(linked.error);
  refresh();
}

/** Löst die Verknüpfung. Die Playlist bleibt in Spotify bestehen. */
export async function unlinkPlaylistAction(): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  await unlinkStreamPlaylist(channel, settings);
  refresh();
}

/** Sammeln an- und ausschalten, ohne die Verknüpfung zu verlieren. */
export async function togglePlaylistAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  // Ausdruecklich an oder aus statt blind umzuschalten: ein Doppelklick setzte
  // den Schalter sonst zweimal um und landete wieder am Anfang.
  const next = explicitSwitch(form, settings.playlist_enabled);

  await updateSettings(channel.id, { playlist_enabled: next });
  refresh();
}

/** Pro Sendung eine eigene Playlist anlegen lassen. */
export async function togglePlaylistPerStreamAction(form: FormData): Promise<void> {
  const { channel, settings } = await requireChannelOrThrow();
  const next = explicitSwitch(form, settings.playlist_per_stream);

  await updateSettings(channel.id, { playlist_per_stream: next });
  refresh();
}

// ---------------------------------------------------------------------------
// Vertraute
// ---------------------------------------------------------------------------

/**
 * Schaltet einen Zuschauer für die Mod-Befehle frei.
 *
 * Nachgeschlagen wird über Twitch, damit die stabile User-ID gespeichert werden
 * kann – ein Login lässt sich ändern, eine Berechtigung darf dadurch weder
 * verschwinden noch auf jemand anderen übergehen.
 */
export async function addTrustedAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const login = text(form, 'login').replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(login)) {
    throw new Error('Das ist kein gültiger Twitch-Name.');
  }

  const token = await appToken();
  if (!token.ok) throw new Error('Twitch ist gerade nicht erreichbar.');

  const user = await getUserByLogin(token.value, login);
  if (!user.ok) throw new Error(`Den Twitch-Account "${login}" gibt es nicht.`);

  if (user.value.id === channel.twitch_user_id) {
    throw new Error('Du bist der Broadcaster – du hast die Rechte ohnehin.');
  }

  await addTrustedUser({
    channelId: channel.id,
    twitchUserId: user.value.id,
    twitchLogin: user.value.login,
    displayName: user.value.display_name,
    addedBy: channel.twitch_login,
  });

  refresh();
}

export async function removeTrustedAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const twitchUserId = text(form, 'twitchUserId');
  if (!twitchUserId) return;

  await removeTrustedUser(channel.id, { twitchUserId });
  refresh();
}

// ---------------------------------------------------------------------------
// Gemeinsame Song-Requests (Koop)
// ---------------------------------------------------------------------------

/**
 * Lädt einen anderen Streamer ein.
 *
 * Eingeladen wird über den Twitch-Namen, nachgeschlagen wird aber der bei
 * SongPilot registrierte Kanal: ohne eigenen Account gäbe es keine Queue, in
 * die gespiegelt werden könnte, und niemanden, der zustimmen kann.
 */
export async function inviteCoopAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();

  const login = text(form, 'login').replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(login)) {
    throw new Error('Das ist kein gültiger Twitch-Name.');
  }
  if (login === channel.twitch_login.toLowerCase()) {
    throw new Error('Dich selbst einzuladen ergibt wenig Sinn.');
  }

  const partner = await findChannelForCoop(login);
  if (!partner) {
    // Die Adresse dieser Instanz nennen, nicht die oeffentliche: wer SongPilot
    // selbst betreibt, laedt Leute auf SEINE Instanz ein.
    throw new Error(
      `"${login}" nutzt SongPilot noch nicht. Er muss sich einmal unter ` +
        `${new URL(appUrl()).host} mit Twitch anmelden – danach kannst du ihn einladen.`,
    );
  }

  const session = await inviteCoop(channel.id, partner.id);
  if (!session) {
    throw new Error(
      'Einladung nicht möglich – einer von euch steckt noch in einer anderen ' +
        'Sitzung. Beendet die erst.',
    );
  }

  refresh();
}

/** Einladung annehmen oder ablehnen. */
export async function respondCoopAction(form: FormData): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  await respondCoop(channel.id, form.get('accept') === 'true');
  refresh();
}

/** Beendet die Kopplung – immer für beide Seiten. */
export async function endCoopAction(): Promise<void> {
  const { channel } = await requireChannelOrThrow();
  await endCoop(channel.id);
  refresh();
}

// ---------------------------------------------------------------------------
// Bot-Account der Instanz
// ---------------------------------------------------------------------------

/**
 * Trennt den dedizierten Bot-Account.
 *
 * Nur für den Betreiber: Der Bot schreibt im Namen aller Kanäle, die ihn als
 * Absender gewählt haben. Ihn zu entfernen ist ein instanzweiter Eingriff und
 * gehört nicht in die Hand eines beliebigen angemeldeten Nutzers.
 */
export async function disconnectBotAccountAction(): Promise<void> {
  const { session } = await requireChannelOrThrow();

  const owner = env.ownerTwitchLogin;
  if (!owner || session.twitchLogin.toLowerCase() !== owner) {
    throw new Error('Das darf nur der Betreiber der Instanz.');
  }

  await deleteBotAccount();
  clearBotCache();
  refresh();
}
