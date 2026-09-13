import { afterEach, describe, expect, it } from 'vitest';

import { supportEnabled, supportTiers, supportUrl } from '@/lib/support';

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
    expect(supportTiers()).toEqual([]);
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

describe('supportTiers', () => {
  it('haengt bei Revolut den Betrag an den Pfad', () => {
    setUrl('https://revolut.me/jannieinfach');
    const tiers = supportTiers();

    expect(tiers.map((tier) => tier.href)).toEqual([
      'https://revolut.me/jannieinfach/3eur',
      'https://revolut.me/jannieinfach/7eur',
      'https://revolut.me/jannieinfach/15eur',
    ]);
  });

  it('laesst andere Anbieter auf ihrer eigenen Seite waehlen', () => {
    setUrl('https://ko-fi.com/name');
    const tiers = supportTiers();

    expect(tiers).toHaveLength(3);
    expect(new Set(tiers.map((tier) => tier.href))).toEqual(new Set(['https://ko-fi.com/name']));
  });

  it('liefert aufsteigende Betraege mit Beschriftung', () => {
    setUrl('https://revolut.me/name');
    const tiers = supportTiers();

    expect(tiers.map((tier) => tier.amount)).toEqual([3, 7, 15]);
    for (const tier of tiers) {
      expect(tier.label.length).toBeGreaterThan(0);
      expect(tier.note.length).toBeGreaterThan(0);
    }
  });
});
