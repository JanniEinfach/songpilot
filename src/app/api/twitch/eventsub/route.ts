import { after, type NextRequest } from 'next/server';

import { deriveEventSubSecret } from '@/lib/crypto';
import { findChannelByTwitchUserId } from '@/lib/db/channels';
import { claimEvent, setSubscriptionStatus } from '@/lib/db/misc';
import { beat } from '@/lib/player/heartbeat';
import { EVENTSUB_TYPES, looksLikeCommand } from '@/lib/twitch/config';
import {
  handleChatMessage,
  handleRedemption,
  handleRevocation,
  handleStreamStatus,
  type ChatMessageEvent,
  type RedemptionEvent,
} from '@/lib/twitch/events';
import {
  HEADER_MESSAGE_ID,
  HEADER_SIGNATURE,
  HEADER_SUBSCRIPTION_TYPE,
  HEADER_TIMESTAMP,
  HEADER_TYPE,
  peekBroadcasterId,
  verifyEventSubSignature,
} from '@/lib/twitch/verify';
import { errorMessage, log } from '@/lib/util/log';
import { settle } from '@/lib/util/result';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Envelope = {
  subscription: { id: string; type: string; status: string; condition: Record<string, string> };
  event?: Record<string, unknown>;
  challenge?: string;
};

/**
 * Bewusst eine Funktion statt einer Konstanten.
 *
 * Ein einmal erzeugtes `Response`-Objekt ist verbrauchbarer, veraenderlicher
 * Zustand. Auf Modulebene wuerde dieselbe Instanz von allen Anfragen derselben
 * Lambda-Instanz geteilt - Header, die die Laufzeitumgebung daran setzt, wuerden
 * sich ueber Anfragen hinweg ansammeln. Ein neues Objekt kostet nichts.
 */
function noContent(): Response {
  return new Response(null, { status: 204 });
}

