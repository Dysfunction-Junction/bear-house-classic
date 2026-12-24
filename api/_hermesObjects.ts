/**
 * Hermes object memory: where a household object was last seen.
 * Adults only. An object is shared, or private to the adult who saved it; the
 * database hides private ones from everyone else. These tools never create a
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
  text.normalize('NFKC').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{M}\p{N}+#]+/u).filter(Boolean);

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

const SECRECY = /\b(?:gifts?\b(?!\s+(?:wrap|bag|box|tag|card|paper))|(?:birthday|christmas|xmas|holiday)\s+presents?|presents|private(?:ly)?|secret(?:ly|s)?|surprise|confidential|hush|hid(?:e|es|ing|den)?|between us|(?:don['’]?t|do not|never|no one|nobody)\b[^.?!\n]{0,30}\b(?:tell|let|show|mention|say|know|knows|find out))\b/i;

/** Wider than hasPrivateRequest on purpose: a save only you can see is safer than one every adult can see. */
export const soundsSecret = (userText: string): boolean => SECRECY.test(userText);

const DELETE_VERB = /\b(?:forget|delete|remove|erase)\b/i;
const NEGATED_DELETE = /\b(?:don['’]?t|do not|never|didn['’]?t|did not)\s+(?:\w+\s+)?(?:forget|delete|remove|erase)\b/i;
const MAY_PRECEDE = new Set(['forget', 'delete', 'remove', 'erase', 'about', 'the', 'a', 'an', 'our', 'and', 'or', 'where']);
const MAY_FOLLOW = new Set(['and', 'or', 'please', 'now', 'too', 'also', 'are', 'is', 'was', 'were', 'completely', 'permanently'].map(singular));

/**
 * True only when the user's own message asks to delete this object by its full name.
 * The model picks the tool input, so without this it could turn "forget the keys"
 * into deleting "Dana's keys".
 */
export function userAskedToForget(userText: string, normalizedName: string, memberName: string | undefined): boolean {
  if (!DELETE_VERB.test(userText) || NEGATED_DELETE.test(userText)) return false;
  const owner = clean(memberName);
  const text = owner ? userText.replace(/\bmy\b/gi, () => `${owner}'s`) : userText;
  const name = words(normalizedName);
  return [text, ...text.split(/[.,;:!?\n"“”()]+/)].some((clause) => {
    const said = words(clause);
    return said.some((_, i) =>
      name.every((w, k) => said[i + k] === w)
      && (i === 0 || MAY_PRECEDE.has(said[i - 1]))
      && (i + name.length === said.length || MAY_FOLLOW.has(said[i + name.length])));
  });
}

const stripScope = (text: string): string => text.replace(/\b(?:private|shared)\s+(?=\S)/gi, '');

/** The objects the user's own message asks to delete. More than one only when a shared and a private object have the same name. */
function forgetTargets(raw: string, userText: string, memberName: string | undefined, objects: ObjectRecord[]): ObjectRecord[] {
  const named = (name: string, text: string) => {
    const wanted = normalizeObjectName(resolveObjectName(name, memberName));
    return objects.filter((o) => o.normalizedName === wanted && userAskedToForget(text, wanted, memberName));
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
  deps: { rpc?: ObjectRpc; now?: () => number; userText?: string; privateTurn?: boolean } = {},
): Promise<ObjectToolResult> {
  const rpc = deps.rpc ?? callObjectRpc;
  const now = (deps.now ?? Date.now)();
  const scope = { p_household_id: caller.householdId, p_member_id: caller.memberId };

  // The database checks the stored role. This also covers an adult using a child surface.
  if (!ADULT_ROLES.has(caller.role)) {
    return { ok: false, kind: 'report', result: 'Only adults can use object locations right now.' };
  }

  // Without a name, "my keys" would act on the shared "keys".
  if (tool !== 'findObject' && isMine(clean(params.name)) && !clean(caller.memberName)) {
    return { ok: false, kind: 'report', result: 'Nothing was changed. I could not check your name just now, so I cannot tell which one is yours.' };
  }

  if (tool === 'rememberObject') {
    const name = resolveObjectName(params.name, caller.memberName);
    const place = clean(params.place);
    const normalized = normalizeObjectName(name);
    if (!normalized || !place) {
      return { ok: false, kind: 'write', result: 'Tell me both the object and where it is.' };
    }
    const saved = (await rpc('hermes_object_remember', {
      ...scope, p_name: name, p_normalized_name: normalized, p_place: place,
      p_private: Boolean(params.private) || deps.privateTurn === true || soundsSecret(deps.userText ?? ''),
    })) as { name: string; previousPlace: string | null; private: boolean; sharedCopy: boolean };
    const moved = saved.previousPlace && saved.previousPlace.toLowerCase() !== place.toLowerCase();
    const notes = [
      saved.private ? ' Only you can see this.' : '',
      saved.sharedCopy ? ` An older shared location for it is still visible to other adults. To delete that one, say "forget the shared ${saved.name}".` : '',
    ].join('');
    return { ok: true, kind: 'write', result: `${saved.name}: ${place}${moved ? ` (was: ${saved.previousPlace})` : ''}${notes && '.'}${notes}` };
  }

  const objects = (await rpc('hermes_object_list', scope)) as ObjectRecord[];
  const asked = clean(params.name);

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
    const [target, ...others] = forgetTargets(asked, deps.userText ?? '', caller.memberName, objects);
    if (others.length) {
      return {
        ok: false,
        kind: 'report',
        result: `Nothing was forgotten. There is a shared ${target.name} and a private one. Say "forget the shared ${target.name}" or "forget the private ${target.name}".`,
      };
    }
    if (!target) {
      const { matches, similar } = matchObjects(stripScope(asked), caller.memberName, objects);
      const near = matches.length ? matches : similar;
      return {
        ok: false,
        kind: 'report',
        result: near.length
          ? `Nothing was forgotten. To delete one, say "forget" and its full name: ${nameList(near)}.`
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
