/**
 * Shared private-item save helper used by both `/api/hermes-private` and the
 * server-side chat turn executor (`api/_hermesChatTurn.ts`).
 */
import { dbGet, dbGetHouseholdMembersByHouseholdId } from './_db.js';
import { dbFamilyDataRemoveItem, dbFamilyDataUpsertItem } from './_hermesDb.js';
import { KEY_BY_TOOL, makeItem, toolsAllowedForCaller, type HermesCallerContext } from './_hermesExec.js';
import { ownerPrivateKey } from './_hermesPrivacy.js';
import { isValidCall, sanitizeToolParams } from './_hermesTools.js';
import { findNearMatch } from '../src/lib/hermesDedupe.js';

/** Who may create private items. Add 'child' to let children hide things from parents. */
export const PRIVATE_ITEM_ROLES = new Set(['superadmin', 'admin']);

export const PRIVATE_LABEL_FIELD: Record<string, string> = {
  household_tasks: 'text',
  familyos_shopping: 'name',
  familyos_appointments: 'title',
  family_promises: 'text',
  emotion_logs: 'feeling',
};

export const PRIVATE_UPDATE_LIST_BY_TOOL: Record<string, { list: string; valueKey: string }> = {
  updateTask: { list: 'household_tasks', valueKey: 'text' },
  updateShopping: { list: 'familyos_shopping', valueKey: 'name' },
  updateAppointment: { list: 'familyos_appointments', valueKey: 'title' },
};

export type PrivateItemRecord = Record<string, unknown>;
export type PrivateMember = { id: string; name: string; role: string };

export interface SavePrivateItemDeps {
  getMembers?: (householdId: string) => Promise<PrivateMember[]>;
  members?: PrivateMember[];
  getKey?: (key: string, householdId: string) => Promise<unknown>;
  upsertItem?: (
    householdId: string,
    key: string,
    item: PrivateItemRecord,
    ownerMemberId?: string | null,
  ) => Promise<unknown>;
  removeItem?: (householdId: string, key: string, itemId: string) => Promise<unknown>;
  generateId?: () => string;
  now?: () => number;
}

export type SavePrivateItemResult =
  | {
      ok: true;
      itemId: string;
      sharedWith: string | null;
      lists: Record<string, PrivateItemRecord[]>;
    }
  | {
      ok: false;
      status: number;
      error: string;
      uncertain?: boolean;
    };

const SAVE_FAILED = 'Could not save that privately. Nothing was added.';
const SAVE_UNSURE = 'Could not finish saving that. Check your private list, and delete it there if you see it.';

/** Match a full name first, then a first name. */
export function membersNamed(members: PrivateMember[], name: string): PrivateMember[] {
  const wanted = name.trim().toLowerCase();
  const full = members.filter((m) => m.name.trim().toLowerCase() === wanted);
  return full.length ? full : members.filter((m) => m.name.trim().toLowerCase().split(/\s+/)[0] === wanted);
}

export async function savePrivateItem(
  caller: Pick<HermesCallerContext, 'householdId' | 'memberId' | 'memberName' | 'role' | 'canControlDevices'>,
  tool: string,
  params: Record<string, unknown>,
  deps: SavePrivateItemDeps = {},
): Promise<SavePrivateItemResult> {
  const getMembers = deps.getMembers ?? dbGetHouseholdMembersByHouseholdId;
  const getKey = deps.getKey ?? dbGet;
  const upsertItem = deps.upsertItem ?? dbFamilyDataUpsertItem;
  const removeItem = deps.removeItem ?? dbFamilyDataRemoveItem;
  const generateId = deps.generateId ?? (() => crypto.randomUUID());
  const now = deps.now ?? Date.now;

  if (!PRIVATE_ITEM_ROLES.has(caller.role)) {
    return {
      ok: false,
      status: 403,
      error: 'Only adults can keep items private right now. Nothing was saved.',
    };
  }
  const list = Object.hasOwn(KEY_BY_TOOL, tool) ? KEY_BY_TOOL[tool] : null;
  if (!list || !isValidCall(tool, params, toolsAllowedForCaller(caller), true)) {
    return {
      ok: false,
      status: 400,
      error: 'That cannot be saved as a private item. Nothing was saved.',
    };
  }
  const input = sanitizeToolParams(tool, params);
  const { householdId, memberId } = caller;

  const members = deps.members ?? (await getMembers(householdId));
  const me = members.find((m) => m.id === memberId);
  let other: PrivateMember | null = null;
  const shareWith = String(input.shareWith ?? '').trim();
  if (shareWith) {
    const matches = membersNamed(members, shareWith);
    if (!matches.length) {
      return { ok: false, status: 404, error: `I couldn't find "${shareWith}" in your household. Nothing was saved.` };
    }
    if (matches.length > 1) {
      return { ok: false, status: 409, error: `More than one person is called "${shareWith}". Use the full name. Nothing was saved.` };
    }
    if (matches[0].role === 'pet') {
      return { ok: false, status: 400, error: 'Pets can\'t see private items. Nothing was saved.' };
    }
    if (matches[0].id !== memberId) other = matches[0];
  }

  const item = makeItem({ ...caller, memberName: me?.name ?? caller.memberName }, tool, input, now(), generateId());
  const itemId = String(item.id);
  const sharing = other
    ? { sharedBy: memberId, sharedByName: me?.name ?? '', sharedWith: other.id, sharedWithName: other.name }
    : {};

  const read = async (key: string): Promise<PrivateItemRecord[]> => {
    const value = await getKey(key, householdId);
    return Array.isArray(value) ? (value as PrivateItemRecord[]) : [];
  };

  const written: string[] = [];
  let myRows: PrivateItemRecord[] = [];
  try {
    for (const holderId of other ? [memberId, other.id] : [memberId]) {
      const key = ownerPrivateKey(list, holderId);
      written.push(key);
      await upsertItem(householdId, key, { ...item, ...sharing, visibility: 'owner', ownerMemberId: holderId }, holderId);
      const rows = await read(key);
      if (!rows.some((row) => row.id === itemId)) throw new Error(`Item missing after write to ${list}`);
      if (holderId === memberId) myRows = rows;
    }
    return {
      ok: true,
      itemId,
      sharedWith: other?.name ?? null,
      lists: { [ownerPrivateKey(list, memberId)]: myRows },
    };
  } catch (error) {
    console.error('Hermes private save failed:', error);
    let undone = true;
    for (const key of written) {
      await removeItem(householdId, key, itemId).catch((cleanup) => {
        undone = false;
        console.error('Hermes private item could not be removed after a failure:', cleanup);
      });
    }
    return undone
      ? { ok: false, status: 502, error: SAVE_FAILED }
      : { ok: false, status: 502, error: SAVE_UNSURE, uncertain: true };
  }
}

