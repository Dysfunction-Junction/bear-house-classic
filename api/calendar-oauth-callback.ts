/**
 * GET /api/calendar-oauth-callback
 * Stores an encrypted refresh token. The token is never sent back to the browser.
 */
export const config = { runtime: 'edge' };

import { json as j } from './_responseHelpers.js';
import {
  exchangeAuthCode,
  readCalendarState,
  saveCalendarRefreshToken,
} from './_sources/calendarOauth.js';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return j({ error: 'Method not allowed' }, 405);
  const url = new URL(req.url);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const googleCaller = await readCalendarState(state, 'google_calendar');
  const outlookCaller = googleCaller ? null : await readCalendarState(state, 'outlook_calendar');
  const caller = googleCaller || outlookCaller;
  const provider = googleCaller ? 'google_calendar' as const : 'outlook_calendar' as const;
  const back = new URL('/', url.origin);
  if (!caller || !code) {
    back.searchParams.set('calendar_oauth', 'error');
    return Response.redirect(back.toString(), 302);
  }
  if (!process.env.ENCRYPTION_KEY) {
    back.searchParams.set('calendar_oauth', 'error');
    return Response.redirect(back.toString(), 302);
  }
  const exchanged = await exchangeAuthCode(provider, code, `${url.origin}/api/calendar-oauth-callback`);
  if (!exchanged) {
    back.searchParams.set('calendar_oauth', 'error');
    return Response.redirect(back.toString(), 302);
  }
  await saveCalendarRefreshToken({
    householdId: caller.householdId,
    memberId: caller.memberId,
    provider,
    refreshToken: exchanged.refreshToken,
  });
  back.searchParams.set('calendar_oauth', 'connected');
  return Response.redirect(back.toString(), 302);
}
