// The account store: who is signed in, whether they have Plus, and whether the app may play.
// The rest of the app only asks `account.access` and listens with `account.subscribe`.
import { Capacitor } from '@capacitor/core';
import { accessLabel, earliestFirstSeen, resolveAccess, type Access } from './access';
import { DemoAuth, SupabaseAuth, type AuthProvider, type User } from './auth';
import { DemoBilling, NO_SUB, RevenueCatAndroid, RevenueCatWeb, type BillingProvider, type Subscription } from './billing';
import { authConfigured, billingConfigured, demoMode, PLAN } from './config';

const TRIAL_KEY_REAL = 'ariosifi.trial.v1';
const SUB_CACHE = 'ariosifi.plus.v1';

export class Account {
  private get TRIAL_KEY() {
    return this.demo ? 'ariosifi.account.demoTrial' : TRIAL_KEY_REAL;
  }
  readonly auth: AuthProvider | null;
  readonly billing: BillingProvider | null;
  /** Accounts UI is shown at all (keys are set, or a demo preview). */
  readonly enabled: boolean;
  /** The paywall applies. Only when real billing works (or demo), so nobody is locked out with no way to pay. */
  readonly enforced: boolean;
  readonly demo: boolean;
  user: User | null = null;
  sub: Subscription = NO_SUB;
  access: Access;
  private fns: ((a: Account) => void)[] = [];
  private serverTrial: number | null = null;

  constructor() {
    this.demo = demoMode();
    const native = Capacitor.isNativePlatform();
    this.auth = this.demo ? new DemoAuth() : authConfigured() ? new SupabaseAuth() : null;
    this.billing = this.demo ? new DemoBilling() : this.auth && billingConfigured(native) ? (native ? new RevenueCatAndroid() : new RevenueCatWeb()) : null;
    this.enabled = !!this.auth;
    this.enforced = !!(this.auth && this.billing);
    // A cached "has Plus" keeps a subscriber listening offline or while the store is slow to answer.
    try {
      const c = JSON.parse(localStorage.getItem(SUB_CACHE) ?? 'null') as Subscription | null;
      if (c?.active && (!c.expiresAt || c.expiresAt > Date.now())) this.sub = c;
    } catch {
      /* ignore */
    }
    this.access = this.compute();
  }

  /** When the 7 days started on this device. Stamped the first time the paywall is in force, not before. */
  private deviceTrialStart(): number {
    const now = Date.now();
    if (this.demo && localStorage.getItem('ariosifi.account.demo') === 'expired') return now - (PLAN.trialDays + 1) * 86_400_000;
    let t = Number(localStorage.getItem(this.TRIAL_KEY) ?? NaN);
    if (!Number.isFinite(t) || t > now) {
      t = now;
      if (this.enforced) localStorage.setItem(this.TRIAL_KEY, String(t));
    }
    return t;
  }

  private compute(): Access {
    const now = Date.now();
    const first = earliestFirstSeen(now, this.deviceTrialStart(), this.serverTrial);
    return resolveAccess({ now, firstSeen: first, trialDays: PLAN.trialDays, plus: this.sub.active, enforced: this.enforced });
  }

  get label() {
    return accessLabel(this.access);
  }

  subscribe(fn: (a: Account) => void) {
    this.fns.push(fn);
    fn(this);
  }

  private emit() {
    this.access = this.compute();
    for (const f of this.fns) f(this);
  }

  async init() {
    if (!this.auth) return;
    this.auth.onChange((u) => void this.setUser(u));
    await this.setUser(await this.auth.current().catch(() => null));
    // The trial can run out while the app is open.
    setInterval(() => this.emit(), 60_000);
  }

  private async setUser(u: User | null) {
    const changed = u?.id !== this.user?.id;
    this.user = u;
    if (changed) {
      await this.billing?.identify(u?.id ?? null).catch((e) => console.warn('[account] billing identify', e));
      this.serverTrial = null;
      if (u && this.auth) {
        // Keep the earliest start: a new phone or cleared browser doesn't restart the 7 days for an account.
        this.serverTrial = await this.auth.trialStart().catch(() => null);
        const mine = this.deviceTrialStart();
        if (this.enforced && (this.serverTrial == null || mine < this.serverTrial)) void this.auth.recordTrialStart(mine).catch(() => undefined);
      }
    }
    await this.refresh();
  }

  /** Re-reads the subscription from the store. */
  async refresh() {
    if (this.billing && this.user) {
      try {
        this.sub = await this.billing.status();
      } catch (e) {
        console.warn('[account] status', e);
      }
    } else if (!this.user) this.sub = NO_SUB;
    try {
      localStorage.setItem(SUB_CACHE, JSON.stringify(this.sub));
    } catch {
      /* ignore */
    }
    this.emit();
  }

  async buy() {
    if (!this.billing) throw new Error('Subscriptions are not available yet.');
    const ok = await this.billing.buy(this.user?.email);
    await this.refresh();
    return ok;
  }

  async restore() {
    if (!this.billing) return;
    this.sub = await this.billing.restore();
    await this.refresh();
  }

  async signOut() {
    await this.auth?.signOut();
    await this.setUser(null);
  }

  async deleteAccount() {
    await this.auth?.deleteAccount();
    localStorage.removeItem(SUB_CACHE);
    await this.setUser(null);
  }
}
