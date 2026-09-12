/**
 * Overlay-Konfiguration ueber Query-Parameter.
 * Beispiel: /overlay/<token>?layout=bar&accent=%2300e0a4&queue=3&hideIdle=1
 *
 * Alle Werte werden hart validiert - die Werte landen in inline-styles, eine
 * ungeprueft uebernommene "Farbe" waere ein CSS-Injection-Vektor.
 */

export type OverlayLayout = 'card' | 'bar' | 'text' | 'queue';
export type OverlayTheme = 'glass' | 'dark' | 'light' | 'neon';
export type OverlayAlign = 'left' | 'center' | 'right';

export type OverlayOptions = {
  layout: OverlayLayout;
  theme: OverlayTheme;
  accent: string;
  showArt: boolean;
  showProgress: boolean;
  showRequester: boolean;
  queueCount: number;
  hideIdle: boolean;
  scale: number;
  align: OverlayAlign;
  refreshMs: number;
  marquee: boolean;
  radius: number;
  /** Feste Breite in px. 0 = Breite der Browser-Quelle nutzen. */
  width: number;
};

export const OVERLAY_DEFAULTS: OverlayOptions = {
  layout: 'card',
  theme: 'glass',
  accent: '#1ed760',
  showArt: true,
  showProgress: true,
  showRequester: true,
  queueCount: 0,
  hideIdle: false,
  scale: 1,
  align: 'left',
  refreshMs: 2000,
  marquee: true,
  radius: 18,
  width: 0,
};

type RawParams = URLSearchParams | Record<string, string | string[] | undefined>;

function read(params: RawParams, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const value = params[key];
  if (Array.isArray(value)) return value[0];
  return value;
}

function readBool(params: RawParams, key: string, fallback: boolean): boolean {
  const raw = read(params, key);
  if (raw === undefined) return fallback;
  const value = raw.toLowerCase();
  if (['1', 'true', 'yes', 'on', 'ja'].includes(value)) return true;
  if (['0', 'false', 'no', 'off', 'nein'].includes(value)) return false;
  return fallback;
}

function readInt(params: RawParams, key: string, min: number, max: number, fallback: number): number {
  const raw = read(params, key);
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readFloat(params: RawParams, key: string, min: number, max: number, fallback: number): number {
  const raw = read(params, key);
  if (raw === undefined) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readEnum<T extends string>(
  params: RawParams,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = read(params, key)?.toLowerCase();
  return allowed.includes(raw as T) ? (raw as T) : fallback;
}

/** Akzeptiert `#rgb`, `#rrggbb` und `rrggbb`. Alles andere fliegt raus. */
export function sanitizeHexColor(input: string | undefined, fallback: string): string {
  if (!input) return fallback;
  const value = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(value) || /^[0-9a-f]{6}$/i.test(value)) {
    return `#${value.toLowerCase()}`;
  }
  return fallback;
}

export function parseOverlayOptions(params: RawParams): OverlayOptions {
  const layout = readEnum(
    params,
    'layout',
    ['card', 'bar', 'text', 'queue'] as const,
    OVERLAY_DEFAULTS.layout,
  );
  const queueCount = readInt(params, 'queue', 0, 10, OVERLAY_DEFAULTS.queueCount);

  return {
    layout,
    theme: readEnum(params, 'theme', ['glass', 'dark', 'light', 'neon'] as const, OVERLAY_DEFAULTS.theme),
    accent: sanitizeHexColor(read(params, 'accent'), OVERLAY_DEFAULTS.accent),
    showArt: readBool(params, 'art', OVERLAY_DEFAULTS.showArt),
    showProgress: readBool(params, 'progress', OVERLAY_DEFAULTS.showProgress),
    showRequester: readBool(params, 'requester', OVERLAY_DEFAULTS.showRequester),
    // Das Queue-Layout ohne Eintraege waere leer - deshalb ein Standard von 5.
    queueCount: layout === 'queue' && queueCount === 0 ? 5 : queueCount,
    hideIdle: readBool(params, 'hideIdle', OVERLAY_DEFAULTS.hideIdle),
    scale: readFloat(params, 'scale', 0.5, 3, OVERLAY_DEFAULTS.scale),
    align: readEnum(params, 'align', ['left', 'center', 'right'] as const, OVERLAY_DEFAULTS.align),
    refreshMs: readInt(params, 'refresh', 1000, 15000, OVERLAY_DEFAULTS.refreshMs),
    marquee: readBool(params, 'marquee', OVERLAY_DEFAULTS.marquee),
    radius: readInt(params, 'radius', 0, 48, OVERLAY_DEFAULTS.radius),
    width: readInt(params, 'width', 0, 4000, OVERLAY_DEFAULTS.width),
  };
}

/** Baut eine Overlay-URL fuer das Dashboard (nur gesetzte Abweichungen). */
export function buildOverlayUrl(
  baseUrl: string,
  token: string,
  options: Partial<OverlayOptions>,
): string {
  const params = new URLSearchParams();
  const mapping: Record<string, string> = {
    layout: 'layout',
    theme: 'theme',
    accent: 'accent',
    showArt: 'art',
    showProgress: 'progress',
    showRequester: 'requester',
    queueCount: 'queue',
    hideIdle: 'hideIdle',
    scale: 'scale',
    align: 'align',
    refreshMs: 'refresh',
    marquee: 'marquee',
    radius: 'radius',
    width: 'width',
  };

  for (const [key, param] of Object.entries(mapping)) {
    const value = options[key as keyof OverlayOptions];
    if (value === undefined) continue;
    if (value === OVERLAY_DEFAULTS[key as keyof OverlayOptions]) continue;
    params.set(param, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
  }

  const query = params.toString();
  return `${baseUrl}/overlay/${token}${query.length > 0 ? `?${query}` : ''}`;
}
