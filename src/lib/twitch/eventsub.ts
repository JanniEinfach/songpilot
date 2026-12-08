import 'server-only';

import { appUrl } from '@/env';
import { deriveEventSubSecret } from '@/lib/crypto';
import { updateChannel } from '@/lib/db/channels';
import { dropSubscriptions, recordSubscription } from '@/lib/db/misc';
import type { ChannelRow, SettingsRow } from '@/lib/db/types';
import { EVENTSUB_TYPES } from '@/lib/twitch/config';
import { helix } from '@/lib/twitch/helix';
import { appToken } from '@/lib/twitch/tokens';
import { log } from '@/lib/util/log';
import { err, ok, type Result } from '@/lib/util/result';

export function eventSubCallbackUrl(): string {
  return `${appUrl()}/api/twitch/eventsub`;
}

type SubscriptionRow = {
  id: string;
  status: string;
  type: string;
  condition: Record<string, string>;
  transport: { method: string; callback?: string };
};

type Plan = { type: string; version: string; condition: Record<string, string> };

/** Welche Subscriptions braucht dieser Kanal aktuell? */
function desiredSubscriptions(channel: ChannelRow, settings: SettingsRow): Plan[] {
  const broadcaster = channel.twitch_user_id;

  const plans: Plan[] = [
    {
      type: EVENTSUB_TYPES.chatMessage,
      version: '1',
      // user_id = Broadcaster selbst: dann genuegt dessen `user:read:chat`.
      condition: { broadcaster_user_id: broadcaster, user_id: broadcaster },
    },
    { type: EVENTSUB_TYPES.streamOnline, version: '1', condition: { broadcaster_user_id: broadcaster } },
    { type: EVENTSUB_TYPES.streamOffline, version: '1', condition: { broadcaster_user_id: broadcaster } },
  ];

  if (settings.channel_points_enabled) {
    plans.push({
      type: EVENTSUB_TYPES.channelPoints,
      version: '1',
      condition: settings.channel_points_reward_id
        ? { broadcaster_user_id: broadcaster, reward_id: settings.channel_points_reward_id }
        : { broadcaster_user_id: broadcaster },
    });
  }

  return plans;
}

async function listExisting(
  token: string,
  broadcasterId: string,
): Promise<Result<SubscriptionRow[], string>> {
  const response = await helix<{ data: SubscriptionRow[] }>('/eventsub/subscriptions', {
    token,
    query: { user_id: broadcasterId },
  });
  if (!response.ok) return err(response.error.message);
  return ok(response.value?.data ?? []);
}

async function deleteSubscription(token: string, id: string): Promise<void> {
  await helix('/eventsub/subscriptions', {
    method: 'DELETE',
    token,
    query: { id },
  });
}

function sameCondition(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? '') !== (b[key] ?? '')) return false;
  }
  return true;
}

/**
 * Legt alle benoetigten Webhooks an und entfernt veraltete.
 * Idempotent - kann bei jedem Login / Settings-Save aufgerufen werden.
 */
export async function ensureSubscriptions(
  channel: ChannelRow,
  settings: SettingsRow,
): Promise<Result<{ created: string[]; kept: string[]; removed: string[] }, string>> {
  const callback = eventSubCallbackUrl();

  // Twitch liefert Webhooks nur an oeffentliches HTTPS auf Port 443. Lokal
  // (http://127.0.0.1:3000) waere jeder Versuch eine Absage von Twitch mit
  // wenig hilfreicher Meldung - deshalb vorher klar sagen, was stattdessen geht.
  if (!callback.startsWith('https://')) {
    return err(
      `Twitch schickt den Chat nur an eine oeffentliche HTTPS-Adresse, APP_URL ist ${appUrl()}. ` +
        'Lokal ohne Tunnel liest der IRC-Worker den Chat mit (npm run worker:local).',
    );
  }

  const tokenResult = await appToken();
  if (!tokenResult.ok) return err(tokenResult.error);
  const token = tokenResult.value;

  const existingResult = await listExisting(token, channel.twitch_user_id);
  if (!existingResult.ok) return err(existingResult.error);

  const secret = deriveEventSubSecret(channel.twitch_user_id);
  const plans = desiredSubscriptions(channel, settings);

  const created: string[] = [];
  const kept: string[] = [];
  const removed: string[] = [];

  const ours = existingResult.value.filter(
    (row) => row.transport.method === 'webhook' && row.transport.callback === callback,
  );

  const isHealthy = (status: string) =>
    status === 'enabled' || status === 'webhook_callback_verification_pending';

  // 1) Veraltetes wegwerfen: falscher Zustand, nicht mehr gewuenscht oder
  //    geaenderte Bedingung (z. B. andere Reward-ID).
  const survivors: SubscriptionRow[] = [];

  for (const row of ours) {
    const stillWanted = plans.some(
      (plan) => plan.type === row.type && sameCondition(plan.condition, row.condition),
    );

    if (stillWanted && isHealthy(row.status)) {
      survivors.push(row);
      continue;
    }

    await deleteSubscription(token, row.id);
    removed.push(`${row.type} (${row.status})`);
  }

  // 2) Fehlendes anlegen.
  for (const plan of plans) {
    const alreadyThere = survivors.some(
      (row) => row.type === plan.type && sameCondition(plan.condition, row.condition),
    );

    if (alreadyThere) {
      kept.push(plan.type);
      continue;
    }

    const response = await helix<{ data: SubscriptionRow[] }>('/eventsub/subscriptions', {
      method: 'POST',
      token,
      json: {
        type: plan.type,
        version: plan.version,
        condition: plan.condition,
        transport: { method: 'webhook', callback, secret },
      },
    });

    if (!response.ok) {
      // 409 = existiert bereits -> kein Fehlerfall.
      if (response.error.status === 409) {
        kept.push(plan.type);
        continue;
      }
      log.warn('eventsub.create.failed', {
        channelId: channel.id,
        type: plan.type,
        status: response.error.status,
        message: response.error.message,
      });
      await updateChannel(channel.id, {
        eventsub_ready: false,
        eventsub_error: `${plan.type}: ${response.error.message}`,
      });
      return err(`${plan.type}: ${response.error.message}`);
    }

    const row = response.value?.data?.[0];
    if (row) {
      await recordSubscription(channel.id, plan.type, row.id, row.status);
      created.push(plan.type);
    }
  }

  await updateChannel(channel.id, { eventsub_ready: true, eventsub_error: null });
  log.info('eventsub.ensured', { channelId: channel.id, created, kept, removed });

  return ok({ created, kept, removed });
}

/** Alle Webhooks eines Kanals entfernen (Logout / Disconnect). */
export async function removeAllSubscriptions(channel: ChannelRow): Promise<void> {
  const tokenResult = await appToken();
  if (!tokenResult.ok) return;

  const existing = await listExisting(tokenResult.value, channel.twitch_user_id);
  if (!existing.ok) return;

  const callback = eventSubCallbackUrl();
  for (const row of existing.value) {
    if (row.transport.method === 'webhook' && row.transport.callback === callback) {
      await deleteSubscription(tokenResult.value, row.id);
    }
  }

  await dropSubscriptions(channel.id);
  await updateChannel(channel.id, { eventsub_ready: false });
}
