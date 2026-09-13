/**
 * Freiwillige Unterstuetzung ("Spenden"-Link).
 *
 * Bewusst als reine Konfiguration ohne Zahlungsanbieter-SDK: es gibt keinen
 * Checkout, keine Webhooks, keine gespeicherten Zahlungsdaten. Wir verlinken
 * nur nach draussen. Damit bleibt SongPilot rechtlich ein kostenloses Werkzeug
 * und nicht ein Shop - das ist eine bewusste Entscheidung, keine Auslassung.
 *
 * Gesetzt wird genau eine Variable:
 *   SUPPORT_URL=https://revolut.me/deinname
 *
 * Fehlt sie, verschwindet die gesamte Unterstuetzen-Oberflaeche rueckstandslos.
 */

export type SupportTier = {
  /** Betrag in ganzen Euro. */
  amount: number;
  label: string;
  /** Wofuer das Geld konkret reicht - keine Gegenleistung, nur Einordnung. */
  note: string;
  href: string;
};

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

/**
 * Revolut versteht Betraege direkt im Pfad (`revolut.me/name/5eur`).
 * Bei allen anderen Anbietern fuehrt jede Stufe auf dieselbe Seite - der
 * Betrag wird dort ausgewaehlt.
 */
function tierHref(base: string, amount: number): string {
  return base.includes('revolut.me/') ? `${base}/${amount}eur` : base;
}

export const SUPPORT_TIERS: readonly Omit<SupportTier, 'href'>[] = [
  { amount: 3, label: 'Kaffee', note: 'für einen Abend Bugfixing' },
  { amount: 7, label: 'Hosting', note: 'trägt einen Monat Betrieb' },
  { amount: 15, label: 'Feature', note: 'bringt die nächste Funktion voran' },
] as const;

export function supportTiers(): SupportTier[] {
  const base = supportUrl();
  if (!base) return [];

  return SUPPORT_TIERS.map((tier) => ({ ...tier, href: tierHref(base, tier.amount) }));
}

export function supportEnabled(): boolean {
  return supportUrl() !== null;
}
