import 'server-only';

import { db, unwrap } from '@/lib/supabase';

/**
 * Vertraute: Zuschauer, die die Mod-Befehle von SongPilot nutzen duerfen,
 * ohne auf Twitch Moderator zu sein.
 *
 * Nachgeschlagen wird ueber die Twitch-User-ID. Logins lassen sich aendern,
 * IDs nicht - eine Berechtigung darf nicht dadurch verschwinden oder
 * versehentlich auf jemand anderen uebergehen, dass sich jemand umbenennt.
 */

export type TrustedUser = {
  channel_id: string;
  twitch_user_id: string;
  twitch_login: string;
  display_name: string | null;
  added_by: string | null;
  created_at: string;
};

export async function isTrustedUser(channelId: string, twitchUserId: string): Promise<boolean> {
  if (!twitchUserId) return false;

  const result = await db()
    .from('trusted_users')
    .select('twitch_user_id')
    .eq('channel_id', channelId)
    .eq('twitch_user_id', twitchUserId)
    .maybeSingle<{ twitch_user_id: string }>();

  if (result.error) throw new Error(`DB-Fehler (isTrustedUser): ${result.error.message}`);
  return result.data !== null;
}

export async function listTrustedUsers(channelId: string): Promise<TrustedUser[]> {
  const result = await db()
    .from('trusted_users')
    .select('*')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: true })
    .limit(200)
    .returns<TrustedUser[]>();

  return unwrap(result, 'listTrustedUsers');
}

/** `true` = neu hinzugefuegt, `false` = war schon eingetragen. */
export async function addTrustedUser(input: {
  channelId: string;
  twitchUserId: string;
  twitchLogin: string;
  displayName: string | null;
  addedBy: string | null;
}): Promise<boolean> {
  const result = await db()
    .from('trusted_users')
    .upsert(
      {
        channel_id: input.channelId,
        twitch_user_id: input.twitchUserId,
        twitch_login: input.twitchLogin.toLowerCase(),
        display_name: input.displayName,
        added_by: input.addedBy,
      },
      { onConflict: 'channel_id,twitch_user_id', ignoreDuplicates: true },
    )
    .select('twitch_user_id');

  if (result.error) throw new Error(`DB-Fehler (addTrustedUser): ${result.error.message}`);
  return (result.data ?? []).length > 0;
}

/** Entfernt anhand der ID oder - als Rueckfall - anhand des Logins. */
export async function removeTrustedUser(
  channelId: string,
  identifier: { twitchUserId?: string | null; twitchLogin?: string | null },
): Promise<number> {
  const query = db().from('trusted_users').delete().eq('channel_id', channelId);

  const scoped = identifier.twitchUserId
    ? query.eq('twitch_user_id', identifier.twitchUserId)
    : query.ilike('twitch_login', (identifier.twitchLogin ?? '').toLowerCase());

  const result = await scoped.select('twitch_user_id');
  if (result.error) throw new Error(`DB-Fehler (removeTrustedUser): ${result.error.message}`);
  return (result.data ?? []).length;
}
