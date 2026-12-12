// POST /api/delete-account (Bearer = the user's Supabase access token).
// Google Play requires in-app account deletion. Deletes the auth user; profiles and subscriptions rows
// go with it (ON DELETE CASCADE). It does not cancel a store subscription: the app tells people to cancel first.
import { admin, configured, cors, reply, userFrom } from './_supabase';

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export async function POST(req: Request) {
  if (!configured()) return reply(req, 503, 'Accounts are not set up yet.');
  const user = await userFrom(req);
  if (!user) return reply(req, 401, 'Please sign in again.');
  const r = await admin(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
  if (!r.ok) return reply(req, 502, 'Could not delete the account. Please try again or email support@ariosifi.app.');
  return reply(req, 200, 'Deleted.');
}
