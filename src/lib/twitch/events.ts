import 'server-only';

import type { Chatter } from '@/lib/bot/context';
import { normalizeLang, translator } from '@/lib/bot/messages';
import { flagsFromBadges } from '@/lib/bot/permissions';
import { addRequest } from '@/lib/bot/request';
import { dispatchMessage } from '@/lib/bot/router';
import { findChannelByTwitchUserId, getSettings, updateChannel } from '@/lib/db/channels';
import { endCoop, findCoopSession } from '@/lib/db/coop';
import { clearQueue } from '@/lib/db/queue';
import type { ChannelRow } from '@/lib/db/types';
import { rotatePlaylistForStream } from '@/lib/player/playlist';
import { replyInChat } from '@/lib/twitch/chat';
import { REDEMPTION_MANAGE_SCOPE, resolveRedemption } from '@/lib/twitch/helix';
import { getChannelTwitchToken } from '@/lib/twitch/tokens';
import { errorMessage, log } from '@/lib/util/log';
import type { Result } from '@/lib/util/result';

/**
 * Ein Kanal, dessen Abfrage bereits laeuft.
 *
 * Der Webhook startet sie, waehrend er noch prueft, ob das Ereignis eine
 * Wiederholung ist - beides gleichzeitig statt nacheinander. Mit `settle`
 * verpackt, weil das Ergebnis bei einer Wiederholung nie abgeholt wird.
 */
export type PreloadedChannel = Promise<Result<ChannelRow | null, unknown>>;

async function channelFor(
  broadcasterUserId: string,
  preloaded?: PreloadedChannel,
): Promise<ChannelRow | null> {
  if (!preloaded) return findChannelByTwitchUserId(broadcasterUserId);

  const loaded = await preloaded;
  if (!loaded.ok) throw loaded.error;
  return loaded.value;
}

// ---------------------------------------------------------------------------
// channel.chat.message
// ---------------------------------------------------------------------------

export type ChatMessageEvent = {
  broadcaster_user_id: string;
  chatter_user_id: string;
  chatter_user_login: string;
  chatter_user_name: string;
  message_id: string;
  message: { text: string };
  badges?: { set_id: string; id: string }[];
  message_type?: string;
  channel_points_custom_reward_id?: string | null;
};

export async function handleChatMessage(
  event: ChatMessageEvent,
  preloaded?: PreloadedChannel,
): Promise<void> {
  const channel = await channelFor(event.broadcaster_user_id, preloaded);
  if (!channel) return;

  const settings = await getSettings(channel.id);

  // Eine Echo-Schleife ist konstruktionsbedingt unmoeglich: der Router
  // reagiert nur auf Nachrichten, die mit dem Command-Prefix beginnen, und
  // keine unserer Antworten faengt damit an.

  const chatter: Chatter = {
    id: event.chatter_user_id,
    login: event.chatter_user_login,
    displayName: event.chatter_user_name || event.chatter_user_login,
    flags: flagsFromBadges(event.badges, event.broadcaster_user_id, event.chatter_user_id),
  };

  await dispatchMessage({
    channel,
    settings,
    chatter,
    message: event.message.text,
    messageId: event.message_id,
    source: 'chat',
  });
}

// ---------------------------------------------------------------------------
// channel.channel_points_custom_reward_redemption.add
// ---------------------------------------------------------------------------

export type RedemptionEvent = {
  id: string;
  broadcaster_user_id: string;
  user_id: string;
  user_login: string;
  user_name: string;
  user_input: string;
  reward: { id: string; title: string; cost: number };
};

/**
 * Channel-Points-Einloesung als Song-Request.
 *
 * Der Wunsch bekommt Prioritaet 10 (vor normalen Chat-Requests) und umgeht
 * Cooldown sowie Pro-Nutzer-Limit - dafuer hat der Zuschauer bezahlt.
 *
 * Klappt es nicht, sollen die Punkte per CANCELED zurueckgehen. Das geschieht
 * bisher NICHT: dafuer fehlt ein Recht, und Twitch erlaubt es nur fuer
 * Belohnungen, die die App selbst angelegt hat (siehe unten und
 * resolveRedemption).
 */
