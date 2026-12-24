/**
 * Hermes object memory: where a household object was last seen.
 * An object is shared with the family, or private to the adult who saved it; the
 * database hides private ones from everyone else. Children use shared ones only. These tools never create a
 * chat run or step, so the object text is stored only in the object tables.
 */
import { supabaseRestUrl, supabaseServiceHeaders } from './_db.js';
import type { HermesCallerContext } from './_hermesExec.js';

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
  ok: boolean;
  result: string;
  kind: 'write' | 'read' | 'report';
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

/** The stored key. "The spare keys" and "spare key" are one object. */
export function normalizeObjectName(name: string): string {
  const parts = split(name.trim().replace(/^(?:the|a|an|our)\s+(?=\S)/i, ''));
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

// "I don't know where it is" is about the speaker, so it is not a request for secrecy.
const SECRECY = new RegExp([
  /\bgifts?\b(?!\s+(?:wrap|bag|box|tag|card|paper))/,
  /\b(?:(?:birthday|christmas|xmas|holiday)\s+present|presents)\b/,
  /\bprivate(?:ly)?\b(?!\s+(?:school|lesson|practice|parking|property))/,
  /\b(?:secret(?:ly|s)?|surprise|confidential|hush|hid(?:e|es|ing|den)?)\b/,
  /\bbetween\s+(?:us|you\s+and\s+me|me\s+and\s+you)\b/,
  /\bto\s+(?:yourself|ourselves|myself)\b/,
  /\b(?:do\s+not|don['’]?t|never)\s+(?:ever\s+)?(?:let(?!\s+me\b)|tell|show|mention|say)\b/,
  /\b(?:do\s+not|don['’]?t)\s+want\b[^.?!\n]{0,40}\b(?:know|see|find|finding)\b/,
  /(?<!\b(?:i|we)\s+(?:(?:do|did|can|could)\s+)?)\b(?:\w+n['’]t|(?:do|does|did|ca|wo|should|could|must)nt|can\s?not|not|never|no\s?one|nobody)\b[^.?!\n]{0,30}\b(?:tell|know|knows|see|sees|finds?\s+out)\b/,
  /\bso\s+(?:that\s+)?[^.?!\n]{0,30}(?:n['’]t|\bnot|\bnever)\b[^.?!\n]{0,15}\b(?:find|look)\b/,
].map((pattern) => pattern.source).join('|'), 'i');

/** Wider than hasPrivateRequest on purpose: a save only you can see is safer than one the whole family can see. */
export const soundsSecret = (userText: string): boolean => SECRECY.test(userText);

/** True when the words of the name appear together in the text. */
function mentions(text: string, name: string): boolean {
  const said = words(text);
  const wanted = words(name);
  return said.some((_, i) => wanted.every((w, k) => said[i + k] === w));
}

/** The model can drop "my". Put it back when the user said it, or "keys" would mean the shared keys. */
function keepMine(name: string, userText: string): string {
  return name && !isMine(name) && mentions(userText, `my ${name}`) ? `my ${name}` : name;
}

const DELETE_COMMAND = new RegExp([
  /^(?:(?:ok|okay|yes|yeah|no|hey|hi|please|now|actually|also|and|then|just|hermes|never\s?mind|go\s+ahead\s+and|(?:can|could|would|will)\s+you|you\s+can|i(?:['’]d|\s+would)\s+like\s+you\s+to|i\s+(?:want|need)\s+you\s+to)[\s,]+)*/,
  /(?:forget|delete|remove|erase|get\s+rid\s+of)\s+(.+)$/,
].map((pattern) => pattern.source).join(''), 'i');
const ASKS_HERMES = /\b(?:please|(?:can|could|would|will)\s+you)\b/i;
const COMMAND_TAIL = /[\s,]+(?:please|now|too|also|thanks|thank\s+you|completely|permanently|entirely|for\s+(?:me|good)|anymore|hermes|from\s+(?:your|the)\s+memory)$/i;
const CONDITION = /^\s*(?:if|unless|when|but|only|after|once|until|or|except)\b/i;
const TAKEN_BACK = /\b(?:wait|kidding|cancel)\b|(?:n['’]t|\bdont|\bnot|\bnever(?!\s?mind))\b[^.?!\n]{0,15}\b(?:forget|delete|remove|erase|get\s+rid|do\s+(?:it|that))\b|\bactually[\s,]+(?:no|not|do\s?n['’]?t)\b/i;

/** The object of each sentence that is, as a whole, a command to delete something. */
function deleteTargets(userText: string): string[] {
  if (TAKEN_BACK.test(userText)) return [];
  return (userText.match(/[^.?!;\n]+[.?!;]*/g) ?? []).flatMap((sentence) => {
    if (/\?\s*$/.test(sentence) && !ASKS_HERMES.test(sentence)) return [];
    let target = sentence.replace(/[.?!;\s]+$/, '').trim().match(DELETE_COMMAND)?.[1];
    if (!target) return [];
    for (let next = target.replace(COMMAND_TAIL, ''); next !== target; next = target.replace(COMMAND_TAIL, '')) target = next;
    const [first, ...rest] = target.split(',');
    if (rest.length && CONDITION.test(rest.join(','))) return [];
    const where = first.trim().match(/^where\s+(.+?)\s+(?:are|is|was|were)$/i);
    return [where ? where[1] : first.trim()];
  });
}

/**
 * True only when the user's own message is a command to delete this object by its
 * full name. The model picks the tool input, and it does retry a refused "keys"
 * with "Dana's keys", so a loose match here would delete something nobody named.
 */
export function userAskedToForget(
  userText: string,
  normalizedName: string,
  memberName: string | undefined,
  savedNames: string[] = [normalizedName],
): boolean {
  const key = (phrase: string) => normalizeObjectName(resolveObjectName(phrase, memberName));
  return deleteTargets(userText).some((target) => {
    if (key(target) === normalizedName) return true;
    // "salt and pepper shakers" is one object unless every part is saved under its own name.
    const parts = target.split(/\s+and\s+/i).map(key);
    return parts.length > 1 && !savedNames.includes(key(target))
      && parts.every((part) => savedNames.includes(part)) && parts.includes(normalizedName);
  });
}

const stripScope = (text: string): string => text.replace(/\b(?:private|shared)\s+(?=\S)/gi, '');

/** The objects the user's own message asks to delete. More than one only when a shared and a private object have the same name. */
function forgetTargets(raw: string, userText: string, memberName: string | undefined, objects: ObjectRecord[]): ObjectRecord[] {
  const saved = objects.map((o) => o.normalizedName);
  const named = (name: string, text: string) => {
    const wanted = normalizeObjectName(resolveObjectName(name, memberName));
    return objects.filter((o) => o.normalizedName === wanted && userAskedToForget(text, wanted, memberName, saved));
  };
  const literal = named(raw, userText);
  // "private diary" can be the object's own name. Otherwise the word says which of the two to delete.
  if (literal.length && /\b(?:private|shared)\b/.test(literal[0].normalizedName)) return literal;
  const found = literal.length ? literal : named(stripScope(raw), stripScope(userText));
  const saysPrivate = /\bprivate\b/i.test(userText);
  const saysShared = /\bshared\b/i.test(userText);
  if (saysPrivate && saysShared) return [];
  return found.filter((o) => (saysPrivate ? o.private === true : saysShared ? !o.private : true));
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

const nameList = (objects: ObjectRecord[]): string => {
  const names = [...new Set(objects.map((o) => o.name))];
  const more = names.length - MAX_LISTED;
  return names.slice(0, MAX_LISTED).join(', ') + (more > 0 ? `, and ${more} more` : '');
};

export async function executeObjectTool(
  caller: ObjectCaller,
  tool: string,
  params: Record<string, unknown>,
  deps: { rpc?: ObjectRpc; now?: () => number; userText?: string; earlierUserText?: string; privateTurn?: boolean } = {},
): Promise<ObjectToolResult> {
  const rpc = deps.rpc ?? callObjectRpc;
  const now = (deps.now ?? Date.now)();
  const scope = { p_household_id: caller.householdId, p_member_id: caller.memberId };
  const userText = deps.userText ?? '';
  const asked = keepMine(clean(params.name), userText);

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
    // "The sock drawer" answers an earlier question, so the earlier message says if it is secret.
    const context = mentions(userText, clean(params.name)) ? userText : `${deps.earlierUserText ?? ''}\n${userText}`;
    const name = resolveObjectName(asked, caller.memberName);
    const place = clean(params.place);
    const normalized = normalizeObjectName(name);
    if (!normalized || !place) {
      return { ok: false, kind: 'write', result: 'Tell me both the object and where it is.' };
    }
    const isPrivate = Boolean(params.private) || deps.privateTurn === true || soundsSecret(context);
    if (isChild && isPrivate) {
      return { ok: false, kind: 'report', result: 'Not saved. Your whole family can see where things are, and this sounds private.' };
    }
    const saved = (await rpc('hermes_object_remember', {
      ...scope, p_name: name, p_normalized_name: normalized, p_place: place,
      p_private: isPrivate,
    })) as { name: string; previousPlace: string | null; private: boolean; sharedCopy: boolean };
    const moved = saved.previousPlace && saved.previousPlace.toLowerCase() !== place.toLowerCase();
    const notes = [
      saved.private ? ' Only you can see this.' : '',
      saved.sharedCopy ? ` An older shared location for it is still visible to the rest of the family. To delete that one, say "forget the shared ${saved.name}".` : '',
    ].join('');
    return { ok: true, kind: 'write', result: `${saved.name}: ${place}${moved ? ` (was: ${saved.previousPlace})` : ''}${notes && '.'}${notes}` };
  }

  const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];

  if (tool === 'findObject') {
    if (!asked) {
      if (!objects.length) return { ok: true, kind: 'read', result: 'No object locations are saved yet.' };
      const more = objects.length - MAX_LISTED;
      const lines = objects.slice(0, MAX_LISTED).map((o) => describe(o, now));
      return { ok: true, kind: 'read', result: lines.join('\n') + (more > 0 ? `\nAnd ${more} more.` : '') };
    }
    const { matches: found, similar } = matchObjects(asked, caller.memberName, objects);
    // Not found and ambiguous are successful lookups. A failure here would trip the loop's failure limit.
    if (!found.length) return { ok: true, kind: 'read', result: `No saved location for ${asked}.${similar.length ? ` Similar names: ${nameList(similar)}.` : ''}` };
    // A shared and a private object with one name are both answers.
    if (new Set(found.map((o) => o.normalizedName)).size === 1) {
      return { ok: true, kind: 'read', result: found.map((o) => describe(o, now)).join('\n') };
    }
    return { ok: true, kind: 'read', result: `More than one match. Which one: ${nameList(found)}?` };
  }

  if (tool === 'forgetObject') {
    const [target, ...others] = forgetTargets(asked, userText, caller.memberName, objects);
    if (others.length) {
      return {
        ok: false,
        kind: 'report',
        result: `Nothing was forgotten. There is a shared ${target.name} and a private one. Send only "forget the shared ${target.name}" or "forget the private ${target.name}".`,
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
      };
    }
    const deleted = await rpc('hermes_object_forget', { ...scope, p_object_id: target.id });
    if (deleted !== true) return { ok: false, kind: 'report', result: `${target.name} was already forgotten.` };
    return {
      ok: true,
      kind: 'report',
      result: `Forgot ${target.private ? 'the private ' : ''}${target.name} and everywhere it was seen. Earlier chat messages may still mention it.`,
    };
  }

  return { ok: false, kind: 'report', result: 'Unknown object tool.' };
}
