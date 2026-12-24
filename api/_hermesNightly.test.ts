import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  orderHouseholdsForNightlyPass,
  runHermesNightlyPass,
  type NightlyDeps,
} from './_hermesNightly.js';
import type { HermesDigestRow, HermesObservationRow, HermesRunRow } from './_hermesTypes.js';

const root = resolve(import.meta.dirname, '..');

function makeDeps(overrides: Partial<NightlyDeps> = {}) {
  const runs = new Map<string, HermesRunRow>();
  const sources: unknown[] = [];
  const digests: Array<Omit<HermesDigestRow, 'id' | 'created_at'>> = [];

  const deps: NightlyDeps = {
    getSettings: async () => null,
    getMemberSettings: async () => [],
    getMembers: async () => [{ id: 'm-parent-a', name: 'TEST Parent A', role: 'admin' }],
    getRun: async (hh, day) => runs.get(`${hh}:${day}`) ?? null,
    upsertRun: async (row) => {
      const saved: HermesRunRow = {
        ...row,
        id: 'run-1',
        started_at: row.started_at ?? new Date().toISOString(),
      };
      runs.set(`${row.household_id}:${row.local_day}`, saved);
      return saved;
    },
    upsertSource: async (row) => {
      sources.push(row);
      return null;
    },
    upsertDigest: async (row) => {
      digests.push(row);
      return { ...row, id: `dig-${digests.length}`, created_at: new Date().toISOString() };
    },
    plugins: [],
    getSourceCircuit: async () => null,
    upsertSourceCircuit: async () => {},
    getCursor: async () => null,
    upsertCursor: async () => {},
    now: () => Date.parse('2026-12-08T06:00:00Z'),
    ...overrides,
  };

  return { deps, runs, sources, digests };
}

