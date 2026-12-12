import { describe, expect, it } from 'vitest';
import { accessLabel, earliestFirstSeen, resolveAccess } from '../../src/account/access';

const DAY = 86_400_000;
const t0 = Date.parse('2027-01-01T00:00:00Z');
const base = { now: t0, firstSeen: t0, trialDays: 7, plus: false, enforced: true };

describe('resolveAccess (7 days of full use, then Plus only)', () => {
  it('is open for everyone while billing is not set up', () => {
    const a = resolveAccess({ ...base, enforced: false, now: t0 + 30 * DAY });
    expect(a).toMatchObject({ state: 'open', canPlay: true });
  });
  it('gives full use during the 7 days and counts days left', () => {
    expect(resolveAccess(base)).toMatchObject({ state: 'trial', daysLeft: 7, canPlay: true });
    expect(resolveAccess({ ...base, now: t0 + 6.5 * DAY })).toMatchObject({ state: 'trial', daysLeft: 1, canPlay: true });
  });
  it('stops everything after 7 days without Plus', () => {
    expect(resolveAccess({ ...base, now: t0 + 7 * DAY })).toMatchObject({ state: 'expired', canPlay: false });
  });
  it('lets subscribers play at any time', () => {
    expect(resolveAccess({ ...base, plus: true, now: t0 + 400 * DAY })).toMatchObject({ state: 'plus', canPlay: true });
  });
  it('labels the chip', () => {
    expect(accessLabel(resolveAccess(base))).toBe('Trial: 7 days left');
    expect(accessLabel(resolveAccess({ ...base, now: t0 + 6.5 * DAY }))).toBe('Trial: last day');
    expect(accessLabel(resolveAccess({ ...base, now: t0 + 8 * DAY }))).toBe('Trial ended');
  });
});

describe('earliestFirstSeen', () => {
  it('keeps the earliest real time so a new device does not restart the trial', () => {
    expect(earliestFirstSeen(t0, t0 - DAY, t0 - 3 * DAY, null)).toBe(t0 - 3 * DAY);
  });
  it('ignores missing, junk and future values', () => {
    expect(earliestFirstSeen(t0, NaN, undefined, t0 + DAY, 5)).toBe(t0);
  });
});
