import { supabaseRestUrl, supabaseServiceHeaders } from '../_db.js';

export interface HermesFeedRow {
  id: string;
  household_id: string;
  owner_member_id: string;
  kind: 'ics' | 'closure' | 'trash_ics';
  label: string;
  url: string;
  enabled: boolean;
}

export interface HermesScheduleRow {
  id: string;
  household_id: string;
  owner_member_id: string;
  title: string;
  source_key?: string;
  cadence?: string;
  weekday: number;
  interval_weeks: number;
  anchor_date: string;
  enabled: boolean;
}

export interface HermesPlaceRow {
  household_id: string;
  lat: number;
  lon: number;
  label: string | null;
}

export async function dbListHermesFeeds(householdId: string, kinds: string[]): Promise<HermesFeedRow[]> {
  const allowed = kinds.filter((kind) => kind === 'ics' || kind === 'closure' || kind === 'trash_ics');
  const kindFilter = allowed.join(',');
  const res = await fetch(
    supabaseRestUrl(
      `hermes_feeds?household_id=eq.${encodeURIComponent(householdId)}&kind=in.(${kindFilter})&select=id,household_id,owner_member_id,kind,label,url,enabled`,
    ),
    { headers: supabaseServiceHeaders() },
  );
  if (!res.ok) throw new Error(`dbListHermesFeeds failed: ${res.status}`);
  return (await res.json()) as HermesFeedRow[];
}

export async function dbInsertHermesFeed(row: Omit<HermesFeedRow, 'id' | 'enabled'> & { enabled?: boolean }): Promise<HermesFeedRow> {
  const res = await fetch(supabaseRestUrl('hermes_feeds'), {
    method: 'POST',
    headers: supabaseServiceHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify({ ...row, enabled: row.enabled ?? true }),
  });
  if (!res.ok) throw new Error(`dbInsertHermesFeed failed: ${res.status}`);
  const rows = (await res.json()) as HermesFeedRow[];
  if (!rows[0]) throw new Error('dbInsertHermesFeed returned no row');
  return rows[0];
}

export async function dbDeleteHermesFeed(householdId: string, id: string): Promise<void> {
  const res = await fetch(
    supabaseRestUrl(`hermes_feeds?household_id=eq.${encodeURIComponent(householdId)}&id=eq.${encodeURIComponent(id)}`),
    { method: 'DELETE', headers: supabaseServiceHeaders({ Prefer: 'return=minimal' }) },
  );
  if (!res.ok) throw new Error(`dbDeleteHermesFeed failed: ${res.status}`);
}

export async function dbListHermesSchedules(householdId: string): Promise<HermesScheduleRow[]> {
  const res = await fetch(
    supabaseRestUrl(`hermes_schedules?household_id=eq.${encodeURIComponent(householdId)}&select=*`),
    { headers: supabaseServiceHeaders() },
  );
  if (!res.ok) throw new Error(`dbListHermesSchedules failed: ${res.status}`);
  return (await res.json()) as HermesScheduleRow[];
}

export async function dbInsertHermesSchedule(row: Omit<HermesScheduleRow, 'id' | 'enabled'> & { enabled?: boolean }): Promise<HermesScheduleRow> {
  const res = await fetch(supabaseRestUrl('hermes_schedules'), {
    method: 'POST',
    headers: supabaseServiceHeaders({ Prefer: 'return=representation' }),
    body: JSON.stringify({ ...row, enabled: row.enabled ?? true }),
  });
  if (!res.ok) throw new Error(`dbInsertHermesSchedule failed: ${res.status}`);
  const rows = (await res.json()) as HermesScheduleRow[];
  if (!rows[0]) throw new Error('dbInsertHermesSchedule returned no row');
  return rows[0];
}

export async function dbDeleteHermesSchedule(householdId: string, id: string): Promise<void> {
  const res = await fetch(
    supabaseRestUrl(`hermes_schedules?household_id=eq.${encodeURIComponent(householdId)}&id=eq.${encodeURIComponent(id)}`),
    { method: 'DELETE', headers: supabaseServiceHeaders({ Prefer: 'return=minimal' }) },
  );
  if (!res.ok) throw new Error(`dbDeleteHermesSchedule failed: ${res.status}`);
}

export async function dbGetHermesPlace(householdId: string): Promise<{ lat: number; lon: number } | null> {
  const res = await fetch(
    supabaseRestUrl(`hermes_places?household_id=eq.${encodeURIComponent(householdId)}&select=lat,lon&limit=1`),
    { headers: supabaseServiceHeaders() },
  );
  if (!res.ok) throw new Error(`dbGetHermesPlace failed: ${res.status}`);
  const rows = (await res.json()) as Array<{ lat: number; lon: number }>;
  if (!rows[0]) return null;
  return { lat: Number(rows[0].lat), lon: Number(rows[0].lon) };
}

export async function dbUpsertHermesPlace(row: HermesPlaceRow): Promise<void> {
  const res = await fetch(supabaseRestUrl('hermes_places?on_conflict=household_id'), {
    method: 'POST',
    headers: supabaseServiceHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`dbUpsertHermesPlace failed: ${res.status}`);
}
