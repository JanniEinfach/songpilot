import 'server-only';

import { updateChannel } from '@/lib/db/channels';
import type { ChannelRow } from '@/lib/db/types';
import { isStreamLive } from '@/lib/twitch/helix';
import { appToken } from '@/lib/twitch/tokens';
import { log } from '@/lib/util/log';
import { ageInSeconds } from '@/lib/util/misc';

/**
 * Gleicht den Live-Status aktiv mit Twitch ab.
 *
 * Warum ueberhaupt, wenn es doch stream.online und stream.offline gibt?
 * Weil EventSub nur Ereignisse liefert, die NACH dem Anlegen der Subscription
 * passieren. Wer beim Verbinden schon live war, bekommt nie ein
 * stream.online - und bliebe dauerhaft auf "offline" stehen. Genau das ist in
 * der Praxis passiert: Stream seit 17:39, Subscription um 20:50.
 *
 * Events bleiben der schnelle Weg, dieser Abgleich ist die Absicherung.
 * Benutzt wird der App-Token: /helix/streams braucht keine Nutzerrechte, und
 * so muss fuer eine reine Statusabfrage kein Nutzer-Token erneuert werden.
 */
export async function refreshLiveStatus(
  channel: ChannelRow,
  maxAgeSeconds = 60,
): Promise<boolean> {
  if (ageInSeconds(channel.live_checked_at) < maxAgeSeconds) {
    return channel.is_live;
  }

  const token = await appToken();
  if (!token.ok) return channel.is_live;

  const result = await isStreamLive(token.value, channel.twitch_user_id);
  if (!result.ok) {
    log.debug('twitch.live.check.failed', { channelId: channel.id, error: result.error });
    return channel.is_live;
  }

  try {
    await updateChannel(channel.id, {
      is_live: result.value,
      live_checked_at: new Date().toISOString(),
    });
  } catch (error) {
    log.warn('twitch.live.persist.failed', { channelId: channel.id, error: String(error) });
    return result.value;
  }

  if (result.value !== channel.is_live) {
    log.info('twitch.live.corrected', {
      channelId: channel.id,
      war: channel.is_live,
      ist: result.value,
    });
  }

  return result.value;
}
