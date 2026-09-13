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

describe('Befehlsregister', () => {
  it('kennt die Playlist-Befehle samt Aliasen', async () => {
    const { findCommand } = await import('@/lib/bot/commands');

    for (const name of ['playlist', 'pl', 'spielliste', 'streamplaylist']) {
      expect(findCommand(name), name).not.toBeNull();
    }
    for (const name of ['playlistneu', 'playlistnew', 'playliston', 'playlistoff']) {
      expect(findCommand(name), name).not.toBeNull();
    }
  });

  it('macht die Playlist-Verwaltung zu Mod-Befehlen', async () => {
    const { findCommand } = await import('@/lib/bot/commands');

    expect(findCommand('playlist')?.modOnly).toBeFalsy();
    expect(findCommand('playlistneu')?.modOnly).toBe(true);
    expect(findCommand('playliston')?.modOnly).toBe(true);
    expect(findCommand('playlistoff')?.modOnly).toBe(true);
  });

  it('hat keine doppelt vergebenen Aliase', async () => {
    const { ALL_COMMANDS } = await import('@/lib/bot/commands');

    const seen = new Map<string, string>();
    for (const command of ALL_COMMANDS) {
      for (const name of command.names) {
        const key = name.toLowerCase();
        expect(seen.has(key), `Alias "${key}" doppelt vergeben`).toBe(false);
        seen.set(key, command.names[0] ?? '');
      }
    }
  });
});

describe('Zweistufige Rechte fuer Vertraute', () => {
  it('kennt die Befehle zur Rechtevergabe', async () => {
    const { findCommand } = await import('@/lib/bot/commands');

    for (const name of ['srtrust', 'trust', 'vertrauen', 'sruntrust', 'untrust', 'srtrusted']) {
      expect(findCommand(name), name).not.toBeNull();
    }
  });

  it('erlaubt die Rechtevergabe NUR echten Moderatoren', async () => {
    const { findCommand } = await import('@/lib/bot/commands');

    // Duerfte ein Vertrauter weitere Vertraute ernennen, waere die
    // Freischaltung eine Rechte-Eskalation.
    expect(findCommand('srtrust')?.requiresRealMod).toBe(true);
    expect(findCommand('sruntrust')?.requiresRealMod).toBe(true);

    // Die Liste anzusehen ist harmlos - das duerfen auch Vertraute.
    expect(findCommand('srtrusted')?.requiresRealMod).toBeFalsy();
    expect(findCommand('srtrusted')?.modOnly).toBe(true);
  });

  it('schuetzt keinen anderen Befehl mit der zweiten Stufe', async () => {
    const { ALL_COMMANDS } = await import('@/lib/bot/commands');

    const strict = ALL_COMMANDS.filter((c) => c.requiresRealMod).map((c) => c.names[0]);
    expect(strict.sort()).toEqual(['srtrust', 'sruntrust']);
  });

  it('macht die uebrigen Mod-Befehle fuer Vertraute nutzbar', async () => {
    const { findCommand } = await import('@/lib/bot/commands');

    for (const name of ['skip', 'clearqueue', 'srblock', 'srlimit', 'sron', 'playlistneu']) {
      expect(findCommand(name)?.modOnly, name).toBe(true);
      expect(findCommand(name)?.requiresRealMod, name).toBeFalsy();
    }
  });
});
