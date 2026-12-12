// Server-side helpers for the account API routes (Vercel Functions).
// Env vars (Vercel project settings, server only, never VITE_): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// REVENUECAT_WEBHOOK_SECRET. Until they are set, every route answers 503.

export const SB_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
export const configured = () => !!(SB_URL && SERVICE);

/** The Android app (Capacitor) runs on https://localhost; the website on ariosifi.app. */
const ORIGINS = ['https://ariosifi.app', 'https://localhost', 'capacitor://localhost', 'http://localhost:5173'];

export function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  return ORIGINS.includes(o) ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' } : {};
}

export const reply = (req: Request, status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...cors(req) } });

export const admin = (path: string, init: RequestInit = {}) =>
  fetch(`${SB_URL}${path}`, { ...init, headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

/** The signed-in user behind a request's bearer token, checked with Supabase. */
export async function userFrom(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
  return r.ok ? ((await r.json()) as { id: string; email?: string }) : null;
}
