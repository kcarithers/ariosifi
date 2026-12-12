// Who may listen right now. Pure functions so the rules are unit tested (tests/unit/access.test.ts).

export type AccessState =
  /** Accounts aren't switched on yet: everything is open, as before. */
  | 'open'
  /** Inside the first 7 days on this device (or the account's first 7 days). */
  | 'trial'
  /** Has an active Plus subscription. */
  | 'plus'
  /** The 7 days are over and there is no subscription: nothing plays. */
  | 'expired';

export interface AccessInput {
  now: number;
  /** When this device (or account) first opened Ariosifi, in ms. */
  firstSeen: number;
  trialDays: number;
  plus: boolean;
  /** Only true once billing works, so nobody is ever locked out with no way to pay. */
  enforced: boolean;
}

export interface Access {
  state: AccessState;
  /** Whole days left in the trial (rounded up), 0 otherwise. */
  daysLeft: number;
  trialEndsAt: number;
  canPlay: boolean;
}

const DAY = 86_400_000;

export function resolveAccess(i: AccessInput): Access {
  const trialEndsAt = i.firstSeen + i.trialDays * DAY;
  const left = Math.max(0, trialEndsAt - i.now);
  const daysLeft = Math.ceil(left / DAY);
  if (!i.enforced) return { state: 'open', daysLeft: 0, trialEndsAt, canPlay: true };
  if (i.plus) return { state: 'plus', daysLeft: 0, trialEndsAt, canPlay: true };
  if (left > 0) return { state: 'trial', daysLeft, trialEndsAt, canPlay: true };
  return { state: 'expired', daysLeft: 0, trialEndsAt, canPlay: false };
}

/** The earliest real first-use time we know of. Bad or future values are ignored. */
export function earliestFirstSeen(now: number, ...times: (number | null | undefined)[]): number {
  const ok = times.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 1.7e12 && t <= now);
  return ok.length ? Math.min(...ok) : now;
}

/** Short label for the header chip. */
export function accessLabel(a: Access): string {
  if (a.state === 'plus') return 'Plus';
  if (a.state === 'trial') return a.daysLeft <= 1 ? 'Trial: last day' : `Trial: ${a.daysLeft} days left`;
  if (a.state === 'expired') return 'Trial ended';
  return '';
}
