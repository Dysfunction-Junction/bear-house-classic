import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HermesChatRunRow } from './_hermesTypes';

const insertRun = vi.fn();
const getRun = vi.fn();
const updateRun = vi.fn();

vi.mock('./_hermesDb.js', () => ({
  dbInsertHermesChatRun: (...args: unknown[]) => insertRun(...args),
  dbGetHermesChatRun: (...args: unknown[]) => getRun(...args),
  dbUpdateHermesChatRun: (...args: unknown[]) => updateRun(...args),
}));

const { createHermesChatRun, transitionHermesChatRun } = await import('./_hermesRuns');

const caller = { householdId: 'house-a', memberId: 'member-a', role: 'admin' };

function run(overrides: Partial<HermesChatRunRow> = {}): HermesChatRunRow {
  return {
    id: 'run-1',
    household_id: 'house-a',
    owner_member_id: 'member-a',
    visibility: 'owner',
    goal: 'Plan dinner',
    status: 'active',
    wait_reason: null,
    current_step: 0,
    pending_work: [],
    blocker: null,
    resume_after: null,
    iteration_count: 0,
    tool_call_count: 0,
    last_error: null,
    created_at: '2026-12-10T18:00:00.000Z',
    updated_at: '2026-12-10T18:00:00.000Z',
    completed_at: null,
    ...overrides,
  };
}

describe('Hermes chat runs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a run only from trusted caller identity', async () => {
    insertRun.mockResolvedValue(run());
    await createHermesChatRun({ caller, goal: '  Plan dinner  ' });
    expect(insertRun).toHaveBeenCalledWith(expect.objectContaining({
      household_id: 'house-a',
      owner_member_id: 'member-a',
      visibility: 'owner',
      goal: 'Plan dinner',
      status: 'active',
    }));
  });

  it('rejects empty and oversized goals', async () => {
    await expect(createHermesChatRun({ caller, goal: '   ' })).rejects.toThrow('1..4000');
    await expect(createHermesChatRun({ caller, goal: 'x'.repeat(4001) })).rejects.toThrow('1..4000');
    expect(insertRun).not.toHaveBeenCalled();
  });

  it('does not let a child create a run others can see', async () => {
    await expect(createHermesChatRun({ caller: { ...caller, role: 'child' }, goal: 'X', visibility: 'household' }))
      .rejects.toThrow('owner-visible');
    expect(insertRun).not.toHaveBeenCalled();
  });

  it('requires a reason when entering waiting state', async () => {
    getRun.mockResolvedValue(run());
    await expect(transitionHermesChatRun({ caller, runId: 'run-1', status: 'waiting' }))
      .rejects.toThrow('Waiting runs require a wait reason');
  });

  it('prevents another member from changing the run', async () => {
    getRun.mockResolvedValue(run({ owner_member_id: 'member-other' }));
    await expect(transitionHermesChatRun({ caller, runId: 'run-1', status: 'failed', lastError: 'x' }))
      .rejects.toThrow('owner mismatch');
    expect(updateRun).not.toHaveBeenCalled();
  });

  it('fails when the run is not in the caller household', async () => {
    getRun.mockResolvedValue(null);
    await expect(transitionHermesChatRun({ caller, runId: 'run-1', status: 'failed' }))
      .rejects.toThrow('not found');
    expect(getRun).toHaveBeenCalledWith('house-a', 'run-1');
  });

  it('prevents a finished run from being resumed', async () => {
    getRun.mockResolvedValue(run({ status: 'completed', completed_at: '2026-12-10T18:30:00.000Z' }));
    await expect(transitionHermesChatRun({ caller, runId: 'run-1', status: 'active' }))
      .rejects.toThrow('Invalid run transition');
  });

  it('updates only if the status has not changed since it was read', async () => {
    getRun.mockResolvedValue(run());
    updateRun.mockResolvedValue(null);
    await expect(transitionHermesChatRun({ caller, runId: 'run-1', status: 'completed' }))
      .rejects.toThrow('updated no row');
    expect(updateRun).toHaveBeenCalledWith(
      'house-a',
      'run-1',
      expect.objectContaining({ status: 'completed', completed_at: expect.any(String) }),
      'active',
    );
  });
});

