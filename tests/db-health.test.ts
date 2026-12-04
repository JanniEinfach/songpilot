import { describe, expect, it } from 'vitest';

import {
  classifyDatabaseError,
  DATABASE_HINTS,
  describeProbeError,
  healthResult,
} from '@/lib/db/health-codes';

describe('healthResult', () => {
  it('nennt keine Laufzeit, solange keine Abfrage durchkam', () => {
    // 0 waere eine Luege: es saehe aus wie eine sehr schnelle Datenbank.
    expect(healthResult('unreachable').latencyMs).toBeNull();
    expect(healthResult('schema_missing').latencyMs).toBeNull();
    expect(healthResult('ok').latencyMs).toBeNull();
  });

  it('uebernimmt eine gemessene Laufzeit', () => {
    expect(healthResult('ok', { latencyMs: 14 })).toMatchObject({
      code: 'ok',
      reachable: true,
      schema: true,
      functions: true,
      latencyMs: 14,
    });
  });
});

describe('classifyDatabaseError', () => {
  it('erkennt fehlende Tabellen (Migrationen nicht eingespielt)', () => {
    // So melden sich PostgREST und Postgres, wenn das Schema fehlt.
    expect(classifyDatabaseError('relation "public.channels" does not exist')).toBe('schema_missing');
    expect(
      classifyDatabaseError(
        "Could not find the table 'public.channels' in the schema cache",
      ),
    ).toBe('schema_missing');
    expect(classifyDatabaseError('42P01')).toBe('schema_missing');
    expect(classifyDatabaseError('undefined_table')).toBe('schema_missing');
  });

  it('erkennt einen abgelehnten Key', () => {
    expect(classifyDatabaseError('Invalid API key')).toBe('key_rejected');
    expect(classifyDatabaseError('JWSError JWSInvalidSignature')).toBe('key_rejected');
    expect(classifyDatabaseError('Unauthorized')).toBe('key_rejected');
    expect(classifyDatabaseError('invalid signature')).toBe('key_rejected');
    expect(classifyDatabaseError('permission denied for table channels')).toBe('key_rejected');
    expect(classifyDatabaseError('No API key found in request')).toBe('key_rejected');
  });

  it('behandelt alles andere als "nicht erreichbar"', () => {
    expect(classifyDatabaseError('fetch failed')).toBe('unreachable');
    expect(classifyDatabaseError('Zeitueberschreitung bei der Datenbankabfrage.')).toBe(
      'unreachable',
    );
    expect(classifyDatabaseError('')).toBe('unreachable');
  });

  it('ist unabhaengig von Gross- und Kleinschreibung', () => {
    expect(classifyDatabaseError('RELATION DOES NOT EXIST')).toBe('schema_missing');
    expect(classifyDatabaseError('invalid api key')).toBe('key_rejected');
  });
});

describe('DATABASE_HINTS', () => {
  it('hat fuer jeden Code einen verwertbaren Hinweis', () => {
    const codes = [
      'ok',
      'schema_missing',
      'functions_missing',
      'key_rejected',
      'config_missing',
      'unreachable',
    ] as const;

    for (const code of codes) {
      expect(DATABASE_HINTS[code]).toBeTypeOf('string');
      expect(DATABASE_HINTS[code].length).toBeGreaterThan(20);
    }
  });

  it('nennt bei fehlendem Schema den konkreten Befehl', () => {
    expect(DATABASE_HINTS.schema_missing).toContain('db:migrate');
  });

  it('warnt beim Key-Fehler davor, den anon-Key zu verwenden', () => {
    expect(DATABASE_HINTS.key_rejected).toContain('anon');
  });
});

describe('describeProbeError', () => {
  it('gibt null zurueck, wenn kein Fehler vorliegt', () => {
    expect(describeProbeError(null)).toBeNull();
    expect(describeProbeError(undefined)).toBeNull();
  });

  it('gibt die Meldung durch', () => {
    expect(describeProbeError({ message: 'relation does not exist' })).toBe(
      'relation does not exist',
    );
  });

  it('behandelt eine LEERE Meldung als echten Fehler', () => {
    // Das war der Bug: bei head:true liefert postgrest-js { message: "" },
    // weil HEAD-Antworten keinen Body haben. Ein Leerstring ist falsy - ein
    // 404 wurde damit als "Tabelle vorhanden" gelesen.
    const result = describeProbeError({ message: '' });

    expect(result).not.toBeNull();
    expect(result!.length).toBeGreaterThan(10);
  });

  it('behandelt fehlende und null-Meldungen ebenfalls als Fehler', () => {
    expect(describeProbeError({})).not.toBeNull();
    expect(describeProbeError({ message: null })).not.toBeNull();
    expect(describeProbeError({ message: '   ' })).not.toBeNull();
  });
});
