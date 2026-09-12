import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { findChannelByOverlayToken } from '@/lib/db/channels';
import { parseOverlayOptions } from '@/lib/overlay/options';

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

  return <OverlayClient token={token} options={options} />;
}
