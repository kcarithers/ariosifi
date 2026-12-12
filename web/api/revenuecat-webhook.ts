// POST /api/revenuecat-webhook. RevenueCat calls this on every subscription event (purchase, renewal,
// cancellation, expiry, refund). It keeps public.subscriptions in step so the server knows who has Plus.
// In RevenueCat: Integrations → Webhooks → URL https://ariosifi.app/api/revenuecat-webhook,
// Authorization header = "Bearer <REVENUECAT_WEBHOOK_SECRET>".
import { admin, configured, reply } from './_supabase';

const SECRET = process.env.REVENUECAT_WEBHOOK_SECRET ?? '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RCEvent {
  type: string;
  app_user_id: string;
  original_app_user_id?: string;
  aliases?: string[];
  entitlement_ids?: string[] | null;
  product_id?: string;
  store?: string;
  period_type?: string;
  expiration_at_ms?: number | null;
  environment?: string;
}

export async function POST(req: Request) {
  if (!configured() || !SECRET) return reply(req, 503, 'Not set up.');
  if (req.headers.get('authorization') !== `Bearer ${SECRET}`) return reply(req, 401, 'Bad secret.');
  const { event } = (await req.json()) as { event: RCEvent };
  if (!event) return reply(req, 400, 'No event.');
  if (event.type === 'TEST') return reply(req, 200, 'ok');
  // Our app user ids are Supabase user ids (uuids). Anonymous RevenueCat ids are skipped.
  const userId = [event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])].find((x) => x && UUID.test(x));
  if (!userId) return reply(req, 200, 'skipped (no account id)');
  const exp = event.expiration_at_ms ?? null;
  const ended = event.type === 'EXPIRATION' || (exp != null && exp < Date.now());
  const row = {
    user_id: userId,
    entitlement: (event.entitlement_ids ?? ['plus'])[0] ?? 'plus',
    active: !ended,
    will_renew: !['CANCELLATION', 'EXPIRATION', 'BILLING_ISSUE'].includes(event.type),
    product_id: event.product_id ?? null,
    store: event.store ?? null,
    period_type: event.period_type ?? null,
    expires_at: exp ? new Date(exp).toISOString() : null,
    last_event: event.type,
    sandbox: event.environment === 'SANDBOX',
    updated_at: new Date().toISOString(),
  };
  const r = await admin('/rest/v1/subscriptions?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(row) });
  if (!r.ok) return reply(req, 500, `db: ${r.status}`);
  return reply(req, 200, 'ok');
}
