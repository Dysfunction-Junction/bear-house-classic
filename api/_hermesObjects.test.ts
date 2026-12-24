import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeHermesChatTurn } from './_hermesChatTurn';
import { buildHermesContext } from './_hermesContext';
import type { HermesCallerContext } from './_hermesExec';
import { runHermesAgentLoop } from './_hermesLoop';
import {
  executeObjectTool, formatAge, matchObjects, normalizeObjectName, OBJECT_TOOLS, OBJECT_TURN_GOAL, type ObjectRecord,
} from './_hermesObjects';
import type { HermesChatRunRow } from './_hermesTypes';

const caller: HermesCallerContext = {
  householdId: 'hh-1', memberId: 'm-sam', memberName: 'Sam', role: 'admin', canControlDevices: true,
};
const NOW = Date.parse('2026-12-24T12:00:00Z');
const obj = (name: string, place = 'desk'): ObjectRecord => ({
  id: `id-${name}`, name, normalizedName: normalizeObjectName(name), place,
  seenAt: '2026-12-21T12:00:00Z', reportedBy: 'Alex',
});
const run = { id: 'run-1' } as HermesChatRunRow;
const run1 = (tool: string, params: Record<string, unknown>, rpc: ReturnType<typeof vi.fn>, who = caller) =>
  executeObjectTool(who, tool, params, { rpc, now: () => NOW });

afterEach(() => vi.unstubAllGlobals());

describe('object names', () => {
  it('normalizes case, articles, punctuation and apostrophes', () => {
    expect(normalizeObjectName('The  Spare-Keys!')).toBe('spare keys');
    expect(normalizeObjectName('Sam’s keys')).toBe(normalizeObjectName("sam's keys"));
  });

  it('prefers the asker\'s own object, then the plain name', () => {
    const all = [obj('keys'), obj("Sam's keys"), obj("Alex's keys")];
    expect(matchObjects('my keys', 'Sam', all).map((o) => o.name)).toEqual(["Sam's keys"]);
    expect(matchObjects('my keys', 'Kim', all).map((o) => o.name)).toEqual(['keys']);
  });

  it('matches part of a name, but not part of a word', () => {
    const all = [obj('spare house keys'), obj('keyboard')];
    expect(matchObjects('key', 'Sam', all).map((o) => o.name)).toEqual(['spare house keys']);
    expect(matchObjects('house keys', 'Sam', all).map((o) => o.name)).toEqual(['spare house keys']);
  });

  it('describes age from the sighting time', () => {
    expect(formatAge('2026-12-24T11:59:50Z', NOW)).toBe('just now');
    expect(formatAge('2026-12-24T11:00:00Z', NOW)).toBe('1 hour ago');
    expect(formatAge('2026-12-21T12:00:00Z', NOW)).toBe('3 days ago');
  });
});

