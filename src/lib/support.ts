/**
 * Freiwillige Unterstuetzung ("Trinkgeld").
 *
 * Bewusst als reine Konfiguration ohne Zahlungsanbieter-SDK: es gibt keinen
 * Checkout, keine Webhooks, keine gespeicherten Zahlungsdaten. Wir verlinken
 * nur nach draussen. Damit bleibt SongPilot rechtlich ein kostenloses Werkzeug
 * und nicht ein Shop - das ist eine bewusste Entscheidung, keine Auslassung.
 *
 * Gesetzt wird genau eine Variable:
 *   SUPPORT_URL=https://revolut.me/deinname
 *
 * Fehlt sie, verschwindet die gesamte Trinkgeld-Oberflaeche rueckstandslos.
 */

/** Nur diese Hosts duerfen als Ziel gesetzt werden. */
const ALLOWED_HOSTS = new Set([
  'revolut.me',
  'ko-fi.com',
  'buymeacoffee.com',
  'paypal.me',
  'www.paypal.me',
  'github.com',
  'liberapay.com',
]);

/**
 * Liest und validiert das Ziel.
 *
 * Die Pruefung ist streng, weil der Wert ungefiltert als `href` im HTML landet:
 * ohne sie koennte eine falsch gesetzte Variable ein `javascript:`-Ziel
 * einschleusen.
 */
export function supportUrl(): string | null {
  const raw = process.env.SUPPORT_URL?.trim();
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  return parsed.toString().replace(/\/+$/, '');
}

export function supportEnabled(): boolean {
  return supportUrl() !== null;
}
