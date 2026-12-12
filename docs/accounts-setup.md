# Accounts and Ariosifi Plus: what's built, and what's left to switch on

**Plan (Kyle, 2026-12-11):** full use for 7 days, then nothing without Ariosifi Plus, **$9.99 / year**.
The 7 days start the first time someone opens a version with the paywall switched on (no card, no account).
Existing listeners get their own fresh 7 days from that moment.

## Everything is off until keys are set

With no keys, the app is exactly as before: no Account button, no trial clock, no paywall, and the info
pages still say "no accounts". The paywall only applies once **billing** works too, so nobody can be locked
out with no way to pay.

| Stage | Env vars set | What people see |
|---|---|---|
| Today | none | Nothing changes |
| Accounts only | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Account button, sign-in, delete account. No paywall. Info pages switch to the account wording. |
| Live | + `VITE_RC_WEB_KEY` (web) / `VITE_RC_ANDROID_KEY` (Android build) | 7-day trial, then paywall |

Try it now on any preview: add `?account=demo` (trial running) or `?account=expired` (7 days used up)
to the URL. Purchases and sign-in are simulated on the device. `?account=off` leaves demo mode.

## Steps that need Kyle (in order)

1. **Supabase** (supabase.com, free tier): create project "ariosifi". SQL editor → run
   `web/supabase/migrations/0001_accounts.sql`. Auth → Providers: Email on (OTP). Auth → Email templates →
   "Magic link": include `{{ .Token }}` so the email shows the 6-digit code. Auth → URL configuration:
   Site URL `https://ariosifi.app`, redirect URLs `https://ariosifi.app/**`, `https://*-personal-8661.vercel.app/**`.
   Custom SMTP (Resend or similar, from `no-reply@ariosifi.app`) before launch; Supabase's built-in email is rate-limited.
   Optional: Google provider (Google Cloud OAuth client) and set `VITE_GOOGLE_SIGN_IN=1` (web only for now).
2. **Google Play Console**: Monetize → Subscriptions → create `ariosifi_plus`, base plan `yearly`,
   auto-renewing, 1 year, $9.99 (let Play convert other countries). **No free-trial offer** (the app already gives 7 days).
   Needs a payments profile (merchant account).
3. **RevenueCat** (free under $2.5k/mo): project "Ariosifi". Add the Play app (`app.ariosifi`, service-account JSON),
   and a Web Billing app connected to Stripe. Product `ariosifi_plus:yearly` (Play) and a $9.99/yr web product.
   Entitlement **`plus`** containing both; offering **`default`** with them as the Annual package.
   Integrations → Webhooks: `https://ariosifi.app/api/revenuecat-webhook`, Authorization `Bearer <random secret>`.
4. **Vercel env vars** (project ariosifi):
   - Client: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_RC_WEB_KEY`, `VITE_RC_ANDROID_KEY`
   - Server only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REVENUECAT_WEBHOOK_SECRET`
   - Android CI: the same `VITE_*` values as GitHub Actions secrets (android.yml passes them to `build:android`).
5. Update the Play Console **Data safety** form (see `play-console-answers.md`, "Once accounts are live").

## Where the code is

- `web/src/account/config.ts`: every setting (keys, entitlement, product ids, 7 days, price label).
- `web/src/account/access.ts`: the trial/paywall rule (unit tested in `tests/unit/access.test.ts`).
- `web/src/account/auth.ts`: Supabase email-code sign-in, Google, delete account; demo version.
- `web/src/account/billing.ts`: RevenueCat Web (Stripe) and RevenueCat Android (Play Billing); demo version.
- `web/src/account/index.ts`: the store the app reads (`access.canPlay`).
- `web/src/ui/account.ts`: Account chip, sign-in, paywall, delete-account screens.
- `web/api/delete-account.ts`, `web/api/revenuecat-webhook.ts`: Vercel Functions.
- Info pages: blocks between `<!--if:accounts-->` and `<!--if:no-accounts-->` switch on `VITE_SUPABASE_URL`.

## Known limits

- The device trial is stored locally, so clearing site data restarts it for someone who never signs in.
  Signed-in accounts keep the earliest start on the server. If abuse shows up, require sign-in to start the trial.
- Google sign-in inside the Android app needs a native Google sign-in plugin; email codes work there today.
