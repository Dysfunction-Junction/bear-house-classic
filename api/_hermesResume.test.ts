import { describe, expect, it, vi } from 'vitest';
import { undoHermesAction } from './_hermesApply.js';
import { approveChatProposal, rejectChatProposal, type ChatProposalDeps } from './_hermesResume.js';
import type { HermesActionRow, HermesChatRunRow, HermesRunStepRow } from './_hermesTypes.js';

const adminCaller = {
  householdId: 'hh-1',
  memberId: 'm-admin',
  memberName: 'Alex',
  role: 'admin',
  canControlDevices: true,
};

const childCaller = {
  householdId: 'hh-1',
  memberId: 'm-child',
  memberName: 'Sam',
  role: 'child',
  canControlDevices: false,
};

function makeProposal(overrides: Partial<HermesActionRow> = {}): HermesActionRow {
  return {
    id: 'act-prop-1',
    household_id: 'hh-1',
    owner_member_id: 'm-admin',
    run_id: null,
    observation_id: null,
    visibility: 'owner',
    shared_at: null,
    shared_by: null,
    action_type: 'addBill',
    decision: 'proposal',
    confidence: null,
    verified: false,
    payload: { name: 'Electric', amount: 120, dueDate: '2026-12-20' },
    undo_payload: null,
    evidence: { origin: 'hermes_chat' },
    target_key: null,
    target_item_id: null,
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-14T10:00:00Z',
    ...overrides,
  };
}

function makeStep(overrides: Partial<HermesRunStepRow> = {}): HermesRunStepRow {
  return {
    id: 'step-1',
    run_id: 'run-1',
    household_id: 'hh-1',
    owner_member_id: 'm-admin',
    step_index: 0,
    attempt: 1,
    idempotency_key: 'k-1',
    tool_name: 'addBill',
    tool_input: { name: 'Electric', amount: 120 },
    status: 'awaiting_approval',
    action_id: 'act-prop-1',
    result: null,
    error_code: null,
    error_message: null,
    started_at: '2026-12-14T10:00:00Z',
    finished_at: null,
    created_at: '2026-12-14T10:00:00Z',
    ...overrides,
  };
}

function makeRun(overrides: Partial<HermesChatRunRow> = {}): HermesChatRunRow {
  return {
    id: 'run-1',
    household_id: 'hh-1',
    owner_member_id: 'm-admin',
    visibility: 'owner',
    goal: 'Add electric bill',
    status: 'waiting',
    wait_reason: 'approval',
    current_step: 1,
    pending_work: [],
    blocker: { type: 'approval', actionIds: ['act-prop-1'] },
    resume_after: null,
    iteration_count: 1,
    tool_call_count: 1,
    last_error: null,
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-14T10:00:00Z',
    completed_at: null,
    ...overrides,
  };
}

