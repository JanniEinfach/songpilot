/** Kleine, seiteneffektfreie Helfer. Bewusst ohne Abhaengigkeiten. */

/** Millisekunden -> `m:ss` (z. B. 3:07). */
export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms < 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** Millisekunden -> kompakte Wartezeit (z. B. `4 min`, `35 s`). */
export function formatWait(ms: number, lang: 'de' | 'en' = 'de'): string {
  if (ms <= 0) return lang === 'en' ? 'now' : 'sofort';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))} s`;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Schneidet auf `max` Zeichen und haengt ein Auslassungszeichen an. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Entfernt Steuerzeichen und Zero-Width-Zeichen aus Chat-Eingaben. */
export function sanitizeChatInput(text: string): string {
  return text
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalisiert fuer Vergleiche (Wortfilter, Sperrliste).
 *
 * Satzzeichen werden zu Leerzeichen, nicht geloescht: sonst wuerde
 * "Hoellen-Song" zu "hoellensong" und der Filter "hoellen song" greift nicht.
 *
 * Akzente und Umlautpunkte fallen dagegen ersatzlos weg. NFKD zerlegt "ö" in
 * "o" plus ein eigenes Zeichen fuer die Punkte; wurde das wie ein Satzzeichen
 * zum Leerzeichen, zerriss es das Wort - aus "Motörhead" wurde "moto rhead",
 * und ein Wortfilter "motorhead" griff nie.
 */
export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Begrenzt eine Zahl auf [min, max]; fallback bei NaN. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/**
 * Bricht nach `ms` mit `fallback` ab.
 *
 * `PromiseLike` statt `Promise`, weil Supabase-Query-Builder thenable sind,
 * aber keine echten Promise-Instanzen - sonst muesste jeder Aufrufer sie
 * erst in `Promise.resolve()` einwickeln.
 */
export async function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Zeitstempel-Vergleich in Sekunden; `null` gilt als "unendlich alt". */
export function ageInSeconds(iso: string | null | undefined, now = Date.now()): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return Number.POSITIVE_INFINITY;
  return (now - parsed) / 1000;
}

/** ISO-String in `seconds` Sekunden von jetzt. */
export function isoIn(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}