/**
 * Twitch-EventSub-Webhook.
 *
 * Ablauf:
 *  1. Rohbody lesen (die Signatur gilt fuer die Bytes, nicht fuer geparstes JSON)
 *  2. Broadcaster-ID herausfischen, um das Kanal-Secret abzuleiten
 *  3. HMAC pruefen -> alles Weitere ist erst danach vertrauenswuerdig
 *  4. Guenstiger Vorfilter: Chat-Nachrichten ohne Command-Prefix sofort verwerfen
 *  5. Antwort sofort senden, Arbeit per `after()` nachziehen
 *
 * Punkt 4 ist der Grund, warum das auch bei grossen Kanaelen bezahlbar bleibt:
 * Twitch kann nicht serverseitig filtern, also filtern wir so frueh wie moeglich.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();

  const messageType = request.headers.get(HEADER_TYPE);
  const broadcasterId = peekBroadcasterId(rawBody);

  if (!broadcasterId) {
    log.warn('eventsub.no_broadcaster');
    return new Response('bad request', { status: 400 });
  }

  const verdict = verifyEventSubSignature({
    messageId: request.headers.get(HEADER_MESSAGE_ID),
    timestamp: request.headers.get(HEADER_TIMESTAMP),
    signature: request.headers.get(HEADER_SIGNATURE),
    rawBody,
    secret: deriveEventSubSecret(broadcasterId),
  });

  if (!verdict.valid) {
    log.warn('eventsub.invalid_signature', { reason: verdict.reason });
    return new Response('forbidden', { status: 403 });
  }

  let envelope: Envelope;
  try {
    envelope = JSON.parse(rawBody) as Envelope;
  } catch {
    return new Response('bad request', { status: 400 });
  }

  // --- Verifizierung der Callback-URL -------------------------------------
  if (messageType === 'webhook_callback_verification') {
    // Twitch setzt die Subscription direkt nach dieser Antwort auf "enabled".
    // Unsere Buchhaltung wuerde sonst dauerhaft "pending" anzeigen.
    const subscriptionId = envelope.subscription?.id;
    if (subscriptionId) {
      after(async () => {
        try {
          await setSubscriptionStatus(subscriptionId, 'enabled');
        } catch (error) {
          log.warn('eventsub.status.update.failed', { error: errorMessage(error) });
        }
      });
    }

    return new Response(envelope.challenge ?? '', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  // --- Widerruf ----------------------------------------------------------
  if (messageType === 'revocation') {
    after(async () => {
      try {
        if (envelope.subscription?.id) {
          await setSubscriptionStatus(envelope.subscription.id, envelope.subscription.status);
        }
        await handleRevocation(
          broadcasterId,
          envelope.subscription.type,
          envelope.subscription.status,
        );
      } catch (error) {
        log.error('eventsub.revocation.failed', { error: errorMessage(error) });
      }
    });
    return noContent();
  }

  if (messageType !== 'notification' || !envelope.event) {
    return noContent();
  }

  const subscriptionType = request.headers.get(HEADER_SUBSCRIPTION_TYPE) ?? envelope.subscription.type;

  // --- Billiger Vorfilter fuer Chat --------------------------------------
  //
  // Nicht-Befehle werden weiterhin nicht verarbeitet. Sie treiben aber den
  // Player an, bevor sie verworfen werden: Twitch ruft uns bei JEDER
  // Chat-Nachricht auf, dieser Aufruf ist also ohnehin bezahlt. Ohne das
  // bewegt sich die Warteschlange nur, solange irgendwo ein Overlay oder ein
  // Dashboard offen ist - der serverseitige Cron laeuft auf dem Hobby-Tarif
  // nur einmal taeglich.
  if (subscriptionType === EVENTSUB_TYPES.chatMessage) {
    const text = (envelope.event.message as { text?: string } | undefined)?.text ?? '';
    if (!looksLikeCommand(text)) {
      after(() => beat(broadcasterId));
      return noContent();
    }
  }

  const messageId = request.headers.get(HEADER_MESSAGE_ID);

  after(async () => {
    try {
      // Idempotenz: Twitch wiederholt Nachrichten bei Timeouts.
      //
      // Bewusste Grenze: Wir antworten Twitch mit 204, BEVOR gearbeitet wird -
      // das verlangt Twitch (Antwort binnen Sekunden, sonst gilt die
      // Zustellung als gescheitert). Bricht die Verarbeitung danach ab, ist
      // das Ereignis verloren; Twitch sieht ja eine erfolgreiche Zustellung.
      //
      // Fuer Chat-Befehle ist das vertretbar: der Zuschauer tippt erneut.
      // Eine Outbox mit Wiederholung waere die saubere Loesung, waere hier
      // aber mehr Maschinerie als der Fehlerfall wert ist. Falls sich das
      // aendert, ist genau diese Stelle der Ansatzpunkt.
      //
      // Den Kanal schon laden, waehrend die Idempotenz geprueft wird: jedes
      // der Ereignisse unten braucht ihn als Erstes, und so kostet beides
      // zusammen eine Datenbankrunde statt zwei. Bei einer Wiederholung war
      // die Abfrage umsonst - das ist der seltene Fall.
      const channel = settle(findChannelByTwitchUserId(broadcasterId));

      if (messageId) {
        const fresh = await claimEvent(messageId);
        if (!fresh) return;
      }

      switch (subscriptionType) {
        case EVENTSUB_TYPES.chatMessage:
          await handleChatMessage(envelope.event as unknown as ChatMessageEvent, channel);
          break;
        case EVENTSUB_TYPES.channelPoints:
          await handleRedemption(envelope.event as unknown as RedemptionEvent, channel);
          break;
        case EVENTSUB_TYPES.streamOnline:
          await handleStreamStatus(broadcasterId, true, channel);
          break;
        case EVENTSUB_TYPES.streamOffline:
          await handleStreamStatus(broadcasterId, false, channel);
          break;
        default:
          log.debug('eventsub.unhandled', { subscriptionType });
      }
    } catch (error) {
      log.error('eventsub.handler.failed', {
        subscriptionType,
        error: errorMessage(error),
      });
    }
  });

  return noContent();
}

/** Kleiner Lebenszeichen-Endpunkt, hilft beim Debuggen der Callback-URL. */
export async function GET() {
  return new Response('SongPilot EventSub endpoint', {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}
