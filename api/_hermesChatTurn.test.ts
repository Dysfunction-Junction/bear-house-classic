import { describe, it, expect, vi } from 'vitest';
import { executeHermesChatTurn } from './_hermesChatTurn';
import type { HermesCallerContext } from './_hermesExec';
import type { HermesChatRunRow } from './_hermesTypes';

const adminCaller: HermesCallerContext = {
  householdId: 'hh-1',
  memberId: 'm-admin',
  memberName: 'Michael',
  role: 'admin',
  canControlDevices: true,
};

const childCaller: HermesCallerContext = {
  householdId: 'hh-1',
  memberId: 'm-child',
  memberName: 'Sam',
  role: 'child',
  canControlDevices: false,
};

function makeRun(id = 'run-1'): HermesChatRunRow {
  return {
    id,
    household_id: 'hh-1',
    owner_member_id: 'm-admin',
    visibility: 'owner',
    goal: 'test',
    status: 'active',
    wait_reason: null,
    current_step: 0,
    pending_work: [],
    blocker: null,
    resume_after: null,
    iteration_count: 0,
    tool_call_count: 0,
    last_error: null,
    created_at: '2026-12-14T00:00:00Z',
    updated_at: '2026-12-14T00:00:00Z',
    completed_at: null,
  };
}

