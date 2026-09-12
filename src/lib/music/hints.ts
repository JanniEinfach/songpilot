/**
 * Aufbereitung von Titelangaben fremder Dienste.
 *
 * Rein und ohne Netzwerk - genau hier steckt die Heuristik, die darueber
 * entscheidet, ob aus einem YouTube-Titel der richtige Song gefunden wird.
 */
import type { MusicService } from '@/lib/music/links';

export type TrackHint = {
  title: string;
  artist: string | null;
  durationMs: number | null;
  service: MusicService;
};

/**
 * Klammerinhalte, die nichts zur Identifikation des Songs beitragen.
 *
 * Bewusst eng gefasst: "(Remix)", "(feat. X)", "(Extended Mix)" oder
 * "(Live)" gehoeren zum Song und muessen erhalten bleiben, sonst landet man
 * bei der falschen Aufnahme.
 */
const NOISE_IN_BRACKETS =
  /^(?:\s*(?:official\s*)?(?:music\s*)?(?:video|audio|lyrics?|lyric\s*video|visuali[sz]er|clip(?:\s*officiel)?|mv)\s*|\s*(?:official|offizielles?\s*video|hd|hq|uhd|[48]k(?:\s*remaster(?:ed)?)?|remaster(?:ed)?(?:\s*\d{4})?|explicit|clean|audio\s*only|full\s*(?:song|video)|out\s*now|free\s*download|copyright\s*free|no\s*copyright)\s*)$/i;

/** Klammerausdruecke entfernen, wenn ihr Inhalt reines Beiwerk ist. */
export function stripTitleNoise(input: string): string {
  let text = input;

  // Mehrfach durchlaufen, damit auch "(Official Video) (4K Remaster)" faellt.
  for (let pass = 0; pass < 4; pass += 1) {
    const before = text;
    text = text.replace(/[([{]([^)\]}]*)[)\]}]/g, (match, inner: string) =>
      NOISE_IN_BRACKETS.test(inner) ? ' ' : match,
    );
    if (text === before) break;
  }

  return text
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*[-–—|]\s*$/, '')
    .replace(/^\s*[-–—|]\s*/, '')
    .trim();
}

/** Entfernt die Zusaetze, die YouTube an Kanalnamen haengt. */
export function cleanChannelName(channel: string): string {
  return channel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\s*(?:official|offiziell)$/i, '')
    .trim();
}

/**
 * Zerlegt "Artist - Titel" bzw. "Titel by Artist".
 * Liefert `artist: null`, wenn sich nichts sinnvoll trennen laesst.
 */
export function splitArtistTitle(input: string): { artist: string | null; title: string } {
  const text = input.replace(/\s{2,}/g, ' ').trim();

  const dash = /^(.{1,80}?)\s+[-–—]\s+(.{1,120})$/.exec(text);
  if (dash) {
    const artist = (dash[1] ?? '').trim();
    const title = (dash[2] ?? '').trim();
    if (artist.length > 0 && title.length > 0) return { artist, title };
  }

  const by = /^(.{1,120}?)\s+by\s+(.{1,80})$/i.exec(text);
  if (by) {
    const title = (by[1] ?? '').trim();
    const artist = (by[2] ?? '').trim();
    if (artist.length > 0 && title.length > 0) return { artist, title };
  }

  return { artist: null, title: text };
}

/**
 * YouTube-Titel in Interpret und Titel uebersetzen.
 *
 * Zwei Faelle:
 *  - "Artist - Titel (Official Video)"  -> aus dem Titel selbst
 *  - "Titel"  auf einem "Artist - Topic"-Kanal -> Interpret aus dem Kanalnamen
 */
export function hintFromYouTube(rawTitle: string, channel: string | null): TrackHint {
  const cleanedTitle = stripTitleNoise(rawTitle);
  const split = splitArtistTitle(cleanedTitle);
  const channelName = channel ? cleanChannelName(channel) : '';

  if (split.artist) {
    return { title: split.title, artist: split.artist, durationMs: null, service: 'youtube' };
  }

  return {
    title: split.title,
    artist: channelName.length > 0 ? channelName : null,
    durationMs: null,
    service: 'youtube',
  };
}

