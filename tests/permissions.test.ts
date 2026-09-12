import { describe, expect, it } from 'vitest';

import {
  effectiveRequestLimit,
  flagsFromBadges,
  flagsFromIrcTags,
  highestRole,
  isModerator,
  meetsMinRole,
  type ChatterFlags,
} from '@/lib/bot/permissions';

const viewer: ChatterFlags = {
  isBroadcaster: false,
  isModerator: false,
  isVip: false,
  isSubscriber: false,
  isFollower: false,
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

describe('isModerator', () => {
  it('erkennt Mods und Broadcaster', () => {
    expect(isModerator(viewer)).toBe(false);
    expect(isModerator({ ...viewer, isModerator: true })).toBe(true);
    expect(isModerator({ ...viewer, isBroadcaster: true })).toBe(true);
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
