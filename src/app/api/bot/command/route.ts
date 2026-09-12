import type { NextRequest } from 'next/server';

import { env } from '@/env';
import type { Chatter } from '@/lib/bot/context';
import { flagsFromIrcTags } from '@/lib/bot/permissions';
import { dispatchMessage } from '@/lib/bot/router';
import { safeCompare } from '@/lib/crypto';
import { findChannelByLogin, findChannelByTwitchUserId, getSettings } from '@/lib/db/channels';
import { errorMessage, log } from '@/lib/util/log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Payload = {
  broadcasterId?: string;
  channelLogin?: string;
  message?: string;
  messageId?: string | null;
  /** IRC-Tags des Workers, z. B. badges, mod, subscriber, user-id */
  tags?: Record<string, string>;
};

function authorized(request: NextRequest): boolean {
  const expected = env.internalApiSecret;
  if (!expected) return false;

  const header = request.headers.get('x-songpilot-secret') ?? '';
  return safeCompare(header, expected);
}

/**
 * Eingang fuer den optionalen IRC-Worker (`worker/index.mjs`).
 *
 * Der Worker liest Chat anonym ueber IRC mit und schickt nur echte Commands
 * hierher. Das ist die Alternative zu EventSub-Webhooks fuer sehr grosse
 * Kanaele: keine Function-Invocation pro Chat-Nachricht, und der Worker
 * bekommt trotzdem niemals ein Token zu sehen.
 */
export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return Response.json({ ok: false, error: 'bad_json' }, { status: 400 });
  }

  const message = (payload.message ?? '').slice(0, 500);
  if (message.trim().length === 0) {
    return Response.json({ ok: false, error: 'empty' }, { status: 400 });
  }

  try {
    const channel = payload.broadcasterId
      ? await findChannelByTwitchUserId(payload.broadcasterId)
      : payload.channelLogin
        ? await findChannelByLogin(payload.channelLogin)
        : null;

    if (!channel) {
      return Response.json({ ok: false, error: 'unknown_channel' }, { status: 404 });
    }

    const settings = await getSettings(channel.id);
    const tags = payload.tags ?? {};

    const chatter: Chatter = {
      id: tags['user-id'] ?? null,
      login: tags['login'] ?? tags['display-name']?.toLowerCase() ?? 'unbekannt',
      displayName: tags['display-name'] ?? tags['login'] ?? 'unbekannt',
      flags: flagsFromIrcTags({ ...tags, 'room-id': tags['room-id'] ?? channel.twitch_user_id }),
    };

    const outcome = await dispatchMessage({
      channel,
      settings,
      chatter,
      message,
      messageId: payload.messageId ?? null,
      source: 'chat',
    });

    return Response.json({ ok: true, ...outcome });
  } catch (error) {
    log.error('bot.command.route.failed', { error: errorMessage(error) });
    return Response.json({ ok: false, error: 'internal' }, { status: 500 });
  }
}