/** SoundCloud-oEmbed liefert "Titel by Interpret". */
export function hintFromSoundCloud(rawTitle: string): TrackHint {
  const cleaned = stripTitleNoise(rawTitle);
  const split = splitArtistTitle(cleaned);
  return { title: split.title, artist: split.artist, durationMs: null, service: 'soundcloud' };
}

/** OpenGraph-Titel sind uneinheitlich - dieselbe Heuristik wie bei YouTube. */
export function hintFromPageTitle(
  rawTitle: string,
  service: MusicService,
  siteName?: string | null,
): TrackHint {
  // Viele Seiten haengen den Dienstnamen an: "Song - Album | Tidal".
  const withoutSite = siteName
    ? rawTitle.replace(new RegExp(`\\s*[|·–-]\\s*${escapeRegExp(siteName)}\\s*$`, 'i'), '')
    : rawTitle;

  const cleaned = stripTitleNoise(withoutSite);
  const split = splitArtistTitle(cleaned);
  return { title: split.title, artist: split.artist, durationMs: null, service };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Suchtext fuer den Wiedergabe-Dienst.
 *
 * Absichtlich schlicht: Feldsyntax wie `track:"..." artist:"..."` ist
 * anbieterspezifisch und wird erst dort gebaut, wo gesucht wird.
 */
export function hintToQuery(hint: TrackHint): string {
  if (hint.artist && hint.artist.length > 0) return `${hint.artist} - ${hint.title}`;
  return hint.title;
}

/** Kurzform fuer Chat-Antworten. */
export function describeHint(hint: TrackHint): string {
  return hint.artist ? `${hint.title} – ${hint.artist}` : hint.title;
}

// ---------------------------------------------------------------------------
// Trefferbewertung
// ---------------------------------------------------------------------------

export type Candidate = {
  title: string;
  artist: string;
  durationMs: number;
  playable?: boolean;
};

/**
 * Bewertet, wie gut ein Suchtreffer zum aufgeloesten Link passt.
 *
 * Noetig, weil eine Suche nach "Artist - Titel" auf einem anderen Dienst gern
 * Remixe, Live-Fassungen oder Cover zuerst liefert. Die Spieldauer ist dabei
 * das staerkste Signal: dieselbe Aufnahme ist praktisch immer sekundengenau
 * gleich lang, eine andere Fassung fast nie.
 */
export function scoreCandidate(candidate: Candidate, hint: TrackHint): number {
  if (candidate.playable === false) return -100;

  const normalize = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const wantedTitle = normalize(hint.title);
  const gotTitle = normalize(candidate.title);
  let score = 0;

  if (gotTitle === wantedTitle) score += 4;
  else if (gotTitle.includes(wantedTitle) || wantedTitle.includes(gotTitle)) score += 2;

  if (hint.artist) {
    const wantedArtist = normalize(hint.artist);
    const gotArtist = normalize(candidate.artist);
    if (gotArtist === wantedArtist) score += 3;
    else if (gotArtist.includes(wantedArtist) || wantedArtist.includes(gotArtist)) score += 2;
  }

  if (hint.durationMs && candidate.durationMs) {
    const delta = Math.abs(hint.durationMs - candidate.durationMs);
    if (delta <= 2000) score += 4;
    else if (delta <= 5000) score += 2;
    else if (delta <= 15000) score += 1;
    else if (delta > 60000) score -= 2;
  }

  return score;
}

/** Bester Treffer oder `null`, wenn die Liste leer ist. */
export function pickBestCandidate<T extends Candidate>(candidates: T[], hint: TrackHint): T | null {
  let best: T | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const score = scoreCandidate(candidate, hint);
    // Bei Gleichstand gewinnt der frueher gelistete Treffer - die
    // Reihenfolge des Anbieters ist selbst schon ein Relevanzsignal.
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}
