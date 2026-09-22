import { afterEach, describe, expect, it } from 'vitest';

import { supportEnabled, supportUrl } from '@/lib/support';

const ORIGINAL = process.env.SUPPORT_URL;

function setUrl(value: string | undefined): void {
  if (value === undefined) {
    delete process.env.SUPPORT_URL;
  } else {
    process.env.SUPPORT_URL = value;
  }
}

afterEach(() => setUrl(ORIGINAL));

describe('supportUrl', () => {
  it('ist ohne Konfiguration abgeschaltet', () => {
    setUrl(undefined);
    expect(supportUrl()).toBeNull();
    expect(supportEnabled()).toBe(false);
  });

  it('behandelt eine leere Variable wie "nicht gesetzt"', () => {
    setUrl('   ');
    expect(supportUrl()).toBeNull();
  });

  it('akzeptiert Revolut', () => {
    setUrl('https://revolut.me/jannieinfach');
    expect(supportUrl()).toBe('https://revolut.me/jannieinfach');
  });

  it('entfernt einen Schraegstrich am Ende', () => {
    setUrl('https://revolut.me/jannieinfach/');
    expect(supportUrl()).toBe('https://revolut.me/jannieinfach');
  });

  it('akzeptiert die ueblichen Alternativen', () => {
    for (const url of [
      'https://ko-fi.com/name',
      'https://buymeacoffee.com/name',
      'https://paypal.me/name',
      'https://liberapay.com/name',
    ]) {
      setUrl(url);
      expect(supportUrl()).toBe(url);
    }
  });
});

describe('supportUrl: Absicherung', () => {
  // Der Wert landet als href im HTML. Ohne Pruefung waere eine falsch
  // gesetzte Variable eine XSS-Luecke.
  it('weist javascript:-Ziele ab', () => {
    setUrl('javascript:alert(1)');
    expect(supportUrl()).toBeNull();
  });

  it('weist data:-Ziele ab', () => {
    setUrl('data:text/html,<script>alert(1)</script>');
    expect(supportUrl()).toBeNull();
  });

  it('besteht auf https', () => {
    setUrl('http://revolut.me/name');
    expect(supportUrl()).toBeNull();
  });

  it('weist unbekannte Hosts ab', () => {
    setUrl('https://beliebige-seite.example/spenden');
    expect(supportUrl()).toBeNull();
  });

  it('faellt nicht auf einen aehnlich aussehenden Host herein', () => {
    setUrl('https://revolut.me.angreifer.example/name');
    expect(supportUrl()).toBeNull();
  });

  it('ignoriert kaputte URLs', () => {
    setUrl('nicht mal eine url');
    expect(supportUrl()).toBeNull();
  });
});

/**
 * Frueher gab es drei Betragsstufen (3/7/15 EUR) mit eigenen Links. Sie sind
 * entfernt worden: Vorschlaege dieser Art sehen nach Preisliste aus, und genau
 * dieser Eindruck macht aus einer freiwilligen Zuwendung ein Entgelt. Der
 * Betrag wird jetzt beim Zahlungsanbieter selbst gewaehlt.
 */
describe('Ein Ziel, kein Stufenmodell', () => {
  it('liefert genau die konfigurierte Adresse, ohne Zusaetze', () => {
    setUrl('https://revolut.me/ikontos99');
    expect(supportUrl()).toBe('https://revolut.me/ikontos99');
  });

  it('haengt keinen Betrag an den Pfad', () => {
    setUrl('https://revolut.me/ikontos99');
    expect(supportUrl()).not.toMatch(/eur$/i);
  });
});
