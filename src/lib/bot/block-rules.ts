/**
 * Regeln der Sperrliste. Rein und ohne Server-Importe, damit jede Entscheidung
 * direkt pruefbar ist: was gilt als "derselbe Song", was als "dieser
 * Interpret", und welcher Eintrag ist gemeint, wenn jemand etwas entsperrt.
 *
 * Warum Songs nicht einfach ueber ihre Spotify-ID gesperrt werden:
 * Derselbe Song liegt bei Spotify als Single, auf dem Album und in der
 * Deluxe-Ausgabe - jedes Mal mit einer anderen ID. Eine reine ID-Sperre
 * laesst sich mit der naechsten Ausgabe umgehen, ohne dass es jemand
 * beabsichtigt. Neue Sperren merken sich deshalb Titel und Interpret
 * (`songKey`). Alte Eintraege mit einer ID gelten unveraendert weiter.
 */
import type { BlockKind, BlocklistRow } from '@/lib/db/types';
import { normalizeForCompare } from '@/lib/util/misc';

/** Das, was gegen die Sperrliste geprueft wird. */
export type BlockSubject = {
  /** Spotify-Track-ID, falls bekannt. */
  id: string | null;
  title: string;
  artists: readonly { id: string | null; name: string }[];
};

export type BlockEntry = Pick<BlocklistRow, 'kind' | 'value' | 'label'>;

export const SONG_KEY_PREFIX = 'song:';
export const ARTIST_KEY_PREFIX = 'artist:';

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

/**
 * Arten, wie sie im Chat getippt werden.
 *
 * Bewusst eine Map statt eines Objekts: bei `objekt[eingabe]` waere
 * "constructor" ein Treffer, weil jedes Objekt diese Eigenschaft erbt.
 */
const BLOCK_KINDS = new Map<string, BlockKind>([
  ['song', 'track'],
  ['track', 'track'],
  ['artist', 'artist'],
  ['künstler', 'artist'],
  ['kuenstler', 'artist'],
  ['user', 'user'],
  ['nutzer', 'user'],
  ['word', 'word'],
  ['wort', 'word'],
]);

// ---------------------------------------------------------------------------
// Schluessel
// ---------------------------------------------------------------------------

/**
 * Titel ohne Versionszusaetze.
 *
 * "Bohemian Rhapsody - Remastered 2011" und "Hips Don't Lie (feat. Wyclef
 * Jean)" sollen denselben Song meinen wie die Fassung ohne Zusatz. Wer einen
 * Song sperrt, will auch dessen Remaster nicht hoeren.
 */
export function baseTitle(title: string): string {
  const stripped = title
    .replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\s+[-–—]\s+.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Bleibt nichts uebrig ("(Intro)"), ist der ganze Titel der Name.
  return stripped.length > 0 ? stripped : title.trim();
}

function normalizedBaseTitle(title: string): string {
  const base = normalizeForCompare(baseTitle(title));
  // Besteht der Titel nur aus Zeichen ("!!!"), bleibt der Rohtitel der Schluessel.
  return base.length > 0 ? base : title.trim().toLowerCase();
}

/** Schluessel fuer "dieser Song von diesem Interpreten", egal welche Ausgabe. */
export function songKey(title: string, artist: string): string {
  return `${SONG_KEY_PREFIX}${normalizedBaseTitle(title)}|${normalizeForCompare(artist)}`;
}

/** Schluessel fuer einen Interpreten, wenn keine Spotify-ID vorliegt. */
export function artistKey(name: string): string {
  return `${ARTIST_KEY_PREFIX}${normalizeForCompare(name)}`;
}

// ---------------------------------------------------------------------------
// Befehl zerlegen
// ---------------------------------------------------------------------------

/**
 * Zerlegt die Argumente von `!srblock` / `!srunblock`.
 *
 * Steht vorne keine Art, ist alles zusammen der Suchtext. Genau daran ist
 * `!srblock Deepthroat cupcakKe` frueher gescheitert: ohne `song` davor kam
 * nur der Hilfetext zurueck.
 */
export function parseBlockArgs(
  args: readonly string[],
  rest: string,
): { kind: BlockKind | null; value: string } {
  const kind = BLOCK_KINDS.get((args[0] ?? '').toLowerCase()) ?? null;

  if (kind) return { kind, value: args.slice(1).join(' ').trim() };
  return { kind: null, value: rest.trim() };
}

