/**
 * Zerlegt eine Chat-Nachricht in Command + Argumente.
 * Rein und ohne Abhaengigkeiten -> direkt testbar.
 */
import type { ParsedCommand } from '@/lib/bot/context';
import { sanitizeChatInput } from '@/lib/util/misc';

/**
 * Gibt `null` zurueck, wenn die Nachricht kein Command ist.
 * Der Prefix wird pro Kanal konfiguriert (Standard `!`).
 */
export function parseCommand(rawMessage: string, prefix: string): ParsedCommand | null {
  const message = sanitizeChatInput(rawMessage ?? '');
  if (message.length < 2) return null;
  if (!message.startsWith(prefix)) return null;

  const withoutPrefix = message.slice(prefix.length);
  // Zweiter Prefix direkt dahinter (z. B. "!!") ist kein Command.
  if (withoutPrefix.startsWith(prefix)) return null;

  const firstSpace = withoutPrefix.indexOf(' ');
  const name = (firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace)).toLowerCase();
  if (name.length === 0) return null;
  // Unicode-Buchstaben erlaubt, damit deutsche Aliase wie !läuft funktionieren.
  if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(name)) return null;

  const rest = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace + 1).trim();
  const args = rest.length > 0 ? rest.split(' ').filter((part) => part.length > 0) : [];

  return { name, args, rest };
}
