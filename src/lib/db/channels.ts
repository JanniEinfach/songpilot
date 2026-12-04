import 'server-only';

import { randomToken } from '@/lib/crypto';
import { db, unwrap, unwrapMaybe } from '@/lib/supabase';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';

const CHANNEL_TABLE = 'channels';
const SETTINGS_TABLE = 'channel_settings';

export async function findChannelById(id: string): Promise<ChannelRow | null> {
  const result = await db()
    .from(CHANNEL_TABLE)
    .select('*')
    .eq('id', id)
    .maybeSingle<ChannelRow>();
  return unwrapMaybe(result, 'findChannelById');
}

export async function findChannelByTwitchUserId(twitchUserId: string): Promise<ChannelRow | null> {
  const result = await db()
    .from(CHANNEL_TABLE)
    .select('*')
    .eq('twitch_user_id', twitchUserId)
    .maybeSingle<ChannelRow>();
  return unwrapMaybe(result, 'findChannelByTwitchUserId');
}

export async function findChannelByLogin(login: string): Promise<ChannelRow | null> {
  const result = await db()
    .from(CHANNEL_TABLE)
    .select('*')
    .ilike('twitch_login', login)
    .limit(1)
    .maybeSingle<ChannelRow>();
  return unwrapMaybe(result, 'findChannelByLogin');
}

export async function findChannelByOverlayToken(token: string): Promise<ChannelRow | null> {
  if (!token || token.length < 16) return null;
  const result = await db()
    .from(CHANNEL_TABLE)
    .select('*')
    .eq('overlay_token', token)
    .maybeSingle<ChannelRow>();
  return unwrapMaybe(result, 'findChannelByOverlayToken');
}

export type TwitchIdentity = {
  twitchUserId: string;
  login: string;
  displayName: string;
  avatarUrl: string | null;
  accessTokenEnc: string | null;
  refreshTokenEnc: string | null;
  expiresAt: string | null;
  scopes: string[];
};

/** Legt den Kanal beim ersten Login an oder aktualisiert Profil + Tokens. */
export async function upsertChannelFromTwitch(identity: TwitchIdentity): Promise<ChannelRow> {
  const existing = await findChannelByTwitchUserId(identity.twitchUserId);

  const patch = {
    twitch_login: identity.login,
    twitch_display_name: identity.displayName,
    twitch_avatar_url: identity.avatarUrl,
    twitch_access_token_enc: identity.accessTokenEnc,
    twitch_refresh_token_enc: identity.refreshTokenEnc,
    twitch_token_expires_at: identity.expiresAt,
    twitch_scopes: identity.scopes,
    last_seen_at: new Date().toISOString(),
  };

  if (existing) {
    const result = await db()
      .from(CHANNEL_TABLE)
      .update(patch)
      .eq('id', existing.id)
      .select('*')
      .single<ChannelRow>();
    return unwrap(result, 'updateChannel');
  }

  const inserted = await db()
    .from(CHANNEL_TABLE)
    .insert({
      twitch_user_id: identity.twitchUserId,
      overlay_token: randomToken(24),
      ...patch,
    })
    .select('*')
    .single<ChannelRow>();

  const channel = unwrap(inserted, 'insertChannel');
  await ensureSettings(channel.id);
  return channel;
}

export async function updateChannel(
  channelId: string,
  patch: Partial<ChannelRow>,
): Promise<ChannelRow> {
  const result = await db()
    .from(CHANNEL_TABLE)
    .update(patch)
    .eq('id', channelId)
    .select('*')
    .single<ChannelRow>();
  return unwrap(result, 'updateChannel');
}

export async function rotateOverlayToken(channelId: string): Promise<string> {
  const token = randomToken(24);
  await updateChannel(channelId, { overlay_token: token });
  return token;
}

export async function getSettings(channelId: string): Promise<SettingsRow> {
  const result = await db()
    .from(SETTINGS_TABLE)
    .select('*')
    .eq('channel_id', channelId)
    .maybeSingle<SettingsRow>();

  const row = unwrapMaybe(result, 'getSettings');
  if (row) return row;
  return ensureSettings(channelId);
}

export async function ensureSettings(channelId: string): Promise<SettingsRow> {
  const result = await db()
    .from(SETTINGS_TABLE)
    .upsert({ channel_id: channelId }, { onConflict: 'channel_id' })
    .select('*')
    .single<SettingsRow>();
  return unwrap(result, 'ensureSettings');
}

