/**
 * POST /api/hermes-barcode { code }
 * Looks up an Open Food Facts product and adds it to the household pantry.
 * The scan is an explicit action, so it writes the shared pantry.
 * A short note is also queued for the morning card. The household comes from the session.
 */
export const config = { runtime: 'edge' };

import { handleCorsPreflight } from './_cors.js';
import { resolveCallerMember } from './_db.js';
import { dbFamilyDataUpsertItem, dbInsertHermesPending } from './_hermesDb.js';
import { checkIpRateLimit, extractClientIp } from './_ipRateLimit.js';
import { checkRateLimit } from './_rateLimit.js';
import { json as j, methodNotAllowed, rateLimitExceeded, unauthorized } from './_responseHelpers.js';
import { haAlertHint } from './_sources/haEnqueue.js';
import { z } from 'zod';
import { parseBody } from './_schemas.js';

const Body = z.object({ code: z.string().trim().regex(/^\d{8,14}$/) });

export async function lookupOpenFoodFacts(code: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchImpl(`https://world.openfoodfacts.org/api/v2/product/${code}.json`, {
    headers: { 'user-agent': 'BearHouseHermes/1.0 (pantry barcode)' },
  });
  if (!res.ok) return null;
  const json = await res.json() as { product?: { product_name?: string } };
  const name = json.product?.product_name?.replace(/\s+/g, ' ').trim() || '';
  return name ? name.slice(0, 80) : null;
}

export interface BarcodeDeps {
  resolveCaller?: typeof resolveCallerMember;
  lookup?: (code: string) => Promise<string | null>;
  upsertPantry?: typeof dbFamilyDataUpsertItem;
  insertPending?: typeof dbInsertHermesPending;
}

export async function handleHermesBarcode(req: Request, deps: BarcodeDeps = {}): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();

  const ipLimit = await checkIpRateLimit(extractClientIp(req), 'hermes-barcode', 20, 60_000);
  if (!ipLimit.allowed) return rateLimitExceeded(ipLimit.retryAfterSeconds);

  const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const caller = accessToken ? await (deps.resolveCaller ?? resolveCallerMember)(accessToken) : null;
  if (!caller) return unauthorized();

  const rl = await checkRateLimit(caller.householdId, 'hermes-barcode', 30);
  if (!rl.allowed) return rateLimitExceeded(rl.retryAfterSeconds);

  const parsed = parseBody(Body, await req.json().catch(() => null));
  if (!parsed.ok) return j({ error: parsed.error }, 400);

  const name = await (deps.lookup ?? lookupOpenFoodFacts)(parsed.data.code);
  if (!name) return j({ error: 'No product found for that barcode.' }, 404);

  const item = {
    id: `barcode-${parsed.data.code}`,
    name,
    quantity: 1,
    unit: '',
    category: 'pantry',
    updatedAt: Date.now(),
    source: 'barcode',
  };
  await (deps.upsertPantry ?? dbFamilyDataUpsertItem)(caller.householdId, 'familyos_pantry', item, null);

  const title = `Pantry: ${name}`;
  const hint = haAlertHint(title);
  hint.category = 'Food';
  await (deps.insertPending ?? dbInsertHermesPending)({
    household_id: caller.householdId,
    owner_member_id: caller.memberId,
    source_key: 'barcode',
    external_id: `barcode:${parsed.data.code}:${new Date().toISOString().slice(0, 10)}`,
    title: hint.title,
    body: hint.quote,
    link: null,
    visibility: 'household',
    extract_hint: hint,
  });
  return j({ ok: true, name });
}

export default function handler(req: Request): Promise<Response> {
  return handleHermesBarcode(req);
}
