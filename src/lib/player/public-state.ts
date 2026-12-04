import 'server-only';

import { findPlaying, listPending } from '@/lib/db/queue';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { currentFromSnapshot, toPublicTrack, type PublicState } from '@/lib/player/state';
import { syncChannel } from '@/lib/player/sync';

const FRIENDLY_ERRORS: Record<string, string> = {
  not_connected: 'Spotify ist nicht verbunden.',
  premium_required: 'Spotify Premium erforderlich.',
  no_active_device: 'Kein aktives Spotify-Gerät.',
};

/**
 * Baut den oeffentlichen Zustand fuer Overlay und eigene Widgets.
 *
 * Bewusst an einer Stelle, weil zwei Aufrufer denselben Aufbau brauchen:
 *  - `/api/overlay/<token>/state` fuer das Polling
 *  - die Overlay-Seite selbst, um schon beim ersten Rendern den richtigen
 *    Zustand zu zeigen. Ohne das blitzt bei jedem Szenenwechsel in OBS kurz
 *    "Gerade läuft nichts" auf, bevor der erste Fetch zurueckkommt.
 */
export async function buildPublicState(
  channel: ChannelRow,
  /**
   * Darf ein laufendes Versprechen sein: dann werden die Einstellungen neben
   * dem Player-Stand geladen statt davor. Das Overlay ruft hier alle zwei
   * Sekunden an - jede eingesparte Runde zaehlt dort mehrfach.
   */
  settingsInput: SettingsRow | Promise<SettingsRow>,
  queueLimit = 12,
): Promise<PublicState> {
  const [{ snapshot }, settings] = await Promise.all([
    syncChannel(channel, { settings: settingsInput }),
    settingsInput,
  ]);

  const [pending, playingItem] = await Promise.all([
    listPending(channel.id, queueLimit),
    findPlaying(channel.id),
  ]);

  const errorCode = snapshot?.error_code ?? null;

  const now = Date.now();
  const parsedFetchedAt = snapshot ? Date.parse(snapshot.fetched_at) : now;
  const fetchedAt = Number.isFinite(parsedFetchedAt) ? parsedFetchedAt : now;

  return {
    channel: { name: channel.twitch_display_name, login: channel.twitch_login },
    enabled: settings.enabled,
    isPlaying: snapshot?.is_playing ?? false,
    fetchedAt,
    ageMs: Math.max(0, now - fetchedAt),
    progressMs: snapshot?.progress_ms ?? 0,
    current: currentFromSnapshot(snapshot, playingItem),
    // Der laufende Eintrag steht nicht mehr in `pending` - das hier ist also
    // wirklich "als naechstes".
    queue: pending.map(toPublicTrack),
    queueLength: pending.length,
    device: snapshot?.device_name ?? null,
    volume: snapshot?.volume_percent ?? null,
    error: errorCode ? (FRIENDLY_ERRORS[errorCode] ?? null) : null,
  };
}
