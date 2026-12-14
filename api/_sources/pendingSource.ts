import { dbConsumeHermesPending, dbListUnconsumedHermesPending } from '../_hermesDb.js';
import type { HermesPendingRow } from '../_hermesTypes.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext, SourcePollResult, SourceRiskCeiling } from './types.js';

export function pendingToObservation(row: HermesPendingRow, sourceKey: string): RawObservationInput {
  return {
    householdId: row.household_id,
    sourceKey,
    ownerMemberId: row.owner_member_id,
    externalId: row.external_id,
    title: row.title,
    body: row.body,
    link: row.link,
    observedAt: row.observed_at,
    visibility: row.visibility,
    sourceType: 'other',
    extractHint: row.extract_hint,
  };
}

export function createPendingSource(opts: {
  key: string;
  label: string;
  blurb: string;
  riskCeiling: SourceRiskCeiling;
  listPending?: (householdId: string) => Promise<HermesPendingRow[]>;
  consume?: (householdId: string, externalId: string) => Promise<void>;
}): SourcePlugin {
  const listPending = opts.listPending ?? ((householdId: string) => dbListUnconsumedHermesPending(householdId, opts.key));
  const consume = opts.consume ?? ((householdId: string, externalId: string) => dbConsumeHermesPending(householdId, opts.key, externalId));
  return {
    key: opts.key,
    label: opts.label,
    blurb: opts.blurb,
    riskCeiling: opts.riskCeiling,
    perMember: false,
    timeBudgetMs: 1_500,
    async poll(ctx: SourcePollContext): Promise<SourcePollResult[]> {
      const owner = ctx.members.find((m) => m.role === 'superadmin' || m.role === 'admin') ?? ctx.members[0];
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const rows = await listPending(ctx.householdId);
      const observations = rows
        .filter((row) => !ctx.memberSettingsById.get(row.owner_member_id)?.private_mode)
        .map((row) => pendingToObservation(row, opts.key));
      return [{ status: 'ok', ownerMemberId: owner.id, observations }];
    },
    ack(externalId, householdId) {
      return consume(householdId, externalId);
    },
  };
}
