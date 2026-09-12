import type { Metadata, Viewport } from 'next';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'SongPilot – Twitch Song-Requests mit Spotify',
    template: '%s · SongPilot',
  },
  description:
    'Song-Requests im Twitch-Chat, direkt in die Spotify-Queue. Mit OBS-Overlay, ' +
    'Limits, Sperrlisten und Dashboard. Für mehrere Streamer gleichzeitig.',
  robots: { index: true, follow: true },
  icons: {
    icon: [
      {
        url:
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
              '<rect width="32" height="32" rx="9" fill="#101018"/>' +
              '<circle cx="13" cy="21" r="4" fill="#5ce6b0"/>' +
              '<path d="M17 21V9l8-2v3l-8 2" fill="#5ce6b0"/>' +
              '</svg>',
          ),
        type: 'image/svg+xml',
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: '#101018',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/*
          Fonts kommen per Stylesheet statt per next/font: so bleibt der Build
          auch ohne Netzwerkzugriff grün und ein Ausfall degradiert nur auf den
          System-Stack, statt die Seite zu blockieren.
        */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,650&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap"
        />
      </head>
      <body>
        <div id="app-root">{children}</div>
      </body>
    </html>
  );
}
