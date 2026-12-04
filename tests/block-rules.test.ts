import { describe, expect, it } from 'vitest';

import {
  artistKey,
  baseTitle,
  findBlockMatch,
  findUnblockCandidates,
  findUserBlock,
  parseBlockArgs,
  queueItemHitsBlock,
  songKey,
  type BlockEntry,
  type BlockSubject,
} from '@/lib/bot/block-rules';
import { normalizeForCompare } from '@/lib/util/misc';

function entry(kind: BlockEntry['kind'], value: string, label: string | null = null): BlockEntry {
  return { kind, value, label };
}

const deepthroat: BlockSubject = {
  id: '5WTxbyWTpoqhdxEN2szOnl',
  title: 'Deepthroat',
  artists: [{ id: '3BmGtnKgCSGYIUhmivXKWX', name: 'CupcakKe' }],
};

describe('normalizeForCompare', () => {
  it('behandelt Umlaute und Akzente als Grundbuchstaben statt das Wort zu zerreissen', () => {
    // Vorher wurde aus "Motörhead" "moto rhead" - ein Wortfilter "motorhead"
    // griff dadurch nie.
    expect(normalizeForCompare('Motörhead')).toBe('motorhead');
    expect(normalizeForCompare('Señorita')).toBe('senorita');
    expect(normalizeForCompare('Für Elise')).toBe('fur elise');
    expect(normalizeForCompare('Beyoncé')).toBe('beyonce');
  });

  it('laesst Satzzeichen weiterhin zu Leerzeichen werden', () => {
    expect(normalizeForCompare('Höllen-Song!!!')).toBe('hollen song');
    expect(normalizeForCompare('Tyler, The Creator')).toBe('tyler the creator');
    expect(normalizeForCompare('AC/DC')).toBe('ac dc');
  });
});

describe('baseTitle', () => {
  it('entfernt Klammerzusaetze', () => {
    expect(baseTitle("Hips Don't Lie (feat. Wyclef Jean)")).toBe("Hips Don't Lie");
    expect(baseTitle('Deepthroat [Explicit]')).toBe('Deepthroat');
  });

  it('entfernt Versionszusaetze hinter einem Gedankenstrich', () => {
    expect(baseTitle('Bohemian Rhapsody - Remastered 2011')).toBe('Bohemian Rhapsody');
    expect(baseTitle('One More Time – Radio Edit')).toBe('One More Time');
  });

  it('laesst Bindestriche ohne Leerzeichen in Ruhe', () => {
    expect(baseTitle('Anti-Hero')).toBe('Anti-Hero');
  });

  it('gibt den ganzen Titel zurueck, wenn sonst nichts uebrig bliebe', () => {
    expect(baseTitle('(Intro)')).toBe('(Intro)');
    expect(baseTitle('')).toBe('');
  });
});

describe('songKey und artistKey', () => {
  it('sind unabhaengig von Schreibweise und Version', () => {
    expect(songKey('Deepthroat', 'CupcakKe')).toBe(songKey('DEEPTHROAT (Remastered)', 'cupcakke'));
    expect(songKey('Deepthroat', 'CupcakKe')).toBe('song:deepthroat|cupcakke');
  });

  it('unterscheiden verschiedene Interpreten', () => {
    expect(songKey('Hello', 'Adele')).not.toBe(songKey('Hello', 'Lionel Richie'));
  });

  it('normalisieren den Interpreten', () => {
    expect(artistKey('Tyler, The Creator')).toBe('artist:tyler the creator');
  });
});

