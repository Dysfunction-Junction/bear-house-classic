import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeHermesChatTurn } from './_hermesChatTurn';
import { buildHermesContext } from './_hermesContext';
import type { HermesCallerContext } from './_hermesExec';
import { runHermesAgentLoop } from './_hermesLoop';
import {
  executeObjectTool, formatAge, matchObjects, normalizeObjectName, OBJECT_TOOLS, OBJECT_TURN_GOAL, soundsSecret,
  userAskedToForget, type ObjectRecord,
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
const run1 = (tool: string, params: Record<string, unknown>, rpc: ReturnType<typeof vi.fn>, who = caller, userText = '') =>
  executeObjectTool(who, tool, params, { rpc, now: () => NOW, userText });

afterEach(() => vi.unstubAllGlobals());

describe('object names', () => {
  it('normalizes case, articles, punctuation and apostrophes', () => {
    expect(normalizeObjectName('The  Spare-Keys!')).toBe('spare key');
    expect(normalizeObjectName('Sam’s keys')).toBe(normalizeObjectName("sam's keys"));
  });

  it('prefers the asker\'s own object, then the plain name', () => {
    const all = [obj('keys'), obj("Sam's keys"), obj("Alex's keys")];
    expect(matchObjects('my keys', 'Sam', all).matches.map((o) => o.name)).toEqual(["Sam's keys"]);
    expect(matchObjects('my keys', 'Kim', all).matches.map((o) => o.name)).toEqual(['keys']);
  });

  it('matches part of a name, but not part of a word', () => {
    const all = [obj('spare house keys'), obj('keyboard')];
    expect(matchObjects('key', 'Sam', all).matches.map((o) => o.name)).toEqual(['spare house keys']);
    expect(matchObjects('house keys', 'Sam', all).matches.map((o) => o.name)).toEqual(['spare house keys']);
  });

  it('keeps different names apart', () => {
    for (const [a, b] of [['C++ book', 'C# book'], ['A/C remote', 'C remote'], ['की', 'कू'], ['glass', 'glasses']]) {
      expect(normalizeObjectName(a)).not.toBe(normalizeObjectName(b));
    }
  });

  it('never answers with an object that only shares part of the question', async () => {
    const out = await run1('findObject', { name: 'car keys' }, vi.fn().mockResolvedValue([obj('car', 'driveway')]));
    expect(out.result).toBe('No saved location for car keys. Similar names: car.');
  });

  it.each([
    ['forget the keys', 'keys', true],
    ['Please delete the spare keys, thanks', 'spare keys', true],
    ['forget my keys', "Sam's keys", true],
    ['Forget the passport and the spare keys', 'spare keys', true],
    ['forget where the spare keys are', 'spare keys', true],
    ['forget the keys', "Dana's keys", false],
    ['forget the keys', 'spare keys', false],
    ['forget the spare keys', 'keys', false],
    ['forget the car keys', 'car', false],
    ["don't forget the keys are in the car", 'keys', false],
    ['the keys are in the car', 'keys', false],
    ['yes', 'keys', false],
  ])('%s -> may delete %s: %s', (text, name, expected) => {
    expect(userAskedToForget(text, normalizeObjectName(name), 'Sam')).toBe(expected);
  });

  it.each([
    'this is private: my passport is in the safe',
    'secret: the ring is in my sock drawer',
    "don't tell Sam, his gift is in the closet",
    "Don't let the others know the cash is in the freezer",
    'nobody should know the cash is in the freezer',
    'his gift is in the closet',
    'the birthday present is under the bed',
  ])('treats as secret: %s', (text) => expect(soundsSecret(text)).toBe(true));

  it('does not treat an ordinary report as secret', () => {
    expect(soundsSecret('The spare keys are in the junk drawer')).toBe(false);
    expect(soundsSecret('The gift wrap is in the closet')).toBe(false);
    expect(soundsSecret("I don't need the ladder, it's in the garage")).toBe(false);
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
      p_household_id: 'hh-1', p_member_id: 'm-sam', p_name: "Sam's passport", p_normalized_name: 'sams passport', p_place: 'desk', p_private: false,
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
    const out = await run1('forgetObject', { name: 'keys' }, rpc, caller, 'forget the keys');
    expect(out).toMatchObject({ ok: false, result: 'Nothing was forgotten. To delete one, say "forget" and its full name: spare keys.' });
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce([obj('spare keys')]).mockResolvedValueOnce(true);
    expect(await run1('forgetObject', { name: 'the spare keys' }, rpc, caller, 'forget the spare keys')).toMatchObject({ ok: true, kind: 'report' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_forget', expect.objectContaining({ p_object_id: 'id-spare keys' }));
  });

  it('does not let the model pick a name the user did not say', async () => {
    const rpc = vi.fn().mockResolvedValue([obj("Sam's keys"), obj("Dana's keys")]);
    expect((await run1('forgetObject', { name: "Dana's keys" }, rpc, caller, 'forget the keys')).ok).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('changes nothing for "my keys" when the member name is unknown', async () => {
    const rpc = vi.fn();
    const unnamed = { ...caller, memberName: undefined };
    expect((await run1('rememberObject', { name: 'my keys', place: 'car' }, rpc, unnamed)).ok).toBe(false);
    expect((await run1('forgetObject', { name: 'my keys' }, rpc, unnamed, 'forget my keys')).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saves privately when the model, the turn or the words ask for it, and says so', async () => {
    const ring = { name: 'ring', place: 'sock drawer' };
    for (const [params, text, privateTurn] of [
      [ring, 'secret: the ring is in my sock drawer', false],
      [{ ...ring, private: true }, 'the ring is in my sock drawer', false],
      [ring, 'the ring is in my sock drawer', true],
    ] as const) {
      const rpc = vi.fn().mockResolvedValue({ name: 'ring', previousPlace: null, private: true, sharedCopy: false });
      const out = await executeObjectTool(caller, 'rememberObject', params, { rpc, userText: text, privateTurn });
      expect(rpc).toHaveBeenCalledWith('hermes_object_remember', expect.objectContaining({ p_private: true }));
      expect(out.result).toBe('ring: sock drawer. Only you can see this.');
    }
  });

  it('warns when an older shared location for the same object is still visible', async () => {
    const rpc = vi.fn().mockResolvedValue({ name: 'ring', previousPlace: null, private: true, sharedCopy: true });
    const out = await run1('rememberObject', { name: 'ring', place: 'safe', private: true }, rpc);
    expect(out.result).toContain('still visible to other adults');
    expect(out.result).toContain('"forget the shared ring"');
  });

  it('answers with both when a shared and a private object have the same name', async () => {
    const both = [{ ...obj('ring', 'safe'), private: true }, obj('ring', 'desk')];
    const out = await run1('findObject', { name: 'ring' }, vi.fn().mockResolvedValue(both));
    expect(out.result).toBe('ring: safe (Alex said so 3 days ago; only you can see this)\nring: desk (Alex said so 3 days ago)');
  });

  it.each([
    ['forget the ring', 'ring', null],
    ['forget the private ring', 'ring', 'private-id'],
    ['forget the shared ring', 'shared ring', 'id-ring'],
    ['forget the shared ring, keep the private ring', 'ring', null],
  ])('%s deletes %s only when it is clear which one', async (text, name, id) => {
    const both = [{ ...obj('ring', 'safe'), id: 'private-id', private: true }, obj('ring', 'desk')];
    const rpc = vi.fn().mockResolvedValueOnce(both).mockResolvedValue(true);
    const out = await run1('forgetObject', { name }, rpc, caller, text);
    expect(out.ok).toBe(id !== null);
    if (id) expect(rpc).toHaveBeenLastCalledWith('hermes_object_forget', expect.objectContaining({ p_object_id: id }));
    else expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not delete the only copy when the user named the other kind', async () => {
    const rpc = vi.fn().mockResolvedValue([{ ...obj('ring'), private: true }]);
    expect((await run1('forgetObject', { name: 'ring' }, rpc, caller, 'forget the shared ring')).ok).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('can delete an object whose own name says private', async () => {
    const rpc = vi.fn().mockResolvedValueOnce([obj('private diary')]).mockResolvedValue(true);
    expect((await run1('forgetObject', { name: 'private diary' }, rpc, caller, 'forget the private diary')).ok).toBe(true);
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

  it('never stores the question when run creation fails once', async () => {
    const goals = (d: ReturnType<typeof deps>) => d.createRun.mock.calls.map(([arg]) => arg.goal);
    const later = deps();
    later.createRun.mockRejectedValueOnce(new Error('down'));
    await loop(later, [find], [milk]);
    expect(goals(later)).toEqual([OBJECT_TURN_GOAL, OBJECT_TURN_GOAL]);

    const first = deps();
    first.createRun.mockRejectedValueOnce(new Error('down'));
    await loop(first, [milk], [find]);
    expect(first.setRunGoal).toHaveBeenCalledWith('hh-1', 'run-1', OBJECT_TURN_GOAL);
  });

  it('tries again to replace the stored question if the first try fails', async () => {
    const d = deps();
    d.setRunGoal.mockRejectedValueOnce(new Error('down'));
    await loop(d, [milk], [find]);
    expect(d.setRunGoal).toHaveBeenCalledTimes(2);
  });

  it('runs a repeated forget only once', async () => {
    const d = deps();
    const forget = { type: 'forgetObject', params: { name: 'keys' } };
    d.objectTool.mockResolvedValue({ ok: true, kind: 'report', result: 'Forgot keys.' });
    const res = await loop(d, [forget], [forget]);
    expect(res.serverExecutedActions).toHaveLength(1);
  });

  it('saves an object privately in a private turn, and never through the private list path', async () => {
    const d = deps();
    const res = await executeHermesChatTurn({
      caller, userText: 'Keep this private: the gift is in the closet',
      actions: [{ type: 'rememberObject', params: { name: 'gift', place: 'closet', private: true } }, find, milk],
    }, d);
    expect(d.objectTool.mock.calls.map((c) => c[1])).toEqual(['rememberObject', 'findObject']);
    expect(d.objectTool.mock.calls[0][3]).toMatchObject({ privateTurn: true });
    expect(res.serverExecutedActions[2].ok).toBe(false);
    expect(d.createRun).not.toHaveBeenCalled();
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