export async function handleRedemption(
  event: RedemptionEvent,
  preloaded?: PreloadedChannel,
): Promise<void> {
  const channel = await channelFor(event.broadcaster_user_id, preloaded);
  if (!channel) return;

  const settings = await getSettings(channel.id);
  if (!settings.channel_points_enabled) return;

  if (settings.channel_points_reward_id && settings.channel_points_reward_id !== event.reward.id) {
    return;
  }

  const tr = translator(normalizeLang(settings.language));

  const chatter: Chatter = {
    id: event.user_id,
    login: event.user_login,
    displayName: event.user_name || event.user_login,
    flags: {
      isBroadcaster: false,
      isModerator: false,
      isVip: false,
      // Bezahlt ist bezahlt: Limits werden hier ohnehin umgangen.
      isSubscriber: true,
      isFollower: true,
      isTrusted: false,
    },
  };

  const outcome = await addRequest({
    channel,
    settings,
    chatter,
    input: event.user_input ?? '',
    source: 'channel_points',
    priority: 10,
    tr,
  });

  if (outcome.reply) {
    await replyInChat(channel, settings, outcome.reply, null);
  }

  // Playlist und Player-Anstoss abwarten - nach der Antwort, nicht davor.
  await outcome.settled;

  // Einloesung bei Twitch abschliessen: erfuellt, oder abgelehnt mit Punkten
  // zurueck.
  //
  // Das geht nur mit einem Recht, das bei der Anmeldung bisher gar nicht
  // angefragt wird (siehe resolveRedemption). Ohne es waere der Aufruf ein
  // garantierter Fehlschlag - also gar nicht erst versuchen, aber festhalten,
  // dass die Einloesung offen bleibt. Ein abgelehnter Wunsch heisst dann: der
  // Zuschauer hat bezahlt und bekommt weder Song noch Punkte, bis der Streamer
  // die Einloesung in Twitch von Hand ablehnt.
  const unresolved = (reason: string, extra: Record<string, unknown> = {}) =>
    log.warn('events.redemption.unresolved', {
      channelId: channel.id,
      redemptionId: event.id,
      accepted: outcome.accepted,
      reason,
      ...extra,
    });

  if (!(channel.twitch_scopes ?? []).includes(REDEMPTION_MANAGE_SCOPE)) {
    // Nur melden, wenn es jemanden etwas kostet. Ein angenommener Wunsch, der
    // bei Twitch nicht als erfuellt markiert ist, ist ein Schoenheitsfehler.
    if (!outcome.accepted) unresolved('scope_missing');
    return;
  }

  const token = await getChannelTwitchToken(channel);
  if (!token.ok) {
    unresolved('no_token', { error: token.error });
    return;
  }

  try {
    const resolved = await resolveRedemption({
      token: token.value,
      broadcasterId: channel.twitch_user_id,
      rewardId: event.reward.id,
      redemptionId: event.id,
      status: outcome.accepted ? 'FULFILLED' : 'CANCELED',
    });

    if (!resolved.ok) {
      unresolved('rejected_by_twitch', {
        status: resolved.error.status,
        error: resolved.error.message,
      });
    }
  } catch (error) {
    unresolved('failed', { error: errorMessage(error) });
  }
}

// ---------------------------------------------------------------------------
// stream.online / stream.offline
// ---------------------------------------------------------------------------

export async function handleStreamStatus(
  broadcasterUserId: string,
  live: boolean,
  preloaded?: PreloadedChannel,
): Promise<void> {
  const channel = await channelFor(broadcasterUserId, preloaded);
  if (!channel) return;

  // Vor dem Schreiben festhalten: nur so laesst sich ein echter Streamstart
  // von einem wiederholten stream.online nach kurzem Abriss unterscheiden.
  const wasLive = channel.is_live;

  await updateChannel(channel.id, { is_live: live });

  if (!live) {
    // Nur aufraeumen, wenn der Streamer Requests bewusst an den Stream
    // gebunden hat. Wer offline Wuensche erlaubt, will die Queue behalten.
    const settings = await getSettings(channel.id);
    const removed = settings.offline_requests
      ? 0
      : await clearQueue(channel.id, 'stream_offline');


    // Gemeinsame Requests enden mit dem Stream - fuer beide Seiten.
    //
    // Ausdrueckliche Anforderung: die Kopplung ist eine Zusatzfunktion, die
    // man jedes Mal neu einschaltet, kein Dauerzustand. Wuerde sie den Stream
    // ueberleben, landeten am naechsten Tag unbemerkt fremde Wuensche in der
    // Queue - genau das soll nicht passieren.
    try {
      const session = await findCoopSession(channel.id);
      if (session) {
        await endCoop(channel.id);
        log.info('events.coop.ended_offline', {
          channelId: channel.id,
          partner: session.partnerChannelId,
        });
      }
    } catch (error) {
      log.warn('events.coop.end.failed', {
        channelId: channel.id,
        error: errorMessage(error),
      });
    }

    log.info('events.stream.offline', { channelId: channel.id, removed });
  } else {
    // Wer pro Sendung eine eigene Playlist moechte, bekommt sie hier.
    try {
      const settings = await getSettings(channel.id);
      await rotatePlaylistForStream(channel, settings, wasLive);
    } catch (error) {
      log.warn('events.stream.playlist.failed', {
        channelId: channel.id,
        error: errorMessage(error),
      });
    }

    log.info('events.stream.online', { channelId: channel.id, wasLive });
  }
}

// ---------------------------------------------------------------------------
// revocation
// ---------------------------------------------------------------------------

export async function handleRevocation(
  broadcasterUserId: string,
  subscriptionType: string,
  status: string,
): Promise<void> {
  const channel = await findChannelByTwitchUserId(broadcasterUserId);
  if (!channel) return;

  await updateChannel(channel.id, {
    eventsub_ready: false,
    eventsub_error: `Twitch hat "${subscriptionType}" widerrufen (${status}). Bitte im Dashboard neu verbinden.`,
  });

  log.warn('events.revoked', { channelId: channel.id, subscriptionType, status });
}
