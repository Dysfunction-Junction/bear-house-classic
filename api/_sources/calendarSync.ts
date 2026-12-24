import type { HermesExtractHint } from '../_hermesTypes.js';
import { clipQuote } from './quote.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext, SourcePollResult } from './types.js';

export interface CalendarEventFixture {
  id: string;
  title: string;
  date: string;
  provider: 'google_calendar' | 'outlook_calendar';
}

/** Events from the calendars one household member connected. */
export interface MemberCalendarEvents {
  ownerMemberId: string;
  events: CalendarEventFixture[];
  needsReconnect: boolean;
}

function withinTwoWeeks(date: string, localDay: string): boolean {
  const event = Date.parse(`${date}T12:00:00Z`);
  const today = Date.parse(`${localDay}T12:00:00Z`);
  if (!Number.isFinite(event) || !Number.isFinite(today)) return false;
  const delta = (event - today) / 86_400_000;
  return delta >= -1 && delta <= 14;
}

export function createCalendarSource(deps: {
  listEvents?: (ctx: SourcePollContext) => Promise<MemberCalendarEvents[]>;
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
      const groups = await deps.listEvents(ctx);
      const results: SourcePollResult[] = [];
      for (const { ownerMemberId, events, needsReconnect } of groups) {
        if (!ctx.members.some((m) => m.id === ownerMemberId)) continue;
        if (ctx.memberSettingsById.get(ownerMemberId)?.private_mode) continue;
        // One broken connection must not hide the member's other calendars.
        if (needsReconnect) results.push({ status: 'needs_reconnect', ownerMemberId, observations: [] });
        results.push({ status: 'ok', ownerMemberId, observations: toObservations(ctx, ownerMemberId, events) });
      }
      return results.length ? results : [{ status: 'off', ownerMemberId: null, observations: [] }];
    },
  };
}

function toObservations(
  ctx: SourcePollContext,
  ownerMemberId: string,
  events: CalendarEventFixture[],
): RawObservationInput[] {
  return events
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
        ownerMemberId,
        externalId: `${event.provider}:${event.id}`,
        title: hint.title,
        body: quote,
        link: null,
        visibility: 'owner' as const,
        extractHint: hint,
      };
    });
}

export const calendarSourcePlugin = createCalendarSource();
