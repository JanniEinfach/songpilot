import 'server-only';

import { db, unwrap } from '@/lib/supabase';
import type { BlocklistRow, BlockKind, StatsPayload } from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Blocklist
// ---------------------------------------------------------------------------

export async function listBlocklist(channelId: string): Promise<BlocklistRow[]> {
  const result = await db()
    .from('blocklist')
    .select('*')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(500)
    .returns<BlocklistRow[]>();

  return unwrap(result, 'listBlocklist');
}

/**
 * Spotify-IDs sind case-sensitive (base62) und werden deshalb unveraendert
 * gespeichert. Logins und Worte werden normalisiert, damit der Vergleich
 * unabhaengig von der Schreibweise funktioniert.
 */
export function normalizeBlockValue(kind: BlockKind, value: string): string {
  return kind === 'user' || kind === 'word' ? value.trim().toLowerCase() : value.trim();
}

export async function addBlock(
  channelId: string,
  kind: BlockKind,
  value: string,
  label: string | null = null,
): Promise<void> {
  const result = await db()
    .from('blocklist')
    .upsert(
      { channel_id: channelId, kind, value: normalizeBlockValue(kind, value), label },
      { onConflict: 'channel_id,kind,value' },
    );

  if (result.error) throw new Error(`DB-Fehler (addBlock): ${result.error.message}`);
}

/** Eintrag der Sperrliste ohne Zeitstempel - mehr braucht die Pruefung nicht. */
export type BlockEntryRow = Pick<BlocklistRow, 'id' | 'kind' | 'value' | 'label'>;

/**
 * Obergrenze der geladenen Eintraege. PostgREST liefert ohnehin hoechstens
 * 1000 Zeilen pro Abfrage; eine Sperrliste in dieser Groesse gibt es praktisch
 * nicht.
 */
const BLOCK_ENTRY_LIMIT = 1000;

/**
 * Die ganze Sperrliste eines Kanals in EINER Abfrage.
 *
 * Vorher waren es pro Songwunsch drei: gesperrte Zuschauer, gesperrte
 * Songs/Interpreten und die Wortfilter - hintereinander. Die Liste ist klein,
 * also wird sie einmal geladen und im Speicher ausgewertet
 * (siehe `@/lib/bot/block-rules`). Neueste zuerst, damit bei mehreren Treffern
 * der juengste Eintrag genannt wird.
 */
export async function loadBlockEntries(channelId: string): Promise<BlockEntryRow[]> {
  const result = await db()
    .from('blocklist')
    .select('id, kind, value, label')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(BLOCK_ENTRY_LIMIT)
    .returns<BlockEntryRow[]>();

  return unwrap(result, 'loadBlockEntries');
}

export async function removeBlock(channelId: string, id: string): Promise<void> {
  const result = await db().from('blocklist').delete().eq('channel_id', channelId).eq('id', id);
  if (result.error) throw new Error(`DB-Fehler (removeBlock): ${result.error.message}`);
}

/** Entfernt mehrere Eintraege auf einmal. Liefert, wie viele es wirklich waren. */
export async function removeBlocksByIds(channelId: string, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;

  const result = await db()
    .from('blocklist')
    .delete()
    .eq('channel_id', channelId)
    .in('id', [...ids])
    .select('id');

  if (result.error) throw new Error(`DB-Fehler (removeBlocksByIds): ${result.error.message}`);
  return (result.data ?? []).length;
}

// ---------------------------------------------------------------------------
// EventSub-Buchhaltung
// ---------------------------------------------------------------------------

export async function recordSubscription(
  channelId: string,
  type: string,
  subscriptionId: string,
  status: string,
): Promise<void> {
  const result = await db()
    .from('eventsub_subscriptions')
    .upsert(
      { channel_id: channelId, type, subscription_id: subscriptionId, status },
      { onConflict: 'channel_id,type' },
    );

  if (result.error) throw new Error(`DB-Fehler (recordSubscription): ${result.error.message}`);
}

