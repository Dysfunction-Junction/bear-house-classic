import { vi } from 'vitest';
import { runHermesNightlyPass, type NightlyDeps } from '../_hermesNightly.js';
import type { HermesActionRow, HermesDigestRow, HermesObservationRow } from '../_hermesTypes.js';
import type { SourcePlugin } from './types.js';

export const PICKUP_MEMBER = { id: 'm-parent-a', name: 'TEST Parent A', role: 'admin' as const };

/**
 * Run one source through the nightly pass with in-memory storage.
 * Classified fixtures must not call the model. The returned digest lines
 * are what the morning card would show.
 */
export async function runSourceThroughNightly(plugin: SourcePlugin, deps: Partial<NightlyDeps> = {}) {
  let obsSeq = 0;
  const digests: Array<Omit<HermesDigestRow, 'id' | 'created_at'>> = [];
  const actions: HermesActionRow[] = [];
  const store = new Map<string, Record<string, unknown>[]>();
  const callModel = vi.fn(async () => {
    throw new Error('classified fixture must not call the model');
  });

  const nightlyDeps: NightlyDeps = {
    getSettings: async () => null,
    getMemberSettings: async () => [],
    getMembers: async () => [PICKUP_MEMBER],
    getRun: async () => null,
    upsertRun: async (row) => ({
      ...row,
      id: 'run-test',
      started_at: row.started_at ?? new Date().toISOString(),
    }),
    upsertSource: async () => null,
    upsertDigest: async (row) => {
      digests.push(row);
      return { ...row, id: `dig-${digests.length}`, created_at: new Date().toISOString() };
    },
    getSourceCircuit: async () => null,
    upsertSourceCircuit: async () => {},
    getCursor: async () => null,
    upsertCursor: async () => {},
    plugins: [plugin],
    now: () => Date.parse('2026-12-14T06:37:00Z'),
    ingestDeps: {
      insertObservation: async (input) => {
        obsSeq += 1;
        const row: HermesObservationRow = {
          id: `obs-${obsSeq}`,
          household_id: input.household_id,
          source_key: input.source_key,
          owner_member_id: input.owner_member_id,
          visibility: input.visibility,
          external_id: input.external_id,
          title: input.title,
          body: input.body,
          link: input.link,
          observed_at: input.observed_at ?? '2026-12-14T06:37:00Z',
          raw_purged_at: null,
          created_at: '2026-12-14T06:37:00Z',
          extract_hint: input.extract_hint ?? null,
        };
        return { row, created: true };
      },
      getMemberEmailVisibility: async () => 'owner',
    },
    extractDeps: {
      purgeRaw: async () => {},
      routerDeps: {
        callModel,
        getDailyTokenUsage: async () => 0,
        getCircuit: async () => null,
        insertModelCall: async () => {},
      },
    },
    applyDeps: {
      dbGetKey: async (key) => store.get(key) ?? [],
      upsertItem: async (_householdId, key, item) => {
        const next = [...(store.get(key) ?? []), item];
        store.set(key, next);
        return next;
      },
      insertAction: async (row) => {
        const saved: HermesActionRow = {
          ...row,
          id: `act-${actions.length + 1}`,
          created_at: '2026-12-14T06:37:00Z',
          updated_at: '2026-12-14T06:37:00Z',
        };
        actions.push(saved);
        return saved;
      },
      updateAction: async () => null,
      insertSharedList: async () => {},
      addActivity: async () => {},
    },
    ...deps,
  };

  const result = await runHermesNightlyPass('hh-test', {}, nightlyDeps);
  return { result, digests, actions, callModel, store };
}
