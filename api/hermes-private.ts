/**
 * Private Hermes items: only the person who asked can see them, plus one
 * person they name.
 *
 * Each holder gets a copy in their own `<list>:owner:<memberId>` row. The
 * family_data RLS policy hides those rows from everyone else, superadmin
 * included (20261208140000_hermes_owner_family_data_rls.sql). Items must never
 * go on the shared list: every member can read that row, and another member's
 * next save would delete anything their browser had filtered out.
 */
export const config = { runtime: 'edge' };

import { z } from 'zod';
import { handleCorsPreflight } from './_cors.js';
import { dbGet, dbGetHouseholdMembersByHouseholdId, resolveCallerMember } from './_db.js';
import { dbFamilyDataRemoveItem, dbFamilyDataUpsertItem } from './_hermesDb.js';
import { KEY_BY_TOOL } from './_hermesExec.js';
import { ownerPrivateKey } from './_hermesPrivacy.js';
import { renamePrivateItem, savePrivateItem } from './_hermesPrivateCore.js';
import { checkRateLimit } from './_rateLimit.js';
import { json, methodNotAllowed, rateLimitExceeded, unauthorized } from './_responseHelpers.js';

type Item = Record<string, unknown>;
type Member = { id: string; name: string; role: string };

export interface HermesPrivateDeps {
  resolveCaller?: typeof resolveCallerMember;
  rateLimit?: typeof checkRateLimit;
  getMembers?: (householdId: string) => Promise<Member[]>;
  getKey?: (key: string, householdId: string) => Promise<unknown>;
  upsertItem?: (householdId: string, key: string, item: Item, ownerMemberId?: string | null) => Promise<unknown>;
  removeItem?: (householdId: string, key: string, itemId: string) => Promise<unknown>;
  generateId?: () => string;
  now?: () => number;
}

const BodySchema = z.union([
  z.object({ op: z.literal('add'), tool: z.string(), params: z.record(z.string(), z.unknown()) }),
  z.object({
    op: z.enum(['complete', 'delete']),
    list: z.enum(Object.values(KEY_BY_TOOL) as [string, ...string[]]),
    itemId: z.string().min(1).max(200),
  }),
  z.object({
    op: z.literal('rename'),
    list: z.enum(Object.values(KEY_BY_TOOL) as [string, ...string[]]),
    itemId: z.string().min(1).max(200),
    text: z.string().trim().min(1).max(1000),
  }),
]);

const refuse = (message: string, status: number) => json({ error: message }, status);

export function createHermesPrivateHandler(deps: HermesPrivateDeps = {}) {
  const resolveCaller = deps.resolveCaller ?? resolveCallerMember;
  const rateLimit = deps.rateLimit ?? checkRateLimit;
  const getMembers = deps.getMembers ?? dbGetHouseholdMembersByHouseholdId;
  const getKey = deps.getKey ?? dbGet;
  const upsertItem = deps.upsertItem ?? dbFamilyDataUpsertItem;
  const removeItem = deps.removeItem ?? dbFamilyDataRemoveItem;
  const generateId = deps.generateId ?? (() => crypto.randomUUID());
  const now = deps.now ?? Date.now;

  return async function handler(req: Request): Promise<Response> {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;
    if (req.method !== 'POST') return methodNotAllowed();

    const accessToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const caller = accessToken ? await resolveCaller(accessToken) : null;
    if (!caller) return unauthorized();

    const rl = await rateLimit(caller.householdId, 'hermes-private', 60);
    if (!rl.allowed) return rateLimitExceeded(rl.retryAfterSeconds);

    const body = BodySchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return refuse('Invalid request. Nothing was saved.', 400);

    const { householdId, memberId } = caller;
    const keyFor = (list: string, holderId: string) => ownerPrivateKey(list, holderId);
    const read = async (key: string): Promise<Item[]> => {
      const value = await getKey(key, householdId);
      return Array.isArray(value) ? (value as Item[]) : [];
    };

    if (body.data.op === 'rename') {
      const renamed = await renamePrivateItem(caller, body.data, {
        getMembers,
        getKey,
        upsertItem,
        removeItem,
        generateId,
        now,
      });
      if (!renamed.ok) return refuse(renamed.error, renamed.status);
      return json({ ok: true, lists: renamed.lists });
    }

    if (body.data.op !== 'add') {
      const { op, list, itemId } = body.data;
      const myKey = keyFor(list, memberId);
      const mine = await read(myKey);
      const item = mine.find((row) => row.id === itemId);
      if (!item) return refuse('That private item was not found.', 404);

      const isCreator = item.sharedBy === memberId;
      const otherId = (isCreator ? item.sharedWith : item.sharedBy) as string | undefined;
      try {
        if (op === 'delete') {
          // The creator takes it back from both; the other person only drops their own copy.
          if (isCreator && otherId) await removeItem(householdId, keyFor(list, otherId), itemId);
          await removeItem(householdId, myKey, itemId);
        } else {
          if (otherId) {
            const theirKey = keyFor(list, otherId);
            const theirs = (await read(theirKey)).find((row) => row.id === itemId);
            if (theirs) await upsertItem(householdId, theirKey, { ...theirs, completed: true }, otherId);
          }
          await upsertItem(householdId, myKey, { ...item, completed: true }, memberId);
        }
        // Built from what was already read: a failed re-read would look like an
        // empty list and wipe the browser's copy.
        const after = op === 'delete'
          ? mine.filter((row) => row.id !== itemId)
          : mine.map((row) => (row.id === itemId ? { ...row, completed: true } : row));
        return json({ ok: true, lists: { [myKey]: after } });
      } catch (error) {
        console.error('Hermes private item change failed:', error);
        return refuse('Could not change that private item. Please try again.', 502);
      }
    }

    const { tool, params } = body.data;
    const saved = await savePrivateItem(caller, tool, params, {
      getMembers,
      getKey,
      upsertItem,
      removeItem,
      generateId,
      now,
    });
    if (!saved.ok) {
      return saved.uncertain
        ? json({ error: saved.error, uncertain: true }, saved.status)
        : refuse(saved.error, saved.status);
    }
    return json({ ok: true, sharedWith: saved.sharedWith, lists: saved.lists });
  };
}

export default createHermesPrivateHandler();
