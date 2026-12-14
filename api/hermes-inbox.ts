/**
 * GET  /api/hermes-inbox — the household forwarding address, for admins.
 * POST /api/hermes-inbox — enable, disable, or rotate that address.
 * The household comes from the signed-in member, never from the body.
 */
export const config = { runtime: 'edge' };

import { handleCorsPreflight } from './_cors.js';
import { resolveCallerMember } from './_db.js';
import { dbGetHermesInbox, dbUpsertHermesInbox } from './_hermesDb.js';
import { checkRateLimit } from './_rateLimit.js';
import { json as j, methodNotAllowed, rateLimitExceeded, unauthorized } from './_responseHelpers.js';
import { parseBody } from './_schemas.js';
import { InboxManageSchema } from './_sources/inboundSchema.js';

function isAdmin(role: string): boolean {
  return role === 'admin' || role === 'superadmin';
}

function forwardingAddress(localPart: string): string {
  const domain = (process.env.HERMES_INBOUND_EMAIL_DOMAIN || 'in.hotmessexpress.lol').replace(/^@/, '');
  return `${localPart}@${domain}`;
}

function newLocalPart(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `h${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export interface InboxRouteDeps {
  resolveCaller?: typeof resolveCallerMember;
  getInbox?: typeof dbGetHermesInbox;
  upsertInbox?: typeof dbUpsertHermesInbox;
}

export async function handleHermesInbox(req: Request, deps: InboxRouteDeps = {}): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed();

  const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const resolveCaller = deps.resolveCaller ?? resolveCallerMember;
  const caller = accessToken ? await resolveCaller(accessToken) : null;
  if (!caller) return unauthorized();
  if (!isAdmin(caller.role)) return j({ error: 'Forbidden' }, 403);

  const rl = await checkRateLimit(caller.householdId, 'hermes-inbox', 30);
  if (!rl.allowed) return rateLimitExceeded(rl.retryAfterSeconds);

  const getInbox = deps.getInbox ?? dbGetHermesInbox;
  const upsertInbox = deps.upsertInbox ?? dbUpsertHermesInbox;

  if (req.method === 'GET') {
    const inbox = await getInbox(caller.householdId);
    if (!inbox) return j({ enabled: false, address: null });
    return j({
      enabled: inbox.enabled,
      address: forwardingAddress(inbox.local_part),
    });
  }

  const raw = await req.json().catch(() => ({}));
  const parsed = parseBody(InboxManageSchema, raw);
  if (!parsed.ok) return j({ error: parsed.error }, 400);

  const existing = await getInbox(caller.householdId);
  if (parsed.data.action === 'disable') {
    if (!existing) return j({ enabled: false, address: null });
    await upsertInbox({ ...existing, enabled: false });
    return j({ enabled: false, address: forwardingAddress(existing.local_part) });
  }

  const localPart = !existing || parsed.data.action === 'rotate' ? newLocalPart() : existing.local_part;
  const saved = await upsertInbox({
    household_id: caller.householdId,
    owner_member_id: existing?.owner_member_id ?? caller.memberId,
    local_part: localPart,
    enabled: true,
  });
  return j({ enabled: saved.enabled, address: forwardingAddress(saved.local_part) });
}

export default function handler(req: Request): Promise<Response> {
  return handleHermesInbox(req);
}
