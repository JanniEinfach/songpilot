import 'server-only';

import { claimNext, revertToQueued } from '@/lib/db/queue';
import type { ChannelRow, QueueItemRow } from '@/lib/db/types';
import {
  addToQueue,
  isNoActiveDevice,
  isNotConnected,
  isPremiumRequired,
  isRateLimited,
} from '@/lib/spotify/api';
import { log } from '@/lib/util/log';

export type PushReason = 'none' | 'no_device' | 'premium' | 'not_connected' | 'rate_limited' | 'error';

export type PushOutcome = {
  item: QueueItemRow | null;
  reason: PushReason;
  message?: string;
};

/**
 * Uebergibt den naechsten Song an die Spotify-Queue.
 *
 * Warum nicht direkt bei jedem `!sr`? Weil Spotify keine Moeglichkeit bietet,
 * etwas aus der eigenen Queue zu entfernen oder umzusortieren. Wir halten die
 * Reihenfolge deshalb in unserer DB und geben immer nur genau einen Song
 * kurz vor Ende des laufenden Tracks weiter. So funktionieren remove, promote
 * und clearqueue wirklich - und nicht nur auf dem Papier.
 */
export async function pushNext(
  channel: ChannelRow,
  deviceId?: string,
): Promise<PushOutcome> {
  const item = await claimNext(channel.id);
  if (!item) return { item: null, reason: 'none' };

  const result = await addToQueue(channel, item.track_uri, deviceId);

  if (result.ok) {
    log.info('player.pushed', {
      channelId: channel.id,
      itemId: item.id,
      track: item.track_name,
    });
    return { item, reason: 'none' };
  }

  // Fehlgeschlagen -> Reservierung zuruecknehmen, damit der Song nicht verloren geht.
  await revertToQueued(item.id);

  if (isNoActiveDevice(result.error)) {
    return { item: null, reason: 'no_device', message: result.error.message };
  }
  if (isPremiumRequired(result.error)) {
    return { item: null, reason: 'premium', message: result.error.message };
  }
  if (isNotConnected(result.error)) {
    return { item: null, reason: 'not_connected', message: result.error.message };
  }
  if (isRateLimited(result.error)) {
    return { item: null, reason: 'rate_limited', message: result.error.message };
  }

  log.warn('player.push.failed', {
    channelId: channel.id,
    itemId: item.id,
    status: result.error.status,
    message: result.error.message,
  });

  return { item: null, reason: 'error', message: result.error.message };
}
