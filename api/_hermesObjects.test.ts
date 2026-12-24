import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeHermesChatTurn } from './_hermesChatTurn';
import { buildHermesContext } from './_hermesContext';
import type { HermesCallerContext } from './_hermesExec';
import { runHermesAgentLoop } from './_hermesLoop';
import {
  chatSightings, executeObjectTool, formatAge, matchObjects, mentionsGift, namedCameras, normalizeObjectName, OBJECT_TOOLS, OBJECT_TURN_GOAL, soundsSecret,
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
/** Answers a save with this result, and a list with these objects. */
const saving = (result: Record<string, unknown>, saved: ObjectRecord[] = []) =>
  vi.fn(async (fn: string, _args: Record<string, unknown>): Promise<unknown> => (fn === 'hermes_object_list' ? saved : result));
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
    ['forget the keys', 'keys'],
    ['Please delete the spare keys, thanks', 'spare keys'],
    ['Can you delete the spare keys?', 'spare keys'],
    ['get rid of the spare keys for me', 'spare keys'],
    ['forget my keys', "Sam's keys"],
    ["forget James' keys", "James's keys"],
    ['Delete the spare keys. Thanks!', 'spare keys'],
    ['forget Mr. Bear', 'Mr. Bear'],
    ['forget the 1.5 inch drill bit', '1.5 inch drill bit'],
    ['forget keys, spare', 'keys, spare'],
    ['forget what now', 'what now'],
    ['forget the passport, the spare keys and the wallet', 'wallet', 'passport', 'spare keys'],
    ['Forget the passport and the spare keys', 'spare keys', 'passport'],
    ['forget the salt and pepper shakers', 'salt and pepper shakers', 'salt', 'pepper shakers'],
    ['forget where the spare keys are', 'spare keys'],
  ])('%s -> deletes %s', (text, name, ...others) => {
    expect(userAskedToForget(text, normalizeObjectName(name), 'Sam', [name, ...others].map(normalizeObjectName))).toBe(true);
  });

  it.each([
    ['forget the keys', "Dana's keys"],
    ['forget the keys', 'spare keys'],
    ['forget the spare keys', 'keys'],
    ['forget the car keys', 'car'],
    ["don't forget the keys are in the car", 'keys'],
    ['the keys are in the car', 'keys'],
    ['yes', 'keys'],
    ['Forget it, the keys are in the car', 'keys'],
    ['Remove milk from the list. Where are the keys?', 'keys'],
    ['forget the passport, keep the keys', 'keys'],
    ['I forget where the keys are', 'keys'],
    ['Did you delete the keys?', 'keys'],
    ['delete the keys?', 'keys'],
    ['Delete the keys?!', 'keys'],
    ['You can delete the keys?', 'keys'],
    ['never mind, forget the keys', 'keys'],
    [`delete the keys${' '.repeat(8000)}x`, 'keys'],
    ['What happens if I delete the keys?', 'keys'],
    ['Dana said "forget the keys"', 'keys'],
    ["you shouldn't delete the keys", 'keys'],
    ["Don't let me forget the keys", 'keys'],
    ['Remind me not to forget the keys', 'keys'],
    ["Forget the keys. Actually, don't.", 'keys'],
    ['forget the keys, but only if Dana has them', 'keys'],
    ['forget the keys if Dana has them', 'keys'],
    ['delete the keys, never mind', 'keys'],
    ['Delete the keys. Actually, keep them.', 'keys'],
    ['delete the keys, not yet', 'keys'],
    ['delete the keys, I meant the car keys', 'keys', 'car keys'],
    ['Delete the keys. Only if Dana says so.', 'keys'],
    ['Forget the car, we will walk', 'car'],
    ['Dana texted me this:\nforget the keys', 'keys'],
    ['Dana said "ok. delete the keys"', 'keys'],
    ['delete the car keys, not the house keys', 'car keys', 'house keys'],
    ['delete the car keys, not the house keys', 'house keys'],
    ['forget the salt and pepper shakers', 'salt'],
    ['forget the salt and pepper shakers', 'salt', 'pepper shakers', 'salt and pepper shakers'],
    ['forget the sports bag', 'sport bag'],
  ])('%s -> never deletes %s', (text, name, ...others) => {
    expect(userAskedToForget(text, normalizeObjectName(name), 'Sam', [name, ...others].map(normalizeObjectName))).toBe(false);
  });

  it.each([
    'this is private: my passport is in the safe',
    'secret: the ring is in my sock drawer',
    "don't tell Sam, his gift is in the closet",
    'dont tell sam the ring is in the closet',
    "Don't let the others know the cash is in the freezer",
    "I don't want Sam to find the ring, it's in the closet",
    'nobody should know the cash is in the freezer',
    "put the ring in the sock drawer so Sam doesn't find out",
    "Sam shouldn't know the ring is in the closet",
    'keep this to yourself, the cash is in the freezer',
    'between you and me, the cash is in the freezer',
    "we mustn't tell Sam the ring is in the closet",
    "We can't let Sam find out: the ring is in the closet",
    'I never want Sam to know the ring is in the closet',
    'Shh, the ring is in the closet',
    "I put the ring in the closet where Sam won't find it",
    'Sam is not supposed to find the ring in the closet',
    'keep it quiet, the ring is in the closet',
    'he must not find it, the ring is in the closet',
  ])('treats as secret: %s', (text) => expect(soundsSecret(text)).toBe(true));

  it.each([
    'The spare keys are in the junk drawer',
    "I don't need the ladder, it's in the garage",
    "I never know where the scissors are, they're in the drawer now",
    "Don't let me forget, the passport is in the desk",
    "I don't know if I told you, but the ladder is in the garage",
    'I do not know who moved it, but the ladder is in the garage',
    'The private school forms are in the desk',
    "I couldn't find the scissors, they're in the drawer",
    "I put the keys on the hook so I don't have to look for them",
    "If you can't see it, the drill is behind the paint",
  ])('treats as ordinary: %s', (text) => expect(soundsSecret(text)).toBe(false));

  it.each([
    ['his gift is in the closet', true],
    ['the birthday present is under the bed', true],
    ["Dana's present is in the closet", true],
    ['The gift wrap is in the closet', false],
    ['The keys are here at present', false],
  ])('%s -> about a gift: %s', (text, expected) => expect(mentionsGift(text)).toBe(expected));

  it('describes age from the sighting time', () => {
    expect(formatAge('2026-12-24T11:59:50Z', NOW)).toBe('just now');
    expect(formatAge('2026-12-24T11:00:00Z', NOW)).toBe('1 hour ago');
    expect(formatAge('2026-12-21T12:00:00Z', NOW)).toBe('3 days ago');
  });
});

