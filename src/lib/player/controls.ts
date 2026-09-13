import 'server-only';

import { findPlaying, findPushed, listPending, setStatus } from '@/lib/db/queue';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { pushNext } from '@/lib/player/push';
import { syncChannel } from '@/lib/player/sync';
import {
  isNoActiveDevice,
  isPremiumRequired,
  setPlaying,
  setVolume,
  skipToNext,
} from '@/lib/spotify/api';
import { errorMessage, log } from '@/lib/util/log';

export type ControlResult = {
  ok: boolean;
  /** Titel des betroffenen Songs, falls bekannt. */
  title: string | null;
  error?: 'no_device' | 'premium' | 'nothing_playing' | 'failed';
  message?: string;
};

/**
 * Aktuellen Song ueberspringen.
 *
 * Wichtig ist die Reihenfolge: erst unseren naechsten Song in die
 * Spotify-Queue schieben, dann skippen. Sonst springt Spotify in die eigene
 * Playlist und unsere Queue wird uebergangen.
 */
export async function skipCurrent(
  channel: ChannelRow,
  settings: SettingsRow,
): Promise<ControlResult> {
  const { snapshot } = await syncChannel(channel, { force: true, settings });
  const title = snapshot?.track_name ?? null;

  if (!snapshot?.track_name) {
    return { ok: false, title: null, error: 'nothing_playing' };
  }

  if (settings.queue_mode === 'managed') {
    const pushed = await findPushed(channel.id);
    if (!pushed) {
      const pending = await listPending(channel.id, 1);
      if (pending.length > 0) {
        const outcome = await pushNext(channel);

        // Ohne Geraet oder ohne Premium wuerde auch der Skip scheitern -
        // dann lieber gleich die richtige Meldung zeigen.
        if (outcome.reason === 'no_device') return { ok: false, title, error: 'no_device' };
        if (outcome.reason === 'premium') return { ok: false, title, error: 'premium' };

        // Bei allem anderen wird trotzdem uebersprungen: wer auf Skip drueckt,
        // will vor allem, dass der laufende Song aufhoert. Spotify spielt dann
        // allerdings mit seinem eigenen Kontext weiter - das gehoert ins Log.
        if (outcome.reason !== 'none') {
          log.warn('controls.skip.push_failed', {
            channelId: channel.id,
            reason: outcome.reason,
            message: outcome.message,
          });
        }
      }
    }
  }

  // Den laufenden Eintrag VOR dem Skip merken. Wird er erst danach gesucht,
  // kann ein paralleler Sync bereits den Folgesong als 'playing' eingetragen
  // haben - und der wuerde dann faelschlich als uebersprungen gelten.
  const wasPlaying = await findPlaying(channel.id);

  const result = await skipToNext(channel);
  if (!result.ok) {
    if (isNoActiveDevice(result.error)) return { ok: false, title, error: 'no_device' };
    if (isPremiumRequired(result.error)) return { ok: false, title, error: 'premium' };
    log.warn('controls.skip.failed', { channelId: channel.id, error: result.error.message });
    return { ok: false, title, error: 'failed', message: result.error.message };
  }

  if (wasPlaying) {
    await setStatus(wasPlaying.id, 'skipped', 'skip');
  }

  // Snapshot bewusst invalidieren, damit das Overlay sofort nachzieht.
  try {
    await syncChannel(channel, { force: true, settings });
  } catch (error) {
    log.debug('controls.skip.resync', { error: errorMessage(error) });
  }

  return { ok: true, title };
}

export async function togglePlayback(
  channel: ChannelRow,
  playing: boolean,
): Promise<ControlResult> {
  const result = await setPlaying(channel, playing);
  if (!result.ok) {
    if (isNoActiveDevice(result.error)) return { ok: false, title: null, error: 'no_device' };
    if (isPremiumRequired(result.error)) return { ok: false, title: null, error: 'premium' };
    return { ok: false, title: null, error: 'failed', message: result.error.message };
  }
  return { ok: true, title: null };
}

export async function changeVolume(
  channel: ChannelRow,
  percent: number,
): Promise<ControlResult> {
  const result = await setVolume(channel, percent);
  if (!result.ok) {
    if (isNoActiveDevice(result.error)) return { ok: false, title: null, error: 'no_device' };
    if (isPremiumRequired(result.error)) return { ok: false, title: null, error: 'premium' };
    return { ok: false, title: null, error: 'failed', message: result.error.message };
  }
  return { ok: true, title: null };
}
