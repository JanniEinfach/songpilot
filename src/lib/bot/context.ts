/** Gemeinsame Typen fuer Command-Verarbeitung (frei von Server-Imports). */
import type { Translator } from '@/lib/bot/messages';
import type { ChatterFlags } from '@/lib/bot/permissions';
import type { ChannelRow, RequestSource, SettingsRow } from '@/lib/db/types';

export type Chatter = {
  /** Twitch-User-ID; `null` bei Aktionen aus dem Dashboard. */
  id: string | null;
  login: string;
  displayName: string;
  flags: ChatterFlags;
};

export type CommandContext = {
  channel: ChannelRow;
  settings: SettingsRow;
  chatter: Chatter;
  /** Argumente hinter dem Command, an Leerzeichen getrennt. */
  args: string[];
  /** Ungetrennter Rest hinter dem Command. */
  rest: string;
  /** Twitch-Message-ID, damit wir als Reply antworten koennen. */
  messageId: string | null;
  source: RequestSource;
  tr: Translator;
  /**
   * Meldet Arbeit an, die erst NACH der Chat-Antwort fertig werden muss
   * (Stream-Playlist befuellen, Player anstossen).
   *
   * Der Router schickt zuerst die Antwort und wartet danach auf alles, was
   * hier angemeldet wurde. So sieht der Zuschauer seine Bestaetigung sofort,
   * und trotzdem geht nichts verloren, weil die Funktion vorzeitig endet.
   */
  defer: (task: Promise<unknown>) => void;
};

/** `null` bedeutet: keine Chat-Antwort senden. */
export type CommandHandler = (ctx: CommandContext) => Promise<string | null>;

export type CommandSpec = {
  /** Erster Eintrag ist der kanonische Name (fuer die Hilfe). */
  names: readonly string[];
  /** Mods, Broadcaster und freigeschaltete Vertraute. */
  modOnly?: boolean;
  /**
   * Nur echte Twitch-Moderatoren und der Broadcaster - Vertraute ausgenommen.
   * Fuer alles, was die Rechtevergabe selbst betrifft: duerfte ein
   * Vertrauter weitere Vertraute ernennen, waere das eine Eskalation.
   */
  requiresRealMod?: boolean;
  handler: CommandHandler;
};

export type ParsedCommand = {
  name: string;
  args: string[];
  rest: string;
};