describe('executeHermesChatTurn', () => {
  it('executes shared direct-write tools on the server and returns updatedLists', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-1'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-1'));
    const executeTool = vi.fn().mockResolvedValue({
      decision: 'executed',
      ok: true,
      verified: true,
      actionId: 'act-1',
      stepId: 'step-1',
      targetKey: 'household_tasks',
      targetItemId: 'task-1',
      result: { changed: true },
    });
    const getKey = vi.fn().mockResolvedValue([{ id: 'task-1', text: 'Buy milk' }]);

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add buy milk',
        actions: [{ type: 'addTask', params: { text: 'Buy milk' } }],
        clientRequestId: 'req-123',
      },
      { createRun, transitionRun, executeTool, getKey },
    );

    expect(res.runId).toBe('run-1');
    expect(res.serverExecSkipped).toBe(false);
    expect(res.remainingActions).toEqual([]);
    expect(res.serverExecutedActions).toHaveLength(1);
    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: true,
      kind: 'write',
      actionId: 'act-1',
    });
    expect(res.updatedLists).toEqual({
      household_tasks: [{ id: 'task-1', text: 'Buy milk' }],
    });
    expect(executeTool).toHaveBeenCalledWith(
      adminCaller,
      { name: 'addTask', input: { text: 'Buy milk' } },
      expect.objectContaining({
        runId: 'run-1',
        stepIndex: 0,
        idempotencyKey: expect.stringMatching(/^m-admin:req-123:0:[0-9a-f]{8,12}$/),
      }),
      expect.any(Object),
    );
    expect(transitionRun).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-1', status: 'completed', currentStep: 1 }),
    );
  });

  it('routes private writes through savePrivateItem and holds back non-safe sibling actions', async () => {
    const createRun = vi.fn();
    const savePrivate = vi.fn().mockResolvedValue({
      ok: true,
      itemId: 'priv-1',
      sharedWith: null,
      lists: { 'household_tasks:owner:m-admin': [{ id: 'priv-1', text: 'Secret gift' }] },
    });

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Keep this private: buy a gift, and also add milk to shopping',
        actions: [
          { type: 'addTask', params: { text: 'Secret gift', private: true } },
          { type: 'addShopping', params: { item: 'Milk' } },
          { type: 'queryHousehold', params: { domain: 'tasks' } },
        ],
      },
      { createRun, savePrivate },
    );

    expect(createRun).not.toHaveBeenCalled();
    expect(savePrivate).toHaveBeenCalledTimes(1);
    expect(res.serverExecutedActions).toHaveLength(3);
    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: true,
      kind: 'report',
    });
    expect(res.serverExecutedActions[1]).toMatchObject({
      type: 'addShopping',
      ok: false,
    });
    expect(res.serverExecutedActions[2]).toMatchObject({
      type: 'queryHousehold',
      ok: true,
      kind: 'read',
    });
    expect(res.remainingActions).toEqual([]);
    expect(res.updatedLists).toEqual({
      'household_tasks:owner:m-admin': [{ id: 'priv-1', text: 'Secret gift' }],
    });
  });

  it.each([[childCaller, false], [adminCaller, true]])('sends a list back only to a caller who may read it (%#)', async (caller, sent) => {
    const res = await executeHermesChatTurn(
      { caller, userText: 'add milk', actions: [{ type: 'addShopping', params: { name: 'Milk' } }] },
      {
        createRun: vi.fn().mockResolvedValue(makeRun()),
        transitionRun: vi.fn().mockResolvedValue(makeRun()),
        executeTool: vi.fn().mockResolvedValue({
          decision: 'executed', ok: true, verified: true, actionId: 'a', stepId: 's',
          targetKey: 'familyos_shopping', targetItemId: 'i1', result: { changed: true },
        }),
        getKey: vi.fn().mockResolvedValue([{ id: 'i1', name: 'Milk' }, { id: 'i2', name: 'Birthday present' }]),
      },
    );
    expect('familyos_shopping' in res.updatedLists).toBe(sent);
  });

  it('denies private writes for child callers', async () => {
    const savePrivate = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Only adults can keep items private right now. Nothing was saved.',
    });

    const res = await executeHermesChatTurn(
      {
        caller: childCaller,
        userText: 'Add a private task',
        actions: [{ type: 'addTask', params: { text: 'Hide', private: true } }],
      },
      { savePrivate },
    );

    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: false,
      result: 'Only adults can keep items private right now. Nothing was saved.',
    });
    expect(res.remainingActions).toEqual([]);
  });

  it('passes non-server actions through in remainingActions without creating a run', async () => {
    const createRun = vi.fn();
    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Check tasks and plan dinner',
        actions: [
          { type: 'queryHousehold', params: { domain: 'tasks' } },
          { type: 'setMealPlan', params: { day: 'Monday', dinner: 'Tacos' } },
          { type: 'controlDevice', params: { entityId: 'light.kitchen', service: 'turn_on' } },
        ],
      },
      { createRun },
    );

    expect(createRun).not.toHaveBeenCalled();
    expect(res.serverExecutedActions).toHaveLength(1);
    expect(res.serverExecutedActions[0]).toMatchObject({ type: 'queryHousehold', ok: true, kind: 'read' });
    expect(res.remainingActions).toHaveLength(2);
  });

  it('creates server-side proposal for addBill and transitions run to waiting', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-bill'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-bill'));
    const executeTool = vi.fn().mockResolvedValue({
      decision: 'proposal',
      ok: true,
      verified: false,
      actionId: 'act-bill-1',
      stepId: 'step-bill-1',
      targetKey: null,
      targetItemId: null,
      result: { approvalRequired: true },
    });

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add electric bill $120',
        actions: [{ type: 'addBill', params: { name: 'Electric', amount: 120 } }],
      },
      { createRun, transitionRun, executeTool },
    );

    expect(res.proposalsCreated).toBe(1);
    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addBill',
      ok: true,
      pendingApproval: true,
      actionId: 'act-bill-1',
    });
    expect(transitionRun).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run-bill',
        status: 'waiting',
        waitReason: 'approval',
      }),
    );
  });

  it('falls back gracefully when createHermesChatRun fails before any write', async () => {
    const createRun = vi.fn().mockRejectedValue(new Error('relation hermes_chat_runs does not exist'));
    const executeTool = vi.fn();

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add task',
        actions: [{ type: 'addTask', params: { text: 'Buy milk' } }],
      },
      { createRun, executeTool },
    );

    expect(res.serverExecSkipped).toBe(true);
    expect(res.runId).toBeNull();
    expect(executeTool).not.toHaveBeenCalled();
    expect(res.remainingActions).toEqual([{ type: 'addTask', params: { text: 'Buy milk' } }]);
  });
});

