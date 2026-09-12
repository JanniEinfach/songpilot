/**
 * Einheitlicher HTTP-Client fuer externe APIs.
 * Serverless heisst: harte Timeouts, keine haengenden Requests.
 */
import { err, ok, type Result } from '@/lib/util/result';

export type HttpError = {
  status: number;
  /** Maschinenlesbarer Code des Anbieters, falls vorhanden. */
  code?: string;
  message: string;
  retryAfterSeconds?: number;
};

export type HttpOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  /** Wird als JSON gesendet. */
  json?: unknown;
  /** Wird als application/x-www-form-urlencoded gesendet. */
  form?: Record<string, string>;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Fuehrt einen Request aus und liefert das geparste JSON (oder `null` bei 204).
 * Fehler kommen als `Result`-Err zurueck, nicht als Exception.
 */
export async function requestJson<T>(
  url: string,
  options: HttpOptions = {},
): Promise<Result<T | null, HttpError>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  let body: string | undefined;

  if (options.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(options.form).toString();
  } else if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }

  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: controller.signal,
      cache: 'no-store',
    });

    if (response.status === 204 || response.status === 205) return ok(null);

    const text = await response.text();
    const parsed = text.length > 0 ? safeParse(text) : null;

    if (!response.ok) {
      return err(describeError(response, parsed, text));
    }

    return ok(parsed as T);
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    return err({
      status: aborted ? 504 : 0,
      code: aborted ? 'timeout' : 'network',
      message: aborted ? 'Zeitueberschreitung' : 'Netzwerkfehler',
    });
  } finally {
    clearTimeout(timeout);
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function describeError(response: Response, parsed: unknown, raw: string): HttpError {
  const retryAfterHeader = response.headers.get('retry-after');
  const retryAfterSeconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;

  let message = raw.slice(0, 300) || response.statusText;
  let code: string | undefined;

  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;

    // Spotify: { error: { status, message, reason } }
    const nested = record.error;
    if (nested && typeof nested === 'object') {
      const inner = nested as Record<string, unknown>;
      if (typeof inner.message === 'string') message = inner.message;
      if (typeof inner.reason === 'string') code = inner.reason;
    } else if (typeof nested === 'string') {
      // Twitch: { error, status, message }
      code = nested;
      if (typeof record.message === 'string' && record.message.length > 0) message = record.message;
    } else if (typeof record.message === 'string') {
      message = record.message;
    }
  }

  return {
    status: response.status,
    ...(code ? { code } : {}),
    message,
    ...(Number.isFinite(retryAfterSeconds) ? { retryAfterSeconds } : {}),
  };
}
