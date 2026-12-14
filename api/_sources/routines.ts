import type { HermesScheduleRow } from './feedsDb.js';
import { dbListHermesSchedules } from './feedsDb.js';
import { trashDue } from './feedParse.js';
import { clipQuote } from './quote.js';
import type { HermesExtractHint } from '../_hermesTypes.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext } from './types.js';

const ROUTINE_KEYS = new Set(['medication', 'maintenance', 'payday']);

function due(row: HermesScheduleRow & { cadence?: string }, localDay: string): boolean {
  if (row.cadence === 'daily') return true;
  return trashDue(localDay, {
    weekday: row.weekday,
    intervalWeeks: row.interval_weeks,
    anchorDate: row.anchor_date,
  });
}

function hint(title: string, quote: string, category: string): HermesExtractHint {
  const safeTitle = clipQuote(title, 120);
  const safeQuote = clipQuote(quote);
  return { action_type: 'addTask', title: safeTitle, quote: safeQuote, confidence: 0.9, amount: null, category, notes: null };
}

export function createRoutinesSource(deps: {
  listSchedules?: (householdId: string) => Promise<Array<HermesScheduleRow & { cadence?: string }>>;
} = {}): SourcePlugin {
  const listSchedules = deps.listSchedules ?? dbListHermesSchedules;
  return {
    key: 'routines',
    label: 'Routines',
    blurb: 'Medication, filter changes, and payday dates you enter in the app.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 500,
    async poll(ctx: SourcePollContext) {
      const owner = ctx.members.find((m) => m.role === 'superadmin' || m.role === 'admin')?.id ?? ctx.members[0]?.id;
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const rows = (await listSchedules(ctx.householdId)).filter((row) => row.enabled && ROUTINE_KEYS.has(row.source_key || ''));
      const observations: RawObservationInput[] = [];
      for (const row of rows) {
        if (!due(row, ctx.localDay)) continue;
        const quote = `${row.title} on ${ctx.localDay}`;
        const built = hint(row.title, quote, row.source_key === 'medication' ? 'Health' : row.source_key === 'payday' ? 'Money' : 'House');
        observations.push({
          householdId: ctx.householdId,
          sourceKey: 'routines',
          ownerMemberId: row.owner_member_id || owner,
          externalId: `routine:${row.id}:${ctx.localDay}`,
          title: built.title,
          body: built.quote,
          link: null,
          visibility: row.source_key === 'medication' ? 'owner' : 'household',
          extractHint: built,
        });
      }
      return [{ status: 'ok', ownerMemberId: owner, observations }];
    },
  };
}

export const routinesSourcePlugin = createRoutinesSource();
