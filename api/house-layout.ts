export const config = { runtime: 'edge' };

import { resolveCallerMember, dbGetRow, dbReplaceIfUnchanged } from './_db.js';
import { handleCorsPreflight } from './_cors.js';
import { checkRateLimit } from './_rateLimit.js';
import { parseBody, HouseLayoutBodySchema } from './_schemas.js';
import { json as j, serverError } from './_responseHelpers.js';
import { HOUSE_LAYOUT_KEY, applyCorrection, applySightings, isLayout, type Sighting } from './_houseLayout.js';

const ATTEMPTS = 3;

/**
 * The only way to change the household's storage layout: api/data-write.ts refuses
 * this key. Adults only. The body names single changes, never a whole layout or a whole
 * list, and they are applied to the row as it is now, so two phones cannot undo each other.
 */
export default async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') return j({ error: 'Method not allowed' }, 405);

  const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const caller = accessToken ? await resolveCallerMember(accessToken) : null;
  if (!caller) return j({ error: 'Unauthorized' }, 401);
  if (caller.role !== 'admin' && caller.role !== 'superadmin') return j({ error: 'Only parents can change the storage layout' }, 403);

  const rl = await checkRateLimit(caller.householdId, 'house-layout', 40);
  if (!rl.allowed) return j({ error: `Rate limit exceeded, try again in ${rl.retryAfterSeconds}s` }, 429);

  const parsed = parseBody(HouseLayoutBodySchema, await req.json().catch(() => ({})));
  if (!parsed.ok) return j({ error: parsed.error }, 400);
  const body = parsed.data;

  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const row = await dbGetRow(HOUSE_LAYOUT_KEY, caller.householdId);
      if (!row || !isLayout(row.value)) return j({ error: 'This household has no storage layout' }, 404);

      const now = Date.now();
      let next = row.value;
      let recorded: Sighting[] = [];
      if (body.op === 'observe') {
        const seen = applySightings(row.value, body.sightings, now);
        if (!seen) return j({ ok: true, layout: row.value, recorded });
        next = seen.layout;
        recorded = seen.recorded;
      } else {
        const corrected = applyCorrection(row.value, body.change, now);
        if (!corrected) return j({ error: 'That storage place is not in the layout' }, 404);
        next = corrected;
      }
      if (await dbReplaceIfUnchanged(HOUSE_LAYOUT_KEY, caller.householdId, next, row.updatedAt)) {
        return j({ ok: true, layout: next, recorded });
      }
    }
    return j({ error: 'The layout changed at the same moment. Try again.' }, 409);
  } catch (e) {
    return serverError('Could not save the storage layout', 'house-layout', e);
  }
}