describe('executeObjectTool', () => {
  it('stores "my" as the member\'s name and reports a move', async () => {
    const rpc = saving({ name: "Sam's passport", previousPlace: 'safe' });
    const out = await run1('rememberObject', { name: 'my passport', place: ' desk ' }, rpc);
    expect(rpc).toHaveBeenCalledWith('hermes_object_remember', {
      p_household_id: 'hh-1', p_member_id: 'm-sam', p_name: "Sam's passport", p_normalized_name: 'sams passport', p_place: 'desk', p_private: null,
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
    expect(out).toMatchObject({ ok: false, result: 'Nothing was forgotten. To delete one, send only "forget" and its full name: spare keys.' });
    expect(rpc).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce([obj('spare keys')]).mockResolvedValueOnce(true);
    expect(await run1('forgetObject', { name: 'the spare keys' }, rpc, caller, 'forget the spare keys')).toMatchObject({ ok: true, kind: 'report' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_forget', expect.objectContaining({ p_object_id: 'id-spare keys' }));
  });

  it('finishes a request to forget two objects', async () => {
    const turn = { forgottenNames: new Set<string>(), askedWhich: false };
    const saved = [obj('keys'), obj('passport')];
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'hermes_object_list') return [...saved];
      saved.splice(saved.findIndex((o) => o.id === args.p_object_id), 1);
      return true;
    });
    for (const name of ['keys', 'passport']) {
      const out = await executeObjectTool(caller, 'forgetObject', { name }, { rpc, userText: 'forget the keys and the passport', turn });
      expect(out.ok).toBe(true);
    }
    expect(saved).toEqual([]);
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

  it('saves privately when the model or the words ask for it, and says so', async () => {
    const ring = { name: 'ring', place: 'sock drawer' };
    for (const [params, text] of [
      [ring, 'secret: the ring is in my sock drawer'],
      [ring, 'the ring is in my sock drawer, just for me'],
      [ring, 'the ring, a gift for Dana, is in my sock drawer'],
      [{ ...ring, private: true }, 'the ring is in my sock drawer'],
    ] as const) {
      const rpc = saving({ name: 'ring', previousPlace: null, private: true, sharedCopy: false });
      const out = await executeObjectTool(caller, 'rememberObject', params, { rpc, userText: text });
      expect(rpc).toHaveBeenCalledWith('hermes_object_remember', expect.objectContaining({ p_private: true }));
      expect(out.result).toBe('ring: sock drawer. Only you can see this.');
    }
  });

  it('warns when an older shared location for the same object is still visible', async () => {
    const rpc = saving({ name: 'ring', previousPlace: null, private: true, sharedCopy: true });
    const out = await run1('rememberObject', { name: 'ring', place: 'safe', private: true }, rpc);
    expect(out.result).toContain('The rest of the family still sees a shared ring');
    expect(out.result).toContain('"forget the shared ring"');
  });

  it('does not show where a private object is when its owner uses a shorter name', async () => {
    const mine = [{ ...obj("Sam's watch", 'safe'), private: true }];
    const rpc = saving({ name: 'watch', previousPlace: null, private: false, sharedCopy: false }, mine);
    const report = (userText: string, params: Record<string, unknown>) =>
      run1('rememberObject', { place: 'gym bag', ...params }, rpc, caller, userText);
    const out = await report('The watch is in the gym bag now', { name: 'watch' });
    expect(out).toMatchObject({ ok: false, private: true });
    expect(out.result).toContain("Sam's watch");
    expect(rpc).toHaveBeenCalledTimes(1);

    await report('My watch is in the gym bag now', { name: 'my watch' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'sams watch', p_private: null }));
    await report('The shared watch is in the gym bag now', { name: 'shared watch' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'watch', p_private: false }));
    // A second word in common is enough to ask, even when neither name contains the other.
    expect((await report("Dana's watch is in the gym bag", { name: "Dana's watch" })).ok).toBe(false);
    await report('The passport is in the gym bag now', { name: 'passport' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'passport' }));
  });

  it('saves nothing more in a turn once it has asked which object is meant', async () => {
    const turn = { forgottenNames: new Set<string>(), askedWhich: false };
    const rpc = saving({ name: 'x', previousPlace: null }, [{ ...obj('keys', 'safe'), private: true }]);
    for (const name of ['car keys', 'car keys', 'keys']) {
      const out = await executeObjectTool(caller, 'rememberObject', { name, place: 'bowl', private: name === 'keys' },
        { rpc, turn, userText: 'the car keys are in the kitchen bowl' });
      expect(out.ok).toBe(false);
    }
    expect(rpc.mock.calls.every(([fn]) => fn === 'hermes_object_list')).toBe(true);
  });

  it('updates a shared object that is already saved without asking, if the user named it', async () => {
    const rpc = saving({ name: 'spare keys', previousPlace: 'hook' }, [{ ...obj('keys', 'safe'), private: true }, obj('spare keys', 'hook')]);
    const report = (userText: string) => run1('rememberObject', { name: 'spare keys', place: 'drawer' }, rpc, caller, userText);
    expect((await report('the spare keys are in the drawer')).ok).toBe(true);
    expect((await report('the keys are in the drawer')).ok).toBe(false);
  });

  it('keeps "shared" in a new name unless it is needed to tell two objects apart', async () => {
    const save = async (saved: ObjectRecord[]) => {
      const rpc = saving({ name: 'x', previousPlace: null }, saved);
      await run1('rememberObject', { name: 'shared drive', place: 'desk' }, rpc, caller, 'the shared drive is in the desk');
      return rpc.mock.lastCall?.[1].p_normalized_name;
    };
    expect(await save([obj('drive', 'bag')])).toBe('shared drive');
    expect(await save([{ ...obj('drive', 'bag'), private: true }])).toBe('drive');
  });

  it('lets "shared" win over an earlier message about something private', async () => {
    const rpc = saving({ name: 'car keys', previousPlace: null }, [{ ...obj('keys', 'safe'), private: true }]);
    await executeObjectTool(caller, 'rememberObject', { name: 'car keys', place: 'bowl' }, {
      rpc, userText: 'the shared car keys are in the bowl', earlierUserText: 'keep it private, the keys are in the safe\nthe car keys are in the bowl',
    });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'car key', p_private: false }));
  });

  it.each([
    ['This is a surprise for Dana', true],
    ['This is a surprise for Dana at Christmas', true],
    ['any gift ideas for Grandma?', null],
    ['what gift can I make for mom', null],
    ['secret: the ring is in my drawer', true],
    ["Don't tell Dana, her surprise party is on Friday", true],
    ['Dana is not supposed to know what I got her for Christmas', true],
  ])('after "%s", an ordinary save has private = %s', async (earlierUserText, expected) => {
    const rpc = saving({ name: 'necklace', previousPlace: null });
    await executeObjectTool(caller, 'rememberObject', { name: 'necklace', place: 'attic' }, { rpc, earlierUserText, userText: 'the necklace is in the attic' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_private: expected }));
  });

  // [what the user said, the name the model passed, private objects, shared objects, what must happen]
  it.each([
    ["Dana's necklace is in the bag", 'necklace', ["Dana's necklace"], ['necklace'], 'ask'],
    ['the spare keys are in the bag', 'keys', ['spare keys'], ['keys'], 'ask'],
    ['the necklace is in the bag', 'necklace', ["Dana's necklace"], ['necklace'], 'ask'],
    ['the spare keys are in the bag', 'spare keys', ['keys'], ['spare keys'], 'unchanged'],
    ['the shared necklace is in the bag', 'necklace', ["Dana's necklace"], ['necklace'], 'shared'],
    ['the shared drive is in the bag', 'shared drive', ['shared drive'], [], 'unchanged'],
    ['the shared drive is in the bag', 'drive', ['shared drive'], [], 'ask'],
    ['not the shared watch, my watch is in the bag', 'my watch', ["Sam's watch"], [], 'unchanged'],
    ['not the shared watch, my watch is in the bag', 'watch', ["Sam's watch"], [], 'ask'],
    ["Not the family's shared watch, the watch is in the bag", 'watch', ["Sam's watch"], [], 'ask'],
    ["It isn't the shared watch", 'watch', ["Sam's watch"], [], 'ask'],
    ['My watch is next to the shared watch, in the bag', 'my watch', ["Sam's watch"], [], 'unchanged'],
    ['the shared watch is in the drawer and mine is in the bag', 'watch', ["Sam's watch"], [], 'ask'],
    ['the shared car keys are in the bag', 'car keys', ['keys'], [], 'shared'],
    ['the birthday necklace is in the bag', 'birthday necklace', ['necklace for Dana'], [], 'ask'],
    ['the passport is next to my watch in the bag', 'passport', ["Sam's watch"], [], 'unchanged'],
  ])('%s (as "%s") with private %j and shared %j -> %s', async (userText, name, hidden, open, expected) => {
    const rpc = saving({ name: 'x', previousPlace: null }, [...hidden.map((n) => ({ ...obj(n), private: true as const })), ...open.map((n) => obj(n))]);
    const out = await run1('rememberObject', { name, place: 'bag' }, rpc, caller, userText);
    const saved = rpc.mock.calls.find(([fn]) => fn === 'hermes_object_remember')?.[1];
    expect(saved ? { null: 'unchanged', false: 'shared', true: 'private' }[String(saved.p_private)] : out.ok ? '?' : 'ask').toBe(expected);
  });

  it('keeps "mine" private when the user turns down the shared one', async () => {
    const rpc = saving({ name: 'x', previousPlace: null }, [{ ...obj("Sam's watch"), private: true }]);
    await run1('rememberObject', { name: 'my watch', place: 'bag', private: true }, rpc, caller, 'No, not the shared watch, I mean mine');
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_private: true }));
  });

  it.each([
    ['I got Dana a necklace as a gift', 'it is in the hall closet'],
    ["I just got Dana's birthday present", "It's a necklace, I put it in the hall closet"],
    ['I bought a present for Dana', "it's a necklace, it's in the hall closet"],
    ["I hid nothing, but Dana's christmas present came, a necklace", 'the necklace is in the hall closet'],
  ])('remembers that it is a gift: "%s", then "%s"', async (earlierUserText, userText) => {
    const rpc = saving({ name: 'x', previousPlace: null });
    await executeObjectTool(caller, 'rememberObject', { name: 'necklace', place: 'hall closet' }, { rpc, earlierUserText, userText });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_private: true }));
  });

  it('finds an object when the question says "private" or "shared"', async () => {
    const saved = [{ ...obj("Sam's watch", 'safe'), private: true as const }, obj('watch', 'hook'), obj('car keys', 'bowl')];
    const find = async (name: string) => (await run1('findObject', { name }, vi.fn().mockResolvedValue(saved))).result;
    expect(await find('my private watch')).toContain("Sam's watch: safe");
    expect(await find('private watch')).toContain("Sam's watch: safe");
    expect(await find('shared watch')).toContain('watch: hook');
    expect(await find('shared car keys')).toContain('car keys: bowl');
  });

  it('answers with both when a shared and a private object have the same name', async () => {
    const both = [{ ...obj('ring', 'safe'), private: true }, obj('ring', 'desk')];
    const out = await run1('findObject', { name: 'ring' }, vi.fn().mockResolvedValue(both));
    expect(out.result).toBe('ring: safe (Alex said so 3 days ago; only you can see this)\nring: desk (Alex said so 3 days ago)');
    expect(out.private).toBe(true);
  });

  it.each([
    ['forget the ring', 'ring', null],
    ['forget the private ring', 'ring', 'private-id'],
    ['forget the shared ring', 'shared ring', 'id-ring'],
    ['forget the shared ring, keep the private ring', 'ring', null],
    ['forget the shared ring and the private ring', 'shared ring', 'id-ring'],
    ['forget the shared ring and the private ring', 'ring', null],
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

  it('applies "private" only to the object next to it', async () => {
    const pair = (name: string) => [{ ...obj(name), id: `private-${name}`, private: true as const }, obj(name)];
    const say = async (name: string) => {
      const rpc = vi.fn().mockResolvedValueOnce([...pair('keys'), ...pair('passport')]).mockResolvedValue(true);
      const out = await run1('forgetObject', { name }, rpc, caller, 'Forget the keys and the private passport');
      return out.ok ? rpc.mock.lastCall?.[1].p_object_id : out.result;
    };
    expect(await say('keys')).toContain('There is a shared keys and a private one');
    expect(await say('passport')).toBe('private-passport');
  });

  it('never takes "shared" out of a name that is saved', async () => {
    for (const name of ['drive', 'shared drive']) {
      const rpc = vi.fn().mockResolvedValueOnce([obj('drive'), obj('shared drive')]).mockResolvedValue(true);
      const out = await run1('forgetObject', { name }, rpc, caller, 'forget the shared drive');
      expect(out.ok).toBe(name === 'shared drive');
    }
    const afterwards = vi.fn().mockResolvedValue([obj('drive')]);
    const out = await executeObjectTool(caller, 'forgetObject', { name: 'drive' },
      { rpc: afterwards, userText: 'forget the shared drive', turn: { forgottenNames: new Set(['shared drive']), askedWhich: false } });
    expect(out.ok).toBe(false);
  });

  it('can still tell two objects apart when their name says shared', async () => {
    const both = [{ ...obj('shared drive password'), id: 'private-id', private: true }, obj('shared drive password')];
    const rpc = vi.fn().mockResolvedValueOnce(both).mockResolvedValue(true);
    expect((await run1('forgetObject', { name: 'shared drive password' }, rpc, caller, 'forget the private shared drive password')).ok).toBe(true);
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_forget', expect.objectContaining({ p_object_id: 'private-id' }));
  });

  it('can delete an object whose own name says private', async () => {
    const rpc = vi.fn().mockResolvedValueOnce([obj('private diary')]).mockResolvedValue(true);
    expect((await run1('forgetObject', { name: 'private diary' }, rpc, caller, 'forget the private diary')).ok).toBe(true);
  });

  it('puts back a "my" that the model dropped', async () => {
    const rpc = saving({ name: "Sam's keys", previousPlace: null });
    await run1('rememberObject', { name: 'keys', place: 'car' }, rpc, caller, 'My keys are in the car');
    expect(rpc).toHaveBeenCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'sams key' }));
    const found = await run1('findObject', { name: 'keys' }, vi.fn().mockResolvedValue([obj('keys', 'hook'), obj("Sam's keys", 'car')]), caller, 'where are my keys?');
    expect(found.result).toContain("Sam's keys: car");
    await run1('rememberObject', { name: 'the keys', place: 'car' }, rpc, caller, 'My keys are in the car');
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'sams key' }));
    await run1('rememberObject', { name: 'keys', place: 'hook' }, rpc, caller, 'my keys are in my bag and the keys are on the hook');
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'key' }));
    await executeObjectTool(caller, 'rememberObject', { name: 'keys', place: 'car' }, { rpc, userText: 'in the car', earlierUserText: 'Where did I put my keys?' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_normalized_name: 'sams key' }));
    const unnamed = { ...caller, memberName: undefined };
    expect((await run1('rememberObject', { name: 'keys', place: 'car' }, rpc, unnamed, 'My keys are in the car')).ok).toBe(false);
  });

  it('checks the earlier message when a short answer does not name the object', async () => {
    const rpc = saving({ name: 'x', previousPlace: null, private: false, sharedCopy: false });
    const say = (userText: string, name: string) => executeObjectTool(caller, 'rememberObject', { name, place: 'sock drawer' },
      { rpc, userText, earlierUserText: "Don't tell Sam where I put the ring" });
    await say('the sock drawer', 'ring');
    await say('the ring is in the sock drawer', 'ring');
    await say('the spare keys are in the sock drawer', 'spare keys');
    await executeObjectTool(caller, 'rememberObject', { name: 'necklace', place: 'attic' },
      { rpc, userText: 'the necklace is in the attic', earlierUserText: 'thanks\nCan you keep a secret?' });
    expect(rpc.mock.calls.filter(([fn]) => fn === 'hermes_object_remember').map(([, args]) => args.p_private)).toEqual([true, true, true, true]);
  });

  it('lets a child save and find, but not forget or keep a secret', async () => {
    const kid = { ...caller, memberName: 'Kid', role: 'child' };
    const rpc = saving({ name: 'ball', previousPlace: null, private: false, sharedCopy: false });
    expect(await run1('rememberObject', { name: 'ball', place: 'shed' }, rpc, kid, 'the ball is in the shed')).toMatchObject({ ok: true, result: 'ball: shed' });
    expect((await run1('findObject', { name: 'ball' }, vi.fn().mockResolvedValue([obj('ball', 'shed')]), kid)).result).toContain('ball: shed');

    const untouched = saving({ name: 'vase', previousPlace: null });
    expect((await run1('forgetObject', { name: 'ball' }, untouched, kid, 'forget the ball')).ok).toBe(false);
    expect((await run1('rememberObject', { name: 'vase', place: 'bin', private: true }, untouched, kid, 'the vase is in the bin')).ok).toBe(false);
    expect((await run1('rememberObject', { name: 'vase', place: 'bin' }, untouched, kid, "don't tell mom the vase is in the bin")).ok).toBe(false);
    expect(untouched.mock.calls.every(([fn]) => fn === 'hermes_object_list')).toBe(true);
  });

  it('refuses any other role before a database call', async () => {
    const rpc = vi.fn();
    expect((await run1('findObject', { name: 'keys' }, rpc, { ...caller, role: 'pet' })).ok).toBe(false);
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

  it('holds back a shared save in a later step once a private object was read', async () => {
    const d = deps();
    d.objectTool.mockResolvedValue({ ok: true, kind: 'read', result: 'keys: safe', private: true });
    const res = await loop(d, [find], [{ type: 'addTask', params: { text: 'Get the keys from the safe' } }]);
    expect(d.executeTool).not.toHaveBeenCalled();
    expect(res.serverExecutedActions.map((a) => a.ok)).toEqual([true, false]);
    expect(res.serverExecutedActions[0]).not.toHaveProperty('private');
  });

  it('holds back shared writes in the same reply as a gift, even if the model did not mark it private', async () => {
    const d = deps();
    d.objectTool.mockResolvedValue({ ok: true, kind: 'write', result: 'necklace: closet', private: true });
    const save = { type: 'rememberObject', params: { name: 'necklace', place: 'closet' } };
    const res = await executeHermesChatTurn({
      caller, userText: "Dana's present, the necklace, is in the closet",
      actions: [save, { type: 'addTask', params: { text: 'Wrap the necklace' } }, { type: 'updateMemory', params: { content: 'necklace in closet' } }],
    }, d);
    expect(d.executeTool).not.toHaveBeenCalled();
    expect(res.remainingActions).toEqual([]);
    expect(res.serverExecutedActions.map((a) => a.ok)).toEqual([true, false, false]);
  });

  it('shows the same refusal once when the model tries another name', async () => {
    const d = deps();
    d.objectTool.mockResolvedValue({ ok: false, kind: 'report', result: 'Nothing was forgotten.' });
    const forget = (name: string) => ({ type: 'forgetObject', params: { name } });
    const res = await loop(d, [forget('keys')], [forget('spare keys')]);
    expect(d.objectTool).toHaveBeenCalledTimes(2);
    expect(res.serverExecutedActions).toHaveLength(1);
  });

  it('runs a forget again after a database error', async () => {
    const d = deps();
    const forget = { type: 'forgetObject', params: { name: 'keys' } };
    d.objectTool.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ ok: true, kind: 'report', result: 'Forgot keys.' });
    const res = await loop(d, [forget], [forget], [forget]);
    expect(res.serverExecutedActions.map((a) => a.ok)).toEqual([false, true]);
  });

  it('passes the earlier user message to the object tool', async () => {
    const d = deps();
    const callModel = vi.fn().mockResolvedValueOnce(step([find])).mockResolvedValue(step([], 'ok'));
    await runHermesAgentLoop({
      caller, userText: 'the sock drawer', callModel,
      messages: [{ role: 'user', content: 'keep a secret?' }, { role: 'assistant', content: 'Sure' }, { role: 'user', content: 'the sock drawer' }],
    }, d);
    expect(d.objectTool.mock.calls[0][3]).toMatchObject({ earlierUserText: 'keep a secret?' });
  });

  it('saves an object privately in a private turn, and never through the private list path', async () => {
    const d = deps();
    const res = await executeHermesChatTurn({
      caller, userText: 'Keep this private: the gift is in the closet',
      actions: [{ type: 'rememberObject', params: { name: 'gift', place: 'closet', private: true } }, find, milk],
    }, d);
    expect(d.objectTool.mock.calls.map((c) => c[1])).toEqual(['rememberObject', 'findObject']);
    expect(d.objectTool.mock.calls[0][3]).toMatchObject({ userText: 'Keep this private: the gift is in the closet' });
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

describe('undo, past places and second names', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const item = (name: string, over: Partial<ObjectRecord> = {}): ObjectRecord =>
    ({ ...obj(name, 'drawer'), sightingId: 7, reportedByMe: true, seenAt: at(5), ...over });
  const fake = (saved: ObjectRecord[], results: Record<string, unknown> = {}) =>
    vi.fn(async (fn: string, _args: Record<string, unknown>): Promise<unknown> => (fn === 'hermes_object_list' ? saved : results[fn]));
  const run = (tool: string, params: Record<string, unknown>, rpc: ReturnType<typeof fake>, userText: string, over = {}) =>
    executeObjectTool(caller, tool, params, { rpc, userText, now: () => now, ...over });
  const undone = { hermes_object_undo: { status: 'undone', place: 'hook', seenAt: at(3000), reportedBy: 'Alex' } };
  const changed = (rpc: ReturnType<typeof fake>) => rpc.mock.calls.filter(([fn]) => fn !== 'hermes_object_list');

  it('undoes the newest report and says what counts again', async () => {
    const rpc = fake([item('keys')], undone);
    const out = await run('undoObjectMove', { name: 'keys' }, rpc, 'Undo the last move of the keys');
    expect(out).toMatchObject({ ok: true, result: 'Removed the report "drawer". keys: hook (Alex said so 2 days ago)' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_undo', expect.objectContaining({ p_object_id: 'id-keys', p_sighting_id: 7 }));
  });

  it.each([
    ['The keys are in the car', 'keys'],
    ["Don't undo the keys", 'keys'],
    ['Did you undo the keys?', 'keys'],
    ['Put the keys back to the drawer', 'keys'],
  ])('does not undo for "%s"', async (userText, name) => {
    const rpc = fake([item('keys')], undone);
    expect((await run('undoObjectMove', { name }, rpc, userText)).ok).toBe(false);
    expect(changed(rpc)).toEqual([]);
  });

  it('takes "undo that" as the report in your message just before, never what the model picked', async () => {
    const mine = item('remote', { seenAt: at(10) });
    const before = { earlierUserText: 'where are the keys?\nthe remote is in the drawer' };
    const theirs = item('keys', { reportedByMe: false, seenAt: at(1) });
    const first = fake([theirs, mine], undone);
    expect((await run('undoObjectMove', {}, first, 'undo that', before)).ok).toBe(true);
    expect(changed(first)[0][1].p_object_id).toBe('id-remote');

    for (const [saved, params] of [
      [[theirs, mine], { name: 'keys' }],
      [[theirs], {}],
      [[item('remote', { seenAt: at(90) })], {}],
    ] as [ObjectRecord[], Record<string, unknown>][]) {
      const rpc = fake(saved, undone);
      expect((await run('undoObjectMove', params, rpc, 'undo that', before)).ok).toBe(false);
      expect(changed(rpc)).toEqual([]);
    }
  });

  it.each([
    'Forget the drill',
    'the drill is in the garage',
    'where is the passport, in the drawer?',
    'forget the passport in the drawer',
    'undo the passport in the drawer',
    'the passport is also called the blue book',
  ])('does not undo the passport report when "undo that" follows "%s"', async (earlierUserText) => {
    const rpc = fake([item('passport')], undone);
    expect((await run('undoObjectMove', {}, rpc, 'Undo that', { earlierUserText })).ok).toBe(false);
    expect(changed(rpc)).toEqual([]);
  });

  it.each([
    ['Add batteries for the drill to the shopping list', 'the garage', false],
    ['Add batteries for the drill in the garage to the shopping list', 'the garage', false],
    ['The drill is in the kitchen', 'the kitchen drawer', false],
    ['The drill is over there', 'the', false],
    ['The drill is in the garage', 'the garage', true],
    ['I moved the drill to the top shelf in the garage', 'top shelf, garage', true],
    ['the drill is in my desk', 'my desk', true],
  ])('takes "undo that" after "%s" with the place "%s": %s', async (earlierUserText, place, ok) => {
    const rpc = fake([item('drill', { place })], undone);
    expect((await run('undoObjectMove', {}, rpc, 'Undo that', { earlierUserText })).ok).toBe(ok);
    expect(changed(rpc)).toHaveLength(ok ? 1 : 0);
  });

  it.each(['clicker', 'shared clicker', 'the shared clicker'])('updates the shared object after its own question, with the name "%s"', async (name) => {
    const saved = [item('garage remote', { id: 'private-id', private: true }), item('clicker', { otherNames: ['garage remote'] })];
    const rpc = fake(saved, { hermes_object_remember: { name: 'clicker', previousPlace: 'drawer', private: false, sharedCopy: false } });
    expect((await run('rememberObject', { name, place: 'table' }, rpc, 'The shared clicker is on the table')).ok).toBe(true);
    expect(changed(rpc)[0][1]).toMatchObject({ p_name: 'clicker', p_normalized_name: 'clicker', p_private: false });
  });

  it('shows both places when a shared and a private object have one name, also for part of it', async () => {
    const rpc = fake([item('car keys', { place: 'safe', private: true }), item('car keys', { place: 'hook' })]);
    const { result } = await run('findObject', { name: 'keys' }, rpc, 'Where are the keys?');
    expect(result).toContain('safe');
    expect(result).toContain('hook');
  });

  it('does not undo a correction that was saved in the same turn', async () => {
    const turn = { forgottenNames: new Set<string>(), askedWhich: false };
    const rpc = fake([item('drill')], { ...undone, hermes_object_remember: { name: 'drill', previousPlace: 'drawer', private: false, sharedCopy: false } });
    const text = 'That was wrong, the drill is in the car';
    expect((await run('rememberObject', { name: 'drill', place: 'car' }, rpc, text, { turn })).ok).toBe(true);
    expect((await run('undoObjectMove', { name: 'drill' }, rpc, text, { turn })).ok).toBe(false);
    expect(changed(rpc)).toHaveLength(1);
  });

  // The shared "clicker" is also called "garage remote".
  it('saves a private report under the name you used, not under the name of a shared object', async () => {
    const clicker = item('clicker', { otherNames: ['garage remote'] });
    const rpc = fake([clicker], { hermes_object_remember: { name: 'garage remote', previousPlace: null, private: true, sharedCopy: false } });
    const out = await run('rememberObject', { name: 'garage remote', place: 'my desk', private: true }, rpc, "I hid the garage remote in my desk, don't tell anyone");
    expect(changed(rpc)[0][1]).toMatchObject({ p_normalized_name: 'garage remote', p_private: true });
    expect(out.result).toContain('also a name for the shared clicker');
    expect(out.result).not.toContain('forget');
  });

  it.each([
    ['garage remote', 'garage remote', 'garage remote'],
    ['clicker', 'garage remote', 'ask'],
    ['garage remote', 'clicker', 'ask'],
    ['clicker', 'clicker', 'clicker'],
  ])('never shares a later report of "%s" while you keep "%s" private', async (said, hidden, expected) => {
    const rpc = fake([item(hidden, { id: 'private-id', private: true }), item('clicker', { otherNames: ['garage remote'] })],
      { hermes_object_remember: { name: said, previousPlace: null, private: true, sharedCopy: false } });
    const out = await run('rememberObject', { name: said, place: 'sock drawer' }, rpc, `The ${said} is in my sock drawer`);
    if (expected === 'ask') {
      expect(out).toMatchObject({ ok: false, private: true });
      expect(changed(rpc)).toEqual([]);
    } else {
      expect(changed(rpc)[0][1]).toMatchObject({ p_normalized_name: expected, p_private: null });
    }
    const shared = await run('rememberObject', { name: said, place: 'hook' }, rpc, `The shared ${said} is on the hook`);
    expect(shared.ok).toBe(true);
    expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_normalized_name: 'clicker', p_private: false });
  });

  // The model can save "I hid the garage remote" as "clicker", and the next report as "garage remote".
  it.each([['clicker', 'garage remote'], ['garage remote', 'clicker']])(
    'keeps one private object when "%s" is private and the next private report says "%s"', async (first, next) => {
      const rpc = fake([item(first, { id: 'private-id', private: true }), item('clicker', { otherNames: ['garage remote'] })],
        { hermes_object_remember: { name: first, previousPlace: 'attic', private: true, sharedCopy: false } });
      const out = await run('rememberObject', { name: next, place: 'sock drawer', private: true }, rpc, `I hid the ${next} in the sock drawer, keep it private`);
      expect(changed(rpc)[0][1]).toMatchObject({ p_normalized_name: first, p_private: true });
      expect(out.result).toContain('shared clicker');
    });

  it.each([
    ['clicker', 'garage remote', false], ['clicker', 'clicker', false], ['garage remote', 'clicker', false], ['garage remote', 'garage remote', false],
    ['clicker', 'garage remote', true], ['garage remote', 'clicker', true],
  ])('shows your private "%s" when you ask for "%s" (history: %s)', async (hidden, name, history) => {
    const saved = [item(hidden, { id: 'private-id', place: 'closet', private: true }), item('clicker', { place: 'hook', otherNames: ['garage remote'] })];
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown>): Promise<unknown> =>
      (fn === 'hermes_object_list' ? saved : [{ place: args.p_object_id === 'private-id' ? 'closet' : 'hook', seenAt: at(5), reportedBy: 'Sam' }]));
    const out = await run('findObject', { name, history }, rpc, `Where is the ${name}?`);
    expect(out.private).toBe(true);
    expect(out.result).toContain('closet');
    expect(out.result).toContain('hook');
  });

  it('leaves your private object out when you ask for the shared one', async () => {
    const rpc = fake([item('clicker', { private: true, place: 'closet' }), item('remote', { place: 'hook', otherNames: ['clicker'] })]);
    const out = await run('findObject', { name: 'shared remote' }, rpc, 'Where is the shared remote?');
    expect(out.result).toContain('hook');
    expect(out.result).not.toContain('closet');
    expect(out.private).toBeUndefined();
  });

  it('names the place that the family still sees, so it is not mixed up with your old private place', async () => {
    const rpc = fake([item('stapler', { id: 'private-id', place: 'attic', private: true }), item('stapler', { place: 'porch', otherNames: ['clacker'] })],
      { hermes_object_remember: { name: 'stapler', previousPlace: 'attic', private: true, sharedCopy: true } });
    for (const name of ['stapler', 'clacker']) {
      const { result } = await run('rememberObject', { name, place: 'closet', private: true }, rpc, `I hid the ${name} in the closet, keep it private`);
      expect(result).toContain('stapler: closet (was: attic, also private).');
      expect(result).toContain('The rest of the family still sees a shared stapler: porch.');
    }
  });

  it('shows every object that has exactly this name', async () => {
    const rpc = fake([item('ring', { place: 'safe', private: true }), item('keys', { place: 'hook', otherNames: ['ring'] })]);
    const { result } = await run('findObject', { name: 'ring' }, rpc, 'where is the ring?');
    expect(result).toContain('ring: safe');
    expect(result).toContain('keys (also called ring): hook');
  });

  it.each([
    ["Also call Dana's necklace the sparkly one", 'necklace'],
    ['Also call the necklace the sparkly one', 'necklace'],
  ])('does not put a second name on a shared object that may be your private one: %s', async (userText, name) => {
    const saved = [item("Dana's necklace", { private: true }), item('necklace')];
    const rpc = fake(saved, { hermes_object_other_name: 'added' });
    expect(await run('nameObject', { name, otherName: 'sparkly one' }, rpc, userText)).toMatchObject({ ok: false, private: true });
    expect(changed(rpc)).toEqual([]);
    expect((await run('nameObject', { name: "Dana's necklace", otherName: 'sparkly one' }, rpc, "Also call Dana's necklace the sparkly one")).ok).toBe(true);
    expect((await run('nameObject', { name: 'necklace', otherName: 'sparkly one' }, rpc, 'Also call the shared necklace the sparkly one')).ok).toBe(true);
    expect(changed(rpc).map(([, args]) => args.p_object_id)).toEqual(["id-Dana's necklace", 'id-necklace']);
  });

  it('asks before forgetting an object whose name is also a second name of another', async () => {
    const rpc = fake([item('pendant', { private: true, otherNames: ['necklace'] }), item('necklace')], { hermes_object_forget: true });
    expect((await run('forgetObject', { name: 'necklace' }, rpc, 'Forget the necklace')).ok).toBe(false);
    expect(changed(rpc)).toEqual([]);
    expect((await run('forgetObject', { name: 'necklace' }, rpc, 'Forget the shared necklace')).ok).toBe(true);
  });

  it('undoes one report for each message, and asks when two objects have the name', async () => {
    const turn = { forgottenNames: new Set<string>(), askedWhich: false };
    const rpc = fake([item('keys')], undone);
    await run('undoObjectMove', { name: 'keys' }, rpc, 'undo the keys', { turn });
    expect((await run('undoObjectMove', { name: 'keys' }, rpc, 'undo the keys', { turn })).ok).toBe(false);
    expect(changed(rpc)).toHaveLength(1);

    const pair = [item('keys', { id: 'private-id', private: true }), item('keys')];
    const both = fake(pair, undone);
    expect(await run('undoObjectMove', { name: 'keys' }, both, 'undo the keys')).toMatchObject({ ok: false, private: true });
    expect(changed(both)).toEqual([]);
    expect((await run('undoObjectMove', { name: 'keys' }, both, 'undo the private keys')).ok).toBe(true);
    expect(changed(both)[0][1].p_object_id).toBe('private-id');
  });

  it('does not undo the only report', async () => {
    const out = await run('undoObjectMove', { name: 'keys' }, fake([item('keys')], { hermes_object_undo: { status: 'only' } }), 'undo the keys');
    expect(out).toMatchObject({ ok: false });
    expect(out.result).toContain('forget the keys');
  });

  it('lists past places for adults, and only the current one for children', async () => {
    const history = { hermes_object_history: [{ place: 'drawer', seenAt: at(5), reportedBy: 'Sam' }, { place: 'hook', seenAt: at(3000), reportedBy: null }] };
    const out = await run('findObject', { name: 'keys', history: true }, fake([item('keys')], history), 'where were the keys before?');
    expect(out.result).toBe('keys, newest first:\n- drawer (Sam said so 5 minutes ago)\n- hook (a former member said so 2 days ago)');
    const kid = fake([item('keys')], history);
    const seen = await executeObjectTool({ ...caller, role: 'child' }, 'findObject', { name: 'keys', history: true }, { rpc: kid, now: () => now });
    expect(seen.result).toContain('keys: drawer');
    expect(changed(kid)).toEqual([]);
  });

  it('adds and removes a second name that the user said', async () => {
    const rpc = fake([item('clicker')], { hermes_object_other_name: 'added' });
    const out = await run('nameObject', { name: 'clicker', otherName: 'garage remote' }, rpc, 'The clicker is also called the garage remote');
    expect(out).toMatchObject({ ok: true, result: 'You can now also call clicker "garage remote".' });
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_other_name', expect.objectContaining({ p_normalized_name: 'garage remote', p_remove: false }));
    await run('nameObject', { name: 'clicker', otherName: 'garage remote', remove: true }, rpc, 'Stop calling the clicker the garage remote');
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_other_name', expect.objectContaining({ p_remove: true }));
  });

  it('refuses a second name that the model made up, or a secret one on a shared object', async () => {
    const rpc = fake([item('box')], { hermes_object_other_name: 'added' });
    expect((await run('nameObject', { name: 'box', otherName: 'crate' }, rpc, 'give the box another name')).ok).toBe(false);
    expect((await run('nameObject', { name: 'box', otherName: "Dana's present" }, rpc, "also call the box Dana's present")).ok).toBe(false);
    expect((await run('nameObject', { name: 'chest', otherName: 'crate' }, rpc, 'the chest is also a crate')).ok).toBe(false);
    expect(changed(rpc)).toEqual([]);
  });

  it('finds and moves an object by its second name', async () => {
    const saved = [item('clicker', { otherNames: ['garage remote'] })];
    const rpc = fake(saved, { hermes_object_remember: { name: 'clicker', previousPlace: 'drawer', private: false, sharedCopy: false } });
    expect((await run('findObject', { name: 'garage remote' }, rpc, '')).result).toContain('clicker (also called garage remote): drawer');
    await run('rememberObject', { name: 'garage remote', place: 'car' }, rpc, 'the garage remote is in the car');
    expect(rpc).toHaveBeenLastCalledWith('hermes_object_remember', expect.objectContaining({ p_name: 'clicker', p_normalized_name: 'clicker', p_private: false }));
  });

  // [what the user said, the name the model passed, the object that must change, private]
  it.each([
    ['the sparkler is in the bag', 'sparkler', "Dana's necklace", null],
    ['the sparkler is in the bag', "Dana's necklace", "Dana's necklace", null],
    ['the sparkler is in the bag', 'necklace', null, null],
    ['the shared sparkler is in the bag', 'sparkler', 'sparkler', false],
  ])('keeps a private object private by its second name: %s (as "%s")', async (userText, name, expected, isPrivate) => {
    const saved = [item("Dana's necklace", { private: true, otherNames: ['sparkler'] }), item('necklace')];
    const rpc = fake(saved, { hermes_object_remember: { name: 'x', previousPlace: null, private: true, sharedCopy: false } });
    const out = await run('rememberObject', { name, place: 'bag' }, rpc, userText);
    if (expected === null) {
      expect(out.ok).toBe(false);
      expect(changed(rpc)).toEqual([]);
    } else {
      expect(changed(rpc)[0][1]).toMatchObject({ p_name: expected, p_private: isPrivate });
    }
  });

  it('prefers your private object when someone else later uses its second name for a shared one', async () => {
    const saved = [item("Dana's necklace", { private: true, otherNames: ['sparkler'] }), item('sparkler')];
    const rpc = fake(saved, { hermes_object_remember: { name: 'x', previousPlace: null, private: true, sharedCopy: false } });
    await run('rememberObject', { name: 'sparkler', place: 'bag' }, rpc, 'the sparkler is in the bag');
    expect(changed(rpc)[0][1]).toMatchObject({ p_name: "Dana's necklace" });
  });

  it('forgets by the full saved name only, not by a second name', async () => {
    const saved = [item('salt'), item('pepper'), item('shaker set', { otherNames: ['salt and pepper'] })];
    for (const name of ['salt', 'pepper', 'salt and pepper', 'shaker set']) {
      const rpc = fake(saved, { hermes_object_forget: true });
      expect((await run('forgetObject', { name }, rpc, 'forget the salt and pepper')).ok).toBe(false);
      expect(changed(rpc)).toEqual([]);
    }
  });

  it('refuses a child before any database call', async () => {
    const rpc = vi.fn();
    for (const tool of ['undoObjectMove', 'nameObject', 'forgetObject']) {
      expect((await executeObjectTool({ ...caller, role: 'child' }, tool, { name: 'keys', otherName: 'fob' }, { rpc, userText: 'undo the keys fob' })).ok).toBe(false);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('who is offered object tools', () => {
  const build = (over: Record<string, unknown>) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));
    return buildHermesContext({
      householdId: 'hh-1', viewerMemberId: 'm-sam', callerRole: 'admin', canControlDevices: true,
      surface: 'hermes-chat', enableTools: true, objectMemory: true, modelId: 'm', clientSnapshot: 'x', ...over,
    } as Parameters<typeof buildHermesContext>[0]);
  };
  const offered = async (over: Record<string, unknown>) =>
    (await build(over)).tools.map((t) => t.name).filter((name) => OBJECT_TOOLS.has(name));

  it('offers forget only to adults, and nothing when the server loop does not run', async () => {
    expect(await offered({})).toEqual(['rememberObject', 'findObject', 'forgetObject', 'undoObjectMove', 'nameObject', 'lookForObject']);
    expect(await offered({ callerRole: 'child' })).toEqual(['rememberObject', 'findObject']);
    expect(await offered({ objectMemory: false })).toEqual([]);
    expect(await offered({ callerRole: 'child', objectMemory: false })).toEqual([]);
  });

  it('tells the model that a child cannot delete an object, so it does not try another tool', async () => {
    const rule = 'This user cannot delete or undo a saved object location';
    expect((await build({ callerRole: 'child' })).system).toContain(rule);
    expect((await build({})).system).not.toContain(rule);
  });
});

describe('looking with a camera', () => {
  const CAMERAS = ['Kitchen Cam', 'Living Room', "Mana's Room", 'Bedroom', 'Kids Bedroom', 'Office', 'Back Door', 'Garage', 'Barn 1', 'Barn 2'];
  const sees = (name: string, where: string) => `Verified:\nPossible, not saved: ${name}: ${where}.\nIf that is right, say "yes, save it".`;
  const KEYS = sees("Sam's keys", 'on the counter next to the toaster (Kitchen Cam)');
  const found = { status: 'looked', cameras: ['Kitchen Cam'], sighting: { place: 'on the counter next to the toaster', camera: 'Kitchen Cam' } } as const;
  const newTurn = () => ({ forgottenNames: new Set<string>(), askedWhich: false });
  const lookWith = (seen: unknown, userText: string, saved: ObjectRecord[] = [], who = caller) => {
    const look = vi.fn().mockResolvedValue(seen);
    const rpc = saving({ name: 'x', previousPlace: null, private: false, sharedCopy: false }, saved);
    const turn = newTurn();
    const call = (tool: string, params: Record<string, unknown>) => executeObjectTool(who, tool, params, { rpc, look, turn, now: () => NOW, userText });
    return { look, rpc, call, out: call('lookForObject', { name: 'my keys' }) };
  };
  /** The chat goes user, Hermes, user. Returns the place that was saved, or null. */
  const saveAfter = async (chat: string[], params: Record<string, unknown> = {}, saved: ObjectRecord[] = []) => {
    const rpc = saving({ name: "Sam's keys", previousPlace: null, private: false, sharedCopy: false }, saved);
    const messages = chat.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));
    await executeObjectTool(caller, 'rememberObject', { name: 'my keys', place: 'kitchen counter', ...params }, {
      rpc, now: () => NOW, userText: chat[chat.length - 1], earlierUserText: 'look for my keys in the kitchen', turn: { ...newTurn(), sightings: chatSightings(messages) },
    });
    return rpc.mock.calls.find(([fn]) => fn === 'hermes_object_remember')?.[1].p_place ?? null;
  };
  const LOOK = 'look for my keys in the kitchen';

  it.each([
    ['look for my keys with the kitchen camera', ['Kitchen Cam']],
    ['Look in the kitchen for my keys', ['Kitchen Cam']],
    ['look for my car keys in the kitchen please', ['Kitchen Cam']],
    ['check the living room and kitchen for my keys', ['Kitchen Cam', 'Living Room']],
    ['look in the kitchen, living room and barn 2 for my keys', ['Kitchen Cam', 'Living Room', 'Barn 2']],
    ['look in the kitchen and in the office', ['Kitchen Cam', 'Office']],
    ["can you see my keys in Mana's room?", ["Mana's Room"]],
    ['Hey Hermes, could you please check the kitchen camera for them', ['Kitchen Cam']],
    ["I can't find my keys, look in the kitchen", ['Kitchen Cam']],
    ['Where are my keys? Look in the kitchen', ['Kitchen Cam']],
    ['look for my keys, use the kitchen camera', ['Kitchen Cam']],
    ['kitchen', ['Kitchen Cam']],
    ['in the kitchen', ['Kitchen Cam']],
    ['yes, the kitchen one please', ['Kitchen Cam']],
    ['the kitchen and the office', ['Kitchen Cam', 'Office']],
    ['look in the kids bedroom for my keys', ['Kids Bedroom']],
  ])('looks only where the user says: %s', (text, expected) => {
    expect(namedCameras(text, 'my keys', CAMERAS)).toEqual(expected);
  });

  it.each([
    'look for my keys', 'look everywhere for my keys', 'look in the barn', 'look for my keys but not in the bedroom',
    'look for my keys with every camera except the bedroom', 'look in the kitchen for my keys, not the bedroom',
    "don't look in the bedroom", 'can you look for my keys? Mana needs them', 'look with Mana for my keys',
    'look for the office keys', 'look in the kitchen drawer', 'Mana lost my keys in the bedroom, look for them',
    'I was in the office. Look for my keys', 'my keys were in the bedroom', 'look in the kitchen while I check the bedroom',
    "I'll check the bedroom, can you look for my keys?", "look for my keys while I'm in the bedroom",
    'look for my keys Mana is changing in the bedroom', 'look for my keys Mana lost in the bedroom', 'let me check the bedroom, look for my keys',
    'look for my keys, I will try the bedroom', 'look for my keys, use no camera in the bedroom',
    'In the bedroom, I had my keys. Look for them', 'why did you look in the bedroom?', 'did you look in the bedroom',
    'find my keys so I can use them at the office', 'look for the keys I use at the office', 'look in the kitchen and the attic',
    "I'm in the bedroom", 'bedroom is a mess', 'you can see the bedroom is a mess', 'is Mana in the bedroom?',
  ])('asks when the message is not one clear command: %s', (text) => {
    expect(namedCameras(text, 'my keys', CAMERAS)).toEqual([]);
  });

  it('keeps the object apart from the camera', () => {
    expect(namedCameras('look for the garage remote in the garage', 'garage remote', CAMERAS)).toEqual(['Garage']);
    expect(namedCameras("look for Mana's shoes in the kitchen", 'shoes', CAMERAS)).toEqual(['Kitchen Cam']);
    expect(namedCameras('look with Mana for my keys', 'my keys', ['Mana Cam'])).toEqual([]);
    expect(namedCameras('look with the mana cam for my keys', 'my keys', ['Mana Cam'])).toEqual(['Mana Cam']);
    expect(namedCameras('look in my bedroom', 'my keys', ['Bedroom', 'My Bedroom'])).toEqual(['My Bedroom']);
    expect(namedCameras('look in my bedroom', 'my keys', ['Bedroom', 'Den'])).toEqual(['Bedroom']);
    expect(namedCameras('see I left my keys in the bedroom', 'my keys', CAMERAS)).toEqual([]);
    expect(namedCameras('find out who has my keys in the bedroom', 'my keys', CAMERAS)).toEqual([]);
    expect(namedCameras('use the wyze cam', 'my keys', ['Wyze Cam', 'Den'])).toEqual(['Wyze Cam']);
  });

  it('reports a sighting and saves nothing', async () => {
    const t = lookWith(found, LOOK);
    const out = await t.out;
    expect(out).toMatchObject({ ok: true, kind: 'read' });
    expect(KEYS).toContain(out.result);
    expect(t.look).toHaveBeenCalledWith(expect.objectContaining({ householdId: 'hh-1', object: 'keys' }));
    // The model cannot confirm its own sighting. Another object in the same message is saved.
    expect((await t.call('rememberObject', { name: 'my keys', place: 'kitchen' })).ok).toBe(false);
    expect(t.rpc.mock.calls.map(([fn]) => fn)).not.toContain('hermes_object_remember');
    expect((await t.call('rememberObject', { name: 'drill', place: 'garage' })).ok).toBe(true);
    const two = lookWith(found, `${LOOK}, the car keys are in the garage`);
    await two.out;
    expect((await two.call('rememberObject', { name: 'car keys', place: 'garage' })).ok).toBe(true);
    expect((await two.call('rememberObject', { name: 'car keys', place: 'kitchen' })).ok).toBe(false);
  });

  it('starts one look for each message, also when the first one fails', async () => {
    const t = lookWith({ status: 'failed' }, LOOK);
    await Promise.all([t.out, t.call('lookForObject', { name: 'wallet' })]);
    expect((await t.call('lookForObject', { name: 'my keys' })).result).toContain('one time for each message');
    expect(t.look).toHaveBeenCalledTimes(1);
  });

  it('gives the last saved place when the cameras are offline', async () => {
    const out = await lookWith({ status: 'offline' }, 'look for my keys', [obj("Sam's keys", 'hook')]).out;
    expect(out).toMatchObject({ ok: true, kind: 'read' });
    expect(out.result).toContain('offline');
    expect(out.result).toContain("Last saved place: Sam's keys: hook");
  });

  it('is for adults only', async () => {
    const t = lookWith(found, LOOK, [], { ...caller, role: 'child' });
    expect(await t.out).toMatchObject({ ok: false, result: 'Only adults can look through the cameras.' });
    expect(t.look).not.toHaveBeenCalled();
  });

  it('marks a private or secret object, so that nothing else is written to a shared list', async () => {
    expect(await lookWith(found, 'kitchen', [{ ...obj("Sam's keys"), private: true }]).out).toMatchObject({ private: true });
    expect(await lookWith(found, "look for Dana's present in the kitchen").out).toMatchObject({ private: true });
    expect(await lookWith(found, 'kitchen').out).not.toHaveProperty('private');
  });

  it.each(['yes, save it', 'Yes', "that's right", 'ok, save it', 'yes please', 'yes, save it, no rush', 'Yes, that\'s it. Thanks!'])('saves what the camera saw after "%s"', async (answer) => {
    expect(await saveAfter([LOOK, KEYS, answer], { place: 'near the toaster' })).toBe('on the counter next to the toaster (Kitchen Cam)');
  });

  it('keeps the "yes" while Hermes asks which object is meant', async () => {
    const which = `Not saved yet, because you keep something similar private: Sam's keys.`;
    expect(await saveAfter([LOOK, KEYS, 'yes, save it', which, 'the shared one'])).toContain('toaster');
    for (const answer of ['never mind', "no, don't save it", 'cancel', 'neither', 'leave it', "what's for dinner"]) {
      expect(await saveAfter([LOOK, KEYS, 'yes, save it', which, answer])).toBeNull();
    }
  });

  it.each([
    [['thanks']], [['no']], [["no, that's not them"]], [['yes?']], [['yes, but those are Mana\'s']], [['is that the kitchen counter?']],
    [['no, not on the kitchen counter']], [["I checked the kitchen counter and they're gone"]], [['I looked on the kitchen counter, nothing there']],
    [['the kitchen counter is empty']], [["thanks, I'll check the kitchen counter"]], [['are they on the kitchen counter']],
    [['look on the kitchen counter again']], [['thanks', 'Fine.', 'remind me to clean the kitchen counter']],
    [["it's my turn to wipe the kitchen counter"]], [["they're gone from the kitchen counter"]], [["if they're on the kitchen counter I'll get them"]],
    [['you said they are on the kitchen counter']], [['I left a mess on the kitchen counter']],
    [["They're on the kitchen counter? I'll go check."]], [["hopefully they're on the kitchen counter"]], [['put them on the kitchen counter']],
    [["they're in my bag instead of on the kitchen counter"]], [["make sure they're on the kitchen counter"]],
    [['yeah, I doubt it']], [['yeah right']], [['yes I already looked there']], [['yes, what else do you see']],
    [['no, not on the kitchen counter', 'Fine.', 'ok thanks']],
    [['is that the kitchen counter?', 'Yes.', 'ok thanks']],
    [["no, that's not them", 'Fine.', 'what is for dinner', 'Tacos. Add milk?', 'yes, add milk please']],
    [["what's for dinner", 'Tacos. Add milk?', 'yes please']],
  ])('does not save after %j', async (rest) => {
    expect(await saveAfter([LOOK, KEYS, ...rest])).toBeNull();
  });

  it('reads a very long answer quickly', async () => {
    const start = Date.now();
    await saveAfter([LOOK, KEYS, `yes ${'please save it '.repeat(500)}x`]);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('checks every sighting, and the second names of the object', async () => {
    const wallet = sees('wallet', 'on the sofa (Living Room)');
    for (const answer of ['thanks', 'yes, save it']) {
      expect(await saveAfter([LOOK, KEYS, 'look for the wallet in the living room', wallet, answer])).toBeNull();
    }
    const remote = { ...obj('garage remote'), otherNames: ['clicker'] };
    expect(await saveAfter(['look', sees('garage remote', 'on the counter (Kitchen Cam)'), 'thanks'], { name: 'clicker' }, [remote])).toBeNull();
  });

  it.each([
    ['my keys are on the kitchen counter, not the hook', 'kitchen counter'],
    ["don't forget, my keys are on the kitchen counter", 'kitchen counter'],
    ['I was wrong, my keys are on the kitchen counter', 'kitchen counter'],
    ['can you remember my keys are on the kitchen counter?', 'kitchen counter'],
    ["no, they're on the kitchen shelf", 'kitchen shelf'],
    ['I left them in the kitchen drawer', 'kitchen drawer'],
    ['keys are beside my bed', "next to Sam's bed"],
    ['my keys are in the garge', 'garage'],
    ['I left my keys at my moms', "mom's house"],
    ["no, they're in the blue bag", 'blue bag'],
  ])('an old sighting does not stop a normal report: %s', async (text, place) => {
    expect(await saveAfter([LOOK, KEYS, text], { place })).toBe(place);
    expect(await saveAfter([LOOK, KEYS, 'thanks', 'Fine.', text], { place })).toBe(place);
  });

  it('saves other objects as usual', async () => {
    expect(await saveAfter([LOOK, KEYS, 'the drill is on the kitchen shelf'], { name: 'drill', place: 'kitchen shelf' })).toBe('kitchen shelf');
  });

  it('reads the sighting from the chat in the loop', async () => {
    const objectTool = vi.fn().mockResolvedValue({ ok: true, kind: 'write', result: 'x' });
    await runHermesAgentLoop({
      caller, userText: 'yes, save it',
      messages: [{ role: 'user', content: LOOK }, { role: 'assistant', content: KEYS }, { role: 'user', content: 'yes, save it' }],
      callModel: async () => ({ text: 'Done.', actions: [{ type: 'rememberObject', params: { name: 'my keys', place: 'counter' } }], truncated: false, droppedActions: 0 }),
    }, { objectTool });
    expect(objectTool.mock.calls[0][3].turn.sightings).toEqual({
      seen: [{ name: "Sam's keys", place: 'on the counter next to the toaster (Kitchen Cam)', fresh: true }], said: ['yes, save it'],
    });
  });
});
