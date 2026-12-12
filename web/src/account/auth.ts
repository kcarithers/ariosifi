// Sign-in. One small interface, two implementations: Supabase (real) and Demo (previews).
// Email + 6-digit code works everywhere, including inside the Android app, so it is the main way in.
import { GOOGLE_SIGN_IN, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export interface User {
  id: string;
  email: string;
  /** When the account was created (ms). Used so a new phone doesn't restart the 7 days. */
  createdAt: number;
}

export interface AuthProvider {
  readonly kind: 'supabase' | 'demo';
  readonly google: boolean;
  current(): Promise<User | null>;
  onChange(fn: (u: User | null) => void): void;
  /** Sends a 6-digit code (and a magic link) to the address. */
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<User>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  /** Deletes the account and everything stored for it on our side. */
  deleteAccount(): Promise<void>;
  /** Bearer token for our own API routes. */
  token(): Promise<string | null>;
  /** The server's record of when this account's 7 days started, if any. */
  trialStart(): Promise<number | null>;
  recordTrialStart(t: number): Promise<void>;
}

type SB = import('@supabase/supabase-js').SupabaseClient;
const toUser = (u: { id: string; email?: string | null; created_at?: string } | null | undefined): User | null =>
  u ? { id: u.id, email: u.email ?? '', createdAt: u.created_at ? Date.parse(u.created_at) : Date.now() } : null;

export class SupabaseAuth implements AuthProvider {
  readonly kind = 'supabase';
  readonly google = GOOGLE_SIGN_IN;
  private client: Promise<SB>;
  constructor() {
    // Loaded only when accounts are switched on, so the app bundle doesn't grow until then.
    this.client = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'ariosifi.auth.v1' } }),
    );
  }
  async current() {
    const sb = await this.client;
    const { data } = await sb.auth.getSession();
    return toUser(data.session?.user);
  }
  onChange(fn: (u: User | null) => void) {
    void this.client.then((sb) => sb.auth.onAuthStateChange((_e, s) => fn(toUser(s?.user))));
  }
  async sendCode(email: string) {
    const sb = await this.client;
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin } });
    if (error) throw new Error(error.message);
  }
  async verifyCode(email: string, code: string) {
    const sb = await this.client;
    const { data, error } = await sb.auth.verifyOtp({ email, token: code.trim(), type: 'email' });
    if (error || !data.user) throw new Error(error?.message ?? 'That code did not work.');
    return toUser(data.user)!;
  }
  async signInWithGoogle() {
    const sb = await this.client;
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
    if (error) throw new Error(error.message);
  }
  async signOut() {
    const sb = await this.client;
    await sb.auth.signOut();
  }
  async token() {
    const sb = await this.client;
    return (await sb.auth.getSession()).data.session?.access_token ?? null;
  }
  async deleteAccount() {
    const t = await this.token();
    if (!t) throw new Error('Sign in first.');
    const r = await fetch(apiUrl('/api/delete-account'), { method: 'POST', headers: { Authorization: `Bearer ${t}` } });
    if (!r.ok) throw new Error((await r.text().catch(() => '')) || `Delete failed (${r.status}).`);
    await this.signOut();
  }
  async trialStart() {
    const sb = await this.client;
    const u = await this.current();
    if (!u) return null;
    const { data } = await sb.from('profiles').select('trial_started_at').eq('id', u.id).maybeSingle();
    return data?.trial_started_at ? Date.parse(data.trial_started_at) : null;
  }
  async recordTrialStart(t: number) {
    const sb = await this.client;
    const u = await this.current();
    // The column only moves earlier (enforced by a trigger in the migration).
    if (u) await sb.from('profiles').update({ trial_started_at: new Date(t).toISOString() }).eq('id', u.id);
  }
}

/** API routes live on ariosifi.app. The Android app loads from local files, so it needs the full URL. */
export const apiUrl = (path: string) => (location.protocol.startsWith('http') && !location.hostname.endsWith('localhost') ? path : `https://ariosifi.app${path}`);

/** Simulated accounts for preview links (?account=demo). Nothing leaves the device. */
export class DemoAuth implements AuthProvider {
  readonly kind = 'demo';
  readonly google = true;
  private fns: ((u: User | null) => void)[] = [];
  private key = 'ariosifi.account.demoUser';
  async current() {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? 'null') as User | null;
    } catch {
      return null;
    }
  }
  onChange(fn: (u: User | null) => void) {
    this.fns.push(fn);
  }
  private set(u: User | null) {
    if (u) localStorage.setItem(this.key, JSON.stringify(u));
    else localStorage.removeItem(this.key);
    for (const f of this.fns) f(u);
  }
  async sendCode(email: string) {
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
  }
  async verifyCode(email: string, code: string) {
    if (!/^\d{6}$/.test(code.trim())) throw new Error('Enter the 6-digit code (in demo mode any 6 digits work).');
    const u = { id: `demo-${email}`, email, createdAt: Date.now() };
    this.set(u);
    return u;
  }
  async signInWithGoogle() {
    this.set({ id: 'demo-google', email: 'you@gmail.example', createdAt: Date.now() });
  }
  async signOut() {
    this.set(null);
  }
  async deleteAccount() {
    localStorage.removeItem('ariosifi.account.demoPlus');
    this.set(null);
  }
  async token() {
    return null;
  }
  async trialStart() {
    return null;
  }
  async recordTrialStart() {}
}