describe('parseBlockArgs', () => {
  it('erkennt Freitext ohne Art als Songsuche - der gemeldete Fall', () => {
    expect(parseBlockArgs(['Deepthroat', 'cupcakKe'], 'Deepthroat cupcakKe')).toEqual({
      kind: null,
      value: 'Deepthroat cupcakKe',
    });
  });

  it('erkennt die Art am ersten Wort', () => {
    expect(parseBlockArgs(['artist', 'Daft', 'Punk'], 'artist Daft Punk')).toEqual({
      kind: 'artist',
      value: 'Daft Punk',
    });
    expect(parseBlockArgs(['user', '@pöbler'], 'user @pöbler')).toEqual({
      kind: 'user',
      value: '@pöbler',
    });
    expect(parseBlockArgs(['WORD', 'nightcore'], 'WORD nightcore')).toEqual({
      kind: 'word',
      value: 'nightcore',
    });
  });

  it('kennt die deutschen Arten', () => {
    expect(parseBlockArgs(['künstler', 'X'], 'künstler X').kind).toBe('artist');
    expect(parseBlockArgs(['nutzer', 'X'], 'nutzer X').kind).toBe('user');
    expect(parseBlockArgs(['wort', 'X'], 'wort X').kind).toBe('word');
  });

  it('liefert bei "song" ohne Wert einen leeren Wert (= laufender Song)', () => {
    expect(parseBlockArgs(['song'], 'song')).toEqual({ kind: 'track', value: '' });
  });

  it('faellt nicht auf Eigenschaften von Object herein', () => {
    // BLOCK_KINDS['constructor'] waere bei einem einfachen Objekt-Zugriff
    // eine Funktion - und damit "eine Art".
    expect(parseBlockArgs(['constructor', 'x'], 'constructor x')).toEqual({
      kind: null,
      value: 'constructor x',
    });
    expect(parseBlockArgs(['toString'], 'toString').kind).toBeNull();
  });

  it('kommt mit leerer Eingabe klar', () => {
    expect(parseBlockArgs([], '')).toEqual({ kind: null, value: '' });
  });
});

describe('findBlockMatch', () => {
  it('findet nichts in einer leeren Liste', () => {
    expect(findBlockMatch([], deepthroat)).toBeNull();
  });

  it('erkennt einen Song an der Spotify-ID (bestehende Eintraege)', () => {
    const match = findBlockMatch([entry('track', '5WTxbyWTpoqhdxEN2szOnl', 'Deepthroat')], deepthroat);
    expect(match?.kind).toBe('track');
  });

  it('erkennt denselben Song auf einer anderen Veroeffentlichung am Namen', () => {
    // Single, Album und Deluxe-Ausgabe haben bei Spotify verschiedene IDs.
    // Eine reine ID-Sperre liesse sich mit der naechsten Ausgabe umgehen.
    const blocked = [entry('track', songKey('Deepthroat', 'CupcakKe'), 'Deepthroat – CupcakKe')];
    const otherRelease: BlockSubject = {
      id: '0000000000000000000000',
      title: 'Deepthroat - Remastered',
      artists: [{ id: '3BmGtnKgCSGYIUhmivXKWX', name: 'CupcakKe' }],
    };

    expect(findBlockMatch(blocked, otherRelease)?.kind).toBe('track');
  });

  it('erkennt den Song auch, wenn der gesperrte Interpret nur mitwirkt', () => {
    const blocked = [entry('track', songKey('Stay', 'Justin Bieber'), 'Stay – Justin Bieber')];
    const collab: BlockSubject = {
      id: 'x',
      title: 'STAY (with Justin Bieber)',
      artists: [
        { id: 'a', name: 'The Kid LAROI' },
        { id: 'b', name: 'Justin Bieber' },
      ],
    };

    expect(findBlockMatch(blocked, collab)?.kind).toBe('track');
  });

  it('laesst gleichnamige Songs anderer Interpreten durch', () => {
    const blocked = [entry('track', songKey('Hello', 'Adele'), 'Hello – Adele')];
    const other: BlockSubject = {
      id: 'y',
      title: 'Hello',
      artists: [{ id: 'c', name: 'Lionel Richie' }],
    };

    expect(findBlockMatch(blocked, other)).toBeNull();
  });

  it('erkennt einen Interpreten an der Spotify-ID', () => {
    const match = findBlockMatch([entry('artist', '3BmGtnKgCSGYIUhmivXKWX', 'CupcakKe')], deepthroat);
    expect(match?.kind).toBe('artist');
    expect(match?.entry.label).toBe('CupcakKe');
  });

  it('erkennt einen Interpreten am Namensschluessel', () => {
    const match = findBlockMatch([entry('artist', artistKey('cupcakke'), 'cupcakke')], deepthroat);
    expect(match?.kind).toBe('artist');
  });

  it('macht alte Dashboard-Eintraege wirksam, in denen ein Name statt einer ID steht', () => {
    // Das Formular hiess "Artist-ID" und "Song-ID" - eingetragen wurden Namen.
    // Solche Eintraege haben bisher nie gegriffen.
    expect(findBlockMatch([entry('artist', 'CupcakKe', 'CupcakKe')], deepthroat)?.kind).toBe('artist');
    expect(findBlockMatch([entry('track', 'deepthroat', 'deepthroat')], deepthroat)?.kind).toBe('track');
    expect(
      findBlockMatch([entry('track', 'CupcakKe - Deepthroat', null)], deepthroat)?.kind,
    ).toBe('track');
  });

  it('wendet Wortfilter auf Titel und Interpret an', () => {
    expect(findBlockMatch([entry('word', 'deepthroat')], deepthroat)?.kind).toBe('word');
    expect(findBlockMatch([entry('word', 'cupcakke')], deepthroat)?.kind).toBe('word');
    expect(findBlockMatch([entry('word', 'nightcore')], deepthroat)).toBeNull();
  });

  it('ignoriert leere Wortfilter, statt alles zu sperren', () => {
    expect(findBlockMatch([entry('word', '   ')], deepthroat)).toBeNull();
    expect(findBlockMatch([entry('word', '!!!')], deepthroat)).toBeNull();
  });

  it('meldet den Song vor dem Interpreten und den vor dem Wortfilter', () => {
    const all = [
      entry('word', 'deepthroat'),
      entry('artist', '3BmGtnKgCSGYIUhmivXKWX', 'CupcakKe'),
      entry('track', '5WTxbyWTpoqhdxEN2szOnl', 'Deepthroat'),
    ];
    expect(findBlockMatch(all, deepthroat)?.kind).toBe('track');
    expect(findBlockMatch(all.slice(0, 2), deepthroat)?.kind).toBe('artist');
  });

  it('beachtet Zuschauer-Sperren bei der Songpruefung nicht', () => {
    expect(findBlockMatch([entry('user', 'cupcakke')], deepthroat)).toBeNull();
  });

  it('kommt ohne Spotify-ID aus', () => {
    const noId: BlockSubject = { id: null, title: 'Deepthroat', artists: [{ id: null, name: 'CupcakKe' }] };
    const blocked = [entry('track', songKey('Deepthroat', 'CupcakKe'))];
    expect(findBlockMatch(blocked, noId)?.kind).toBe('track');
  });
});