describe('approveChatProposal & rejectChatProposal (Increment 5)', () => {
  it('approves addBill proposal, verifies write, marks step verified, and completes waiting run', async () => {
    const bills: Record<string, unknown>[] = [];
    let action = makeProposal();
    const step = makeStep();
    let run = makeRun();

    const deps: ChatProposalDeps = {
      dbGetKey: async () => bills,
      upsertItem: async (_hh, _key, item) => {
        bills.unshift(item);
        return bills;
      },
      removeItem: async () => bills,
      updateAction: async (_id, patch) => {
        action = { ...action, ...patch };
        return action;
      },
      getStepByActionId: async () => step,
      getChatRun: async () => run,
      listRunSteps: async () => [step],
      updateStep: async (_hh, _id, patch) => ({ ...step, ...patch }),
      transitionRun: async ({ status, blocker }) => {
        run = { ...run, status, blocker: blocker ?? null };
        return run;
      },
      addActivity: vi.fn(async () => {}),
      generateId: () => 'bill-1',
      now: () => Date.parse('2026-12-14T10:05:00Z'),
    };

    const res = await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action }, deps);
    expect(res.status).toBe(200);
    if (res.status === 200) {
      expect(res.action.decision).toBe('approved');
      expect(res.action.verified).toBe(true);
      expect(res.action.target_key).toBe('familyos_bills');
      expect(res.action.target_item_id).toBe('bill-1');
    }
    expect(bills).toHaveLength(1);
    expect(run.status).toBe('completed');

    // Double-approve returns 409 with no extra writes.
    const res2 = await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action }, deps);
    expect(res2.status).toBe(409);
    expect(bills).toHaveLength(1);
  });

  it('approves deleteTask proposal and undoHermesAction restores shared task with ownerMemberId=null', async () => {
    let tasks: Record<string, unknown>[] = [
      { id: 't-1', text: 'Take out trash', completed: false },
      { id: 't-2', text: 'Buy milk', completed: false },
    ];
    let action = makeProposal({
      action_type: 'deleteTask',
      payload: { match: 'trash' },
    });
    const upsertSpy = vi.fn(async (_hh: string, _key: string, item: Record<string, unknown>) => {
      tasks.unshift(item);
      return tasks;
    });

    const deps: ChatProposalDeps = {
      dbGetKey: async () => tasks,
      upsertItem: upsertSpy,
      removeItem: async (_hh, _key, id) => {
        tasks = tasks.filter((t) => t.id !== id);
        return tasks;
      },
      updateAction: async (_id, patch) => {
        action = { ...action, ...patch };
        return action;
      },
      getStepByActionId: async () => null,
      addActivity: vi.fn(async () => {}),
    };

    const res = await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action }, deps);
    expect(res.status).toBe(200);
    expect(tasks.map((t) => t.id)).toEqual(['t-2']);

    const undoRes = await undoHermesAction(action, 'Alex', {
      upsertItem: upsertSpy,
      removeItem: deps.removeItem,
      updateAction: deps.updateAction,
      addActivity: deps.addActivity,
    });
    expect(undoRes.status).toBe(200);
    expect(tasks.some((t) => t.id === 't-1')).toBe(true);
    expect(upsertSpy).toHaveBeenCalledWith(
      'hh-1',
      'household_tasks',
      expect.objectContaining({ id: 't-1' }),
      null,
    );
  });

  it('deletes a chore on the adults list, and undo puts it back there', async () => {
    const lists: Record<string, Record<string, unknown>[]> = {
      household_tasks: [{ id: 't-1', text: 'Buy milk' }],
      household_adult_tasks: [{ id: 'r-1', text: 'Pay Electric', source: 'daily-brain' }],
    };
    lists.household_tasks[0].text = 'Buy electric tape';
    let action = makeProposal({ action_type: 'deleteTask', payload: { id: 'r-1', match: 'electric' } });
    const deps: ChatProposalDeps = {
      dbGetKey: async (key) => lists[key],
      upsertItem: async (_hh, key, item) => (lists[key] = [...lists[key], item]),
      removeItem: async (_hh, key, id) => (lists[key] = lists[key].filter((t) => t.id !== id)),
      updateAction: async (_id, patch) => (action = { ...action, ...patch }),
      getStepByActionId: async () => null,
      addActivity: vi.fn(async () => {}),
    };
    expect((await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action }, deps)).status).toBe(200);
    expect(lists.household_adult_tasks).toEqual([]);
    expect(lists.household_tasks).toHaveLength(1);

    const { upsertItem, removeItem, updateAction, addActivity } = deps;
    await undoHermesAction(action, 'Alex', { upsertItem, removeItem, updateAction, addActivity });
    expect(lists.household_adult_tasks.map((t) => t.id)).toEqual(['r-1']);
    expect(lists.household_tasks).toHaveLength(1);
  });

  it('denies approval with 403 when caller role is downgraded (child)', async () => {
    const upsertSpy = vi.fn();
    const res = await approveChatProposal(
      { caller: childCaller, actorName: 'Sam', action: makeProposal() },
      { upsertItem: upsertSpy },
    );
    expect(res.status).toBe(403);
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('returns 409 when run was cancelled', async () => {
    const upsertSpy = vi.fn();
    const res = await approveChatProposal(
      { caller: adminCaller, actorName: 'Alex', action: makeProposal() },
      {
        getStepByActionId: async () => makeStep(),
        getChatRun: async () => makeRun({ status: 'cancelled' }),
        upsertItem: upsertSpy,
      },
    );
    expect(res.status).toBe(409);
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('rejects proposal and cancels waiting run when no verified steps exist', async () => {
    let run = makeRun();
    const step = makeStep();
    const res = await rejectChatProposal(
      { caller: adminCaller, actorName: 'Alex', action: makeProposal() },
      {
        updateAction: async (_id, patch) => makeProposal(patch),
        getStepByActionId: async () => step,
        updateStep: async (_hh, _id, patch) => ({ ...step, ...patch }),
        getChatRun: async () => run,
        listRunSteps: async () => [step],
        transitionRun: async ({ status }) => {
          run = { ...run, status };
          return run;
        },
      },
    );
    expect(res.status).toBe(200);
    expect(res.action.decision).toBe('rejected');
    expect(run.status).toBe('cancelled');
  });

  it('keeps multi-proposal run waiting after approving 1 of 2, then completes after 2nd', async () => {
    const bills: Record<string, unknown>[] = [];
    let run = makeRun();
    let step1 = makeStep({ id: 'step-1', action_id: 'act-1' });
    let step2 = makeStep({ id: 'step-2', step_index: 1, action_id: 'act-2' });
    const act1 = makeProposal({ id: 'act-1', payload: { name: 'Electric', amount: 100 } });
    const act2 = makeProposal({ id: 'act-2', payload: { name: 'Water', amount: 50 } });

    const deps: ChatProposalDeps = {
      dbGetKey: async () => bills,
      upsertItem: async (_hh, _key, item) => {
        bills.unshift(item);
        return bills;
      },
      removeItem: async () => bills,
      updateAction: async (id, patch) => ({ ...(id === 'act-1' ? act1 : act2), ...patch }),
      getStepByActionId: async (_hh, actionId) => (actionId === 'act-1' ? step1 : step2),
      getChatRun: async () => run,
      listRunSteps: async () => [step1, step2],
      updateStep: async (_hh, id, patch) => {
        if (id === 'step-1') {
          step1 = { ...step1, ...patch };
          return step1;
        }
        step2 = { ...step2, ...patch };
        return step2;
      },
      transitionRun: async ({ status, blocker }) => {
        run = { ...run, status, blocker: blocker ?? null };
        return run;
      },
      addActivity: vi.fn(async () => {}),
    };

    const r1 = await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action: act1 }, deps);
    expect(r1.status).toBe(200);
    expect(run.status).toBe('waiting');

    const r2 = await approveChatProposal({ caller: adminCaller, actorName: 'Alex', action: act2 }, deps);
    expect(r2.status).toBe(200);
    expect(run.status).toBe('completed');
  });

  it('reverts run back to waiting when upsertItem throws mid-approval', async () => {
    let run = makeRun();
    const step = makeStep();
    const res = await approveChatProposal(
      { caller: adminCaller, actorName: 'Alex', action: makeProposal() },
      {
        dbGetKey: async () => [],
        upsertItem: async () => {
          throw new Error('DB write failed');
        },
        getStepByActionId: async () => step,
        getChatRun: async () => run,
        transitionRun: async ({ status, blocker }) => {
          run = { ...run, status, blocker: blocker ?? null };
          return run;
        },
      },
    );
    expect(res.status).toBe(500);
    expect(run.status).toBe('waiting');
  });
});

