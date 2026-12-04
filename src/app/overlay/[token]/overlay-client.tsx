'use client';

import { useEffect, useRef, useState } from 'react';

import type { OverlayOptions } from '@/lib/overlay/options';
import {
  elapsedNow,
  nextPollDelay,
  POLL_TIMEOUT_MS,
  type PollResult,
} from '@/lib/overlay/polling';
import type { PublicState, PublicTrack } from '@/lib/player/state';

import './overlay.css';

type Props = {
  token: string;
  options: OverlayOptions;
  /** Serverseitig vorgerechneter Zustand - verhindert das Aufblitzen des
   *  Leerlauf-Zustands beim ersten Rendern. */
  initialState: PublicState | null;
};

type Snapshot = {
  state: PublicState;
  /** Client-Zeit des Empfangs - vermeidet Uhr-Drift zwischen Server und OBS. */
  receivedAt: number;
};

function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Textzeile, die bei Ueberlauf sanft durchlaeuft statt abzuschneiden.
 * Gemessen wird genau einmal pro Text (Remount ueber `key`).
 */
function Clip({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [scroll, setScroll] = useState(false);
  const [duration, setDuration] = useState(14);

  useEffect(() => {
    if (scroll) return;
    const span = ref.current;
    const parent = span?.parentElement;
    if (!span || !parent) return;

    const overflow = span.scrollWidth - parent.clientWidth;
    if (overflow > 6) {
      setDuration(Math.max(9, Math.round((span.scrollWidth * 2) / 42)));
      setScroll(true);
    }
  }, [scroll]);

  return (
    <div
      className={`ov-clip ${className ?? ''}`}
      data-scroll={scroll ? '1' : '0'}
      style={scroll ? { ['--ov-marquee-duration' as string]: `${duration}s` } : undefined}
    >
      <span ref={ref}>
        {text}
        {scroll ? `   ${text}` : null}
      </span>
    </div>
  );
}

function Cover({ track, size }: { track: PublicTrack; size: number }) {
  if (!track.cover) {
    return <div className="ov-art" style={{ width: size, height: size }} aria-hidden />;
  }
  return (
    <img
      className="ov-art"
      src={track.cover}
      alt=""
      width={size}
      height={size}
      loading="eager"
      decoding="async"
    />
  );
}

export default function OverlayClient({ token, options, initialState }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(
    initialState ? { state: initialState, receivedAt: Date.now() } : null,
  );
  // Zaehlt nur hoch, um den Fortschrittsbalken neu zu rendern - ohne Requests.
  const [, setTick] = useState(0);

  // ---- Polling ------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let failures = 0;

    const load = async () => {
      // Jeder Abruf bekommt eine Frist. Ohne sie konnte ein einziger
      // haengender Abruf die Schleife fuer immer anhalten: `finally` lief nie,
      // der naechste Abruf wurde nie geplant, und das Overlay zeigte bis zum
      // Neuladen der Quelle den alten Song - mitten im Stream.
      const current = new AbortController();
      controller = current;
      const deadline = setTimeout(() => current.abort(), POLL_TIMEOUT_MS);

      let result: PollResult = { kind: 'network' };

      try {
        const response = await fetch(`/api/overlay/${encodeURIComponent(token)}/state`, {
          cache: 'no-store',
          signal: current.signal,
        });

        if (response.ok) {
          const state = (await response.json()) as PublicState;
          if (!cancelled) setSnapshot({ state, receivedAt: Date.now() });
          result = { kind: 'ok' };
        } else {
          result = { kind: 'http', status: response.status };
        }
      } catch {
        // Netzwerkaussetzer oder Frist abgelaufen: letzten Zustand weiter
        // anzeigen.
        result = { kind: 'network' };
      } finally {
        clearTimeout(deadline);
        failures = result.kind === 'ok' ? 0 : failures + 1;
        // Bei Fehlern laenger warten, bei unbekanntem Token deutlich laenger
        // (siehe nextPollDelay).
        if (!cancelled) timer = setTimeout(load, nextPollDelay(options.refreshMs, result, failures));
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
    };
  }, [token, options.refreshMs]);

  // ---- Fortschritt lokal weiterzaehlen ------------------------------------
  useEffect(() => {
    if (!snapshot?.state.isPlaying) return;
    const interval = setInterval(() => setTick((value) => value + 1), 250);
    return () => clearInterval(interval);
  }, [snapshot?.state.isPlaying]);

  const state = snapshot?.state ?? null;
  const current = state?.current ?? null;

  const elapsedMs =
    state && snapshot && current
      ? elapsedNow({
          progressMs: state.progressMs,
          durationMs: current.durationMs,
          isPlaying: state.isPlaying,
          // Aeltere Antworten kennen das Feld nicht - etwa der serverseitig
          // vorgerenderte Stand einer noch laufenden alten Instanz.
          ageMs: state.ageMs ?? 0,
          sinceReceivedMs: Date.now() - snapshot.receivedAt,
        })
      : 0;

  const progress = current && current.durationMs > 0 ? elapsedMs / current.durationMs : 0;

  const rootStyle: React.CSSProperties = {
    ['--ov-accent' as string]: options.accent,
    ['--ov-radius' as string]: `${options.radius}px`,
    ['--ov-progress' as string]: progress.toFixed(4),
    // 0 = Breite der Browser-Quelle nutzen. Ohne feste Breite schrumpft die
    // Karte auf ihren Inhalt und wechselt mit jedem Songtitel die Groesse.
    ...(options.width > 0 ? { ['--ov-max' as string]: `${options.width}px` } : {}),
    transform: options.scale === 1 ? undefined : `scale(${options.scale})`,
  };

  const showIdle = !current;
  if (showIdle && options.hideIdle) {
    return <div className="ov-root ov-hidden" data-theme={options.theme} />;
  }

  const queue = options.queueCount > 0 ? (state?.queue ?? []).slice(0, options.queueCount) : [];

  return (
    <div
      className="ov-root"
      data-theme={options.theme}
      data-align={options.align}
      style={rootStyle}
    >
      <div className="ov-stack">
        {showIdle ? (
          <div className="ov-idle">
            <span className="ov-idle__pulse" aria-hidden />
            <span>
              {state?.error
                ? state.error
                : state?.enabled === false
                  ? 'Song-Requests sind aus'
                  : 'Gerade läuft nichts'}
            </span>
          </div>
        ) : options.layout === 'bar' ? (
          <BarLayout track={current} options={options} />
        ) : options.layout === 'text' ? (
          <TextLayout track={current} options={options} />
        ) : options.layout === 'queue' ? null : (
          <CardLayout
            track={current}
            options={options}
            elapsedMs={elapsedMs}
          />
        )}

        {(queue.length > 0 || options.layout === 'queue') && (
          <ul className="ov-queue">
            {options.layout === 'queue' && current && (
              <li className="ov-queue__item" key="current">
                <span className="ov-queue__num">▶</span>
                <span className="ov-queue__title">
                  {current.title} – {current.artist}
                </span>
              </li>
            )}
            {queue.map((item, index) => (
              <li className="ov-queue__item" key={item.id}>
                <span className="ov-queue__num">{index + 1}</span>
                <span className="ov-queue__title">
                  {item.title} – {item.artist}
                  {options.showRequester && item.requestedBy ? (
                    <span className="ov-queue__who"> · @{item.requestedBy}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CardLayout({
  track,
  options,
  elapsedMs,
}: {
  track: PublicTrack;
  options: OverlayOptions;
  elapsedMs: number;
}) {
  return (
    <div className="ov-card" data-art={options.showArt ? '1' : '0'} key={track.id}>
      {track.cover && (
        <div
          className="ov-card__glow"
          style={{
            // Anfuehrungszeichen entfernen: das Cover kommt von Spotify, aber
            // eine URL darf trotzdem nie aus dem url()-Kontext ausbrechen.
            backgroundImage: `url("${track.cover.replace(/["'\()\s]/g, '')}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
          aria-hidden
        />
      )}

      {options.showArt ? <Cover track={track} size={72} /> : null}

      <div className="ov-info">
        {options.marquee ? (
          <Clip key={`t-${track.id}`} text={track.title} className="ov-title" />
        ) : (
          <div className="ov-title ov-clip">
            <span>{track.title}</span>
          </div>
        )}
        <div className="ov-artist ov-clip">
          <span>{track.artist}</span>
        </div>
        {options.showRequester && (
          // Immer gerendert, damit die Hoehe konstant bleibt: ohne Namen wird
          // die Zeile nur unsichtbar geschaltet, nicht entfernt.
          <div className="ov-requester" data-empty={track.requestedBy ? '0' : '1'}>
            Wunsch von @{track.requestedBy ?? '—'}
          </div>
        )}
      </div>

      {options.showProgress && (
        <div className="ov-progress">
          <div className="ov-progress__track">
            <div className="ov-progress__bar" />
          </div>
          <span className="ov-time">
            {formatTime(elapsedMs)} / {formatTime(track.durationMs)}
          </span>
        </div>
      )}
    </div>
  );
}

function BarLayout({ track, options }: { track: PublicTrack; options: OverlayOptions }) {
  return (
    <div className="ov-bar" key={track.id}>
      {options.showArt && <Cover track={track} size={34} />}
      <div className="ov-bar__text" style={{ minWidth: 0, flex: 1 }}>
        <Clip key={`b-${track.id}`} text={`${track.title} – ${track.artist}`} />
      </div>
      {options.showRequester && track.requestedBy && (
        <span style={{ fontSize: '0.74rem', color: 'var(--ov-accent)', whiteSpace: 'nowrap' }}>
          @{track.requestedBy}
        </span>
      )}
      {options.showProgress && <span className="ov-bar__ring" aria-hidden />}
    </div>
  );
}

function TextLayout({ track, options }: { track: PublicTrack; options: OverlayOptions }) {
  return (
    <div className="ov-text" key={track.id}>
      <Clip key={`x-${track.id}`} text={`${track.title} – ${track.artist}`} />
      {options.showRequester && track.requestedBy && <small>Wunsch von @{track.requestedBy}</small>}
    </div>
  );
}