export async function listSubscriptions(
  channelId: string,
): Promise<{ type: string; subscription_id: string; status: string }[]> {
  const result = await db()
    .from('eventsub_subscriptions')
    .select('type, subscription_id, status')
    .eq('channel_id', channelId)
    .returns<{ type: string; subscription_id: string; status: string }[]>();

  return unwrap(result, 'listSubscriptions');
}

/**
 * Status einer Subscription nachziehen.
 *
 * Beim Anlegen liefert Twitch immer "webhook_callback_verification_pending" -
 * die Verifizierung passiert erst danach. Ohne dieses Update stand in unserer
 * Tabelle dauerhaft "pending", obwohl Twitch die Subscription laengst auf
 * "enabled" gesetzt hatte.
 */
export async function setSubscriptionStatus(
  subscriptionId: string,
  status: string,
): Promise<void> {
  const result = await db()
    .from('eventsub_subscriptions')
    .update({ status })
    .eq('subscription_id', subscriptionId);

  if (result.error) {
    throw new Error(`DB-Fehler (setSubscriptionStatus): ${result.error.message}`);
  }
}

export async function dropSubscriptions(channelId: string): Promise<void> {
  await db().from('eventsub_subscriptions').delete().eq('channel_id', channelId);
}

// ---------------------------------------------------------------------------
// Idempotenz fuer EventSub-Nachrichten
// ---------------------------------------------------------------------------

/** true = Nachricht ist neu, false = Wiederholung (dann verwerfen). */
export async function claimEvent(messageId: string): Promise<boolean> {
  const result = await db()
    .from('processed_events')
    .upsert({ id: messageId }, { onConflict: 'id', ignoreDuplicates: true })
    .select('id');

  if (result.error) throw new Error(`DB-Fehler (claimEvent): ${result.error.message}`);
  return (result.data ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// OAuth-State (CSRF)
// ---------------------------------------------------------------------------

/**
 * Anbieter eines OAuth-Vorgangs.
 *
 * 'twitch-bot' ist bewusst ein eigener Wert und nicht bloss ein Zusatzfeld:
 * der Bot-Login nutzt dieselbe Callback-URL wie der Streamer-Login. Ohne
 * saubere Trennung koennte eine Bot-Autorisierung als Anmeldung durchgehen
 * und eine Sitzung eroeffnen.
 */
export type OAuthProvider = 'twitch' | 'spotify' | 'twitch-bot';

export async function saveOAuthState(input: {
  state: string;
  provider: OAuthProvider;
  channelId: string | null;
  redirect: string | null;
}): Promise<void> {
  const result = await db().from('oauth_states').insert({
    state: input.state,
    provider: input.provider,
    channel_id: input.channelId,
    redirect: input.redirect,
  });

  if (result.error) throw new Error(`DB-Fehler (saveOAuthState): ${result.error.message}`);
}

/** Liest und verbraucht den State (einmalige Verwendung). */
export async function consumeOAuthState(
  state: string,
  provider: OAuthProvider,
  maxAgeSeconds = 900,
): Promise<{ channelId: string | null; redirect: string | null } | null> {
  const result = await db()
    .from('oauth_states')
    .delete()
    .eq('state', state)
    .eq('provider', provider)
    .select('channel_id, redirect, created_at')
    .maybeSingle<{ channel_id: string | null; redirect: string | null; created_at: string }>();

  if (result.error) throw new Error(`DB-Fehler (consumeOAuthState): ${result.error.message}`);
  if (!result.data) return null;

  const age = (Date.now() - Date.parse(result.data.created_at)) / 1000;
  if (age > maxAgeSeconds) return null;

  return { channelId: result.data.channel_id, redirect: result.data.redirect };
}

// ---------------------------------------------------------------------------
// Statistik + Aufraeumen
// ---------------------------------------------------------------------------

export async function readStats(channelId: string, days = 30): Promise<StatsPayload> {
  const result = await db().rpc('sp_stats', { p_channel: channelId, p_days: days });
  if (result.error) throw new Error(`DB-Fehler (sp_stats): ${result.error.message}`);
  return result.data as StatsPayload;
}

export async function cleanupHousekeeping(): Promise<void> {
  const result = await db().rpc('sp_cleanup');
  if (result.error) throw new Error(`DB-Fehler (sp_cleanup): ${result.error.message}`);
}
