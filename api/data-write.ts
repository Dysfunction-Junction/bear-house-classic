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
import { dbGetRow, resolveCallerMember } from './_db.js';
import { dbFamilyDataUpsertItem } from './_hermesDb.js';
import { ADULT_TASKS_KEY, CHILD_WRITABLE_KEYS, isAdultReminder, isAdultRole } from '../src/lib/childKeys.js';

import { logError } from './_log.js';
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

function sameInstant(a: string, b: string): boolean {
  if (a === b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb;
}

/**
 * Keeps the adults' chores out of the shared list. An older version of the app,
 * or an edit that waited offline, can still send them. One that is still in the
 * saved shared list, or that an adult just made (`mayAdd`), moves to
 * ADULT_TASKS_KEY. Any other is an old copy.
 */
async function withoutAdultReminders(
  value: unknown[], householdId: string, isAdult: boolean, mayAdd: boolean,
): Promise<unknown[]> {
  const sent = value.filter(isAdultReminder) as Record<string, unknown>[];
  if (!sent.length) return value;
  const list = async (key: string): Promise<Record<string, unknown>[]> => {
    const rows = (await dbGetRow(key, householdId))?.value;
    return Array.isArray(rows) ? rows : [];
  };
  const [shared, adult] = await Promise.all([list('household_tasks'), list(ADULT_TASKS_KEY)]);
  for (const task of sent) {
    const saved = shared.find((row) => row?.id === task.id && isAdultReminder(row));
    if ((!saved && !mayAdd) || adult.some((row) => row?.id === task.id)) continue;
    // A child's login does not decide what an adult's chore says.
    await dbFamilyDataUpsertItem(householdId, ADULT_TASKS_KEY, isAdult ? task : saved!);
  }
  return value.filter((task) => !isAdultReminder(task));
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
  const { key, expectedUpdatedAt } = parsed.data;
  let { value } = parsed.data;

  if (SERVER_MANAGED_KEYS.has(key) || SERVER_MANAGED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) || key.includes(':owner:')) {
    return j({ error: 'This key is server-managed and cannot be written directly' }, 403);
  }

  // Before the version check below, which answers with the saved value.
  if (!isAdultRole(caller.role) && !CHILD_WRITABLE_KEYS.has(key)) {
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

  if (key === 'household_tasks' && Array.isArray(value)) {
    try {
      const isAdult = isAdultRole(caller.role);
      // The version check passed, so an unknown chore from an adult is new, not old.
      value = await withoutAdultReminders(value, householdId, isAdult, isAdult && !!expectedUpdatedAt);
    } catch (error) {
      // Nothing was saved, so the browser keeps the edit and tries again.
      logError('data-write', error, { householdId, op: 'adultReminders' });
      return j({ error: 'Could not save the chores. Try again.' }, 502);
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
