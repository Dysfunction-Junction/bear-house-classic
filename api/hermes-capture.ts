/**
 * POST /api/hermes-capture
 * Authenticated share-sheet text or a photo. The picture is read and discarded.
 * Only a short quote is queued for the nightly pass. household_id in the body is ignored.
 */
export const config = { runtime: 'edge' };

import { resolveAiKeys } from './_aiKeys.js';
import { handleCorsPreflight } from './_cors.js';
import { resolveCallerMember } from './_db.js';
import { dbGetHermesMemberSettings, dbGetHermesSettings, dbInsertHermesPending } from './_hermesDb.js';
import { checkIpRateLimit, extractClientIp } from './_ipRateLimit.js';
import { checkRateLimit } from './_rateLimit.js';
import { json as j, methodNotAllowed, rateLimitExceeded, serverError, unauthorized } from './_responseHelpers.js';
import { parseBody } from './_schemas.js';
import { classifyInboundEmail, unclassifiedCapture, type ClassifiedEmail } from './_sources/classifiers.js';
import { CaptureBodySchema } from './_sources/captureSchema.js';
import { readCaptureAudio, readCaptureImage } from './_sources/captureRead.js';
import { sha256Hex } from './_secureCompare.js';

const SETTINGS_UNAVAILABLE = 'Could not check your privacy settings, so nothing was saved. Try again.';

function safeLink(url: string): string | null {
  if (!/^https:\/\//i.test(url)) return null;
  return url.slice(0, 500);
}

function itemsFromText(title: string, text: string, link: string | null): ClassifiedEmail[] {
  const classified = classifyInboundEmail({ subject: title, text });
  if (classified.length) {
    return classified.map((item) => ({ ...item, link: item.link ?? link }));
  }
  const fallback = unclassifiedCapture(title, text, link);
  return fallback ? [fallback] : [];
}

export interface CaptureDeps {
  resolveCaller?: typeof resolveCallerMember;
  getSettings?: typeof dbGetHermesSettings;
  getMemberSettings?: typeof dbGetHermesMemberSettings;
  insertPending?: typeof dbInsertHermesPending;
  readImage?: typeof readCaptureImage;
  readAudio?: typeof readCaptureAudio;
  getGeminiKey?: (householdId: string) => Promise<string | undefined>;
}

export async function handleHermesCapture(req: Request, deps: CaptureDeps = {}): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return methodNotAllowed();

  const ipLimit = await checkIpRateLimit(extractClientIp(req), 'hermes-capture', 20, 60_000);
  if (!ipLimit.allowed) return rateLimitExceeded(ipLimit.retryAfterSeconds);

  const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const resolveCaller = deps.resolveCaller ?? resolveCallerMember;
  const caller = accessToken ? await resolveCaller(accessToken) : null;
  if (!caller) return unauthorized();

  const rl = await checkRateLimit(caller.householdId, 'hermes-capture', 30);
  if (!rl.allowed) return rateLimitExceeded(rl.retryAfterSeconds);

  const raw = await req.json().catch(() => null);
  const parsed = parseBody(CaptureBodySchema, raw);
  if (!parsed.ok) return j({ error: parsed.error }, 400);

  const getMemberSettings = deps.getMemberSettings ?? dbGetHermesMemberSettings;
  // No row means the defaults. A failed read means we do not know, so nothing is stored or sent.
  let memberSettings: Awaited<ReturnType<typeof getMemberSettings>>;
  try {
    memberSettings = await getMemberSettings(caller.memberId);
  } catch {
    return j({ error: SETTINGS_UNAVAILABLE }, 503);
  }
  if (memberSettings?.private_mode) return j({ ok: true, stored: 0, dropped: 'private_mode' });

  let title = '';
  let text = '';
  let link: string | null = null;
  const sourceKey = parsed.data.kind === 'share' ? 'share' : parsed.data.kind;

  if (parsed.data.kind === 'photo' || parsed.data.kind === 'voice') {
    const getSettings = deps.getSettings ?? dbGetHermesSettings;
    let settings: Awaited<ReturnType<typeof getSettings>>;
    try {
      settings = await getSettings(caller.householdId);
    } catch {
      return j({ error: SETTINGS_UNAVAILABLE }, 503);
    }
    if (settings && settings.minors_cloud !== 'masked') {
      return j({ error: 'Photo reading is off for this household. Type the note instead.' }, 409);
    }
    const getGeminiKey = deps.getGeminiKey ?? (async (householdId: string) => (await resolveAiKeys(householdId)).geminiKey);
    const geminiKey = await getGeminiKey(caller.householdId);
    if (!geminiKey) return j({ error: 'Photo reading needs a Gemini key in household settings.' }, 503);
    if (parsed.data.kind === 'photo') {
      const readImage = deps.readImage ?? readCaptureImage;
      text = (await readImage(parsed.data.imageBase64, parsed.data.mediaType, geminiKey)).slice(0, 8_000);
      title = 'Photo note';
    } else {
      const readAudio = deps.readAudio ?? readCaptureAudio;
      text = (await readAudio(parsed.data.audioBase64, parsed.data.mediaType, geminiKey)).slice(0, 8_000);
      title = 'Voice note';
    }
  } else {
    title = parsed.data.title;
    text = parsed.data.text;
    link = safeLink(parsed.data.url);
    if (link && !text.includes(link)) text = [text, link].filter(Boolean).join('\n');
  }

  const items = itemsFromText(title || 'Shared note', text, link);
  if (!items.length) return j({ ok: true, stored: 0 });

  const visibility = caller.role === 'child' || caller.role === 'pet'
    ? 'parents'
    : memberSettings?.email_visibility === 'household' ? 'household' : 'owner';
  const insertPending = deps.insertPending ?? dbInsertHermesPending;
  const baseId = await sha256Hex(`${sourceKey}\n${title}\n${text.slice(0, 500)}`);
  let stored = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    await insertPending({
      household_id: caller.householdId,
      owner_member_id: caller.memberId,
      source_key: sourceKey,
      external_id: items.length === 1 ? baseId : `${baseId}:${i}`,
      title: item.title,
      body: item.body,
      link: item.link,
      visibility,
      extract_hint: item.hint,
      observed_at: new Date().toISOString(),
    });
    stored++;
  }
  return j({ ok: true, stored });
}

export default function handler(req: Request): Promise<Response> {
  return handleHermesCapture(req).catch((e: unknown) => {
    const message = e instanceof Error ? e.message : 'Capture failed';
    return serverError(message, 'hermes-capture', e);
  });
}
