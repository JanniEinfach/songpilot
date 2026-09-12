/**
 * Strukturiertes Logging. Auf Vercel landet alles in den Function-Logs, daher
 * JSON-Zeilen statt Freitext - und niemals Tokens oder Secrets.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = [
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'authorization',
  'client_secret',
  'overlay_token',
  'password',
];

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[deep]';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    out[key] = REDACT_KEYS.some((needle) => key.toLowerCase().includes(needle))
      ? '[redacted]'
      : redact(raw, depth + 1);
  }
  return out;
}

function emit(level: Level, message: string, context?: Record<string, unknown>) {
  const line = JSON.stringify({
    level,
    message,
    at: new Date().toISOString(),
    ...(context ? { ctx: redact(context) } : {}),
  });

  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (message: string, context?: Record<string, unknown>) => {
    if (process.env.NODE_ENV !== 'production') emit('debug', message, context);
  },
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
};

/** Fehlerobjekt -> loggbarer, nicht-sensibler Text. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return 'unbekannter Fehler';
  }
}
