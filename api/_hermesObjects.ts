/**
 * Hermes object memory: where a household object was last seen.
 * An object is shared with the family, or private to the adult who saved it; the
 * database hides private ones from everyone else. Children use shared ones only. These tools never create a
 * chat run or step, so the object text is stored only in the object tables.
 */
import { supabaseRestUrl, supabaseServiceHeaders } from './_db.js';
import type { HermesCallerContext } from './_hermesExec.js';
import { hasPrivateRequest } from '../src/lib/hermesPrivacyDetect.js';

export const OBJECT_TOOLS = new Set(['rememberObject', 'findObject', 'forgetObject']);

/** Replaces the user's words as the goal of any run in a turn that uses an object tool. */
export const OBJECT_TURN_GOAL = 'Object memory turn';

export interface ObjectRecord {
  id: string;
  name: string;
  normalizedName: string;
  place: string;
  seenAt: string;
  reportedBy: string | null;
  private?: boolean;
}

export interface ObjectToolResult {
  /** The result names a private object, so a later step of this turn must not write to a shared list. */
  private?: true;
  ok: boolean;
  result: string;
  kind: 'write' | 'read' | 'report';
}

/** What the object tools did earlier in this turn. The model can call them again in a later step. */
export interface ObjectTurnState {
  /** Lets "forget the keys and the passport" finish after the keys are gone. */
  forgottenNames: Set<string>;
  /** Hermes asked which object is meant. Only the user can answer, so another try by the model saves nothing. */
  askedWhich: boolean;
}

type ObjectCaller = Pick<HermesCallerContext, 'householdId' | 'memberId' | 'memberName' | 'role'>;
export type ObjectRpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

const ADULT_ROLES = new Set(['admin', 'superadmin']);
const MAX_LISTED = 20;

async function callObjectRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(supabaseRestUrl(`rpc/${fn}`), {
    method: 'POST',
    headers: supabaseServiceHeaders(),
    body: JSON.stringify(args),
  });
  // Status only: a Postgres error body can repeat the object name into the logs.
  if (!res.ok) throw new Error(`${fn} failed: ${res.status}`);
  return res.json();
}

const clean = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim();

const singular = (word: string): string => (word.length > 3 ? word.replace(/([^s])s$/, '$1') : word);

