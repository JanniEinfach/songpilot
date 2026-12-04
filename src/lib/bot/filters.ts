import 'server-only';

import { findBlockMatch, type BlockEntry, type BlockSubject } from '@/lib/bot/block-rules';
import { loadBlockEntries } from '@/lib/db/misc';
import type { SettingsRow } from '@/lib/db/types';
import type { TrackSummary } from '@/lib/spotify/api';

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

export function toBlockSubject(summary: TrackSummary): BlockSubject {
  return { id: summary.id, title: summary.name, artists: summary.artists };
}

/** Laenge und Explicit - braucht nur die Einstellungen, keine Sperrliste. */
export function findSettingsReason(
  settings: SettingsRow,
  summary: TrackSummary,
): FilterReason | null {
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

  return null;
}

/** Steht der Titel auf der Sperrliste? Rein, ohne Datenbank. */
export function findBlocklistReason(
  summary: TrackSummary,
  entries: readonly BlockEntry[],
): FilterReason | null {
  const match = findBlockMatch(entries, toBlockSubject(summary));
  if (!match) return null;

  switch (match.kind) {
    case 'track':
      return { kind: 'blocked_track' };
    case 'artist': {
      // Alte Eintraege tragen teils nur eine ID ohne Namen - dann lieber die
      // Interpreten des Songs nennen als eine Zeichenkette, die niemand kennt.
      const label = match.entry.label?.trim();
      return { kind: 'blocked_artist', label: label ? label : summary.artistNames };
    }
    case 'word':
      return { kind: 'blocked_word' };
  }
}

/**
 * Prueft einen Titel gegen die Regeln eines Kanals.
 *
 * `entries` uebergeben, wenn die Sperrliste schon geladen ist (beim eigenen
 * Wunsch laeuft das parallel zur Songsuche). Ohne sie wird sie hier geholt -
 * in einer Abfrage statt wie frueher in zweien, und nur, wenn der Titel nicht
 * schon an Laenge oder Explicit scheitert.
 */
export async function findFilterReason(
  channelId: string,
  settings: SettingsRow,
  summary: TrackSummary,
  entries?: readonly BlockEntry[],
): Promise<FilterReason | null> {
  const fromSettings = findSettingsReason(settings, summary);
  if (fromSettings) return fromSettings;

  return findBlocklistReason(summary, entries ?? (await loadBlockEntries(channelId)));
}