// ---------------------------------------------------------------------------
// Pruefen
// ---------------------------------------------------------------------------

/** Alle Schreibweisen, unter denen ein Song von Hand eingetragen worden sein kann. */
function legacyTitleForms(subject: BlockSubject): Set<string> {
  const titles = [normalizeForCompare(subject.title), normalizeForCompare(baseTitle(subject.title))];
  const forms = new Set<string>(titles);

  for (const artist of subject.artists) {
    const name = normalizeForCompare(artist.name);
    if (name.length === 0) continue;
    for (const title of titles) {
      forms.add(`${name} ${title}`);
      forms.add(`${title} ${name}`);
    }
  }

  forms.delete('');
  return forms;
}

/** Aus dem Song abgeleitete Vergleichswerte - einmal berechnet, fuer alle Eintraege. */
type Derived = {
  songKeys: ReadonlySet<string>;
  artistKeys: ReadonlySet<string>;
  artistNames: ReadonlySet<string>;
  titleForms: ReadonlySet<string>;
  haystack: string;
};

function derive(subject: BlockSubject): Derived {
  const names = subject.artists.map((artist) => artist.name);

  return {
    songKeys: new Set(names.map((name) => songKey(subject.title, name))),
    artistKeys: new Set(names.map((name) => artistKey(name))),
    artistNames: new Set(names.map((name) => normalizeForCompare(name))),
    titleForms: legacyTitleForms(subject),
    haystack: normalizeForCompare(`${subject.title} ${names.join(' ')}`),
  };
}

function matchesTrack(entry: BlockEntry, subject: BlockSubject, derived: Derived): boolean {
  const value = entry.value;

  if (subject.id && value === subject.id) return true;
  if (value.startsWith(SONG_KEY_PREFIX)) return derived.songKeys.has(value);
  if (SPOTIFY_ID.test(value)) return false;

  // Von Hand eingetragener Name statt einer ID.
  const text = normalizeForCompare(value);
  return text.length > 0 && derived.titleForms.has(text);
}

function matchesArtist(entry: BlockEntry, subject: BlockSubject, derived: Derived): boolean {
  const value = entry.value;

  if (subject.artists.some((artist) => artist.id !== null && artist.id === value)) return true;
  if (value.startsWith(ARTIST_KEY_PREFIX)) return derived.artistKeys.has(value);
  if (SPOTIFY_ID.test(value)) return false;

  const text = normalizeForCompare(value);
  return text.length > 0 && derived.artistNames.has(text);
}

export type BlockMatch<T extends BlockEntry> = {
  kind: 'track' | 'artist' | 'word';
  entry: T;
};

/**
 * Trifft ein Eintrag der Sperrliste auf diesen Song zu?
 *
 * Reihenfolge wie bisher: Song vor Interpret vor Wortfilter. Davon haengt ab,
 * welche Absage der Zuschauer liest.
 */
export function findBlockMatch<T extends BlockEntry>(
  entries: readonly T[],
  subject: BlockSubject,
): BlockMatch<T> | null {
  if (entries.length === 0) return null;

  const derived = derive(subject);

  const track = entries.find(
    (entry) => entry.kind === 'track' && matchesTrack(entry, subject, derived),
  );
  if (track) return { kind: 'track', entry: track };

  const artist = entries.find(
    (entry) => entry.kind === 'artist' && matchesArtist(entry, subject, derived),
  );
  if (artist) return { kind: 'artist', entry: artist };

  const word = entries.find((entry) => {
    if (entry.kind !== 'word') return false;
    const needle = normalizeForCompare(entry.value);
    // Ein leerer Wortfilter wuerde sonst auf jeden Titel passen.
    return needle.length > 0 && derived.haystack.includes(needle);
  });
  if (word) return { kind: 'word', entry: word };

  return null;
}

/** Ist dieser Zuschauer gesperrt? Geprueft werden ID und Login. */
export function findUserBlock<T extends BlockEntry>(
  entries: readonly T[],
  user: { id: string | null; login: string },
): T | null {
  const login = user.login.trim().toLowerCase();

  return (
    entries.find(
      (entry) =>
        entry.kind === 'user' &&
        ((user.id !== null && user.id.length > 0 && entry.value === user.id) ||
          (login.length > 0 && entry.value === login)),
    ) ?? null
  );
}

