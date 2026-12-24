import { decryptSecret, encryptSecret, signGmailState, verifyGmailState } from '../_crypto.js';
import { supabaseRestUrl, supabaseServiceHeaders } from '../_db.js';
import type { SourcePollContext, SourcePollResult } from './types.js';
import { createCalendarSource, type CalendarEventFixture, type MemberCalendarEvents } from './calendarSync.js';

export type CalendarProvider = 'google_calendar' | 'outlook_calendar';

interface ConnectionRow {
  id: string;
  household_id: string;
  owner_member_id: string;
  provider: CalendarProvider;
  refresh_token: string;
  status: 'ok' | 'needs_reconnect';
}

function googleClient() {
  return {
    id: process.env.GOOGLE_CALENDAR_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || '',
  };
}

function outlookClient() {
  return {
    id: process.env.OUTLOOK_CLIENT_ID || '',
    secret: process.env.OUTLOOK_CLIENT_SECRET || '',
  };
}

export function calendarConfigured(provider: CalendarProvider): boolean {
  const client = provider === 'google_calendar' ? googleClient() : outlookClient();
  return !!(client.id && client.secret);
}

export async function signCalendarState(memberId: string, householdId: string, provider: CalendarProvider): Promise<string> {
  return signGmailState({ memberId, householdId, purpose: provider });
}

export async function readCalendarState(raw: string, provider: CalendarProvider) {
  return verifyGmailState(raw, provider);
}

