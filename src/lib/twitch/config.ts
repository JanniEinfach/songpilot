/** Konstanten und Scopes der Twitch-Integration. */

export const TWITCH_ID_BASE = 'https://id.twitch.tv/oauth2';
export const TWITCH_HELIX_BASE = 'https://api.twitch.tv/helix';

/**
 * Scopes, die der Streamer beim Login erteilt.
 *
 * user:read:chat            -> Chat per EventSub mitlesen (channel.chat.message)
 * user:write:chat           -> Antworten im eigenen Namen senden. Der Code
 *                              nutzt das nicht mehr, seit nur noch der Bot
 *                              schreibt (siehe twitch/chat.ts)
 * user:bot / channel:bot    -> erlaubt zusaetzlich einen separaten Bot-Account
 * channel:read:redemptions  -> Channel-Points-Einloesungen mitlesen. Zum
 *                              Zurueckbuchen von Punkten reicht das NICHT -
 *                              dafuer braeuchte es channel:manage:redemptions
 *                              (siehe resolveRedemption in helix.ts)
 * moderator:read:chatters   -> nicht noetig, absichtlich weggelassen
 */
export const TWITCH_STREAMER_SCOPES = [
  'user:read:chat',
  'user:write:chat',
  'user:bot',
  'channel:bot',
  'channel:read:redemptions',
] as const;

/** Scopes, die ein dedizierter Bot-Account braucht. */
export const TWITCH_BOT_SCOPES = ['user:read:chat', 'user:write:chat', 'user:bot'] as const;

export const EVENTSUB_TYPES = {
  chatMessage: 'channel.chat.message',
  channelPoints: 'channel.channel_points_custom_reward_redemption.add',
  streamOnline: 'stream.online',
  streamOffline: 'stream.offline',
} as const;

export type EventSubType = (typeof EVENTSUB_TYPES)[keyof typeof EVENTSUB_TYPES];

/** Maximale Laenge einer Chat-Nachricht bei Twitch. */
export const TWITCH_MESSAGE_MAX = 480;

/**
 * Erlaubte Command-Prefixe. Der EventSub-Handler filtert Nachrichten anhand
 * dieser Liste, BEVOR er die Datenbank anfasst - bei grossen Kanaelen spart
 * das den Grossteil der Funktionsaufrufe.
 */
export const ALLOWED_PREFIXES = ['!', '?', '$', '+', '~', '#', '.', '-'] as const;

export function looksLikeCommand(message: string): boolean {
  const first = message.trimStart().charAt(0);
  return (ALLOWED_PREFIXES as readonly string[]).includes(first);
}