/** Lowercase words. Keeps + and # so "C++ book" and "C# book" differ, and marks so non-Latin names survive. */
const split = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().replace(/s['’]s(?![\p{L}\p{N}])/gu, 's').replace(/['’]/g, '').split(/[^\p{L}\p{M}\p{N}+#]+/u).filter(Boolean);

const withoutArticle = (name: string): string => name.replace(/^(?:the|a|an|our)\s+(?=\S)/i, '');

/** The stored key. "The spare keys" and "spare key" are one object. */
export function normalizeObjectName(name: string): string {
  const parts = split(withoutArticle(name.trim()));
  return [...parts.slice(0, -1), ...parts.slice(-1).map(singular)].join(' ');
}

const isMine = (name: string): boolean => /^my\s+\S/i.test(name);

/** "my keys" from Sam becomes "Sam's keys", so two adults' keys stay separate. */
export function resolveObjectName(raw: unknown, memberName: string | undefined): string {
  const name = clean(raw);
  const owner = clean(memberName);
  return isMine(name) && owner ? name.replace(/^my\s+/i, () => `${owner}'s `) : name;
}

const words = (text: string): string[] => split(text).map(singular);
const covers = (a: string[], b: string[]): boolean => b.every((w) => a.includes(w));

/**
 * matches: the exact name, or every object whose name contains all the words asked for.
 * similar: objects that share only part of the question ("car" for "car keys"). Never an answer.
 */
export function matchObjects(
  raw: unknown,
  memberName: string | undefined,
  objects: ObjectRecord[],
): { matches: ObjectRecord[]; similar: ObjectRecord[] } {
  const plain = clean(raw).replace(/^my\s+(?=\S)/i, '');
  for (const name of [resolveObjectName(raw, memberName), plain]) {
    const exact = objects.filter((o) => o.normalizedName === normalizeObjectName(name));
    if (exact.length) return { matches: exact, similar: [] };
  }
  const asked = words(normalizeObjectName(plain));
  if (!asked.length) return { matches: [], similar: [] };
  const matches = objects.filter((o) => covers(words(o.normalizedName), asked));
  return { matches, similar: matches.length ? [] : objects.filter((o) => covers(asked, words(o.normalizedName))) };
}

const GIFT = /\bgifts?\b(?!\s+(?:wrap|bag|box|tag|card|paper))|(?:['’]s|\b(?:his|her|their|the|a|birthday|christmas|xmas|holiday))\s+present\b|\bpresents\b/i;
const GIVES_PLACE = /\b(?:is|are|was|were|put|left|hid|moved)\b[^.?!\n]*\b(?:in|on|under|behind|inside|at|by|near|to|above|below)\b/i;
const NOT = String.raw`\b(?:\w+n['’]t|(?:do|does|did|ca|wo|should|could|must)nt|can\s?not|not|never|no\s?one|nobody)`;
const SECRECY = new RegExp([
  /\bprivate(?:ly)?\b(?!\s+(?:school|lesson|practice|parking|property))/.source,
  /\b(?:secret(?:ly|s)?|surprise|confidential|hush|sh{2,}|hid(?:e|es|ing|den)?|peek(?:ing)?)\b/.source,
  /\bkeep\b[^.?!\n]{0,20}\bquiet\b/.source,
  /\bbetween\s+(?:us|you\s+and\s+me|me\s+and\s+you)\b/.source,
  /\bto\s+(?:yourself|ourselves|myself)\b/.source,
  /\b(?:do\s+not|don['’]?t|never)\s+(?:ever\s+)?(?:let(?!\s+me\b)|tell|show|mention|say)\b/.source,
  /\b(?:do\s+not|don['’]?t|never)\s+want\b[^.?!\n]{0,40}\b(?:know|see|find|finding)\b/.source,
  String.raw`${NOT}\b[^.?!\n]{0,30}\b(?:tell(?!\s+you\b)|finds?\s+out)\b`,
  // "I don't know where it was" is about the speaker. "I never want Sam to know" is not.
  String.raw`(?<!\b(?:i|we|you)\s+(?:(?:do|did|can|could)\s+)?)${NOT}\s+(?:know|see)s?\b`,
  String.raw`${NOT}\s+(?!know|see)\w[^.?!\n]{0,30}\b(?:know|see)s?\b`,
  String.raw`\b(?:(?:must|should)(?:n['’]?t|\s+not)|not\s+supposed\s+to)\b[^.?!\n]{0,15}\bfind\b`,
  String.raw`\b(?:so|where|somewhere)\s+(?:that\s+)?(?!i\b|we\b)[^.?!\n]{0,30}(?:n['’]t|\bnot|\bnever)\b[^.?!\n]{0,15}\bfind\b`,
].join('|'), 'i');

/** Wider than hasPrivateRequest on purpose: a save only you can see is safer than one the whole family can see. */
export const soundsSecret = (userText: string): boolean => SECRECY.test(userText) || hasPrivateRequest([], userText);
export const mentionsGift = (text: string): boolean => GIFT.test(text);

/** True when the words of the name appear together in the text. */
function mentions(text: string, name: string): boolean {
  const said = words(text);
  const wanted = words(name);
  return said.some((_, i) => wanted.every((w, k) => said[i + k] === w));
}

/** The model can drop "my". Put it back when the user only ever said "my keys", or "keys" would mean the shared keys. */
function keepMine(name: string, text: string): string {
  if (!name || isMine(name) || !mentions(text, name)) return name;
  const said = words(text);
  const wanted = words(name);
  const always = said.every((_, i) => !wanted.every((w, k) => said[i + k] === w) || said[i - 1] === 'my');
  return always ? `my ${name}` : name;
}

const FORGET_MESSAGE = new RegExp([
  /^\s*((?:(?:ok|okay|yes|yeah|hey|hi|please|now|actually|also|and|then|just|hermes|go\s+ahead\s+and|(?:can|could|would|will)\s+you|you\s+can|i(?:['’]d|\s+would)\s+like\s+you\s+to|i\s+(?:want|need)\s+you\s+to)[\s,.!]+)*)/,
  /(?:forget|delete|remove|erase|get\s+rid\s+of)\s+([\s\S]+?)([\s.!?]*)$/,
].map((pattern) => pattern.source).join(''), 'i');
const POLITE_END = /[\s,.!]+(?:please|now|too|also|thanks|thank\s+you|completely|permanently|entirely|for\s+(?:me|good)|anymore|hermes|from\s+(?:your|the)\s+memory)$/i;

/**
 * The ways to read what a message asks to forget. Empty unless the whole message
 * is one command, so nothing before or after it can cancel or change it.
 */
function forgetPhrases(userText: string): string[] {
  // A command is short. The limit also keeps the pattern fast on a very long message.
  if (userText.length > 500) return [];
  const [, opening = '', rest = '', end = ''] = userText.match(FORGET_MESSAGE) ?? [];
  if (!rest || (end.includes('?') && !/please|(?:can|could|would|will)\s+you/i.test(opening))) return [];
  const phrases = [rest];
  for (let last = rest; POLITE_END.test(last);) phrases.push(last = last.replace(POLITE_END, ''));
  return phrases.flatMap((phrase) => {
    const where = phrase.match(/^where\s+(.+?)\s+(?:are|is|was|were)$/i);
    return where ? [phrase, where[1]] : [phrase];
  });
}

const SCOPE = /\b(private|shared)\s+(?=\S)/i;
const stripScope = (text: string): string => text.replace(SCOPE, '');
const scopeOf = (text: string): string | undefined => text.match(SCOPE)?.[1].toLowerCase();

/** scope is set when "shared" or "private" is not part of a saved name, so it says which of two objects is meant. */
interface ForgetRequest { key: string; scope?: string }

/**
 * What the user's whole message asks to forget, by full name. The model picks the tool
 * input, and it does retry a refused "keys" with "Dana's keys", so a loose match here
 * would delete something nobody named.
 */
function forgetRequests(userText: string, memberName: string | undefined, savedNames: string[]): ForgetRequest[] {
  const key = (phrase: string) => normalizeObjectName(resolveObjectName(phrase, memberName));
  const read = (phrase: string): ForgetRequest | null => {
    if (savedNames.includes(key(phrase))) return { key: key(phrase) };
    const bare = key(stripScope(phrase));
    return savedNames.includes(bare) ? { key: bare, scope: scopeOf(phrase) } : null;
  };
  const phrases = forgetPhrases(userText);
  // The longest reading that is a saved name wins, so "salt and pepper shakers" is not "salt".
  for (const phrase of phrases) {
    const whole = read(phrase);
    if (whole) return [whole];
  }
  for (const phrase of phrases) {
    const parts = phrase.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(read);
    if (parts.every((part) => part !== null)) return parts;
  }
  return [];
}

export function userAskedToForget(
  userText: string,
  normalizedName: string,
  memberName: string | undefined,
  savedNames: string[] = [normalizedName],
): boolean {
  return forgetRequests(userText, memberName, savedNames).some((request) => request.key === normalizedName);
}

/** The objects to delete. More than one means a shared and a private object have this name and the user did not say which. */
function forgetTargets(
  raw: string, userText: string, memberName: string | undefined, objects: ObjectRecord[], forgottenNames: Iterable<string> = [],
): ObjectRecord[] {
  const saved = [...objects.map((o) => o.normalizedName), ...forgottenNames];
  const key = (name: string) => normalizeObjectName(resolveObjectName(name, memberName));
  const requests = forgetRequests(userText, memberName, saved).filter((request) =>
    request.key === key(raw)
    || (request.scope !== undefined && request.scope === scopeOf(raw) && request.key === key(stripScope(raw))));
  return objects.filter((o) => requests.some((request) =>
    request.key === o.normalizedName && (!request.scope || (request.scope === 'private') === (o.private === true))));
}

/** Two names that could mean one thing: "watch" and "Sam's watch", or "Dana's necklace" and "birthday necklace". */
function couldBeSame(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  return covers(x, y) || covers(y, x) || x[x.length - 1] === y[y.length - 1];
}

export function formatAge(seenAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(seenAt)) / 60_000);
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (!Number.isFinite(minutes)) return 'at an unknown time';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return ago(minutes, 'minute');
  if (minutes < 48 * 60) return ago(Math.floor(minutes / 60), 'hour');
  return ago(Math.floor(minutes / (24 * 60)), 'day');
}

const describe = (o: ObjectRecord, now: number): string =>
  `${o.name}: ${o.place} (${o.reportedBy ?? 'a former member'} said so ${formatAge(o.seenAt, now)}${o.private ? '; only you can see this' : ''})`;

const flag = (objects: { private?: boolean }[]): { private?: true } => (objects.some((o) => o.private) ? { private: true } : {});

const nameList = (objects: ObjectRecord[]): string => {
  const names = [...new Set(objects.map((o) => o.name))];
  const more = names.length - MAX_LISTED;
  return names.slice(0, MAX_LISTED).join(', ') + (more > 0 ? `, and ${more} more` : '');
};

export async function executeObjectTool(
  caller: ObjectCaller,
  tool: string,
  params: Record<string, unknown>,
  deps: { rpc?: ObjectRpc; now?: () => number; userText?: string; earlierUserText?: string; turn?: ObjectTurnState } = {},
): Promise<ObjectToolResult> {
  const rpc = deps.rpc ?? callObjectRpc;
  const now = (deps.now ?? Date.now)();
  const scope = { p_household_id: caller.householdId, p_member_id: caller.memberId };
  const userText = deps.userText ?? '';
  const named = withoutArticle(clean(params.name));
  const earlier = deps.earlierUserText ?? '';
  // "In the car" answers "Where did I put my keys?", so that message says whose keys they are.
  const asked = keepMine(named, mentions(userText, named) ? userText : earlier);

  // The database checks the stored role again.
  const isChild = caller.role === 'child';
  if (!isChild && !ADULT_ROLES.has(caller.role)) {
    return { ok: false, kind: 'report', result: 'You cannot use object locations.' };
  }
  if (isChild && tool === 'forgetObject') {
    return { ok: false, kind: 'report', result: 'Nothing was forgotten. Only adults can delete an object. If it moved, tell me where it is now.' };
  }

  // Without a name, "my keys" would act on the shared "keys".
  if (tool !== 'findObject' && isMine(asked) && !clean(caller.memberName)) {
    return { ok: false, kind: 'report', result: 'Nothing was changed. I could not check your name just now, so I cannot tell which one is yours.' };
  }

  if (tool === 'rememberObject') {
    const name = resolveObjectName(asked, caller.memberName);
    const place = clean(params.place);
    const normalized = normalizeObjectName(name);
    if (!normalized || !place) {
      return { ok: false, kind: 'write', result: 'Tell me both the object and where it is.' };
    }
    const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];
    const mine = objects.filter((o) => o.private);
    const isSaved = objects.some((o) => o.normalizedName === normalized);
    const bare = stripScope(name);
    const bareKey = normalizeObjectName(bare);
    // "Shared" and "private" say which object is meant only if that is unclear without them. "Shared drive" can be a name.
    const dropScope = !isSaved && (scopeOf(name) === 'private' || mine.some((o) => couldBeSame(o.normalizedName, bareKey)));
    const saveAs = dropScope ? { name: bare, key: bareKey } : { name, key: normalized };
    const plain = stripScope(named).replace(/^my\s+/i, '');
    const saysShared = [plain, bare].some((n) => mentions(userText, `shared ${n}`));

    // An earlier message counts if it is about this object, if this one does not name it, or if it asks for
    // secrecy without giving a place itself ("Can you keep a secret?").
    const justBefore = earlier.split('\n').pop() ?? '';
    // "This is a surprise for Dana at Christmas" points at the next message, so it is not complete. If in doubt: private, and the reply says so.
    const complete = GIVES_PLACE.test(justBefore) && !/\b(?:it|this|that|these|those|them)\b/i.test(justBefore);
    const before = !mentions(userText, named) || mentions(earlier, named) ? earlier : complete ? '' : justBefore;
    const isPrivate = soundsSecret(userText) || mentionsGift(`${userText}\n${name}`)
      || (!saysShared && (Boolean(params.private) || soundsSecret(before)));
    if (isChild && isPrivate) {
      return { ok: false, kind: 'report', result: 'Not saved. Your whole family can see where things are, and this sounds private.' };
    }

    // A saved name settles it only if the user said that name. The model could turn "the keys" into "spare keys".
    const exact = objects.some((o) => o.normalizedName === saveAs.key && (o.private || mentions(`${earlier}\n${userText}`, plain)));
    const unclear = isPrivate || saysShared || exact ? [] : mine.filter((o) => couldBeSame(o.normalizedName, saveAs.key));
    if (deps.turn?.askedWhich) {
      return { ok: false, kind: 'report', result: `Not saved: ${saveAs.name}. Please answer the question first, then tell me again.` };
    }
    if (unclear.length) {
      if (deps.turn) deps.turn.askedWhich = true;
      return {
        ok: false,
        kind: 'report',
        private: true,
        result: `Not saved yet, because you keep something similar private: ${nameList(unclear)}. If you mean that one, tell me again with its full name. If the family can see this one, call it "the shared ${saveAs.name}".`,
      };
    }
    const saved = (await rpc('hermes_object_remember', {
      ...scope, p_name: saveAs.name, p_normalized_name: saveAs.key, p_place: place,
      // null: the database keeps it private if you already have a private object with this name.
      p_private: isPrivate ? true : saysShared ? false : null,
    })) as { name: string; previousPlace: string | null; private: boolean; sharedCopy: boolean };
    const moved = saved.previousPlace && saved.previousPlace.toLowerCase() !== place.toLowerCase();
    const notes = [
      saved.private ? ' Only you can see this.' : '',
      saved.sharedCopy ? ` An older shared location for it is still visible to the rest of the family. To delete that one, say "forget the shared ${saved.name}".` : '',
    ].join('');
    return { ok: true, kind: 'write', result: `${saved.name}: ${place}${moved ? ` (was: ${saved.previousPlace})` : ''}${notes && '.'}${notes}`, ...flag([saved]) };
  }

  const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];

  if (tool === 'findObject') {
    if (!asked) {
      if (!objects.length) return { ok: true, kind: 'read', result: 'No object locations are saved yet.' };
      const more = objects.length - MAX_LISTED;
      const lines = objects.slice(0, MAX_LISTED).map((o) => describe(o, now));
      return { ok: true, kind: 'read', result: lines.join('\n') + (more > 0 ? `\nAnd ${more} more.` : ''), ...flag(objects) };
    }
    const { matches: found, similar } = matchObjects(asked, caller.memberName, objects);
    // Not found and ambiguous are successful lookups. A failure here would trip the loop's failure limit.
    if (!found.length) return { ok: true, kind: 'read', result: `No saved location for ${asked}.${similar.length ? ` Similar names: ${nameList(similar)}.` : ''}`, ...flag(similar) };
    // A shared and a private object with one name are both answers.
    if (new Set(found.map((o) => o.normalizedName)).size === 1) {
      return { ok: true, kind: 'read', result: found.map((o) => describe(o, now)).join('\n'), ...flag(found) };
    }
    return { ok: true, kind: 'read', result: `More than one match. Which one: ${nameList(found)}?`, ...flag(found) };
  }

  if (tool === 'forgetObject') {
    const [target, ...others] = forgetTargets(asked, userText, caller.memberName, objects, deps.turn?.forgottenNames);
    if (others.length) {
      return {
        ok: false,
        kind: 'report',
        result: `Nothing was forgotten. There is a shared ${target.name} and a private one. Send only "forget the shared ${target.name}" or "forget the private ${target.name}".`,
        private: true,
      };
    }
    if (!target) {
      const { matches, similar } = matchObjects(stripScope(asked), caller.memberName, objects);
      const near = matches.length ? matches : similar;
      return {
        ok: false,
        kind: 'report',
        result: near.length
          ? `Nothing was forgotten. To delete one, send only "forget" and its full name: ${nameList(near)}.`
          : `Nothing was forgotten. No saved location for ${asked || 'that'}.`,
        ...flag(near),
      };
    }
    const deleted = await rpc('hermes_object_forget', { ...scope, p_object_id: target.id });
    deps.turn?.forgottenNames.add(target.normalizedName);
    if (deleted !== true) return { ok: false, kind: 'report', result: `${target.name} was already forgotten.` };
    return {
      ok: true,
      kind: 'report',
      result: `Forgot ${target.private ? 'the private ' : ''}${target.name} and everywhere it was seen. Earlier chat messages may still mention it.`,
      ...flag([target]),
    };
  }

  return { ok: false, kind: 'report', result: 'Unknown object tool.' };
}
