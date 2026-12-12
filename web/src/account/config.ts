// Accounts and the Plus subscription: every setting in one place.
//
// Nothing here is live until the keys are filled in (Vercel env vars for the web build, the same
// VITE_ names for the Android build). Until then the app behaves exactly as before: no sign-in
// button, no trial clock, no paywall. See docs/accounts-setup.md for the steps that need Kyle.

const env = import.meta.env;

/** Supabase project (auth + the profiles/subscriptions tables). Public values: safe in the client. */
export const SUPABASE_URL: string = env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY: string = env.VITE_SUPABASE_ANON_KEY ?? '';

/** RevenueCat public SDK keys. Web billing (Stripe through RevenueCat) and Google Play. */
export const RC_WEB_KEY: string = env.VITE_RC_WEB_KEY ?? '';
export const RC_ANDROID_KEY: string = env.VITE_RC_ANDROID_KEY ?? '';

/** Show "Continue with Google" on the web sign-in (needs the Google provider turned on in Supabase). */
export const GOOGLE_SIGN_IN = env.VITE_GOOGLE_SIGN_IN === '1';

/** The plan Kyle set on 2026-12-11. Prices shown in the UI come from the store when it is connected. */
export const PLAN = {
  name: 'Ariosifi Plus',
  /** RevenueCat entitlement id that unlocks the app. */
  entitlement: 'plus',
  /** RevenueCat offering and the store product behind it (Play Console: subscription + yearly base plan). */
  offering: 'default',
  productId: 'ariosifi_plus',
  basePlanId: 'yearly',
  priceLabel: '$9.99 / year',
  /**
   * Kyle 2026-12-11: "full use for 7 days and then nothing". The 7 days start the first time the app is
   * opened on a device (no card, no account needed). After that the app needs Plus. The store product
   * itself should have NO free trial, or people would get 14 days.
   */
  trialDays: 7,
} as const;

export const authConfigured = () => !!(SUPABASE_URL && SUPABASE_ANON_KEY);
export const billingConfigured = (native: boolean) => !!(native ? RC_ANDROID_KEY : RC_WEB_KEY);

/**
 * Demo mode for previews: add ?account=demo to a URL (it sticks on that device until ?account=off).
 * Sign-in and purchases are simulated in localStorage so the screens can be tried before any account exists.
 * ?account=expired starts demo mode with the 7 days already used up.
 */
export function demoMode(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('account');
    if (q === 'demo' || q === 'expired') localStorage.setItem('ariosifi.account.demo', q);
    if (q === 'off') localStorage.removeItem('ariosifi.account.demo');
    return !!localStorage.getItem('ariosifi.account.demo');
  } catch {
    return false;
  }
}