// ---------------------------------------------------------------------------
// Queue nach einer neuen Sperre aufraeumen
// ---------------------------------------------------------------------------

/** Eine eben angelegte Sperre, so wie sie fuer das Aufraeumen gebraucht wird. */
export type FreshBlock =
  | { kind: 'track'; trackId: string | null; title: string; artists: readonly string[] }
  | { kind: 'artist'; name: string };

/** Kommt `phrase` in `text` als ganze Worte vor? Beide muessen normalisiert sein. */
function containsPhrase(text: string, phrase: string): boolean {
  return phrase.length > 0 && ` ${text} `.includes(` ${phrase} `);
}

/**
 * Faellt ein wartender Wunsch unter die neue Sperre?
 *
 * In der Queue stehen die Interpreten nur als ein zusammengesetzter Text
 * ("A, B") und ohne IDs. Am Komma zu trennen waere falsch - "Tyler, The
 * Creator" ist ein Name. Deshalb wird im ganzen Text nach dem Namen gesucht,
 * aber nur an Wortgrenzen: "Air" darf "Airbourne" nicht treffen.
 */
export function queueItemHitsBlock(
  item: { track_id: string; track_name: string; artist_names: string },
  block: FreshBlock,
): boolean {
  const artists = normalizeForCompare(item.artist_names);

  if (block.kind === 'artist') {
    return containsPhrase(artists, normalizeForCompare(block.name));
  }

  if (block.trackId !== null && block.trackId === item.track_id) return true;

  if (normalizedBaseTitle(item.track_name) !== normalizedBaseTitle(block.title)) return false;
  return block.artists.some((name) => containsPhrase(artists, normalizeForCompare(name)));
}

// ---------------------------------------------------------------------------
// Entsperren
// ---------------------------------------------------------------------------

function scopeFor(kind: BlockKind | null): readonly BlockKind[] | null {
  if (kind === null) return null;
  // `!srblock song <text>` und `!srblock artist <text>` haben frueher einen
  // Wortfilter angelegt. Wer so etwas entsperrt, muss ihn auch wiederfinden.
  if (kind === 'track' || kind === 'artist') return [kind, 'word'];
  return [kind];
}

/**
 * Welche Eintraege meint jemand, der `query` entsperren will?
 *
 * `exact` sind eindeutige Treffer (Name oder Wert stimmt genau). `fuzzy` sind
 * Songs und Interpreten, deren Bezeichnung alle getippten Worte enthaelt - die
 * werden nur entfernt, wenn es genau einer ist. Wortfilter und Zuschauer
 * brauchen immer einen exakten Treffer: "hello" soll nicht den Filter
 * "hello kitty" loeschen.
 */
export function findUnblockCandidates<T extends BlockEntry>(
  entries: readonly T[],
  kind: BlockKind | null,
  rawQuery: string,
): { exact: T[]; fuzzy: T[] } {
  const query = rawQuery.trim().replace(/^@/, '');
  const needle = normalizeForCompare(query);
  if (needle.length === 0) return { exact: [], fuzzy: [] };

  const scope = scopeFor(kind);
  const inScope = entries.filter((entry) => scope === null || scope.includes(entry.kind));
  const tokens = needle.split(' ');

  const exact: T[] = [];
  const fuzzy: T[] = [];

  for (const entry of inScope) {
    const label = normalizeForCompare(entry.label ?? '');
    const value = normalizeForCompare(entry.value);

    if (label === needle || value === needle || entry.value === query || entry.value === query.toLowerCase()) {
      exact.push(entry);
      continue;
    }

    if (entry.kind !== 'track' && entry.kind !== 'artist') continue;

    const words = new Set((label.length > 0 ? label : value).split(' '));
    if (tokens.every((token) => words.has(token))) fuzzy.push(entry);
  }

  return { exact, fuzzy };
}

/** Bezeichnung eines Eintrags fuer Chat und Dashboard. */
export function describeEntry(entry: BlockEntry): string {
  const label = entry.label?.trim();
  if (label && label.length > 0) return label;

  if (entry.value.startsWith(SONG_KEY_PREFIX)) {
    return entry.value.slice(SONG_KEY_PREFIX.length).replace('|', ' – ');
  }
  if (entry.value.startsWith(ARTIST_KEY_PREFIX)) {
    return entry.value.slice(ARTIST_KEY_PREFIX.length);
  }
  return entry.value;
}
