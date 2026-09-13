'use client';

import { useEffect, useState } from 'react';

/**
 * Schreibgeschuetztes Feld mit Kopierknopf.
 *
 * Gehoert bewusst nicht ins Dashboard-Verzeichnis: dieselben Werte (Redirect-URI,
 * Overlay-URL) muessen auch im Einrichtungs-Assistenten kopierbar sein, und ein
 * falsch abgetippter Wert ist dort die haeufigste Abbruchursache.
 */
export function CopyField({
  value,
  label,
  hint,
}: {
  value: string;
  label?: string;
  hint?: string;
}) {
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
      // Ohne Clipboard-Rechte (http, alte Browser) bleibt das Feld markierbar.
      setCopied(false);
    }
  };

  return (
    <div className="field">
      {label && <label>{label}</label>}
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'stretch' }}>
        <input
          type="text"
          readOnly
          value={value}
          onFocus={(event) => event.target.select()}
          style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}
        />
        <button
          type="button"
          className="btn btn--tiny"
          onClick={copy}
          style={{ flex: '0 0 auto' }}
          aria-live="polite"
        >
          {copied ? 'kopiert' : 'kopieren'}
        </button>
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
