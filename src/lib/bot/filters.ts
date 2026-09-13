import 'server-only';

import { findBlocks, listWordBlocks } from '@/lib/db/misc';
import type { SettingsRow } from '@/lib/db/types';
import type { TrackSummary } from '@/lib/spotify/api';
import { normalizeForCompare } from '@/lib/util/misc';

/**
 * Inhaltliche Pruefung eines Titels gegen die Regeln eines Kanals.
 *
 * Bewusst getrennt von der Formulierung der Absage: dieselbe Pruefung wird an
 * zwei Stellen gebraucht, die unterschiedlich damit umgehen.
 *
 *  - Beim eigenen Wunsch soll der Zuschauer erfahren, WARUM abgelehnt wurde.
 *  - Beim Spiegeln in eine Koop-Queue interessiert nur, OB der Partner den
 *    Titel haben will. Er hat seine Sperrliste schliesslich nicht umsonst
 *    gepflegt, und in seinem Chat hat niemand etwas gefragt, dem man
 *    antworten muesste.
 */
export type FilterReason =
  | { kind: 'too_long'; max: number }
  | { kind: 'too_short'; min: number }
  | { kind: 'explicit' }
  | { kind: 'blocked_track' }
  | { kind: 'blocked_artist'; label: string }
  | { kind: 'blocked_word' };

export async function findFilterReason(
  channelId: string,
  settings: SettingsRow,
  summary: TrackSummary,
): Promise<FilterReason | null> {
  const seconds = Math.round(summary.durationMs / 1000);

  if (settings.max_song_seconds > 0 && seconds > settings.max_song_seconds) {
    return { kind: 'too_long', max: settings.max_song_seconds };
  }
  if (settings.min_song_seconds > 0 && seconds < settings.min_song_seconds) {
    return { kind: 'too_short', min: settings.min_song_seconds };
  }
  if (!settings.allow_explicit && summary.explicit) {
    return { kind: 'explicit' };
  }

  const blocks = await findBlocks(channelId, {
    trackId: summary.id,
    artistIds: summary.artistIds,
  });

  if (blocks.some((block) => block.kind === 'track')) {
    return { kind: 'blocked_track' };
  }

  const blockedArtist = blocks.find((block) => block.kind === 'artist');
  if (blockedArtist) {
    return { kind: 'blocked_artist', label: blockedArtist.label ?? summary.artistNames };
  }

  const words = await listWordBlocks(channelId);
  if (words.length > 0) {
    const haystack = normalizeForCompare(`${summary.name} ${summary.artistNames}`);
    if (words.some((word) => haystack.includes(normalizeForCompare(word)))) {
      return { kind: 'blocked_word' };
    }
  }

  return null;
}