describe('executeObjectTool', () => {
  it('stores "my" as the member\'s name and reports a move', async () => {
    const rpc = vi.fn().mockResolvedValue({ name: "Sam's passport", previousPlace: 'safe' });
    const out = await run1('rememberObject', { name: 'my passport', place: ' desk ' }, rpc);
    expect(rpc).toHaveBeenCalledWith('hermes_object_remember', {
      p_household_id: 'hh-1', p_member_id: 'm-sam', p_name: "Sam's passport", p_normalized_name: 'sams passport', p_place: 'desk',
    });
    expect(out).toEqual({ ok: true, kind: 'write', result: "Sam's passport: desk (was: safe)" });
  });

  it('answers with place, reporter and age', async () => {
    const out = await run1('findObject', { name: 'spare keys' }, vi.fn().mockResolvedValue([obj('spare keys')]));
    expect(out).toEqual({ ok: true, kind: 'read', result: 'spare keys: desk (Alex said so 3 days ago)' });
  });

  it('asks which one when two objects match', async () => {
    const out = await run1('findObject', { name: 'keys' }, vi.fn().mockResolvedValue([obj('spare keys'), obj('car keys')]));
    expect(out.ok).toBe(true);
    expect(out.result).toBe('More than one match. Which one: spare keys, car keys?');
  });

  it('forgets only on an exact name', async () => {
    const rpc = vi.fn().mockResolvedValue([obj('spare keys')]);
    const out = await run1('forgetObject', { name: 'keys' }, rpc);
    expect(out).toMatchObject({ ok: false, result: 'Nothing was forgotten. Use the exact name: spare keys.' });
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce([obj('spare keys')]).mockResolvedValueOnce(true);
    expect(await run1('forgetObject', { name: 'the spare keys' }, rpc)).toMatchObject({ ok: true, kind: 'report' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_forget', expect.objectContaining({ p_object_id: 'id-spare keys' }));
  });

  it('refuses an adult who is using a child surface, before any database call', async () => {
    const rpc = vi.fn();
    expect((await run1('findObject', { name: 'keys' }, rpc, { ...caller, role: 'child' })).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keeps the database error text out of the thrown error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Key (name)=(secret diary)', { status: 409 })));
    await expect(executeObjectTool(caller, 'findObject', { name: 'secret diary' }))
      .rejects.toThrow(/^hermes_object_list failed: 409$/);
  });
});

describe('object tools in a chat turn', () => {
  const deps = () => ({
    createRun: vi.fn().mockResolvedValue(run),
    transitionRun: vi.fn().mockResolvedValue(run),
    setRunGoal: vi.fn().mockResolvedValue(undefined),
    getKey: vi.fn().mockResolvedValue([]),
    executeTool: vi.fn().mockResolvedValue({ decision: 'executed', ok: true, verified: true, actionId: null, stepId: null, targetKey: 'familyos_shopping' }),
    objectTool: vi.fn().mockResolvedValue({ ok: true, kind: 'read', result: 'keys: desk' }),
  });
  const find = { type: 'findObject', params: { name: 'keys' } };
  const milk = { type: 'addShopping', params: { name: 'Milk' } };
  const step = (actions: { type: string; params: Record<string, unknown> }[], text = '') => ({ text, actions, truncated: false, droppedActions: 0 });
  const loop = (d: ReturnType<typeof deps>, ...batches: { type: string; params: Record<string, unknown> }[][]) => {
    const callModel = vi.fn();
    batches.forEach((b) => callModel.mockResolvedValueOnce(step(b)));
    callModel.mockResolvedValue(step([], 'On the desk.'));
    return runHermesAgentLoop({ caller, messages: [{ role: 'user', content: 'x' }], userText: 'Where are my keys? Also add milk', callModel }, d);
  };

  it('creates no run for a lookup and lets the model answer from it', async () => {
    const d = deps();
    const res = await loop(d, [find]);
    expect(d.createRun).not.toHaveBeenCalled();
    expect(res.actions).toEqual([]);
    expect(res.text).toBe('On the desk.');
  });

  it('never stores the question when one message also saves something', async () => {
    for (const batches of [[[find, milk]], [[find], [milk]]]) {
      const d = deps();
      await loop(d, ...batches);
      expect(d.createRun).toHaveBeenCalledWith(expect.objectContaining({ goal: OBJECT_TURN_GOAL }));
    }
    const d = deps();
    await executeHermesChatTurn({ caller, userText: 'Where are my keys? Also add milk', actions: [milk, find] }, d);
    expect(d.createRun).toHaveBeenCalledWith(expect.objectContaining({ goal: OBJECT_TURN_GOAL }));
  });

  it('replaces the stored question when the save came first', async () => {
    const d = deps();
    await loop(d, [milk], [find]);
    expect(d.setRunGoal).toHaveBeenCalledWith('hh-1', 'run-1', OBJECT_TURN_GOAL);
    expect(d.setRunGoal.mock.invocationCallOrder[0]).toBeLessThan(d.objectTool.mock.invocationCallOrder[0]);
  });

  it('holds back a shared save in a private turn, but still allows a lookup', async () => {
    const d = deps();
    const res = await executeHermesChatTurn({
      caller, userText: 'Keep this private: the gift is in the closet',
      actions: [{ type: 'rememberObject', params: { name: 'gift', place: 'closet' } }, find],
    }, d);
    expect(d.objectTool).toHaveBeenCalledTimes(1);
    expect(d.objectTool.mock.calls[0][1]).toBe('findObject');
    expect(res.serverExecutedActions[0].ok).toBe(false);
  });

  it('reports a database failure without sending the action to the browser', async () => {
    const d = deps();
    d.objectTool.mockRejectedValue(new Error('hermes_object_list failed: 404'));
    const res = await executeHermesChatTurn({ caller, userText: 'keys?', actions: [find] }, d);
    expect(res.serverExecutedActions[0]).toMatchObject({ ok: false, kind: 'read' });
    expect(res.remainingActions).toEqual([]);
  });
});

describe('who is offered object tools', () => {
  const offered = async (over: Record<string, unknown>) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));
    const context = await buildHermesContext({
      householdId: 'hh-1', viewerMemberId: 'm-sam', callerRole: 'admin', canControlDevices: true,
      surface: 'hermes-chat', enableTools: true, objectMemory: true, modelId: 'm', clientSnapshot: 'x', ...over,
    } as Parameters<typeof buildHermesContext>[0]);
    return context.tools.filter((t) => OBJECT_TOOLS.has(t.name)).length;
  };

  it('offers them only to adults, and only when the server loop runs', async () => {
    expect(await offered({})).toBe(3);
    expect(await offered({ objectMemory: false })).toBe(0);
    expect(await offered({ callerRole: 'child' })).toBe(0);
    expect(await offered({ requestedRole: 'child' })).toBe(0);
  });
});
