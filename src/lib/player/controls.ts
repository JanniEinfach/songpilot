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
      if (pending.length > 0) await pushNext(channel);
    }
  }

  const result = await skipToNext(channel);
  if (!result.ok) {
    if (isNoActiveDevice(result.error)) return { ok: false, title, error: 'no_device' };
    if (isPremiumRequired(result.error)) return { ok: false, title, error: 'premium' };
    log.warn('controls.skip.failed', { channelId: channel.id, error: result.error.message });
    return { ok: false, title, error: 'failed', message: result.error.message };
  }

  const playing = await findPlaying(channel.id);
  if (playing) {
    await setStatus(playing.id, 'skipped', 'skip');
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