describe('executeHermesChatTurn hardening', () => {
  it('formats addShopping using p.name', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-shop'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-shop'));
    const executeTool = vi.fn().mockResolvedValue({
      decision: 'executed',
      ok: true,
      verified: true,
      actionId: 'act-s1',
      stepId: 'step-s1',
      targetKey: 'familyos_shopping',
      targetItemId: 'shop-1',
      result: { changed: true },
    });
    const getKey = vi.fn().mockResolvedValue([{ id: 'shop-1', name: 'Milk' }]);

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add milk',
        actions: [{ type: 'addShopping', params: { name: 'Milk' } }],
      },
      { createRun, transitionRun, executeTool, getKey },
    );

    expect(res.serverExecutedActions[0].result).toBe('Added to shopping: "Milk"');
  });

  it('denies child caller through real savePrivateItem gate', async () => {
    const res = await executeHermesChatTurn(
      {
        caller: childCaller,
        userText: 'Keep this private',
        actions: [{ type: 'addTask', params: { text: 'Secret', private: true } }],
      },
      { members: [{ id: 'm-child', name: 'Sam', role: 'child' }] },
    );

    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: false,
      result: 'Only adults can keep items private right now. Nothing was saved.',
    });
  });

  it('catches executeTool throw, marks run failed in finally, and does not lose prior results', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-err'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-err'));
    const executeTool = vi.fn().mockRejectedValue(new Error('db down'));

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add task',
        actions: [{ type: 'addTask', params: { text: 'Buy milk' } }],
      },
      { createRun, transitionRun, executeTool },
    );

    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: false,
      kind: 'report',
      result: 'Could not save that item right now. Please try again.',
    });
    expect(transitionRun).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-err', status: 'failed' }),
    );
  });

  it('catches savePrivate throw and returns report failure', async () => {
    const savePrivate = vi.fn().mockRejectedValue(new Error('network error'));
    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Private task',
        actions: [{ type: 'addTask', params: { text: 'Secret', private: true } }],
      },
      { savePrivate },
    );

    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'addTask',
      ok: false,
      kind: 'report',
      result: 'Could not save that privately. Please try again.',
    });
  });

  it('renames a private task via updateTask private:true without touching shared tasks and holds back non-safe siblings', async () => {
    const store = new Map<string, Record<string, unknown>[]>([
      ['household_tasks:owner:m-admin', [{ id: 'priv-1', text: 'Buy gift', ownerMemberId: 'm-admin', visibility: 'owner' }]],
      ['household_tasks', [{ id: 'shared-1', text: 'Buy gift' }]],
    ]);
    const upsertItem = vi.fn(async (_hh: string, key: string, item: Record<string, unknown>) => {
      const next = [...(store.get(key) ?? []).filter((r) => r.id !== item.id), item];
      store.set(key, next);
      return next;
    });
    const getKey = vi.fn(async (key: string) => store.get(key) ?? []);

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Rename my private gift task to Buy anniversary ring',
        actions: [
          { type: 'updateTask', params: { match: 'Buy gift', text: 'Buy anniversary ring', private: true } },
          { type: 'addShopping', params: { name: 'Milk' } },
        ],
      },
      { getKey, upsertItem },
    );

    expect(res.serverExecutedActions[0]).toMatchObject({
      type: 'updateTask',
      ok: true,
      kind: 'report',
      result: 'Renamed private item to "Buy anniversary ring".',
    });
    expect(res.serverExecutedActions[1]).toMatchObject({
      type: 'addShopping',
      ok: false,
      kind: 'report',
    });
    expect(store.get('household_tasks:owner:m-admin')![0].text).toBe('Buy anniversary ring');
    expect(store.get('household_tasks')![0].text).toBe('Buy gift');
    expect(res.updatedLists['household_tasks:owner:m-admin']).toEqual([
      expect.objectContaining({ id: 'priv-1', text: 'Buy anniversary ring' }),
    ]);
  });

  it('denies private rename for child callers and rejects shareWith during rename', async () => {
    const childRes = await executeHermesChatTurn({
      caller: childCaller,
      userText: 'Rename private task',
      actions: [{ type: 'updateTask', params: { id: 'p1', text: 'New', private: true } }],
    });
    expect(childRes.serverExecutedActions[0]).toMatchObject({
      type: 'updateTask',
      ok: false,
      result: 'Only adults can keep items private right now. Nothing was saved.',
    });

    const shareRes = await executeHermesChatTurn({
      caller: adminCaller,
      userText: 'Rename and share private task',
      actions: [{ type: 'updateTask', params: { id: 'p1', text: 'New', private: true, shareWith: 'Sam' } }],
    });
    expect(shareRes.serverExecutedActions[0]).toMatchObject({
      type: 'updateTask',
      ok: false,
      result: 'Sharing cannot be changed during a rename. Nothing was changed.',
    });
  });

  it('rejects ambiguous private matches and non-string rename values', async () => {
    const store = new Map<string, Record<string, unknown>[]>([
      ['household_tasks:owner:m-admin', [
        { id: 'priv-1', text: 'Buy birthday gift', ownerMemberId: 'm-admin', visibility: 'owner' },
        { id: 'priv-2', text: 'Buy anniversary gift', ownerMemberId: 'm-admin', visibility: 'owner' },
      ]],
    ]);
    const getKey = vi.fn(async (key: string) => store.get(key) ?? []);

    const ambigRes = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Rename gift to socks',
        actions: [{ type: 'updateTask', params: { match: 'gift', text: 'Buy socks', private: true } }],
      },
      { getKey },
    );
    expect(ambigRes.serverExecutedActions[0]).toMatchObject({
      type: 'updateTask',
      ok: false,
      result: 'More than one private item matches "gift". Be more specific.',
    });

    const badTypeRes = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Rename gift',
        actions: [{ type: 'updateTask', params: { id: 'priv-1', text: true, private: true } }],
      },
      { getKey },
    );
    expect(badTypeRes.serverExecutedActions[0]).toMatchObject({
      type: 'updateTask',
      ok: false,
      result: 'Enter a non-empty name (up to 1000 characters).',
    });
  });

  it('deduplicates getKey reads while stripping foreign owner items and generates distinct idempotency keys', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-priv'));
    const transitionRun = vi.fn().mockRejectedValue(new Error('transition failed'));
    const executeTool = vi.fn().mockResolvedValue({
      decision: 'executed',
      ok: true,
      verified: true,
      actionId: 'act-1',
      stepId: 'step-1',
      targetKey: 'household_tasks',
      targetItemId: 't-1',
      result: { changed: true },
    });
    const getKey = vi.fn().mockResolvedValue([
      { id: 't-1', text: 'One' },
      { id: 't-foreign', visibility: 'owner', ownerMemberId: 'other-member' },
    ]);

    const res = await executeHermesChatTurn(
      {
        caller: adminCaller,
        userText: 'Add two tasks',
        actions: [
          { type: 'addTask', params: { text: 'One' } },
          { type: 'addTask', params: { text: 'Two' } },
        ],
        clientRequestId: 'req-dup',
      },
      { createRun, transitionRun, executeTool, getKey },
    );

    expect(createRun).toHaveBeenCalledWith(expect.objectContaining({ goal: 'Add two tasks' }));
    expect(getKey).toHaveBeenCalledTimes(1);
    expect(res.updatedLists.household_tasks).toEqual([{ id: 't-1', text: 'One' }]);
    const keys = executeTool.mock.calls.map((c) => c[2].idempotencyKey);
    expect(keys[0]).not.toBe(keys[1]);
  });
});
