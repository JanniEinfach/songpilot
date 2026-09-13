import 'server-only';

import type { CommandSpec } from '@/lib/bot/context';
import {
  blockCommand,
  clearQueueCommand,
  helpCommand,
  limitCommand,
  srOffCommand,
  srOnCommand,
  srToggleCommand,
  unblockCommand,
} from '@/lib/bot/commands/admin';
import { coopOffCommand, coopStatusCommand } from '@/lib/bot/commands/coop';
import {
  pauseCommand,
  playCommand,
  skipCommand,
  voteSkipCommand,
  volumeCommand,
} from '@/lib/bot/commands/playback';
import {
  playlistCommand,
  playlistNewCommand,
  playlistOffCommand,
  playlistOnCommand,
} from '@/lib/bot/commands/playlist';
import {
  lastSongCommand,
  mySongsCommand,
  nowPlayingCommand,
  queueCommand,
  wrongSongCommand,
} from '@/lib/bot/commands/queue';
import { songRequestCommand } from '@/lib/bot/commands/songrequest';
import {
  trustCommand,
  trustedListCommand,
  untrustCommand,
} from '@/lib/bot/commands/trust';

/** Reihenfolge ist nur fuer die Dokumentation relevant. */
export const ALL_COMMANDS: readonly CommandSpec[] = [
  songRequestCommand,
  nowPlayingCommand,
  queueCommand,
  mySongsCommand,
  wrongSongCommand,
  lastSongCommand,
  playlistCommand,
  voteSkipCommand,
  skipCommand,
  playCommand,
  pauseCommand,
  volumeCommand,
  srOnCommand,
  srOffCommand,
  srToggleCommand,
  clearQueueCommand,
  blockCommand,
  unblockCommand,
  limitCommand,
  playlistNewCommand,
  playlistOnCommand,
  playlistOffCommand,
  trustCommand,
  untrustCommand,
  trustedListCommand,
  coopStatusCommand,
  coopOffCommand,
  helpCommand,
];

/** Alias -> Command. Wird einmal pro Lambda-Instanz gebaut. */
const registry = new Map<string, CommandSpec>();

for (const command of ALL_COMMANDS) {
  for (const name of command.names) {
    registry.set(name.toLowerCase(), command);
  }
}

export function findCommand(name: string): CommandSpec | null {
  return registry.get(name.toLowerCase()) ?? null;
}

export function commandNames(): string[] {
  return [...registry.keys()].sort();
}
