import type { HermesExtractHint } from '../_hermesTypes.js';
import { clipQuote } from './quote.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext } from './types.js';

export interface CalendarEventFixture {
  id: string;
  title: string;
  date: string;
  provider: 'google_calendar' | 'outlook_calendar';
}

function withinTwoWeeks(date: string, localDay: string): boolean {
  const event = Date.parse(`${date}T12:00:00Z`);
  const today = Date.parse(`${localDay}T12:00:00Z`);
  if (!Number.isFinite(event) || !Number.isFinite(today)) return false;
  const delta = (event - today) / 86_400_000;
  return delta >= -1 && delta <= 14;
}

export function createCalendarSource(deps: {
  listEvents?: (ctx: SourcePollContext) => Promise<{ events: CalendarEventFixture[]; needsReconnect: boolean }>;
} = {}): SourcePlugin {
  return {
    key: 'calendars_oauth',
    label: 'Google and Outlook',
    blurb: 'Read-only events from a Google or Outlook calendar you connect.',
    riskCeiling: 'standard',
    perMember: true,
    timeBudgetMs: 3_000,
    async poll(ctx) {
      if (!deps.listEvents) {
        const { listConnectedCalendarEvents } = await import('./calendarOauth.js');
        return listConnectedCalendarEvents(ctx);
      }
      const owner = ctx.members.find((m) => m.role === 'superadmin' || m.role === 'admin') ?? ctx.members[0];
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const { events, needsReconnect } = await deps.listEvents(ctx);
      if (needsReconnect) return [{ status: 'needs_reconnect', ownerMemberId: owner.id, observations: [] }];
      const observations: RawObservationInput[] = events
        .filter((event) => withinTwoWeeks(event.date, ctx.localDay))
        .map((event) => {
          const quote = clipQuote(`${event.title} on ${event.date}`);
          const hint: HermesExtractHint = {
            action_type: 'addAppointment',
            title: clipQuote(event.title, 120),
            quote,
            confidence: 0.9,
            amount: null,
            category: 'Calendar',
            notes: event.provider,
          };
          return {
            householdId: ctx.householdId,
            sourceKey: 'calendars_oauth',
            ownerMemberId: owner.id,
            externalId: `${event.provider}:${event.id}`,
            title: hint.title,
            body: quote,
            link: null,
            visibility: 'owner' as const,
            extractHint: hint,
          };
        });
      return [{ status: 'ok', ownerMemberId: owner.id, observations }];
    },
  };
}

export const calendarSourcePlugin = createCalendarSource();
