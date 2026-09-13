import type { Metadata } from 'next';

import { Flow } from '@/app/_components/landing/flow';
import { Hero } from '@/app/_components/landing/hero';
import {
  CommandsSection,
  ControlSection,
  SetupSection,
  StageSection,
} from '@/app/_components/landing/sections';
import { SiteFooter } from '@/app/_components/site-footer';
import { SupportCard } from '@/app/_components/support';
import { appUrl } from '@/env';
import { readSession } from '@/lib/auth';

const DESCRIPTION =
  'Kostenloser Song-Request-Bot für Twitch. Dein Chat schreibt !sr, SongPilot findet den ' +
  'Track – auch aus Apple-Music-, YouTube- oder SoundCloud-Links – und spielt ihn in Spotify ab. ' +
  'Mit OBS-Overlay, Limits, Sperrlisten und Vote-Skip.';

export const metadata: Metadata = {
  title: 'SongPilot – Song-Requests für Twitch, direkt in Spotify',
  description: DESCRIPTION,
  openGraph: {
    title: 'SongPilot – Song-Requests für Twitch, direkt in Spotify',
    description: DESCRIPTION,
    url: appUrl(),
    siteName: 'SongPilot',
    locale: 'de_DE',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SongPilot – Song-Requests für Twitch, direkt in Spotify',
    description: DESCRIPTION,
  },
  alternates: { canonical: appUrl() },
};

export default async function LandingPage() {
  const session = await readSession();
  const loggedIn = session !== null;

  return (
    <main>
      <Hero loggedIn={loggedIn} />
      <Flow />
      <ControlSection />
      <StageSection />
      <SetupSection loggedIn={loggedIn} />
      <CommandsSection />

      <div className="shell" style={{ paddingBottom: 'var(--section)' }}>
        <SupportCard />
      </div>

      <SiteFooter />
    </main>
  );
}