export async function exchangeRefreshToken(
  provider: CalendarProvider,
  refreshToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ accessToken: string } | { reconnect: true }> {
  const client = provider === 'google_calendar' ? googleClient() : outlookClient();
  const url = provider === 'google_calendar'
    ? 'https://oauth2.googleapis.com/token'
    : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  const body = new URLSearchParams({
    client_id: client.id,
    client_secret: client.secret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (res.status === 400 || res.status === 401) return { reconnect: true };
  if (!res.ok) throw new Error(`calendar token ${res.status}`);
  const json = await res.json() as { access_token?: string };
  if (!json.access_token) return { reconnect: true };
  return { accessToken: json.access_token };
}

export function googleAuthUrl(redirectUri: string, state: string): string | null {
  const client = googleClient();
  if (!client.id) return null;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', client.id);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'https://www.googleapis.com/auth/calendar.readonly');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  return url.toString();
}

export function outlookAuthUrl(redirectUri: string, state: string): string | null {
  const client = outlookClient();
  if (!client.id) return null;
  const url = new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  url.searchParams.set('client_id', client.id);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'offline_access Calendars.Read');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeAuthCode(
  provider: CalendarProvider,
  code: string,
  redirectUri: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ refreshToken: string } | null> {
  const client = provider === 'google_calendar' ? googleClient() : outlookClient();
  const url = provider === 'google_calendar'
    ? 'https://oauth2.googleapis.com/token'
    : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) return null;
  const json = await res.json() as { refresh_token?: string };
  return json.refresh_token ? { refreshToken: json.refresh_token } : null;
}

export async function listProviderEvents(
  provider: CalendarProvider,
  accessToken: string,
  localDay: string,
  timeZone?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CalendarEventFixture[]> {
  const start = `${localDay}T00:00:00Z`;
  const endDate = new Date(Date.parse(`${localDay}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
  const end = `${endDate}T23:59:59Z`;
  const url = provider === 'google_calendar'
    ? `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(start)}&timeMax=${encodeURIComponent(end)}${timeZone ? `&timeZone=${encodeURIComponent(timeZone)}` : ''}`
    : `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(start)}&endDateTime=${encodeURIComponent(end)}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  // Without this Outlook answers in UTC, which puts evening events on the next day.
  if (provider === 'outlook_calendar' && timeZone) headers.Prefer = `outlook.timezone="${timeZone}"`;
  const res = await fetchImpl(url, { headers });
  if (!res.ok) throw new Error(`calendar list ${res.status}`);
  const json = await res.json() as {
    items?: Array<{ id?: string; summary?: string; start?: { date?: string; dateTime?: string } }>;
    value?: Array<{ id?: string; subject?: string; start?: { dateTime?: string } }>;
  };
  const google = json.items ?? [];
  const outlook = json.value ?? [];
  const events: CalendarEventFixture[] = [];
  for (const item of google) {
    const raw = item.start?.date || item.start?.dateTime || '';
    const date = raw.slice(0, 10);
    if (!item.id || !item.summary || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    events.push({ id: item.id, title: item.summary.slice(0, 180), date, provider });
  }
  for (const item of outlook) {
    const date = (item.start?.dateTime || '').slice(0, 10);
    if (!item.id || !item.subject || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    events.push({ id: item.id, title: item.subject.slice(0, 180), date, provider });
  }
  return events;
}

async function listConnections(householdId: string): Promise<ConnectionRow[]> {
  const res = await fetch(
    supabaseRestUrl(`hermes_oauth_connections?household_id=eq.${encodeURIComponent(householdId)}&select=*`),
    { headers: supabaseServiceHeaders() },
  );
  if (!res.ok) throw new Error(`calendar connections ${res.status}`);
  return (await res.json()) as ConnectionRow[];
}

export async function saveCalendarRefreshToken(row: {
  householdId: string;
  memberId: string;
  provider: CalendarProvider;
  refreshToken: string;
  accountLabel?: string;
}): Promise<void> {
  const stored = await encryptSecret(row.refreshToken);
  const res = await fetch(supabaseRestUrl('hermes_oauth_connections?on_conflict=household_id,owner_member_id,provider'), {
    method: 'POST',
    headers: supabaseServiceHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({
      household_id: row.householdId,
      owner_member_id: row.memberId,
      provider: row.provider,
      refresh_token: stored,
      account_label: row.accountLabel ?? null,
      status: 'ok',
    }),
  });
  if (!res.ok) throw new Error(`save calendar connection ${res.status}`);
}

async function readConnection(
  connection: ConnectionRow,
  ctx: SourcePollContext,
): Promise<{ events: CalendarEventFixture[]; needsReconnect: boolean }> {
  const reconnect = { events: [], needsReconnect: true };
  if (connection.status === 'needs_reconnect') return reconnect;
  let refresh = '';
  try {
    refresh = await decryptSecret(connection.refresh_token);
  } catch {
    return reconnect;
  }
  const token = await exchangeRefreshToken(connection.provider, refresh);
  if ('reconnect' in token) return reconnect;
  return {
    events: await listProviderEvents(connection.provider, token.accessToken, ctx.localDay, ctx.timeZone),
    needsReconnect: false,
  };
}

/** Group by the member who connected each calendar, so nobody's events land on someone else. */
export async function collectMemberEvents(
  connections: ConnectionRow[],
  read: (connection: ConnectionRow) => Promise<{ events: CalendarEventFixture[]; needsReconnect: boolean }>,
): Promise<MemberCalendarEvents[]> {
  const byMember = new Map<string, MemberCalendarEvents>();
  let lastError: unknown;
  for (const connection of connections) {
    let result: { events: CalendarEventFixture[]; needsReconnect: boolean };
    try {
      result = await read(connection);
    } catch (e) {
      lastError = e;
      console.error('[calendars] one connection failed:', e instanceof Error ? e.message : 'unknown error');
      continue;
    }
    const ownerMemberId = connection.owner_member_id;
    const group = byMember.get(ownerMemberId) ?? { ownerMemberId, events: [], needsReconnect: false };
    group.events.push(...result.events);
    group.needsReconnect ||= result.needsReconnect;
    byMember.set(ownerMemberId, group);
  }
  // Nothing worked: report it, so the pass marks this source as failed.
  if (lastError !== undefined && byMember.size === 0) throw lastError;
  return [...byMember.values()];
}

export async function listConnectedCalendarEvents(ctx: SourcePollContext): Promise<SourcePollResult[]> {
  const plugin = createCalendarSource({
    listEvents: async () => {
      if (!process.env.ENCRYPTION_KEY) return [];
      const connections = (await listConnections(ctx.householdId))
        .filter((c) => !ctx.memberSettingsById.get(c.owner_member_id)?.private_mode);
      return collectMemberEvents(connections, (connection) => readConnection(connection, ctx));
    },
  });
  return plugin.poll(ctx);
}
