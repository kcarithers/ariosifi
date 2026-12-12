// The Plus subscription. RevenueCat on both platforms: Google Play Billing inside the Android app,
// RevenueCat Web Billing (Stripe) on ariosifi.app. The RevenueCat app user id is the Supabase user id,
// so a subscription bought on one follows the account to the other.
import { PLAN, RC_ANDROID_KEY, RC_WEB_KEY } from './config';

export interface Subscription {
  active: boolean;
  willRenew: boolean;
  expiresAt: number | null;
  store: string | null;
  /** Where the person cancels or changes it (Play Store page or the Stripe customer portal). */
  manageUrl: string | null;
}

export const NO_SUB: Subscription = { active: false, willRenew: false, expiresAt: null, store: null, manageUrl: null };

export interface BillingProvider {
  readonly kind: 'revenuecat-web' | 'revenuecat-android' | 'demo';
  /** Tie purchases to this account (null = signed out). */
  identify(userId: string | null): Promise<void>;
  status(): Promise<Subscription>;
  /** The store's price text, e.g. "$9.99/yr", or null to fall back to PLAN.priceLabel. */
  price(): Promise<string | null>;
  /** Shows the store's checkout. Resolves true when Plus is now active. */
  buy(email?: string): Promise<boolean>;
  restore(): Promise<Subscription>;
}

const PLAY_MANAGE = `https://play.google.com/store/account/subscriptions?sku=${PLAN.productId}&package=app.ariosifi`;

type RCWeb = import('@revenuecat/purchases-js').Purchases;

export class RevenueCatWeb implements BillingProvider {
  readonly kind = 'revenuecat-web';
  private rc: RCWeb | null = null;
  private mod = import('@revenuecat/purchases-js');
  async identify(userId: string | null) {
    if (!userId) {
      this.rc = null;
      return;
    }
    const { Purchases } = await this.mod;
    if (Purchases.isConfigured()) {
      this.rc = Purchases.getSharedInstance();
      if (this.rc.getAppUserId() !== userId) await this.rc.changeUser(userId);
    } else this.rc = Purchases.configure({ apiKey: RC_WEB_KEY, appUserId: userId });
  }
  async status(): Promise<Subscription> {
    if (!this.rc) return NO_SUB;
    const info = await this.rc.getCustomerInfo();
    const e = info.entitlements.active[PLAN.entitlement];
    return e
      ? { active: true, willRenew: e.willRenew, expiresAt: e.expirationDate?.getTime() ?? null, store: e.store, manageUrl: info.managementURL ?? (e.store === 'play_store' ? PLAY_MANAGE : null) }
      : NO_SUB;
  }
  private async pkg() {
    if (!this.rc) return null;
    const offerings = await this.rc.getOfferings();
    const o = offerings.all[PLAN.offering] ?? offerings.current;
    return o?.annual ?? o?.availablePackages[0] ?? null;
  }
  async price() {
    const p = await this.pkg().catch(() => null);
    return p?.webBillingProduct?.price?.formattedPrice ? `${p.webBillingProduct.price.formattedPrice} / year` : null;
  }
  async buy(email?: string) {
    const p = await this.pkg();
    if (!p || !this.rc) throw new Error('The subscription is not available yet. Please try again later.');
    await this.rc.purchase({ rcPackage: p, customerEmail: email });
    return (await this.status()).active;
  }
  async restore() {
    return this.status();
  }
}

type RCNative = typeof import('@revenuecat/purchases-capacitor').Purchases;

export class RevenueCatAndroid implements BillingProvider {
  readonly kind = 'revenuecat-android';
  private rc: Promise<RCNative>;
  private configured = false;
  constructor() {
    this.rc = import('@revenuecat/purchases-capacitor').then((m) => m.Purchases);
  }
  async identify(userId: string | null) {
    const rc = await this.rc;
    if (!this.configured) {
      await rc.configure({ apiKey: RC_ANDROID_KEY, appUserID: userId ?? undefined });
      this.configured = true;
    } else if (userId) await rc.logIn({ appUserID: userId });
    else await rc.logOut().catch(() => undefined);
  }
  async status(): Promise<Subscription> {
    if (!this.configured) return NO_SUB;
    const { customerInfo } = await (await this.rc).getCustomerInfo();
    const e = customerInfo.entitlements.active[PLAN.entitlement];
    return e
      ? { active: true, willRenew: e.willRenew, expiresAt: e.expirationDateMillis ?? null, store: e.store, manageUrl: customerInfo.managementURL ?? PLAY_MANAGE }
      : NO_SUB;
  }
  private async pkg() {
    const offerings = await (await this.rc).getOfferings();
    const o = offerings.all[PLAN.offering] ?? offerings.current;
    return o?.annual ?? o?.availablePackages[0] ?? null;
  }
  async price() {
    const p = await this.pkg().catch(() => null);
    return p ? `${p.product.priceString} / year` : null;
  }
  async buy() {
    const p = await this.pkg();
    if (!p) throw new Error('The subscription is not available yet. Please try again later.');
    const { customerInfo } = await (await this.rc).purchasePackage({ aPackage: p });
    return !!customerInfo.entitlements.active[PLAN.entitlement];
  }
  async restore() {
    await (await this.rc).restorePurchases();
    return this.status();
  }
}

/** Simulated store for preview links (?account=demo). */
export class DemoBilling implements BillingProvider {
  readonly kind = 'demo';
  private key = 'ariosifi.account.demoPlus';
  private user: string | null = null;
  async identify(userId: string | null) {
    this.user = userId;
  }
  async status(): Promise<Subscription> {
    const exp = Number(localStorage.getItem(this.key) ?? 0);
    return this.user && exp > Date.now() ? { active: true, willRenew: true, expiresAt: exp, store: 'demo', manageUrl: null } : NO_SUB;
  }
  async price() {
    return null;
  }
  async buy() {
    if (!this.user) throw new Error('Sign in first.');
    localStorage.setItem(this.key, String(Date.now() + 365 * 86_400_000));
    return true;
  }
  async restore() {
    return this.status();
  }
}
