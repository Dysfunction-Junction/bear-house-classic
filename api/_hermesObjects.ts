/**
 * Hermes object memory: where a household object was last seen.
 * Phase 1: shared household objects, adults only. These tools never create a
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

export function normalizeObjectName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(?:the|a|an|our)\s+(?=\S)/, '');
}

/** "my keys" from Sam becomes "Sam's keys", so two adults' keys stay separate. */
export function resolveObjectName(raw: unknown, memberName: string | undefined): string {
  const name = clean(raw);
  const mine = /^my\s+(.+)$/i.exec(name);
  if (!mine) return name;
  const owner = clean(memberName);
  return owner ? `${owner}'s ${mine[1]}` : mine[1];
}

const words = (normalized: string): Set<string> =>
  new Set(normalized.split(' ').filter(Boolean).map((w) => (w.length > 3 ? w.replace(/([^s])s$/, '$1') : w)));

const covers = (a: Set<string>, b: Set<string>): boolean => [...b].every((w) => a.has(w));

/** An exact name wins. Otherwise return every object whose words contain, or are contained in, the question. */
export function matchObjects(raw: unknown, memberName: string | undefined, objects: ObjectRecord[]): ObjectRecord[] {
  const plain = normalizeObjectName(clean(raw).replace(/^my\s+(?=\S)/i, ''));
  for (const wanted of [normalizeObjectName(resolveObjectName(raw, memberName)), plain]) {
    const exact = objects.filter((o) => o.normalizedName === wanted);
    if (exact.length) return exact;
  }
  const asked = words(plain);
  if (!asked.size) return [];
  return objects.filter((o) => {
    const has = words(o.normalizedName);
    return covers(has, asked) || covers(asked, has);
  });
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
  `${o.name}: ${o.place} (${o.reportedBy ?? 'a former member'} said so ${formatAge(o.seenAt, now)})`;

const nameList = (objects: ObjectRecord[]): string => {
  const more = objects.length - MAX_LISTED;
  return objects.slice(0, MAX_LISTED).map((o) => o.name).join(', ') + (more > 0 ? `, and ${more} more` : '');
};

export async function executeObjectTool(
  caller: ObjectCaller,
  tool: string,
  params: Record<string, unknown>,
  deps: { rpc?: ObjectRpc; now?: () => number } = {},
): Promise<ObjectToolResult> {
  const rpc = deps.rpc ?? callObjectRpc;
  const now = (deps.now ?? Date.now)();
  const scope = { p_household_id: caller.householdId, p_member_id: caller.memberId };

  // The database checks the stored role. This also covers an adult using a child surface.
  if (!ADULT_ROLES.has(caller.role)) {
    return { ok: false, kind: 'report', result: 'Only adults can use object locations right now.' };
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
    })) as { name: string; previousPlace: string | null };
    const moved = saved.previousPlace && saved.previousPlace.toLowerCase() !== place.toLowerCase();
    return { ok: true, kind: 'write', result: `${saved.name}: ${place}${moved ? ` (was: ${saved.previousPlace})` : ''}` };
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
    const found = matchObjects(asked, caller.memberName, objects);
    // Not found and ambiguous are successful lookups. A failure here would trip the loop's failure limit.
    if (!found.length) return { ok: true, kind: 'read', result: `No saved location for ${asked}.` };
    if (found.length > 1) return { ok: true, kind: 'read', result: `More than one match. Which one: ${nameList(found)}?` };
    return { ok: true, kind: 'read', result: describe(found[0], now) };
  }

  if (tool === 'forgetObject') {
    const wanted = normalizeObjectName(resolveObjectName(asked, caller.memberName));
    const target = objects.find((o) => o.normalizedName === wanted);
    if (!target) {
      const near = asked ? matchObjects(asked, caller.memberName, objects) : [];
      return {
        ok: false,
        kind: 'report',
        result: near.length
          ? `Nothing was forgotten. Use the exact name: ${nameList(near)}.`
          : `Nothing was forgotten. No saved location for ${asked || 'that'}.`,
      };
    }
    const deleted = await rpc('hermes_object_forget', { ...scope, p_object_id: target.id });
    if (deleted !== true) return { ok: false, kind: 'report', result: `${target.name} was already forgotten.` };
    return {
      ok: true,
      kind: 'report',
      result: `Forgot ${target.name} and everywhere it was seen. Earlier chat messages may still mention it.`,
    };
  }

  return { ok: false, kind: 'report', result: 'Unknown object tool.' };
}