describe('canMemberSeeChatRun & buildChatRunSummaries', () => {
  it('enforces owner, parents, and household visibility', async () => {
    const { canMemberSeeChatRun } = await import('./_hermesRuns');
    expect(canMemberSeeChatRun({ id: 'm1', role: 'admin' }, { owner_member_id: 'm1', visibility: 'owner' })).toBe(true);
    expect(canMemberSeeChatRun({ id: 'm2', role: 'superadmin' }, { owner_member_id: 'm1', visibility: 'owner' })).toBe(false);
    expect(canMemberSeeChatRun({ id: 'm2', role: 'admin' }, { owner_member_id: 'm1', visibility: 'parents' })).toBe(true);
    expect(canMemberSeeChatRun({ id: 'c1', role: 'child' }, { owner_member_id: 'm1', visibility: 'parents' })).toBe(false);
    expect(canMemberSeeChatRun({ id: 'c1', role: 'child' }, { owner_member_id: 'm1', visibility: 'household' })).toBe(true);
  });

  it('builds facts-only summaries with accurate undoable flags', async () => {
    const { buildChatRunSummaries } = await import('./_hermesRuns');
    const runs = [
      {
        id: 'run-1',
        household_id: 'hh-1',
        owner_member_id: 'm1',
        visibility: 'owner' as const,
        goal: 'Add milk',
        status: 'completed' as const,
        wait_reason: null,
        current_step: 1,
        pending_work: [],
        blocker: null,
        resume_after: null,
        iteration_count: 1,
        tool_call_count: 1,
        last_error: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:01Z',
        completed_at: '2026-12-14T00:00:01Z',
      },
    ];
    const steps = [
      {
        id: 'step-1',
        run_id: 'run-1',
        household_id: 'hh-1',
        owner_member_id: 'm1',
        step_index: 0,
        attempt: 1,
        idempotency_key: 'k1',
        tool_name: 'addShopping',
        tool_input: { name: 'Milk' },
        status: 'verified' as const,
        action_id: 'act-1',
        result: { ok: true },
        error_code: null,
        error_message: null,
        started_at: '2026-12-14T00:00:00Z',
        finished_at: '2026-12-14T00:00:01Z',
        created_at: '2026-12-14T00:00:00Z',
      },
    ];
    const actionsById = new Map([
      [
        'act-1',
        {
          id: 'act-1',
          household_id: 'hh-1',
          owner_member_id: 'm1',
          run_id: null,
          observation_id: null,
          visibility: 'owner' as const,
          shared_at: null,
          shared_by: null,
          action_type: 'addShopping',
          decision: 'auto' as const,
          confidence: null,
          payload: { name: 'Milk' },
          evidence: { origin: 'hermes_chat' },
          undo_payload: { targetKey: 'familyos_shopping', itemId: 's1', mode: 'remove', previousItem: null },
          target_key: 'familyos_shopping',
          target_item_id: 's1',
          verified: true,
          created_at: '2026-12-14T00:00:00Z',
          updated_at: '2026-12-14T00:00:01Z',
        },
      ],
    ]);
    const memberSettings = {
      emailVisibility: 'private' as const,
      morningPush: false,
      morningPushLocalTime: '07:30',
      privateMode: false,
      onDeviceUnsure: 'ask' as const,
      rawEmailRetention: 'none' as const,
      ownPageAccess: false,
    };

    const summaries = buildChatRunSummaries(runs, steps, actionsById, { id: 'm1', role: 'admin' }, memberSettings);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].steps[0]).toMatchObject({
      toolName: 'addShopping',
      status: 'verified',
      actionId: 'act-1',
      undoable: true,
    });
    expect(summaries[0]).not.toHaveProperty('reasoning');

    // The run is shared, its action is not: another member sees the step without its contents.
    const shared = buildChatRunSummaries(
      [{ ...runs[0], visibility: 'household' as const }], steps,
      new Map([...actionsById].map(([id, action]) => [id, { ...action, visibility: 'owner' as const }])),
      { id: 'm2', role: 'child' }, memberSettings,
    );
    expect(shared[0].steps[0]).toMatchObject({ toolName: 'addShopping', label: null, targetKey: null, targetItemId: null, undoable: false });
    const missing = buildChatRunSummaries([{ ...runs[0], visibility: 'household' as const }], steps, new Map(), { id: 'm2', role: 'child' }, memberSettings);
    expect(missing[0].steps[0].label).toBeNull();
  });
});
