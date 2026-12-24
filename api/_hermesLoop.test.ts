import { describe, it, expect, vi } from 'vitest';
import { runHermesAgentLoop } from './_hermesLoop';
import type { HermesCallerContext } from './_hermesExec';
import type { HermesChatRunRow } from './_hermesTypes';

const adminCaller: HermesCallerContext = {
  householdId: 'hh-1',
  memberId: 'm-admin',
  memberName: 'Michael',
  role: 'admin',
  canControlDevices: true,
};

function makeRun(id = 'run-loop-1'): HermesChatRunRow {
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

describe('runHermesAgentLoop', () => {
  it('chains read -> write -> final answer across 3 iterations on one run', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-chain'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-chain'));
    const queryHousehold = vi.fn().mockResolvedValue({
      ok: true,
      result: 'Checked pantry (1 item).',
      modelSummary: 'queryHousehold(pantry) [1 items]:\n- Rice',
      kind: 'read' as const,
    });
    const executeTool = vi.fn().mockResolvedValue({
      decision: 'executed',
      ok: true,
      verified: true,
      actionId: 'act-1',
      stepId: 'step-1',
      targetKey: 'familyos_shopping',
      targetItemId: 'shop-1',
      result: { changed: true },
    });
    const getKey = vi.fn().mockResolvedValue([{ id: 'shop-1', name: 'Milk' }]);

    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        text: '',
        actions: [{ type: 'queryHousehold', params: { domain: 'pantry' } }],
        truncated: false,
        droppedActions: 0,
      })
      .mockResolvedValueOnce({
        text: '',
        actions: [{ type: 'addShopping', params: { name: 'Milk' } }],
        truncated: false,
        droppedActions: 0,
      })
      .mockResolvedValueOnce({
        text: 'You have Rice in the pantry, and I added Milk to shopping.',
        actions: [],
        truncated: false,
        droppedActions: 0,
      });

    const res = await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Check pantry and add milk if needed' }],
        userText: 'Check pantry and add milk if needed',
        clientRequestId: 'req-chain',
        callModel,
      },
      { createRun, transitionRun, queryHousehold, executeTool, getKey },
    );

    expect(res.iterations).toBe(3);
    expect(res.loopStopReason).toBe('completed');
    expect(res.runId).toBe('run-chain');
    expect(res.text).toBe('You have Rice in the pantry, and I added Milk to shopping.');
    expect(res.serverExecutedActions).toHaveLength(2);
    expect(res.updatedLists.familyos_shopping).toEqual([{ id: 'shop-1', name: 'Milk' }]);
    expect(createRun).toHaveBeenCalledTimes(1);
    expect(transitionRun).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-chain', status: 'completed', iterationCount: 3, toolCallCount: 2 }),
    );
  });

  it('uses single-turn fast path when write succeeds with non-empty text', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-fast'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-fast'));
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
    const getKey = vi.fn().mockResolvedValue([{ id: 't-1', text: 'Trash' }]);
    const callModel = vi.fn().mockResolvedValueOnce({
      text: 'Added Trash to tasks.',
      actions: [{ type: 'addTask', params: { text: 'Trash' } }],
      truncated: false,
      droppedActions: 0,
    });

    const res = await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Add trash' }],
        userText: 'Add trash',
        callModel,
      },
      { createRun, transitionRun, executeTool, getKey },
    );

    expect(res.iterations).toBe(1);
    expect(res.loopStopReason).toBe('completed');
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it('stops on repeat_limit when model repeats identical action', async () => {
    const queryHousehold = vi.fn().mockResolvedValue({
      ok: true,
      result: 'Checked pantry (0 items).',
      modelSummary: 'queryHousehold(pantry) [0 items]:\n(no pantry items)',
      kind: 'read' as const,
    });
    const callModel = vi.fn().mockResolvedValue({
      text: 'Checking...',
      actions: [{ type: 'queryHousehold', params: { domain: 'pantry' } }],
      truncated: false,
      droppedActions: 0,
    });

    const res = await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Check pantry' }],
        userText: 'Check pantry',
        limits: { maxIdenticalRepeats: 2, maxIterations: 4 },
        callModel,
      },
      { queryHousehold },
    );

    expect(res.loopStopReason).toBe('repeat_limit');
    expect(res.iterations).toBe(3);
  });

  it('preserves iteration 1 verified writes when iteration 2 provider throws', async () => {
    const createRun = vi.fn().mockResolvedValue(makeRun('run-mid-err'));
    const transitionRun = vi.fn().mockResolvedValue(makeRun('run-mid-err'));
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
    const getKey = vi.fn().mockResolvedValue([{ id: 't-1', text: 'Trash' }]);
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        text: '',
        actions: [{ type: 'addTask', params: { text: 'Trash' } }],
        truncated: false,
        droppedActions: 0,
      })
      .mockRejectedValueOnce(new Error('503 upstream'));

    const res = await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Add trash' }],
        userText: 'Add trash',
        callModel,
      },
      { createRun, transitionRun, executeTool, getKey },
    );

    expect(res.loopStopReason).toBe('provider_error');
    expect(res.serverExecutedActions).toHaveLength(1);
    expect(res.notice).toContain('paused after completing earlier steps');
    expect(transitionRun).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
  });

  it('rethrows iteration 0 provider error so Claude->Gemini fallback still works', async () => {
    const callModel = vi.fn().mockRejectedValueOnce(new Error('Claude 500'));
    await expect(
      runHermesAgentLoop({
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Hi' }],
        userText: 'Hi',
        callModel,
      }),
    ).rejects.toThrow('Claude 500');
  });

  it('stops on wall_clock_budget', async () => {
    let t = 0;
    const now = () => {
      t += 15_000;
      return t;
    };
    const queryHousehold = vi.fn().mockResolvedValue({
      ok: true,
      result: 'Checked pantry (0 items).',
      modelSummary: 'queryHousehold(pantry) [0 items]',
      kind: 'read' as const,
    });
    const callModel = vi.fn().mockResolvedValue({
      text: 'Checking...',
      actions: [{ type: 'queryHousehold', params: { domain: 'pantry' } }],
      truncated: false,
      droppedActions: 0,
    });

    const res = await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Check' }],
        userText: 'Check',
        limits: { wallClockBudgetMs: 10_000 },
        callModel,
      },
      { now, queryHousehold },
    );

    expect(res.loopStopReason).toBe('wall_clock_budget');
    expect(res.iterations).toBe(1);
  });
});

