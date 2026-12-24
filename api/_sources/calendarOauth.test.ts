import { describe, expect, it, vi } from 'vitest';
import { collectMemberEvents, listProviderEvents } from './calendarOauth.js';
import { createCalendarSource, type CalendarEventFixture } from './calendarSync.js';
import type { SourcePollContext } from './types.js';

const connection = (id: string, member: string) => ({
  id, household_id: 'hh', owner_member_id: member, provider: 'google_calendar' as const,
  refresh_token: 'x', status: 'ok' as const,
});
const event = (id: string): CalendarEventFixture => ({ id, title: `TEST ${id}`, date: '2026-12-18', provider: 'google_calendar' });

function context(privateMembers: string[] = []): SourcePollContext {
  const members = ['admin', 'teen'].map((id) => ({ id, name: id, role: id === 'admin' ? 'admin' : 'child' }));
  return {
    householdId: 'hh', localDay: '2026-12-14', members, cursors: new Map(),
    memberSettingsById: new Map(members.map((m) => [
      m.id, { email_visibility: 'owner' as const, private_mode: privateMembers.includes(m.id) },
    ])),
  };
}

describe('connected calendars', () => {
  it('files events under the member who connected the calendar and keeps working ones beside a broken one', async () => {
    const groups = await collectMemberEvents(
      [connection('c1', 'teen'), connection('c2', 'teen'), connection('c3', 'admin')],
      async (c) => {
        if (c.id === 'c2') return { events: [], needsReconnect: true };
        if (c.id === 'c3') throw new Error('calendar list 500');
        return { events: [event('soccer')], needsReconnect: false };
      },
    );
    expect(groups).toEqual([{ ownerMemberId: 'teen', events: [event('soccer')], needsReconnect: true }]);

    const results = await createCalendarSource({ listEvents: async () => groups }).poll(context());
    expect(results.map((r) => [r.status, r.ownerMemberId, r.observations.length])).toEqual([
      ['needs_reconnect', 'teen', 0],
      ['ok', 'teen', 1],
    ]);
    expect(results[1].observations[0].ownerMemberId).toBe('teen');
  });

  it('skips private members and people who left the household', async () => {
    const groups = ['teen', 'gone'].map((ownerMemberId) => ({ ownerMemberId, events: [event('x')], needsReconnect: false }));
    const results = await createCalendarSource({ listEvents: async () => groups }).poll(context(['teen']));
    expect(results).toEqual([{ status: 'off', ownerMemberId: null, observations: [] }]);
  });

  it('reports a failure when every connection fails', async () => {
    await expect(collectMemberEvents([connection('c1', 'teen')], async () => { throw new Error('down'); })).rejects.toThrow('down');
  });

  it('sends Google the household zone only when one is set', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({
      items: [{ id: 'g1', summary: 'TEST Recital', start: { dateTime: '2026-12-14T19:00:00-06:00' } }],
    }));
    const events = await listProviderEvents('google_calendar', 'access', '2026-12-14', undefined, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl.mock.calls[0][0]).not.toContain('timeZone=');
    expect(events[0].date).toBe('2026-12-14');
    await listProviderEvents('google_calendar', 'access', '2026-12-14', 'America/Chicago', fetchImpl as unknown as typeof fetch);
    expect(fetchImpl.mock.calls[1][0]).toContain('timeZone=America%2FChicago');
  });

  it('asks Outlook for household time', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ value: [] }));
    await listProviderEvents('outlook_calendar', 'access', '2026-12-14', 'America/Chicago', fetchImpl as unknown as typeof fetch);
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({ Prefer: 'outlook.timezone="America/Chicago"' });
  });
});