describe('approval failures leave a trace', () => {
  function setup(overrides: Partial<ChatProposalDeps>) {
    const bills: Record<string, unknown>[] = [];
    const statuses: string[] = [];
    const deps: ChatProposalDeps = {
      dbGetKey: async () => bills,
      upsertItem: async (_hh, _key, item) => { bills.unshift(item); return bills; },
      removeItem: async () => bills,
      updateAction: async (_id, patch) => ({ ...makeProposal(), ...patch }),
      getStepByActionId: async () => makeStep(),
      getChatRun: async () => makeRun(),
      listRunSteps: async () => [makeStep()],
      updateStep: async (_hh, _id, patch) => ({ ...makeStep(), ...patch }),
      transitionRun: async ({ status }) => { statuses.push(status); return makeRun({ status }); },
      addActivity: async () => {},
      ...overrides,
    };
    const lines: Record<string, unknown>[] = [];
    const record = (line: unknown) => { lines.push(JSON.parse(String(line))); };
    const spies = [
      vi.spyOn(console, 'warn').mockImplementation(record),
      vi.spyOn(console, 'error').mockImplementation(record),
    ];
    return { deps, statuses, lines, restore: () => spies.forEach((s) => s.mockRestore()) };
  }
  const input = () => ({ caller: adminCaller, actorName: 'Alex', action: makeProposal() });

  it.each([
    ['approve.getStep', { getStepByActionId: async () => { throw new Error('offline'); } }],
    ['approve.getRun', { getChatRun: async () => { throw new Error('offline'); } }],
  ] as Array<[string, Partial<ChatProposalDeps>]>)('changes nothing when %s fails', async (op, failing) => {
    const upsertItem = vi.fn();
    const updateAction = vi.fn();
    const t = setup({ upsertItem, updateAction, ...failing });
    const res = await approveChatProposal(input(), t.deps);
    t.restore();
    expect(res).toEqual({ status: 503, error: 'Could not check this request. Please try again.' });
    expect(upsertItem).not.toHaveBeenCalled();
    expect(updateAction).not.toHaveBeenCalled();
    expect(t.statuses).toEqual([]);
    expect(t.lines).toHaveLength(1);
    expect(t.lines[0]).toMatchObject({ level: 'error', op });
  });

  it('still rejects when the step cannot be read', async () => {
    const t = setup({ getStepByActionId: async () => { throw new Error('offline'); } });
    const res = await rejectChatProposal(input(), t.deps);
    t.restore();
    expect(res.status).toBe(200);
    expect(res.action.decision).toBe('rejected');
    expect(t.lines[0]).toMatchObject({ op: 'reject.getStep' });
  });

  it('still approves when the activity note fails, and logs it once', async () => {
    const t = setup({ addActivity: async () => { throw new Error('offline'); } });
    const res = await approveChatProposal(input(), t.deps);
    t.restore();
    expect(res.status).toBe(200);
    expect(t.lines).toHaveLength(1);
    expect(t.lines[0]).toMatchObject({ event: 'swallowed', op: 'approve.addActivity', runId: 'run-1', actionId: 'act-prop-1' });
  });

  it('still returns 500 and goes back to waiting when the save fails, and logs why', async () => {
    const t = setup({ upsertItem: async () => { throw new Error('dbUpsert failed: 500 {"message":"Electric"}'); } });
    const res = await approveChatProposal(input(), t.deps);
    t.restore();
    expect(res.status).toBe(500);
    expect(t.statuses).toEqual(['active', 'waiting']);
    expect(t.lines).toHaveLength(1);
    expect(t.lines[0]).toMatchObject({ level: 'error', op: 'approve.apply', runId: 'run-1' });
    expect(JSON.stringify(t.lines)).not.toContain('Electric');
  });
});
