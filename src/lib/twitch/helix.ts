import 'server-only';

import { env } from '@/env';
import { TWITCH_HELIX_BASE, TWITCH_MESSAGE_MAX } from '@/lib/twitch/config';
import { requestJson, type HttpError } from '@/lib/util/http';
import { truncate } from '@/lib/util/misc';
import { err, ok, type Result } from '@/lib/util/result';

type HelixOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  token: string;
  /** true = App-Access-Token (kein `OAuth`-Prefix-Unterschied, nur Semantik) */
  query?: Record<string, string | string[] | undefined>;
  json?: unknown;
};

function buildUrl(path: string, query?: HelixOptions['query']): string {
  const url = new URL(`${TWITCH_HELIX_BASE}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const entry of value) url.searchParams.append(key, entry);
    } else {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

export async function helix<T>(
  path: string,
  options: HelixOptions,
): Promise<Result<T | null, HttpError>> {
  return requestJson<T>(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${options.token}`,
      'Client-Id': env.twitchClientId,
    },
    json: options.json,
  });
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export type TwitchUser = {
  id: string;
  login: string;
  display_name: string;
  profile_image_url: string;
  broadcaster_type: string;
};

export async function getSelf(userToken: string): Promise<Result<TwitchUser, string>> {
  const response = await helix<{ data: TwitchUser[] }>('/users', { token: userToken });
  if (!response.ok) return err(`Twitch /users fehlgeschlagen: ${response.error.message}`);

  const user = response.value?.data?.[0];
  if (!user) return err('Twitch hat kein Benutzerprofil geliefert.');
  return ok(user);
}

export async function getUserByLogin(
  token: string,
  login: string,
): Promise<Result<TwitchUser, string>> {
  const response = await helix<{ data: TwitchUser[] }>('/users', {
    token,
    query: { login: login.toLowerCase() },
  });
  if (!response.ok) return err(response.error.message);

  const user = response.value?.data?.[0];
  if (!user) return err(`Twitch-Nutzer "${login}" nicht gefunden.`);
  return ok(user);
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

type SendChatResponse = {
  data: { message_id: string; is_sent: boolean; drop_reason?: { code: string; message: string } }[];
};

/**
 * Sendet eine Chat-Nachricht ueber die Helix-API (kein IRC noetig).
 * `senderId` muss der Account sein, dem das Token gehoert.
 */
export async function sendChatMessage(input: {
  token: string;
  broadcasterId: string;
  senderId: string;
  message: string;
  replyToMessageId?: string | null;
}): Promise<Result<true, string>> {
  const body: Record<string, unknown> = {
    broadcaster_id: input.broadcasterId,
    sender_id: input.senderId,
    message: truncate(input.message, TWITCH_MESSAGE_MAX),
  };
  if (input.replyToMessageId) body.reply_parent_message_id = input.replyToMessageId;

  const response = await helix<SendChatResponse>('/chat/messages', {
    method: 'POST',
    token: input.token,
    json: body,
  });

  if (!response.ok) return err(`Chat-Nachricht abgelehnt: ${response.error.message}`);

  const entry = response.value?.data?.[0];
  if (entry && entry.is_sent === false) {
    return err(`Twitch hat die Nachricht verworfen: ${entry.drop_reason?.message ?? 'unbekannt'}`);
  }

  return ok(true);
}

// ---------------------------------------------------------------------------
// Stream-Status
// ---------------------------------------------------------------------------

export async function isStreamLive(
  token: string,
  broadcasterId: string,
): Promise<Result<boolean, string>> {
  const response = await helix<{ data: unknown[] }>('/streams', {
    token,
    query: { user_id: broadcasterId },
  });
  if (!response.ok) return err(response.error.message);
  return ok((response.value?.data ?? []).length > 0);
}

// ---------------------------------------------------------------------------
// Channel Points
// ---------------------------------------------------------------------------

export type CustomReward = { id: string; title: string; cost: number; is_enabled: boolean };

export async function listCustomRewards(
  token: string,
  broadcasterId: string,
): Promise<Result<CustomReward[], string>> {
  const response = await helix<{ data: CustomReward[] }>('/channel_points/custom_rewards', {
    token,
    query: { broadcaster_id: broadcasterId },
  });
  if (!response.ok) return err(response.error.message);
  return ok(response.value?.data ?? []);
}

/**
 * Scope, den Twitch fuer das Abschliessen einer Einloesung verlangt.
 * `channel:read:redemptions` genuegt nur zum Mitlesen.
 */
export const REDEMPTION_MANAGE_SCOPE = 'channel:manage:redemptions';

/**
 * Belohnung als erfuellt/abgelehnt markieren (Punkte zurueckgeben).
 *
 * Zwei Bedingungen von Twitch, die beide erfuellt sein muessen:
 *  - das Token traegt `channel:manage:redemptions`
 *  - die Belohnung wurde von DIESER App angelegt. Einloesungen von Hand
 *    angelegter Belohnungen darf keine App abschliessen.
 *
 * Das Ergebnis kommt als Wert zurueck. Vorher wurde es verworfen - eine
 * gescheiterte Rueckgabe war dadurch nirgends zu sehen, auch nicht im Log.
 */
export async function resolveRedemption(input: {
  token: string;
  broadcasterId: string;
  rewardId: string;
  redemptionId: string;
  status: 'FULFILLED' | 'CANCELED';
}): Promise<Result<true, HttpError>> {
  const response = await helix('/channel_points/custom_rewards/redemptions', {
    method: 'PATCH',
    token: input.token,
    query: {
      broadcaster_id: input.broadcasterId,
      reward_id: input.rewardId,
      id: input.redemptionId,
    },
    json: { status: input.status },
  });

  if (!response.ok) return response;
  return ok(true);
}