describe('findUserBlock', () => {
  const list = [entry('user', 'poebler123'), entry('user', '424242'), entry('word', 'zuschauer')];

  it('findet Zuschauer ueber Login oder ID', () => {
    expect(findUserBlock(list, { id: '1', login: 'Poebler123' })).not.toBeNull();
    expect(findUserBlock(list, { id: '424242', login: 'umbenannt' })).not.toBeNull();
  });

  it('verwechselt andere Arten nicht mit Zuschauern', () => {
    expect(findUserBlock(list, { id: '9', login: 'zuschauer' })).toBeNull();
  });

  it('kommt ohne ID aus', () => {
    expect(findUserBlock(list, { id: null, login: 'poebler123' })).not.toBeNull();
    expect(findUserBlock(list, { id: null, login: '' })).toBeNull();
  });
});

describe('queueItemHitsBlock', () => {
  const item = { track_id: 'abc', track_name: 'Deepthroat', artist_names: 'CupcakKe' };

  it('trifft denselben Track ueber die ID', () => {
    expect(
      queueItemHitsBlock(item, { kind: 'track', trackId: 'abc', title: 'Anders', artists: ['Wer'] }),
    ).toBe(true);
  });

  it('trifft denselben Song ueber Titel und Interpret', () => {
    expect(
      queueItemHitsBlock(
        { track_id: 'zzz', track_name: 'Deepthroat (Clean)', artist_names: 'CupcakKe, Jemand' },
        { kind: 'track', trackId: 'abc', title: 'Deepthroat', artists: ['CupcakKe'] },
      ),
    ).toBe(true);
  });

  it('trifft Interpreten, auch wenn der Name ein Komma enthaelt', () => {
    expect(
      queueItemHitsBlock(
        { track_id: 'e', track_name: 'EARFQUAKE', artist_names: 'Tyler, The Creator, Playboi Carti' },
        { kind: 'artist', name: 'Tyler, The Creator' },
      ),
    ).toBe(true);
  });

  it('trifft keinen Interpreten, dessen Name nur als Wortteil vorkommt', () => {
    expect(
      queueItemHitsBlock(
        { track_id: 'f', track_name: 'Song', artist_names: 'Airbourne' },
        { kind: 'artist', name: 'Air' },
      ),
    ).toBe(false);
  });

  it('laesst andere Songs und Interpreten in Ruhe', () => {
    expect(
      queueItemHitsBlock(item, { kind: 'track', trackId: 'x', title: 'Hello', artists: ['Adele'] }),
    ).toBe(false);
    expect(queueItemHitsBlock(item, { kind: 'artist', name: 'Adele' })).toBe(false);
  });
});

