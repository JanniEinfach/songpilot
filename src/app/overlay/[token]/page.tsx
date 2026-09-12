import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { findChannelByOverlayToken, getSettings } from '@/lib/db/channels';
import { parseOverlayOptions } from '@/lib/overlay/options';
import { buildPublicState } from '@/lib/player/public-state';
import type { PublicState } from '@/lib/player/state';
import { errorMessage, log } from '@/lib/util/log';

import OverlayClient from './overlay-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Overlay',
  robots: { index: false, follow: false },
};

/**
 * Overlay-Seite fuer OBS.
 *
 * Das Token in der URL ist das Geheimnis (wie bei jedem Overlay-Dienst) und
 * laesst sich im Dashboard rotieren. Die Seite selbst rendert nichts
 * Sensibles - sie kennt nur Titel, Interpret, Cover und Wunschnamen.
 */
export default async function OverlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;

  // Frueh abbrechen, damit ein falsches Token nicht dauerhaft pollt.
  const channel = await findChannelByOverlayToken(token);
  if (!channel) notFound();

  const options = parseOverlayOptions(query);

  // Zustand schon serverseitig ermitteln: sonst zeigt das Overlay bei jedem
  // Szenenwechsel in OBS kurz "Gerade läuft nichts", bis der erste Fetch
  // zurueckkommt. Schlaegt es fehl, holt der Client den Zustand ohnehin nach.
  let initialState: PublicState | null = null;
  try {
    const settings = await getSettings(channel.id);
    initialState = await buildPublicState(channel, settings);
  } catch (error) {
    log.warn('overlay.initial_state.failed', {
      channelId: channel.id,
      error: errorMessage(error),
    });
  }

  return <OverlayClient token={token} options={options} initialState={initialState} />;
}
