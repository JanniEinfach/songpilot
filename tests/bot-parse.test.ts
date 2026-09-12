import { describe, expect, it } from 'vitest';

import { parseCommand } from '@/lib/bot/parse';
import { looksLikeCommand } from '@/lib/twitch/config';

describe('parseCommand', () => {
  it('zerlegt einen einfachen Befehl', () => {
    expect(parseCommand('!sr Daft Punk - One More Time', '!')).toEqual({
      name: 'sr',
      args: ['Daft', 'Punk', '-', 'One', 'More', 'Time'],
      rest: 'Daft Punk - One More Time',
    });
  });

  it('erkennt Befehle ohne Argumente', () => {
    expect(parseCommand('!song', '!')).toEqual({ name: 'song', args: [], rest: '' });
  });

  it('ignoriert Groß-/Kleinschreibung im Namen', () => {
    expect(parseCommand('!SoNg', '!')?.name).toBe('song');
  });

  it('respektiert einen anderen Prefix', () => {
    expect(parseCommand('?sr abc', '?')?.name).toBe('sr');
    expect(parseCommand('!sr abc', '?')).toBeNull();
  });

  it('ignoriert Nachrichten ohne Prefix', () => {
    expect(parseCommand('einfach nur chat', '!')).toBeNull();
  });

  it('ignoriert doppelte Prefixe (z. B. "!!")', () => {
    expect(parseCommand('!!hype', '!')).toBeNull();
  });

  it('ignoriert unsinnige Command-Namen', () => {
    expect(parseCommand('!!!', '!')).toBeNull();
    expect(parseCommand('! sr', '!')).toBeNull();
    expect(parseCommand('!übermäßiglangername_der_viel_zu_lang_ist_fuer_alles', '!')).toBeNull();
  });

  it('raeumt Steuerzeichen und Mehrfach-Leerzeichen auf', () => {
    expect(parseCommand('!sr   viel    luft  ', '!')).toEqual({
      name: 'sr',
      args: ['viel', 'luft'],
      rest: 'viel luft',
    });
  });

  it('entfernt Zero-Width-Zeichen', () => {
    expect(parseCommand('!s​r test', '!')?.name).toBe('sr');
  });

  it('kommt mit leerer Eingabe klar', () => {
    expect(parseCommand('', '!')).toBeNull();
    expect(parseCommand('!', '!')).toBeNull();
  });

  it('erlaubt Ziffern und Bindestriche im Namen', () => {
    expect(parseCommand('!sr-2 test', '!')?.name).toBe('sr-2');
  });

  it('erlaubt deutsche Aliase mit Umlauten', () => {
    expect(parseCommand('!läuft', '!')?.name).toBe('läuft');
    expect(parseCommand('!lautstärke 40', '!')).toEqual({
      name: 'lautstärke',
      args: ['40'],
      rest: '40',
    });
  });
});

describe('looksLikeCommand', () => {
  it('erkennt alle erlaubten Prefixe', () => {
    for (const prefix of ['!', '?', '$', '+', '~', '#', '.', '-']) {
      expect(looksLikeCommand(`${prefix}sr test`)).toBe(true);
    }
  });

  it('lehnt normale Nachrichten ab', () => {
    expect(looksLikeCommand('hallo zusammen')).toBe(false);
    expect(looksLikeCommand('')).toBe(false);
    expect(looksLikeCommand('   ')).toBe(false);
  });

  it('erkennt Befehle mit fuehrenden Leerzeichen', () => {
    expect(looksLikeCommand('   !sr test')).toBe(true);
  });
});
