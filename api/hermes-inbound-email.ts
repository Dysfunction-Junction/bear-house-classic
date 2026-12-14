/**
 * POST /api/hermes-inbound-email
 *
 * Signed webhook for the household forwarding address. The provider (a
 * Cloudflare Email Worker on the free tier) posts the text of one message.
 * This route classifies it, stores only a short quote, and drops the raw text.
 * The nightly pass reads the stored quote. household_id in the body is ignored.
 */
export const config = { runtime: 'edge' };

import { dbGetHermesInboxByLocalPart, dbGetHermesMemberSettings, dbInsertHermesPending } from './_hermesDb.js';
import { checkRateLimit } from './_rateLimit.js';
import { checkIpRateLimit, extractClientIp } from './_ipRateLimit.js';
import { json as j, methodNotAllowed, rateLimitExceeded, serverError } from './_responseHelpers.js';
import { parseBody } from './_schemas.js';
import { classifyInboundEmail } from './_sources/classifiers.js';
import { inboundSignatureMatches, localPartFromAddress } from './_sources/inboundSignature.js';
import { InboundEmailSchema } from './_sources/inboundSchema.js';
import { sha256Hex } from './_secureCompare.js';

const MAX_BODY_CHARS = 120_000;
const IP_LIMIT = 30;
const IP_WINDOW_MS = 60_000;

export interface InboundEmailDeps {
  getInbox?: typeof dbGetHermesInboxByLocalPart;
  getMemberSettings?: typeof dbGetHermesMemberSettings;
  insertPending?: typeof dbInsertHermesPending;
  now?: () => number;
}

export async function handleInboundEmail(req: Request, deps: InboundEmailDeps = {}): Promise<Response> {
  if (req.method !== 'POST') return methodNotAllowed();

  const secret = process.env.HERMES_INBOUND_EMAIL_SECRET || '';
  if (!secret) return j({ error: 'Inbound email is not configured' }, 503);

  const ipLimit = await checkIpRateLimit(extractClientIp(req), 'hermes-inbound-email', IP_LIMIT, IP_WINDOW_MS);
  if (!ipLimit.allowed) return rateLimitExceeded(ipLimit.retryAfterSeconds);

  const raw = await req.text();
  if (raw.length > MAX_BODY_CHARS) return j({ error: 'Payload too large' }, 413);

  const signature = req.headers.get('x-hermes-signature');
  if (!(await inboundSignatureMatches(secret, raw, signature))) {
    return j({ error: 'Unauthorized' }, 401);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return j({ error: 'Invalid JSON' }, 400);
  }
  const parsed = parseBody(InboundEmailSchema, parsedJson);
  if (!parsed.ok) return j({ error: parsed.error }, 400);

  const localPart = localPartFromAddress(parsed.data.to);
  if (!localPart) return j({ error: 'Unknown recipient' }, 404);

  const getInbox = deps.getInbox ?? dbGetHermesInboxByLocalPart;
  const inbox = await getInbox(localPart);
  if (!inbox || !inbox.enabled) return j({ error: 'Unknown recipient' }, 404);

  const householdLimit = await checkRateLimit(inbox.household_id, 'hermes-inbound-email', 60);
  if (!householdLimit.allowed) return rateLimitExceeded(householdLimit.retryAfterSeconds);

  const getMemberSettings = deps.getMemberSettings ?? dbGetHermesMemberSettings;
  const settings = await getMemberSettings(inbox.owner_member_id).catch(() => null);
  if (settings?.private_mode) return j({ ok: true, stored: 0, dropped: 'private_mode' });

  const classified = classifyInboundEmail({
    subject: parsed.data.subject,
    text: parsed.data.text,
    from: parsed.data.from,
  });
  if (!classified.length) return j({ ok: true, stored: 0 });

  const visibility = settings?.email_visibility === 'household' ? 'household' : 'owner';
  const insertPending = deps.insertPending ?? dbInsertHermesPending;
  const stamp = new Date((deps.now ?? Date.now)()).toISOString();
  const baseId = parsed.data.messageId?.trim()
    || await sha256Hex(`${localPart}\n${parsed.data.subject}\n${parsed.data.text.slice(0, 500)}`);

  let stored = 0;
  for (let i = 0; i < classified.length; i++) {
    const item = classified[i];
    await insertPending({
      household_id: inbox.household_id,
      owner_member_id: inbox.owner_member_id,
      source_key: 'inbox',
      external_id: classified.length === 1 ? baseId : `${baseId}:${i}`,
      title: item.title,
      body: item.body,
      link: item.link,
      visibility,
      extract_hint: item.hint,
      observed_at: stamp,
    });
    stored++;
  }

  return j({ ok: true, stored });
}

export default function handler(req: Request): Promise<Response> {
  return handleInboundEmail(req).catch((e: unknown) => {
    const message = e instanceof Error ? e.message : 'Inbound email failed';
    return serverError(message, 'hermes-inbound-email', e);
  });
}
