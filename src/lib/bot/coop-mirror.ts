import 'server-only';

import { findFilterReason } from '@/lib/bot/filters';
import { getSettings, findChannelById } from '@/lib/db/channels';
import { findCoopPartnerId } from '@/lib/db/coop';
import { enqueue, setOriginChannel } from '@/lib/db/queue';
import type { ChannelRow, RequestSource } from '@/lib/db/types';
import type { TrackSummary } from '@/lib/spotify/api';
import { errorMessage, log } from '@/lib/util/log';

export type MirrorOutcome =
  | { mirrored: false; reason: 'no_session' | 'filtered' | 'rejected' | 'error' }
  | { mirrored: true; partner: ChannelRow };

/**
 * Spiegelt einen angenommenen Wunsch in die Queue des Koop-Partners.
 *
 * Grundsatz: Das darf den urspruenglichen Wunsch niemals kippen. Wirft hier
 * etwas, ist der Song beim Wuenschenden trotzdem angenommen - er kann ja
 * nichts dafuer, dass beim Partner etwas klemmt. Deshalb faengt die Funktion
 * alles ab und gibt nur zurueck, was passiert ist.
 *
 * Zwei Entscheidungen, die nicht offensichtlich sind:
 *
 *  1. Der Titel wird NICHT neu bei Spotify gesucht. Er ist bereits aufgeloest;
 *     eine zweite Suche waere ein zusaetzlicher API-Aufruf pro Wunsch und
 *     koennte sogar einen anderen Treffer liefern - dann haetten beide Kanaele
 *     verschiedene Songs unter demselben Wunsch.
 *
 *  2. Die Sperrlisten des Partners gelten weiterhin. Wer einen Interpreten
 *     gesperrt hat, will ihn auch dann nicht hoeren, wenn der Wunsch aus dem
 *     Chat nebenan kommt. Limits und Cooldowns gelten dagegen nicht: die
 *     zaehlen pro Zuschauer, und der Wuenschende ist im Partnerkanal gar nicht
 *     unterwegs.
 */
export async function mirrorToPartner(input: {
  channel: ChannelRow;
  summary: TrackSummary;
  requestedById: string | null;
  requestedByName: string | null;
  source: RequestSource;
}): Promise<MirrorOutcome> {
  try {
    const partnerId = await findCoopPartnerId(input.channel.id);
    if (!partnerId) return { mirrored: false, reason: 'no_session' };

    const partner = await findChannelById(partnerId);
    if (!partner) return { mirrored: false, reason: 'no_session' };

    const settings = await getSettings(partner.id);
    if (!settings.enabled) return { mirrored: false, reason: 'rejected' };

    const blocked = await findFilterReason(partner.id, settings, input.summary);
    if (blocked) {
      log.info('coop.mirror.filtered', {
        from: input.channel.id,
        to: partner.id,
        reason: blocked.kind,
      });
      return { mirrored: false, reason: 'filtered' };
    }

    const outcome = await enqueue({
      channelId: partner.id,
      trackId: input.summary.id,
      trackUri: input.summary.uri,
      trackName: input.summary.name,
      artistNames: input.summary.artistNames,
      albumName: input.summary.albumName,
      albumImageUrl: input.summary.albumImageUrl,
      durationMs: input.summary.durationMs,
      explicit: input.summary.explicit,
      requestedById: input.requestedById,
      requestedByName: input.requestedByName,
      source: input.source,
      priority: 0,
      // Limits des Partners gelten nicht - siehe Erklaerung oben. Die
      // Dopplungssperre wird dadurch ebenfalls uebergangen; das ist gewollt,
      // sonst haetten die beiden Queues unterschiedliche Inhalte.
      maxPerUser: 0,
      maxQueue: settings.max_queue_length,
      cooldownSeconds: 0,
      duplicateWindowMinutes: settings.duplicate_window_minutes,
      bypassLimits: true,
    });

    if (outcome.result !== 'ok' || !outcome.item_id) {
      log.info('coop.mirror.rejected', {
        from: input.channel.id,
        to: partner.id,
        result: outcome.result,
      });
      return { mirrored: false, reason: 'rejected' };
    }

    // Herkunft nachtragen. Bewusst als eigener Schritt statt als weiterer
    // Parameter von sp_enqueue: die Funktion wird bei jedem Wunsch aufgerufen,
    // dieser Weg nur bei aktiver Kopplung.
    await setOriginChannel(outcome.item_id, input.channel.id);

    log.info('coop.mirror.ok', {
      from: input.channel.id,
      to: partner.id,
      track: input.summary.name,
    });

    return { mirrored: true, partner };
  } catch (error) {
    log.warn('coop.mirror.failed', {
      channelId: input.channel.id,
      error: errorMessage(error),
    });
    return { mirrored: false, reason: 'error' };
  }
}