export type RenamePrivateItemResult =
  | {
      ok: true;
      itemId: string;
      oldText: string;
      newText: string;
      lists: Record<string, PrivateItemRecord[]>;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function renamePrivateItem(
  caller: Pick<HermesCallerContext, 'householdId' | 'memberId' | 'role'>,
  input: { list: string; itemId?: string; match?: string; text: string },
  deps: SavePrivateItemDeps = {},
): Promise<RenamePrivateItemResult> {
  const getKey = deps.getKey ?? dbGet;
  const upsertItem = deps.upsertItem ?? dbFamilyDataUpsertItem;
  const field = Object.hasOwn(PRIVATE_LABEL_FIELD, input.list) ? PRIVATE_LABEL_FIELD[input.list] : null;
  if (!field) {
    return { ok: false, status: 400, error: 'That private list cannot be renamed.' };
  }
  if (typeof input.text !== 'string') {
    return { ok: false, status: 400, error: 'Enter a non-empty name (up to 1000 characters).' };
  }
  const newText = input.text.trim();
  if (!newText || newText.length > 1000) {
    return { ok: false, status: 400, error: 'Enter a non-empty name (up to 1000 characters).' };
  }

  const { householdId, memberId } = caller;
  const myKey = ownerPrivateKey(input.list, memberId);
  const read = async (key: string): Promise<PrivateItemRecord[]> => {
    const value = await getKey(key, householdId);
    return Array.isArray(value) ? (value as PrivateItemRecord[]) : [];
  };

  let otherKey: string | null = null;
  let otherId: string | null = null;
  let previousTheirs: PrivateItemRecord | null = null;
  let recipientUpdated = false;
  try {
    const mine = await read(myKey);
    const live = mine.filter((row) => !row.deletedAt);
    let item: PrivateItemRecord | undefined;
    const itemId = typeof input.itemId === 'string' ? input.itemId.trim() : '';
    const match = typeof input.match === 'string' ? input.match.trim() : '';
    if (itemId) {
      item = live.find((row) => row.id === itemId);
    } else if (match) {
      const needle = match.toLowerCase();
      const exact = live.filter((row) => String(row[field] ?? '').trim().toLowerCase() === needle);
      if (exact.length === 1) {
        item = exact[0];
      } else if (exact.length > 1) {
        return { ok: false, status: 409, error: `More than one private item matches "${match}". Be more specific.` };
      } else {
        const substr = live.filter((row) => String(row[field] ?? '').toLowerCase().includes(needle));
        if (substr.length === 1) {
          item = substr[0];
        } else if (substr.length > 1) {
          return { ok: false, status: 409, error: `More than one private item matches "${match}". Be more specific.` };
        } else {
          item = findNearMatch(live, match, (row) => String(row[field] ?? ''));
        }
      }
    }
    if (!item || typeof item.id !== 'string') {
      return { ok: false, status: 404, error: 'That private item was not found.' };
    }

    const oldText = String(item[field] ?? '');
    const isCreator = !item.sharedBy || item.sharedBy === memberId;
    otherId = isCreator && typeof item.sharedWith === 'string' && item.sharedWith !== memberId
      ? item.sharedWith
      : null;

    if (otherId) {
      otherKey = ownerPrivateKey(input.list, otherId);
      const theirs = (await read(otherKey)).find((row) => row.id === item!.id);
      if (theirs) {
        previousTheirs = theirs;
        await upsertItem(householdId, otherKey, { ...theirs, [field]: newText, ownerMemberId: otherId }, otherId);
        recipientUpdated = true;
      }
    }
    const updated: PrivateItemRecord = { ...item, [field]: newText, ownerMemberId: memberId };
    const savedRows = await upsertItem(householdId, myKey, updated, memberId);
    // Prefer the authoritative list returned by upsertItem so concurrent edits to
    // unrelated items survive; fall back to the pre-read copy if unavailable.
    const after = Array.isArray(savedRows) && savedRows.some((row) => row && typeof row === 'object' && (row as PrivateItemRecord).id === item!.id)
      ? (savedRows as PrivateItemRecord[])
      : mine.map((row) => (row.id === item!.id ? updated : row));
    return { ok: true, itemId: item.id, oldText, newText, lists: { [myKey]: after } };
  } catch (error) {
    console.error('Hermes private item rename failed:', error);
    if (recipientUpdated && otherKey && otherId && previousTheirs) {
      await upsertItem(householdId, otherKey, previousTheirs, otherId).catch((rollbackError) => {
        console.error('Hermes private rename rollback failed:', rollbackError);
      });
    }
    return { ok: false, status: 502, error: 'Could not rename that private item. Please try again.' };
  }
}
