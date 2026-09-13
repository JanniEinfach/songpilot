import { describe, expect, it } from 'vitest';

import {
  effectiveRequestLimit,
  flagsFromBadges,
  flagsFromIrcTags,
  hasModPowers,
  highestRole,
  isRealModerator,
  meetsMinRole,
  type ChatterFlags,
} from '@/lib/bot/permissions';

const viewer: ChatterFlags = {
  isBroadcaster: false,
  isModerator: false,
  isVip: false,
  isSubscriber: false,
  isFollower: false,
  isTrusted: false,
};

describe('flagsFromBadges (EventSub)', () => {
  it('erkennt den Broadcaster an gleicher User-ID', () => {
    const flags = flagsFromBadges([], '42', '42');
    expect(flags.isBroadcaster).toBe(true);
  });

  it('erkennt den Broadcaster am Badge', () => {
    const flags = flagsFromBadges([{ set_id: 'broadcaster' }], '42', '7');
    expect(flags.isBroadcaster).toBe(true);
  });

  it('erkennt Mod, VIP und Sub', () => {
    const flags = flagsFromBadges(
      [{ set_id: 'moderator' }, { set_id: 'vip' }, { set_id: 'subscriber' }],
      '42',
      '7',
    );
    expect(flags).toMatchObject({ isModerator: true, isVip: true, isSubscriber: true });
  });

  it('behandelt founder als Sub', () => {
    expect(flagsFromBadges([{ set_id: 'founder' }], '42', '7').isSubscriber).toBe(true);
  });

  it('kommt mit fehlenden Badges klar', () => {
    expect(flagsFromBadges(undefined, '42', '7')).toMatchObject({ isModerator: false });
    expect(flagsFromBadges(null, '42', '7').isSubscriber).toBe(false);
  });
});

describe('flagsFromIrcTags (Worker)', () => {
  it('liest den Badge-String', () => {
    const flags = flagsFromIrcTags({ badges: 'moderator/1,subscriber/12' });
    expect(flags).toMatchObject({ isModerator: true, isSubscriber: true });
  });

  it('nutzt die mod/vip/subscriber-Tags als Fallback', () => {
    const flags = flagsFromIrcTags({ badges: '', mod: '1', vip: '1', subscriber: '1' });
    expect(flags).toMatchObject({ isModerator: true, isVip: true, isSubscriber: true });
  });

  it('erkennt den Broadcaster an room-id == user-id', () => {
    const flags = flagsFromIrcTags({ badges: '', 'room-id': '99', 'user-id': '99' });
    expect(flags.isBroadcaster).toBe(true);
  });

  it('erkennt Fremde nicht als Broadcaster', () => {
    const flags = flagsFromIrcTags({ badges: '', 'room-id': '99', 'user-id': '11' });
    expect(flags.isBroadcaster).toBe(false);
  });
});

describe('highestRole', () => {
  it('liefert die staerkste Rolle', () => {
    expect(highestRole(viewer)).toBe('viewer');
    expect(highestRole({ ...viewer, isSubscriber: true })).toBe('subscriber');
    expect(highestRole({ ...viewer, isVip: true, isSubscriber: true })).toBe('vip');
    expect(highestRole({ ...viewer, isModerator: true, isVip: true })).toBe('moderator');
    expect(highestRole({ ...viewer, isBroadcaster: true, isModerator: true })).toBe('broadcaster');
  });
});

describe('meetsMinRole', () => {
  it('laesst alle durch, wenn viewer erlaubt ist', () => {
    expect(meetsMinRole(viewer, 'viewer')).toBe(true);
  });

  it('sperrt Zuschauer bei Sub-Only', () => {
    expect(meetsMinRole(viewer, 'subscriber')).toBe(false);
    expect(meetsMinRole({ ...viewer, isSubscriber: true }, 'subscriber')).toBe(true);
  });

  it('laesst VIPs bei Sub-Only durch (hoehere Rolle)', () => {
    expect(meetsMinRole({ ...viewer, isVip: true }, 'subscriber')).toBe(true);
  });

  it('laesst Mods und Broadcaster ueberall durch', () => {
    expect(meetsMinRole({ ...viewer, isModerator: true }, 'moderator')).toBe(true);
    expect(meetsMinRole({ ...viewer, isBroadcaster: true }, 'moderator')).toBe(true);
  });
});

describe('hasModPowers', () => {
  it('erkennt Mods und Broadcaster', () => {
    expect(hasModPowers(viewer)).toBe(false);
    expect(hasModPowers({ ...viewer, isModerator: true })).toBe(true);
    expect(hasModPowers({ ...viewer, isBroadcaster: true })).toBe(true);
  });

  it('schliesst freigeschaltete Vertraute ein', () => {
    expect(hasModPowers({ ...viewer, isTrusted: true })).toBe(true);
  });
});

describe('isRealModerator', () => {
  it('erkennt nur echte Twitch-Rollen', () => {
    expect(isRealModerator({ ...viewer, isModerator: true })).toBe(true);
    expect(isRealModerator({ ...viewer, isBroadcaster: true })).toBe(true);
  });

  it('schliesst Vertraute AUS', () => {
    // Duerfte ein Vertrauter weitere Vertraute ernennen, waere die
    // Freischaltung eine Rechte-Eskalation.
    expect(isRealModerator({ ...viewer, isTrusted: true })).toBe(false);
  });

  it('unterscheidet sich genau in diesem Punkt von hasModPowers', () => {
    const trusted = { ...viewer, isTrusted: true };

    expect(hasModPowers(trusted)).toBe(true);
    expect(isRealModerator(trusted)).toBe(false);
  });
});

describe('Vertraute in der Rollenhierarchie', () => {
  it('zaehlen als Moderator', () => {
    expect(highestRole({ ...viewer, isTrusted: true })).toBe('moderator');
  });

  it('duerfen auch bei "nur Subs" wuenschen', () => {
    expect(meetsMinRole({ ...viewer, isTrusted: true }, 'subscriber')).toBe(true);
    expect(meetsMinRole({ ...viewer, isTrusted: true }, 'moderator')).toBe(true);
  });

  it('kommen nicht aus den Badges', () => {
    // Der Wert stammt aus der Datenbank; die Badge-Auswertung muss ihn
    // immer auf false setzen, sonst koennte man ihn sich erschwindeln.
    const fromBadges = flagsFromBadges([{ set_id: 'vip' }], '42', '7');
    const fromIrc = flagsFromIrcTags({ badges: 'vip/1', vip: '1' });

    expect(fromBadges.isTrusted).toBe(false);
    expect(fromIrc.isTrusted).toBe(false);
  });
});

describe('effectiveRequestLimit', () => {
  it('gibt Subs und VIPs den Bonus', () => {
    expect(effectiveRequestLimit(viewer, 2, 1)).toBe(2);
    expect(effectiveRequestLimit({ ...viewer, isSubscriber: true }, 2, 1)).toBe(3);
    expect(effectiveRequestLimit({ ...viewer, isVip: true }, 2, 2)).toBe(4);
  });

  it('laesst "unbegrenzt" unbegrenzt', () => {
    expect(effectiveRequestLimit({ ...viewer, isSubscriber: true }, 0, 5)).toBe(0);
  });

  it('ignoriert negative Boni', () => {
    expect(effectiveRequestLimit({ ...viewer, isSubscriber: true }, 2, -3)).toBe(2);
  });
});
