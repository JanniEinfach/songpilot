import 'server-only';

import { db } from '@/lib/supabase';
import type { ChannelRow } from '@/lib/db/types';

/**
 * Koop-Sitzungen: zwei Streamer koppeln ihre Warteschlangen.
 *
 * Bewusst als Zusatzfunktion gebaut, die man jedes Mal neu einschaltet - es
 * gibt keinen Schalter in den Einstellungen, der dauerhaft an bleibt. Ohne
 * aktive Sitzung verhaelt sich SongPilot exakt wie vorher.
 */

export type CoopSessionRow = {
  id: string;
  channel_low: string;
  channel_high: string;
  invited_by: string;
  accepted_low: boolean;
  accepted_high: boolean;
  status: 'pending' | 'active' | 'ended';
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
};

/** Sicht eines Kanals auf die Sitzung - ohne low/high-Denksport. */
export type CoopView = {
  session: CoopSessionRow;
  partnerChannelId: string;
  /** Habe ich zugestimmt? */
  mine: boolean;
  /** Hat die Gegenseite zugestimmt? */
  theirs: boolean;
  /** Ging die Einladung von mir aus? */
  invitedByMe: boolean;
  active: boolean;
};

function view(session: CoopSessionRow, channelId: string): CoopView {
  const isLow = session.channel_low === channelId;

  return {
    session,
    partnerChannelId: isLow ? session.channel_high : session.channel_low,
    mine: isLow ? session.accepted_low : session.accepted_high,
    theirs: isLow ? session.accepted_high : session.accepted_low,
    invitedByMe: session.invited_by === channelId,
    active: session.status === 'active',
  };
}

/**
 * Offene oder laufende Sitzung dieses Kanals, falls es eine gibt.
 *
 * Bewusst `limit(1)` statt `maybeSingle()`: letzteres wirft, sobald mehr als
 * eine Zeile zurueckkommt. Dass das nicht passieren kann, sichert zwar
 * sp_coop_invite ab - aber eine Nebenkarte im Dashboard soll nicht an einer
 * Annahme haengen, die irgendwann jemand anders aufweicht.
 */
export async function findCoopSession(channelId: string): Promise<CoopView | null> {
  const result = await db()
    .from('coop_sessions')
    .select('*')
    .neq('status', 'ended')
    .or(`channel_low.eq.${channelId},channel_high.eq.${channelId}`)
    .limit(1);

  if (result.error) throw new Error(`DB-Fehler (findCoopSession): ${result.error.message}`);

  const row = (result.data ?? [])[0] as CoopSessionRow | undefined;
  return row ? view(row, channelId) : null;
}

/**
 * Mit wem laeuft gerade eine AKTIVE Sitzung?
 *
 * Wird bei jedem angenommenen Wunsch aufgerufen, deshalb die schlanke
 * Funktion statt der vollen Zeile. Liefert `null`, wenn nichts laeuft - der
 * Normalfall.
 */
export async function findCoopPartnerId(channelId: string): Promise<string | null> {
  const result = await db().rpc('sp_coop_partner', { p_channel: channelId });
  if (result.error) throw new Error(`DB-Fehler (sp_coop_partner): ${result.error.message}`);
  return typeof result.data === 'string' ? result.data : null;
}

export async function inviteCoop(fromChannelId: string, toChannelId: string): Promise<CoopView | null> {
  const result = await db().rpc('sp_coop_invite', { p_from: fromChannelId, p_to: toChannelId });
  if (result.error) throw new Error(`DB-Fehler (sp_coop_invite): ${result.error.message}`);

  const rows = (result.data ?? []) as CoopSessionRow[];
  return rows[0] ? view(rows[0], fromChannelId) : null;
}

export async function respondCoop(channelId: string, accept: boolean): Promise<CoopView | null> {
  const result = await db().rpc('sp_coop_respond', { p_channel: channelId, p_accept: accept });
  if (result.error) throw new Error(`DB-Fehler (sp_coop_respond): ${result.error.message}`);

  const rows = (result.data ?? []) as CoopSessionRow[];
  return rows[0] ? view(rows[0], channelId) : null;
}

/** Beendet die Sitzung - fuer beide Seiten. Liefert die Anzahl beendeter Zeilen. */
export async function endCoop(channelId: string): Promise<number> {
  const result = await db().rpc('sp_coop_end', { p_channel: channelId });
  if (result.error) throw new Error(`DB-Fehler (sp_coop_end): ${result.error.message}`);
  return typeof result.data === 'number' ? result.data : 0;
}

/** Kanaele, die als Partner in Frage kommen (fuer die Einladung im Dashboard). */
export async function findChannelForCoop(login: string): Promise<ChannelRow | null> {
  const result = await db()
    .from('channels')
    .select('*')
    .eq('twitch_login', login.toLowerCase())
    .maybeSingle<ChannelRow>();

  if (result.error) throw new Error(`DB-Fehler (findChannelForCoop): ${result.error.message}`);
  return result.data ?? null;
}