describe('PR 9: Nightly pass (A9, A12, A19)', () => {
  it('A9: running the nightly pass twice for the same day exits early on the 2nd run with 1 hermes_runs row', async () => {
    const poll = vi.fn(async () => []);
    const { deps, runs } = makeDeps({
      plugins: [
        {
          key: 'test_src',
          label: 'TEST Source',
          blurb: 'TEST',
          riskCeiling: 'micro',
          perMember: false,
          poll,
        },
      ],
    });

    const first = await runHermesNightlyPass('hh-1', {}, deps);
    expect(first.status).toBe('ok');
    expect(poll).toHaveBeenCalledTimes(1);
    expect(runs.size).toBe(1);

    const second = await runHermesNightlyPass('hh-1', {}, deps);
    expect(second.status).toBe('skipped');
    expect(second.skippedReason).toBe('already_ran');
    expect(poll).toHaveBeenCalledTimes(1);
    expect(runs.size).toBe(1);
  });

  it('A12: revoked Gmail token sets source needs_reconnect, adds Reconnect email line, and marks run partial', async () => {
    const { deps, sources, digests } = makeDeps({
      plugins: [
        {
          key: 'gmail',
          label: 'Email (Gmail)',
          blurb: 'Gmail',
          riskCeiling: 'standard',
          perMember: true,
          poll: async () => [
            { status: 'needs_reconnect', ownerMemberId: 'm-parent-a', observations: [] },
          ],
        },
      ],
    });

    const res = await runHermesNightlyPass('hh-1', {}, deps);
    expect(res.status).toBe('partial');
    expect(sources).toHaveLength(1);
    expect((sources[0] as { status: string }).status).toBe('needs_reconnect');
    expect(digests).toHaveLength(1);
    expect(digests[0].lines).toEqual([{ kind: 'reconnect', text: 'Reconnect email' }]);
  });

  it('extracts newly ingested observations even when the run is partial', async () => {
    const observation: HermesObservationRow = {
      id: 'obs-1',
      household_id: 'hh-1',
      source_key: 'test_src',
      owner_member_id: 'm-parent-a',
      visibility: 'owner',
      external_id: 'external-1',
      title: 'Soccer practice',
      body: 'Soccer practice is planned for Friday.',
      link: null,
      observed_at: '2026-12-08T05:00:00Z',
      raw_purged_at: null,
      created_at: '2026-12-08T05:00:00Z',
    };
    const callModel = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('OBSERVATION_ID: obs-1');
      return { text: '{"items":[]}', usage: null, tokenSource: 'estimated' as const, status: 'ok' as const };
    });
    const { deps } = makeDeps({
      plugins: [
        {
          key: 'gmail',
          label: 'Email (Gmail)',
          blurb: 'Gmail',
          riskCeiling: 'standard',
          perMember: true,
          poll: async () => [
            { status: 'needs_reconnect', ownerMemberId: 'm-parent-a', observations: [] },
          ],
        },
        {
          key: 'test_src',
          label: 'TEST Source',
          blurb: 'TEST',
          riskCeiling: 'micro',
          perMember: false,
          poll: async () => [{
            status: 'ok',
            ownerMemberId: null,
            observations: [{
              householdId: 'hh-1',
              sourceKey: 'test_src',
              ownerMemberId: 'm-parent-a',
              externalId: 'external-1',
              title: observation.title,
              body: observation.body,
              link: null,
            }],
          }],
        },
      ],
      ingestDeps: {
        insertObservation: async () => ({ row: observation, created: true }),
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
    });

    const result = await runHermesNightlyPass('hh-1', {}, deps);

    expect(result.status).toBe('partial');
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  describe('a queued note that a pass did not finish', () => {
    const queued = {
      householdId: 'hh-1', sourceKey: 'share', ownerMemberId: 'm-parent-a', externalId: 'note-1',
      title: 'TEST Note', body: 'TEST Note about Friday.', link: null,
    };
    const row = (patch: Partial<HermesObservationRow> = {}): HermesObservationRow => ({
      id: 'obs-1', household_id: 'hh-1', source_key: 'share', owner_member_id: 'm-parent-a', visibility: 'owner',
      external_id: 'note-1', title: queued.title, body: queued.body, link: null,
      observed_at: '2026-12-08T05:00:00Z', raw_purged_at: null, created_at: '2026-12-08T05:00:00Z', ...patch,
    });
    async function pass(opts: {
      created: boolean; row?: HermesObservationRow; modelStatus?: 'ok' | 'error'; acted?: string[] | Error;
    }) {
      const ack = vi.fn(async () => {});
      const callModel = vi.fn(async (_prompt: string) => ({
        text: opts.modelStatus === 'error' ? '' : '{"items":[]}', usage: null,
        tokenSource: 'estimated' as const, status: opts.modelStatus ?? ('ok' as const),
      }));
      const { deps } = makeDeps({
        plugins: [{
          key: 'share', label: 'TEST', blurb: 'TEST', riskCeiling: 'micro', perMember: false, ack,
          poll: async () => [{ status: 'ok', ownerMemberId: null, observations: [queued] }],
        }],
        listActedObservationIds: async () => {
          if (opts.acted instanceof Error) throw opts.acted;
          return opts.acted ?? [];
        },
        ingestDeps: { insertObservation: async () => ({ row: opts.row ?? row(), created: opts.created }) },
        extractDeps: {
          purgeRaw: async () => {},
          routerDeps: { callModel: callModel as never, getDailyTokenUsage: async () => 0, getCircuit: async () => null, upsertCircuit: async () => {}, insertModelCall: async () => {} } as never,
        },
      });
      return { result: await runHermesNightlyPass('hh-1', {}, deps), ack, callModel };
    }

    it('leaves the queue only after extraction', async () => {
      const done = await pass({ created: true });
      expect(done.ack).toHaveBeenCalledTimes(1);
      expect(done.result.status).toBe('ok');

      const failed = await pass({ created: true, modelStatus: 'error' });
      expect(failed.callModel).toHaveBeenCalled();
      expect(failed.ack).not.toHaveBeenCalled();
      expect(failed.result.status).toBe('partial');
    });

    it('is extracted on the next pass, from the queue copy when the raw text was purged', async () => {
      const purged = row({ title: null, body: null, raw_purged_at: '2026-12-07T06:00:00Z' });
      const { ack, callModel, result } = await pass({ created: false, row: purged });
      expect(callModel.mock.calls[0][0]).toContain('TEST Note about Friday.');
      expect(ack).toHaveBeenCalledTimes(1);
      expect(result.observationsIngested).toBe(0);
    });

    it('is not extracted twice when it already produced an action', async () => {
      const { ack, callModel } = await pass({ created: false, acted: ['obs-1'] });
      expect(callModel).not.toHaveBeenCalled();
      expect(ack).toHaveBeenCalledTimes(1);
    });

    it('is given up after three days so it cannot block newer notes', async () => {
      const { ack, callModel } = await pass({ created: false, row: row({ created_at: '2026-12-04T05:00:00Z' }) });
      expect(callModel).not.toHaveBeenCalled();
      expect(ack).toHaveBeenCalledTimes(1);
    });

    it('waits when it is unknown whether it already produced an action', async () => {
      const { ack, callModel, result } = await pass({ created: false, acted: new Error('down') });
      expect(callModel).not.toHaveBeenCalled();
      expect(ack).not.toHaveBeenCalled();
      expect(result.status).toBe('partial');
    });
  });

  describe('applying items', () => {
    const START = Date.parse('2026-12-08T06:00:00Z');
    /** Feed items with server-built hints. No model is involved. */
    async function pass(opts: {
      titles: string[]; ha?: boolean; ack?: boolean; failOn?: string; readFailsFor?: number; stopAfter?: number; tasks?: unknown[];
    }) {
      let clock = START;
      let reads = 0;
      const saved: string[] = [];
      const undo: unknown[] = [];
      const purged: string[] = [];
      const acked: string[] = [];
      const callModel = vi.fn();
      const key = opts.ha ? 'ha' : 'ics';
      const store = new Map<string, Array<Record<string, unknown>>>([['household_tasks', (opts.tasks ?? []) as never]]);
      const { deps } = makeDeps({
        now: () => clock,
        plugins: [{
          key, label: 'TEST', blurb: 'TEST', riskCeiling: 'micro', perMember: false,
          ...(opts.ack ? { ack: async (id: string) => { acked.push(id); } } : {}),
          poll: async () => [{
            status: 'ok', ownerMemberId: null,
            observations: opts.titles.map((title) => ({
              householdId: 'hh-1', sourceKey: key, ownerMemberId: 'm-parent-a', externalId: `${key}:${title}`, title, body: title, link: null,
            })),
          }],
        }],
        ingestDeps: {
          insertObservation: async ({ title }: { title: string }) => ({
            created: true,
            row: {
              id: `obs-${title}`, household_id: 'hh-1', source_key: key, owner_member_id: 'm-parent-a',
              visibility: 'household', external_id: `${key}:${title}`, title, body: title,
              link: null, observed_at: '2026-12-08T05:00:00Z', raw_purged_at: null, created_at: '2026-12-08T05:00:00Z',
              extract_hint: { action_type: 'addTask', title, quote: title, confidence: 0.9 },
            },
          }),
        } as never,
        extractDeps: { purgeRaw: async (id) => { purged.push(id); }, routerDeps: { callModel } as never },
        applyDeps: {
          dbGetKey: async (k) => {
            if (reads++ < (opts.readFailsFor ?? 0)) throw new Error('read failed');
            return store.get(k) ?? [];
          },
          upsertItem: async (_h, k, item) => { store.set(k, [...(store.get(k) ?? []), item]); return []; },
          insertAction: async (action) => {
            const title = String((action.payload as { title: string }).title);
            if (title === opts.failOn) throw new Error('insert failed');
            saved.push(title);
            undo.push(action.undo_payload);
            if (saved.length === opts.stopAfter) clock = START + 3_600_000;
            return { ...action, id: `act-${title}`, created_at: '', updated_at: '' } as never;
          },
        },
      });
      return { result: await runHermesNightlyPass('hh-1', {}, deps), saved, purged, acked, undo, tasks: store.get('household_tasks') ?? [] };
    }

    it('keeps the raw text of a feed item it had no time to save, so the next pass can', async () => {
      const { result, saved, purged } = await pass({ titles: ['TEST Soccer', 'TEST Dentist'], stopAfter: 1 });
      expect(saved).toEqual(['TEST Soccer']);
      expect(purged).toEqual(['obs-TEST Soccer']);
      expect(result.status).toBe('partial');
    });

    it('carries on after one failed save and does not queue it for a duplicate', async () => {
      const { result, saved, acked } = await pass({
        titles: ['TEST Soccer', 'TEST Dentist', 'TEST Library'], failOn: 'TEST Dentist', ack: true,
      });
      expect(saved).toEqual(['TEST Soccer', 'TEST Library']);
      expect(acked).toHaveLength(3);
      expect(result.status).toBe('partial');
      expect(result.digestsCreated).toBe(1);
    });

    it('keeps an item queued when its save failed before anything was written', async () => {
      const { saved, acked, purged, result } = await pass({ titles: ['TEST Soccer', 'TEST Dentist'], ack: true, readFailsFor: 1 });
      expect(saved).toEqual(['TEST Dentist']);
      expect(acked).toEqual(['ics:TEST Dentist']);
      expect(purged).toContain('obs-TEST Dentist');
      expect(result.status).toBe('partial');
    });

    it('shows a Home Assistant alert in the morning without adding its task twice', async () => {
      const { result, saved, acked, undo, tasks } = await pass({
        titles: ['Check leak at Kitchen', 'Close door'], ha: true, ack: true,
        tasks: [{ id: 't1', text: 'Check leak at Kitchen', completed: false }, { id: 't2', text: 'Close door', completed: true }],
      });
      expect(saved).toEqual(['Check leak at Kitchen']);
      expect(tasks).toHaveLength(2);
      expect(undo).toMatchObject([{ itemId: 't1', mode: 'remove' }]);
      expect(result.digestsCreated).toBe(1);
      expect(acked).toHaveLength(2);
    });
  });

  it('orders resume_first households first on the next night', () => {
    expect(orderHouseholdsForNightlyPass(['hh-1', 'hh-2', 'hh-3'], ['hh-3'])).toEqual([
      'hh-3',
      'hh-1',
      'hh-2',
    ]);
  });

  it('A19: vercel.json cron list is unchanged (4 crons, no new cron added)', () => {
    const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    expect(vercel.crons).toEqual([
      { path: '/api/health-check', schedule: '0 7 * * *' },
      { path: '/api/preempt-refresh', schedule: '0 4 1 * *' },
      { path: '/api/finance-sync', schedule: '0 6 * * *' },
      { path: '/api/hermes-feedback', schedule: '0 13 * * 0' },
    ]);
  });
});

describe('a failed nightly pass leaves a trace', () => {
  it('returns error as before and logs the reason with the run ID', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps } = makeDeps({ getMembers: async () => { throw new Error('members offline'); } });
    const res = await runHermesNightlyPass('hh-1', {}, deps);
    const lines = error.mock.calls.map(([line]) => JSON.parse(String(line)));
    error.mockRestore();
    expect(res.status).toBe('error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ route: 'hermes-nightly', op: 'pass', message: 'members offline', runId: 'run-1' });
  });
});

describe('a source that fails in the nightly pass leaves a trace', () => {
  it('logs the poll failure and the circuit failure, and still finishes', async () => {
    const lines: Record<string, unknown>[] = [];
    const record = (line: unknown) => { lines.push(JSON.parse(String(line))); };
    const spies = [
      vi.spyOn(console, 'warn').mockImplementation(record),
      vi.spyOn(console, 'error').mockImplementation(record),
    ];
    const { deps } = makeDeps({
      plugins: [{
        key: 'test_src', label: 'TEST', blurb: 'TEST', riskCeiling: 'micro', perMember: false,
        poll: async () => { throw new Error('feed offline'); },
      }],
      upsertSourceCircuit: async () => { throw new Error('db offline'); },
    });
    const res = await runHermesNightlyPass('hh-1', {}, deps);
    spies.forEach((s) => s.mockRestore());
    expect(res.status).toBe('partial');
    expect(lines.map((l) => [l.op, l.source])).toEqual([['poll', 'test_src'], ['openCircuit', 'test_src']]);
  });
});