describe('request ID', () => {
  it('links the log lines of every iteration and stays out of the idempotency keys', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const executeTool = vi.fn().mockRejectedValue(new Error('write offline'));
    const step = (text: string) => ({
      text: '', actions: [{ type: 'addTask', params: { text } }], truncated: false, droppedActions: 0,
    });
    await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Add two tasks' }],
        userText: 'Add two tasks',
        clientRequestId: 'client-1',
        requestId: 'log-1',
        callModel: vi.fn().mockResolvedValueOnce(step('One')).mockResolvedValueOnce(step('Two'))
          .mockResolvedValue({ text: 'Done', actions: [], truncated: false, droppedActions: 0 }),
      },
      {
        createRun: vi.fn().mockResolvedValue(makeRun()),
        transitionRun: vi.fn().mockResolvedValue(makeRun()),
        executeTool,
        getKey: vi.fn().mockResolvedValue([]),
      },
    );
    const lines = error.mock.calls.map(([line]) => JSON.parse(String(line)));
    error.mockRestore();
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).toMatchObject({ op: 'sharedTool', requestId: 'log-1', runId: 'run-loop-1' });
    const calls = JSON.stringify(executeTool.mock.calls);
    expect(calls).toContain('client-1:i1');
    expect(calls).toContain('client-1:i2');
    expect(calls).not.toContain('log-1');
  });
});

describe('request ID without a client request ID', () => {
  it('still builds the idempotency key from the run ID', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const executeTool = vi.fn().mockRejectedValue(new Error('offline'));
    await runHermesAgentLoop(
      {
        caller: adminCaller,
        messages: [{ role: 'user', content: 'Add a task' }],
        userText: 'Add a task',
        requestId: 'log-1',
        callModel: vi.fn()
          .mockResolvedValueOnce({ text: '', actions: [{ type: 'addTask', params: { text: 'One' } }], truncated: false, droppedActions: 0 })
          .mockResolvedValue({ text: 'Done', actions: [], truncated: false, droppedActions: 0 }),
      },
      {
        createRun: vi.fn().mockResolvedValue(makeRun()),
        transitionRun: vi.fn().mockResolvedValue(makeRun()),
        executeTool,
        getKey: vi.fn().mockResolvedValue([]),
      },
    );
    error.mockRestore();
    const calls = JSON.stringify(executeTool.mock.calls);
    expect(calls).toContain(':run-loop-1:');
    expect(calls).not.toContain('log-1');
  });
});
