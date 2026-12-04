/**
 * Kleiner Result-Typ. Fehler in Fremd-APIs (Twitch/Spotify) sind normal und
 * kein Programmierfehler - sie werden als Wert behandelt, nicht als Exception.
 */
export type Ok<T> = { ok: true; value: T };
export type Err<E> = { ok: false; error: E };
export type Result<T, E = string> = Ok<T> | Err<E>;

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is Ok<T> {
  return result.ok;
}

/**
 * Macht aus einem Versprechen eines, das nie ablehnt.
 *
 * Gebraucht, wenn zwei Dinge gleichzeitig gestartet werden und das Ergebnis
 * des einen erst spaeter - oder bei einer fruehen Absage gar nicht mehr -
 * abgeholt wird. Ein Versprechen, das ablehnt, ohne dass jemand zuhoert, gilt
 * in Node als unbehandelter Fehler und kann den ganzen Prozess beenden.
 */
export function settle<T>(promise: PromiseLike<T>): Promise<Result<T, unknown>> {
  return Promise.resolve(promise).then(
    (value) => ok(value),
    (error: unknown) => err(error),
  );
}
