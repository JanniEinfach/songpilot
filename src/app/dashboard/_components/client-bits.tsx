'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

/**
 * Haelt das Dashboard aktuell, ohne eigene API: ein `router.refresh()` laedt
 * die Server-Komponenten neu. Pausiert, wenn der Tab im Hintergrund ist -
 * sonst wuerde ein offener Tab ueber Nacht sinnlos Requests erzeugen.
 */
export function LivePoller({ intervalMs = 5000 }: { intervalMs?: number }) {
  const router = useRouter();
  const busy = useRef(false);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible' || busy.current) return;
      busy.current = true;
      router.refresh();
      // `refresh()` liefert kein Promise zurueck, darum kurze Sperre.
      setTimeout(() => {
        busy.current = false;
      }, 1200);
    };

    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  }, [router, intervalMs]);

  return null;
}

/** Button, der waehrend einer Server-Action deaktiviert ist. */
export function SubmitButton({
  children,
  className = 'btn',
  title,
  confirm,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
  confirm?: string;
}) {
  const status = useFormStatus();

  return (
    <button
      type="submit"
      className={className}
      disabled={status.pending}
      title={title}
      onClick={
        confirm
          ? (event) => {
              if (!window.confirm(confirm)) event.preventDefault();
            }
          : undefined
      }
    >
      {status.pending ? '…' : children}
    </button>
  );
}

/** Nur-Lesen-Feld mit Kopierknopf (Overlay-URL). */
export function CopyField({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'stretch' }}>
        <input type="text" readOnly value={value} onFocus={(event) => event.target.select()} />
        <button type="button" className="btn btn--tiny" onClick={copy} style={{ flex: '0 0 auto' }}>
          {copied ? 'kopiert' : 'kopieren'}
        </button>
      </div>
    </div>
  );
}

/**
 * Live-Vorschau des Overlays inklusive Konfigurator.
 * Baut die URL im Client zusammen, damit man Varianten sofort sieht.
 */
export function OverlayConfigurator({ baseUrl, token }: { baseUrl: string; token: string }) {
  const [layout, setLayout] = useState('card');
  const [theme, setTheme] = useState('glass');
  const [accent, setAccent] = useState('#1ed760');
  const [queueCount, setQueueCount] = useState(0);
  const [hideIdle, setHideIdle] = useState(false);
  const [width, setWidth] = useState(0);

  const params = new URLSearchParams();
  if (layout !== 'card') params.set('layout', layout);
  if (theme !== 'glass') params.set('theme', theme);
  if (accent.toLowerCase() !== '#1ed760') params.set('accent', accent);
  if (queueCount > 0) params.set('queue', String(queueCount));
  if (hideIdle) params.set('hideIdle', '1');
  if (width > 0) params.set('width', String(width));

  const query = params.toString();
  const url = `${baseUrl}/overlay/${token}${query ? `?${query}` : ''}`;

  return (
    <div style={{ display: 'grid', gap: '0.85rem' }}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ov-layout">Layout</label>
          <select id="ov-layout" value={layout} onChange={(event) => setLayout(event.target.value)}>
            <option value="card">Card (Cover + Fortschritt)</option>
            <option value="bar">Balken (schmal)</option>
            <option value="text">Nur Text</option>
            <option value="queue">Queue-Liste</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="ov-theme">Look</label>
          <select id="ov-theme" value={theme} onChange={(event) => setTheme(event.target.value)}>
            <option value="glass">Glas (transparent)</option>
            <option value="dark">Dunkel (deckend)</option>
            <option value="light">Hell</option>
            <option value="neon">Neon-Glow</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="ov-accent">Akzentfarbe</label>
          <input
            id="ov-accent"
            type="text"
            value={accent}
            onChange={(event) => setAccent(event.target.value)}
            placeholder="#1ed760"
          />
        </div>

        <div className="field">
          <label htmlFor="ov-width">Breite</label>
          <select
            id="ov-width"
            value={width}
            onChange={(event) => setWidth(Number(event.target.value))}
          >
            <option value={0}>Breite der OBS-Quelle nutzen</option>
            {[380, 460, 560, 640, 720, 900].map((value) => (
              <option key={value} value={value}>
                {value} px fest
              </option>
            ))}
          </select>
          <span className="hint">
            Das Overlay füllt die Quelle immer vollständig aus – die Größe ändert sich also
            nicht mehr mit der Länge des Songtitels.
          </span>
        </div>

        <div className="field">
          <label htmlFor="ov-queue">Nächste Songs zeigen</label>
          <select
            id="ov-queue"
            value={queueCount}
            onChange={(event) => setQueueCount(Number(event.target.value))}
          >
            {[0, 1, 2, 3, 5].map((count) => (
              <option key={count} value={count}>
                {count === 0 ? 'aus' : `${count}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label className="switch-row">
        <input
          type="checkbox"
          checked={hideIdle}
          onChange={(event) => setHideIdle(event.target.checked)}
        />
        Overlay ausblenden, wenn nichts läuft
      </label>

      <CopyField value={url} label="Browser-Quelle in OBS (URL)" />

      <div
        style={{
          position: 'relative',
          borderRadius: '14px',
          overflow: 'hidden',
          border: '1px dashed var(--color-line)',
          background:
            'repeating-conic-gradient(oklch(28% 0.02 277) 0% 25%, oklch(22% 0.02 277) 0% 50%) 50% / 18px 18px',
        }}
      >
        <iframe
          key={url}
          src={url}
          title="Overlay-Vorschau"
          style={{ width: '100%', height: '190px', border: 0, display: 'block' }}
        />
      </div>
      <p className="hint">
        Empfohlene Größe in OBS: 600 × 200 (Card), 700 × 80 (Balken), 400 × 320 (Queue).
        Haken bei „Transparenter Hintergrund“ nicht nötig – die Seite ist transparent.
        Die Quellengröße bestimmt die Overlay-Größe; sie bleibt bei jedem Songwechsel gleich.
      </p>
    </div>
  );
}
