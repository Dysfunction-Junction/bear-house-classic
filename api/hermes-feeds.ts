/**
 * GET/POST /api/hermes-feeds
 * Admins save ICS links, a school-closure feed, trash weekdays, and the
 * weather-home point. The household comes from the signed-in member.
 * The point is a typed home for alerts, not a live phone location.
 */
export const config = { runtime: 'edge' };

import { z } from 'zod';
import { handleCorsPreflight } from './_cors.js';
import { resolveCallerMember } from './_db.js';
import { checkRateLimit } from './_rateLimit.js';
import { json as j, methodNotAllowed, rateLimitExceeded, unauthorized } from './_responseHelpers.js';
import { parseBody } from './_schemas.js';
import { assertPublicHttpsUrl, UnsafeFeedUrlError } from './_sources/safeFetch.js';
import {
  dbDeleteHermesFeed,
  dbDeleteHermesSchedule,
  dbGetHermesPlace,
  dbInsertHermesFeed,
  dbInsertHermesSchedule,
  dbListHermesFeeds,
  dbListHermesSchedules,
  dbUpsertHermesPlace,
} from './_sources/feedsDb.js';

const FeedBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({
    action: z.literal('addFeed'),
    kind: z.enum(['ics', 'closure', 'trash_ics']),
    label: z.string().trim().min(1).max(80),
    url: z.string().trim().max(500),
  }),
  z.object({ action: z.literal('removeFeed'), id: z.string().uuid() }),
  z.object({
    action: z.literal('addSchedule'),
    title: z.string().trim().min(1).max(80),
    weekday: z.number().int().min(0).max(6),
    intervalWeeks: z.number().int().min(1).max(12).optional().default(1),
    anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    sourceKey: z.enum(['trash', 'medication', 'maintenance', 'payday']).optional().default('trash'),
    cadence: z.enum(['weekly', 'daily']).optional().default('weekly'),
  }),
  z.object({ action: z.literal('removeSchedule'), id: z.string().uuid() }),
  z.object({
    action: z.literal('savePlace'),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    label: z.string().trim().max(80).optional().default(''),
  }),
]);

function isAdmin(role: string): boolean {
  return role === 'admin' || role === 'superadmin';
}

export interface FeedsRouteDeps {
  resolveCaller?: typeof resolveCallerMember;
}

export async function handleHermesFeeds(req: Request, deps: FeedsRouteDeps = {}): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed();

  const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const caller = accessToken ? await (deps.resolveCaller ?? resolveCallerMember)(accessToken) : null;
  if (!caller) return unauthorized();
  if (!isAdmin(caller.role)) return j({ error: 'Forbidden' }, 403);

  const rl = await checkRateLimit(caller.householdId, 'hermes-feeds', 30);
  if (!rl.allowed) return rateLimitExceeded(rl.retryAfterSeconds);

  if (req.method === 'GET') {
    const [feeds, schedules, place] = await Promise.all([
      dbListHermesFeeds(caller.householdId, ['ics', 'closure', 'trash_ics']),
      dbListHermesSchedules(caller.householdId),
      dbGetHermesPlace(caller.householdId),
    ]);
    return j({ feeds, schedules, place });
  }

  const parsed = parseBody(FeedBody, await req.json().catch(() => null));
  if (!parsed.ok) return j({ error: parsed.error }, 400);
  const body = parsed.data;

  if (body.action === 'addFeed') {
    try {
      assertPublicHttpsUrl(body.url);
    } catch (err) {
      const message = err instanceof UnsafeFeedUrlError ? 'Use a public https link.' : 'Bad link.';
      return j({ error: message }, 400);
    }
    const feed = await dbInsertHermesFeed({
      household_id: caller.householdId,
      owner_member_id: caller.memberId,
      kind: body.kind,
      label: body.label,
      url: body.url,
    });
    return j({ feed });
  }
  if (body.action === 'removeFeed') {
    await dbDeleteHermesFeed(caller.householdId, body.id);
    return j({ ok: true });
  }
  if (body.action === 'addSchedule') {
    const schedule = await dbInsertHermesSchedule({
      household_id: caller.householdId,
      owner_member_id: caller.memberId,
      title: body.title,
      weekday: body.weekday,
      interval_weeks: body.intervalWeeks,
      anchor_date: body.anchorDate,
      source_key: body.sourceKey,
      cadence: body.cadence,
    });
    return j({ schedule });
  }
  if (body.action === 'removeSchedule') {
    await dbDeleteHermesSchedule(caller.householdId, body.id);
    return j({ ok: true });
  }
  if (body.action === 'savePlace') {
    await dbUpsertHermesPlace({
      household_id: caller.householdId,
      lat: body.lat,
      lon: body.lon,
      label: body.label || null,
    });
    return j({ ok: true });
  }
  return j({ ok: true });
}

export default function handler(req: Request): Promise<Response> {
  return handleHermesFeeds(req);
}
