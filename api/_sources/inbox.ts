import {
  dbConsumeHermesPending,
  dbListUnconsumedHermesPending,
} from '../_hermesDb.js';
import type { HermesPendingRow } from '../_hermesTypes.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext, SourcePollResult } from './types.js';

export interface InboxSourceDeps {
  listPending?: (householdId: string) => Promise<HermesPendingRow[]>;
  consume?: (householdId: string, externalId: string) => Promise<void>;
}

function toObservation(row: HermesPendingRow): RawObservationInput {
  return {
    householdId: row.household_id,
    sourceKey: 'inbox',
    ownerMemberId: row.owner_member_id,
    externalId: row.external_id,
    title: row.title,
    body: row.body,
    link: row.link,
    observedAt: row.observed_at,
    visibility: row.visibility,
    sourceType: 'email',
    extractHint: row.extract_hint,
  };
}

export function createInboxSource(deps: InboxSourceDeps = {}): SourcePlugin {
  const listPending = deps.listPending ?? ((householdId: string) => dbListUnconsumedHermesPending(householdId, 'inbox'));
  const consume = deps.consume ?? ((householdId: string, externalId: string) => dbConsumeHermesPending(householdId, 'inbox', externalId));

  return {
    key: 'inbox',
    label: 'Forwarding inbox',
    blurb: 'Bills, renewals, receipts, and invites sent to your household forwarding address.',
    riskCeiling: 'careful',
    perMember: false,
    timeBudgetMs: 2_000,
    async poll(ctx: SourcePollContext): Promise<SourcePollResult[]> {
      const owner = ctx.members.find((m) => m.role === 'superadmin' || m.role === 'admin');
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const rows = await listPending(ctx.householdId);
      const observations = rows
        .filter((row) => {
          const settings = ctx.memberSettingsById.get(row.owner_member_id);
          return !settings?.private_mode;
        })
        .map(toObservation);
      return [{ status: 'ok', ownerMemberId: owner.id, observations }];
    },
    ack(externalId, householdId) {
      return consume(householdId, externalId);
    },
  };
}

export const inboxSourcePlugin = createInboxSource();
