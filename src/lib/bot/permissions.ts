/**
 * Rollen- und Rechtelogik. Bewusst rein (keine DB, kein Netz), damit sie
 * vollstaendig unit-testbar ist.
 */
import type { MinRole } from '@/lib/db/types';

export type ChatRole = 'viewer' | 'follower' | 'subscriber' | 'vip' | 'moderator' | 'broadcaster';

const RANK: Record<ChatRole, number> = {
  viewer: 0,
  follower: 1,
  subscriber: 2,
  vip: 3,
  moderator: 4,
  broadcaster: 5,
};

const MIN_RANK: Record<MinRole, number> = {
  viewer: 0,
  follower: 1,
  subscriber: 2,
  vip: 3,
  moderator: 4,
};

/**
 * Badges, die eine echte Moderationsrolle IM KANAL bedeuten.
 *
 * Twitch kennt zwei davon, und das ist keine Feinheit: Ein Lead Moderator
 * traegt `lead_moderator` STATT `moderator`. Wer nur auf `moderator` prueft,
 * behandelt ihn wie einen beliebigen Zuschauer - seine Mod-Befehle laufen
 * dann wirkungslos ins Leere.
 *
 * Bewusst NICHT enthalten, obwohl die Namen danach klingen:
 *
 *   mod-founder   Sammelabzeichen vom "Twitch Moderator Club", keine Rolle.
 *   staff         Twitch-Mitarbeiter. Moderiert nicht diesen Kanal.
 *   admin         dito.
 *   global_mod    Twitch-weite Moderation, keine Rechte im fremden Kanal.
 *   *-leader      bits-leader, sub-gift-leader, clips-leader: Bestenlisten.
 *
 * Quelle: Helix `/chat/badges/global`, Beschreibung von lead_moderator lautet
 * "A badge for users who are a lead moderator in the channel".
 */
const MODERATOR_BADGES = ['moderator', 'lead_moderator'] as const;

function hasModeratorBadge(sets: Set<string>): boolean {
  return MODERATOR_BADGES.some((badge) => sets.has(badge));
}

export type BadgeLike = { set_id: string; id?: string };

export type ChatterFlags = {
  isBroadcaster: boolean;
  isModerator: boolean;
  isVip: boolean;
  isSubscriber: boolean;
  isFollower: boolean;
  /**
   * Vom Streamer freigeschaltet, ohne Twitch-Moderator zu sein.
   * Kommt nicht aus den Badges, sondern aus der Datenbank - siehe
   * `resolveTrust` im Router.
   */
  isTrusted: boolean;
};

/** Badge-Liste aus EventSub (`channel.chat.message`) auswerten. */
export function flagsFromBadges(
  badges: BadgeLike[] | null | undefined,
  broadcasterUserId: string,
  chatterUserId: string,
): ChatterFlags {
  const sets = new Set((badges ?? []).map((badge) => badge.set_id));

  return {
    isBroadcaster: chatterUserId === broadcasterUserId || sets.has('broadcaster'),
    isModerator: hasModeratorBadge(sets),
    isVip: sets.has('vip'),
    // "founder" ist ein Sub-Badge der ersten Abonnenten.
    isSubscriber: sets.has('subscriber') || sets.has('founder'),
    isFollower: false,
    // Steht nicht in den Badges - wird spaeter aus der Datenbank ergaenzt.
    isTrusted: false,
  };
}

/** Badge-String aus IRC-Tags auswerten ("moderator/1,subscriber/12"). */
export function flagsFromIrcTags(tags: Record<string, string>): ChatterFlags {
  const badges = (tags.badges ?? '')
    .split(',')
    .map((entry) => entry.split('/')[0] ?? '')
    .filter((entry) => entry.length > 0);

  const sets = new Set(badges);
  const roomId = tags['room-id'] ?? '';
  const userId = tags['user-id'] ?? '';

  return {
    isBroadcaster: sets.has('broadcaster') || (roomId.length > 0 && roomId === userId),
    isModerator: hasModeratorBadge(sets) || tags.mod === '1',
    isVip: sets.has('vip') || tags.vip === '1',
    isSubscriber: sets.has('subscriber') || sets.has('founder') || tags.subscriber === '1',
    isFollower: false,
    isTrusted: false,
  };
}

export function highestRole(flags: ChatterFlags): ChatRole {
  if (flags.isBroadcaster) return 'broadcaster';
  // Vertraute werden bewusst wie Moderatoren eingestuft - das ist der ganze
  // Sinn der Freischaltung.
  if (flags.isModerator || flags.isTrusted) return 'moderator';
  if (flags.isVip) return 'vip';
  if (flags.isSubscriber) return 'subscriber';
  if (flags.isFollower) return 'follower';
  return 'viewer';
}

/** Erfuellt der Chatter die Mindestrolle? Broadcaster/Mod duerfen immer. */
export function meetsMinRole(flags: ChatterFlags, minRole: MinRole): boolean {
  return RANK[highestRole(flags)] >= MIN_RANK[minRole];
}

/**
 * Darf die Mod-Befehle von SongPilot nutzen: Broadcaster, Twitch-Moderatoren
 * und vom Streamer freigeschaltete Vertraute.
 *
 * Bewusst nicht `isModerator` genannt - der Name soll tragen, dass hier auch
 * Leute ohne Twitch-Moderationsrechte dabei sein koennen.
 */
export function hasModPowers(flags: ChatterFlags): boolean {
  return flags.isBroadcaster || flags.isModerator || flags.isTrusted;
}

/**
 * Echter Twitch-Moderator oder Broadcaster.
 *
 * Wichtig fuer die Verwaltung der Vertrauten: duerfte ein Vertrauter weitere
 * Vertraute ernennen, waere die Freischaltung eine Rechte-Eskalation - einmal
 * vergeben, nie wieder kontrollierbar.
 */
export function isRealModerator(flags: ChatterFlags): boolean {
  return flags.isBroadcaster || flags.isModerator;
}

/** Extra-Requests fuer Subs/VIPs oben drauf. */
export function effectiveRequestLimit(
  flags: ChatterFlags,
  baseLimit: number,
  subBonus: number,
): number {
  if (baseLimit <= 0) return 0;
  const bonus = flags.isSubscriber || flags.isVip ? Math.max(0, subBonus) : 0;
  return baseLimit + bonus;
}

export function roleLabelKey(minRole: MinRole): `role.${MinRole}` {
  return `role.${minRole}`;
}
