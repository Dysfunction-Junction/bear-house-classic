/**
 * GET /api/calendar-oauth-start?provider=google_calendar|outlook_calendar
 * Starts a read-only calendar connection for the signed-in member.
 */
export const config = { runtime: 'edge' };

import { resolveCallerMember } from './_db.js';
import { json as j } from './_responseHelpers.js';
import {
  calendarConfigured,
  googleAuthUrl,
  outlookAuthUrl,
  signCalendarState,
  type CalendarProvider,
} from './_sources/calendarOauth.js';

function providerOf(value: string | null): CalendarProvider | null {
  if (value === 'google_calendar' || value === 'outlook_calendar') return value;
  return null;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return j({ error: 'Method not allowed' }, 405);
  const url = new URL(req.url);
  const provider = providerOf(url.searchParams.get('provider'));
  if (!provider) return j({ error: 'Unknown calendar' }, 400);
  const accessToken = url.searchParams.get('token') || '';
  const caller = accessToken ? await resolveCallerMember(accessToken) : null;
  if (!caller) return j({ error: 'Unauthorized' }, 401);
  if (caller.role !== 'admin' && caller.role !== 'superadmin') return j({ error: 'Forbidden' }, 403);
  if (!calendarConfigured(provider)) return j({ error: 'That calendar is not configured yet.' }, 503);

  const state = await signCalendarState(caller.memberId, caller.householdId, provider);
  const redirectUri = `${url.origin}/api/calendar-oauth-callback`;
  const authUrl = provider === 'google_calendar'
    ? googleAuthUrl(redirectUri, state)
    : outlookAuthUrl(redirectUri, state);
  if (!authUrl) return j({ error: 'That calendar is not configured yet.' }, 503);
  return Response.redirect(authUrl, 302);
}