describe('findUnblockCandidates', () => {
  const list: (BlockEntry & { id: string })[] = [
    { id: '1', kind: 'track', value: songKey('Deepthroat', 'CupcakKe'), label: 'Deepthroat – CupcakKe' },
    { id: '2', kind: 'track', value: songKey('Hello', 'Adele'), label: 'Hello – Adele' },
    { id: '3', kind: 'artist', value: '3BmGtnKgCSGYIUhmivXKWX', label: 'CupcakKe' },
    { id: '4', kind: 'user', value: 'poebler_123', label: 'poebler_123' },
    { id: '5', kind: 'word', value: 'nightcore', label: 'nightcore' },
    { id: '6', kind: 'word', value: 'hello kitty', label: 'hello kitty' },
  ];

  it('findet den Song ueber dieselben Worte, mit denen er gesperrt wurde', () => {
    const found = findUnblockCandidates(list, null, 'Deepthroat cupcakKe');
    expect(found.exact.map((e) => e.id)).toEqual(['1']);
  });

  it('findet den Song auch bei vertauschter Reihenfolge', () => {
    const found = findUnblockCandidates(list, null, 'cupcakke deepthroat');
    expect([...found.exact, ...found.fuzzy].map((e) => e.id)).toEqual(['1']);
  });

  it('trifft bei einem Namen genau den Interpreten-Eintrag exakt', () => {
    const found = findUnblockCandidates(list, null, 'cupcakke');
    expect(found.exact.map((e) => e.id)).toEqual(['3']);
  });

  it('schraenkt auf die genannte Art ein', () => {
    expect(findUnblockCandidates(list, 'user', '@Poebler_123').exact.map((e) => e.id)).toEqual(['4']);
    expect(findUnblockCandidates(list, 'word', 'nightcore').exact.map((e) => e.id)).toEqual(['5']);
    expect(findUnblockCandidates(list, 'user', 'nightcore').exact).toEqual([]);
  });

  it('entfernt Wortfilter nur bei exakter Uebereinstimmung', () => {
    // "hello" darf nicht den Wortfilter "hello kitty" erwischen.
    const found = findUnblockCandidates(list, 'word', 'hello');
    expect(found.exact).toEqual([]);
    expect(found.fuzzy).toEqual([]);
  });

  it('meldet mehrere unscharfe Treffer getrennt von exakten', () => {
    const many: (BlockEntry & { id: string })[] = [
      { id: 'a', kind: 'track', value: songKey('Stay', 'Rihanna'), label: 'Stay – Rihanna' },
      { id: 'b', kind: 'track', value: songKey('Stay', 'Zedd'), label: 'Stay – Zedd' },
    ];
    const found = findUnblockCandidates(many, null, 'stay');
    expect(found.exact).toEqual([]);
    expect(found.fuzzy.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('findet alte Wortfilter, die frueher fuer "song" und "artist" angelegt wurden', () => {
    const legacy: (BlockEntry & { id: string })[] = [
      { id: 'w', kind: 'word', value: 'deepthroat', label: 'Deepthroat' },
    ];
    expect(findUnblockCandidates(legacy, 'track', 'Deepthroat').exact.map((e) => e.id)).toEqual(['w']);
    expect(findUnblockCandidates(legacy, 'artist', 'Deepthroat').exact.map((e) => e.id)).toEqual(['w']);
  });

  it('findet nichts bei leerer Eingabe', () => {
    const found = findUnblockCandidates(list, null, '   ');
    expect(found.exact).toEqual([]);
    expect(found.fuzzy).toEqual([]);
  });
});
