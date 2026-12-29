export const config = { runtime: 'edge' };

/**
 * Server-side write path for family_data.
 *
 * WHY THIS EXISTS: the browser must never hold the Supabase service_role key,
 * and once RLS is enabled (see docs/fix-family-data-rls.sql) the anon key can
 * no longer write. All cloud writes funnel through here so a single trusted
 * server holds the powerful key.
 *
 * GUARD: the caller must present a valid Supabase access token; household and
 * role are resolved server-side from that token via resolveCallerMember (see
 * api/_db.ts) — the client-supplied householdId in the body is never trusted
 * for scoping. Members who are not adults can save only CHILD_WRITABLE_KEYS. A shared secret
 * (DATA_WRITE_SECRET / x-write-secret) is layered on top as a secondary
 * bot-abuse throttle only; it is public (ships in the client bundle as
 * VITE_DATA_WRITE_SECRET) and must never be the sole gate.
 */

import { checkRateLimit } from './_rateLimit.js';
import { parseBody, DataWriteBodySchema } from './_schemas.js';
import { json as j, serverError } from './_responseHelpers.js';
import { resolveCallerMember } from './_db.js';

import { handleCorsPreflight } from './_cors.js';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zjialvdolbkccduuwsck.supabase.co';

// These key prefixes are server-managed only (per-member finance data,
// written exclusively by api/finance.ts / api/finance-sync.ts with
// owner_member_id set — see the family_data RLS policy). A client write to
// one of these keys through this generic passthrough would either create the
// row with owner_member_id left NULL (making it visible to the whole
// household, defeating the point) or clobber the value out from under the
// sync job. Reject them outright rather than trust the client not to.
const SERVER_MANAGED_KEY_PREFIXES = [
  'simplefin_access_',
  'familyos_expenses_',
  'familyos_bills_',
  'merchant_category_cache_',
  // Rate-limit counters (api/_rateLimit.ts): a client that can write these can
  // reset its own limits.
  'ratelimit_',
];

// Exact keys with one writer. system_health and health_alert_state: api/health-check.ts.
// familyos_house_layout: api/house-layout.ts, which lets only parents change it.
const SERVER_MANAGED_KEYS = new Set(['system_health', 'health_alert_state', 'familyos_house_layout']);

// Everything the child screens save. AppLayout always gives a child's login
// KidsWorldShell, so when a screen there starts saving a new key, add the key
// here too; anything not listed is refused.
const CHILD_WRITABLE_KEYS = new Set([
  'household_tasks',
  'household_points',
  'quality_activities',
  'familyos_homework',
  'familyos_kid_rooms',
  'familyos_monster_den_profiles',
  'familyos_family_pets',
  'familyos_pet_feedings',
  'familyos_routine_runs',
  'familyos_member_streaks',
]);

function sameInstant(a: string, b: string): boolean {
  if (a === b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb;
}

export default async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') return j({ error: 'Method not allowed' }, 405);

  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const writeSecret = process.env.DATA_WRITE_SECRET;
  if (!serviceKey) return serverError('Server not configured: SUPABASE_SERVICE_KEY missing', 'data-write');
  if (!writeSecret) return serverError('Server not configured: DATA_WRITE_SECRET missing', 'data-write');

  // Guard 1: shared secret — a bot-abuse throttle only, not real auth (it's public).
  if (req.headers.get('x-write-secret') !== writeSecret) {
    return j({ error: 'Unauthorized' }, 401);
  }

  // Guard 2: real auth. Household and role are resolved from the caller's own
  // session, never trusted from the request body.
  const authHeader = req.headers.get('authorization') || '';
  const accessToken = authHeader.replace(/^Bearer\s+/i, '');
  const caller = accessToken ? await resolveCallerMember(accessToken) : null;
  if (!caller) return j({ error: 'Unauthorized' }, 401);
  const { householdId } = caller;

  const rawBody = await req.json().catch(() => ({}));
  const parsed = parseBody(DataWriteBodySchema, rawBody);
  if (!parsed.ok) return j({ error: parsed.error }, 400);
  const { key, value, expectedUpdatedAt } = parsed.data;

  if (SERVER_MANAGED_KEYS.has(key) || SERVER_MANAGED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) || key.includes(':owner:')) {
    return j({ error: 'This key is server-managed and cannot be written directly' }, 403);
  }

  // Before the version check below, which answers with the saved value.
  const isAdult = caller.role === 'admin' || caller.role === 'superadmin';
  if (!isAdult && !CHILD_WRITABLE_KEYS.has(key)) {
    return j({ error: 'Only an adult can save this' }, 403);
  }

  const rl = await checkRateLimit(householdId, 'data-write', 60);
  if (!rl.allowed) return j({ error: `Rate limit exceeded, try again in ${rl.retryAfterSeconds}s` }, 429);

  // Optimistic concurrency: if the caller tells us what version it last saw,
  // reject the write when the row has moved on since then. This closes the
  // lost-update race (two devices editing the same key within the same
  // push window). The route still compare-and-sets the whole value. For
  // id-bearing arrays the browser merges on the 409 (src/lib/syncMerge.ts)
  // and retries once; every other key adopts `current` and drops its edit.
  if (expectedUpdatedAt) {
    const currentRes = await fetch(
      `${SUPABASE_URL}/rest/v1/family_data?household_id=eq.${encodeURIComponent(householdId)}&key=eq.${encodeURIComponent(key)}&select=value,updated_at`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    if (currentRes.ok) {
      const rows = await currentRes.json().catch(() => []);
      const current = rows[0];
      // Compare instants, not strings: we return `…Z` from our own writes but
      // PostgREST hands the same instant back as `…+00:00`, which made every
      // second save from one session look like a conflict and drop the edit.
      if (current && !sameInstant(current.updated_at, expectedUpdatedAt)) {
        return j({ error: 'Version conflict', current: current.value, currentUpdatedAt: current.updated_at }, 409);
      }
    }
  }

  // Write via PostgREST using the service_role key (bypasses RLS).
  const writtenAt = new Date().toISOString();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/family_data`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ key, value, household_id: householdId, updated_at: writtenAt }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    return j({ error: `Supabase write failed: ${res.status} ${detail.slice(0, 200)}` }, 502);
  }

  return j({ ok: true, updatedAt: writtenAt });
}
