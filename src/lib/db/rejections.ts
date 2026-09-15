import 'server-only';

import { db } from '@/lib/supabase';
import type { RequestSource } from '@/lib/db/types';
import { errorMessage, log } from '@/lib/util/log';

/**
 * Abgelehnte Songwuensche.
 *
 * Angenommene Wuensche stehen in queue_items. Abgelehnte verschwanden bisher
 * spurlos - der Zuschauer bekam eine Absage im Chat, danach war sie weg. Im
 * Betrieb fuehrt das zum Raten: "Einstellung geaendert, geht trotzdem nicht"
 * liess sich nicht beantworten, weil es keinerlei Aufzeichnung gab.
 */

export type RejectionRow = {
  id: string;
  channel_id: string;
  input: string;
  reason: string;
  requested_by: string | null;
  source: string;
  created_at: string;
};

/**
 * Haelt eine Absage fest. Wirft nie.
 *
 * Eine misslungene Aufzeichnung darf den Ablauf nicht stoeren - sie ist
 * Diagnosehilfe, nicht Teil der Funktion.
 */
export async function recordRejection(input: {
  channelId: string;
  input: string;
  reason: string;
  requestedBy: string | null;
  source: RequestSource;
}): Promise<void> {
  try {
    const result = await db().from('request_rejections').insert({
      channel_id: input.channelId,
      input: input.input.slice(0, 300),
      reason: input.reason.slice(0, 300),
      requested_by: input.requestedBy,
      source: input.source,
    });

    if (result.error) throw new Error(result.error.message);
  } catch (error) {
    log.debug('rejection.record.failed', {
      channelId: input.channelId,
      error: errorMessage(error),
    });
  }
}

export async function listRejections(channelId: string, limit = 15): Promise<RejectionRow[]> {
  const result = await db()
    .from('request_rejections')
    .select('*')
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (result.error) throw new Error(`DB-Fehler (listRejections): ${result.error.message}`);
  return (result.data ?? []) as RejectionRow[];
}