export async function updateSettings(
  channelId: string,
  patch: Partial<SettingsRow>,
): Promise<SettingsRow> {
  const result = await db()
    .from(SETTINGS_TABLE)
    .update(patch)
    .eq('channel_id', channelId)
    .select('*')
    .single<SettingsRow>();
  return unwrap(result, 'updateSettings');
}

/**
 * Sperre fuer Token-Refresh. Twitch invalidiert alte Refresh-Tokens, deshalb
 * darf nur eine Lambda-Instanz gleichzeitig refreshen. Das bedingte UPDATE ist
 * in Postgres atomar - wer eine Zeile zurueckbekommt, hat die Sperre.
 */
export async function tryAcquireRefreshLock(
  channelId: string,
  column: 'twitch_refresh_lock_at' | 'spotify_refresh_lock_at',
  staleSeconds = 15,
): Promise<boolean> {
  const staleBefore = new Date(Date.now() - staleSeconds * 1000).toISOString();

  const result = await db()
    .from(CHANNEL_TABLE)
    .update({ [column]: new Date().toISOString() })
    .eq('id', channelId)
    .or(`${column}.is.null,${column}.lt.${staleBefore}`)
    .select('id');

  if (result.error) throw new Error(`DB-Fehler (refreshLock): ${result.error.message}`);
  return (result.data ?? []).length > 0;
}

export async function releaseRefreshLock(
  channelId: string,
  column: 'twitch_refresh_lock_at' | 'spotify_refresh_lock_at',
): Promise<void> {
  await db().from(CHANNEL_TABLE).update({ [column]: null }).eq('id', channelId);
}

export async function markSynced(channelId: string): Promise<void> {
  await db()
    .from(CHANNEL_TABLE)
    .update({ last_sync_at: new Date().toISOString() })
    .eq('id', channelId);
}

/** Kanal-IDs, die der Cron abgleichen soll. */
export async function channelsDueForSync(limit = 25): Promise<string[]> {
  const result = await db().rpc('sp_due_for_sync', { p_limit: limit });
  if (result.error) throw new Error(`DB-Fehler (sp_due_for_sync): ${result.error.message}`);
  const rows = (result.data ?? []) as string[] | { id: string }[];
  return rows.map((row) => (typeof row === 'string' ? row : row.id));
}

/**
 * Kanal-Liste fuer den IRC-Worker: nur Login und Command-Prefix.
 *
 * Geliefert werden ALLE Kanaele, auch solche mit abgeschalteten Requests.
 * Frueher fehlten die - der Worker verliess dann den Chat, und danach kam kein
 * einziger Befehl mehr an: weder `!sron`, um die Requests wieder
 * einzuschalten, noch `!skip` oder `!song`. "Requests aus" heisst: keine
 * neuen Wuensche. Es heisst nicht: Bot weg.
 *
 * Bewusst ZWEI einfache Abfragen statt einer Embed-Abfrage
 * (`channel_settings(...)`): Embeds haengen daran, dass PostgREST die
 * Fremdschluessel-Beziehung in seinem Schema-Cache kennt, und liefern bei
 * 1:1-Beziehungen ein Objekt statt eines Arrays. Beides hat hier schon zu
 * einem 500er gefuehrt. Zwei Abfragen sind bei <=500 Kanaelen billig und
 * haengen von keiner Cache-Erkennung ab.
 */
export async function listChannelsForWorker(): Promise<
  { id: string; login: string; prefix: string }[]
> {
  const channelsResult = await db()
    .from(CHANNEL_TABLE)
    .select('id, twitch_login')
    .limit(500)
    .returns<{ id: string; twitch_login: string }[]>();

  const channels = unwrap(channelsResult, 'listChannelsForWorker/channels');
  if (channels.length === 0) return [];

  const settingsResult = await db()
    .from(SETTINGS_TABLE)
    .select('channel_id, command_prefix')
    .in(
      'channel_id',
      channels.map((row) => row.id),
    )
    .returns<{ channel_id: string; command_prefix: string }[]>();

  const settings = new Map(
    unwrap(settingsResult, 'listChannelsForWorker/settings').map((row) => [row.channel_id, row]),
  );

  return channels.map((channel) => ({
    id: channel.id,
    login: channel.twitch_login,
    prefix: settings.get(channel.id)?.command_prefix ?? '!',
  }));
}
