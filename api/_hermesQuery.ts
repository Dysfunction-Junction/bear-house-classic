/**
 * Server-side read tool (`queryHousehold`) for the bounded Hermes agent loop.
 * Enforces role/visibility gates and returns capped, model-safe summaries.
 */
import { dbGet } from './_db.js';
import { HERMES_SNAPSHOT_KEYS } from './_familyKeys.js';
import type { HermesCallerContext } from './_hermesExec.js';
import { PRIVATE_CONTEXT_LISTS, filterVisibleFamilyItems, ownerPrivateKey } from './_hermesPrivacy.js';
import { PRIVATE_ITEM_ROLES } from './_hermesPrivateCore.js';
import { CHILD_READABLE_KEYS, isAdultReminder, isAdultRole } from '../src/lib/childKeys.js';

export interface ServerQueryResult {
  ok: boolean;
  result: string;
  modelSummary: string;
  kind: 'read';
}

export interface ServerQueryDeps {
  getKey?: typeof dbGet;
}

const DOMAIN_KEY_MAP: Record<string, string> = {
  tasks: HERMES_SNAPSHOT_KEYS.tasks,
  shopping: HERMES_SNAPSHOT_KEYS.shopping,
  meals: HERMES_SNAPSHOT_KEYS.meals,
  pantry: HERMES_SNAPSHOT_KEYS.pantry,
  bills: HERMES_SNAPSHOT_KEYS.bills,
  appointments: HERMES_SNAPSHOT_KEYS.appointments,
  routines: HERMES_SNAPSHOT_KEYS.routines,
  activities: HERMES_SNAPSHOT_KEYS.activities,
  promises: HERMES_SNAPSHOT_KEYS.promises,
  homework: 'familyos_homework',
  cars: 'familyos_cars',
  homemaintenance: 'familyos_home_maintenance',
};

/** The queryHousehold domains a login that is not an adult may read. */
export const CHILD_QUERY_DOMAINS = Object.keys(DOMAIN_KEY_MAP).filter((domain) => CHILD_READABLE_KEYS.has(DOMAIN_KEY_MAP[domain]));

const MAX_SHARED_ITEMS = 40;
const MAX_PRIVATE_ITEMS = 30;
const MAX_SUMMARY_CHARS = 2000;

function formatItemLine(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return `- ${String(raw)}`;
  const item = raw as Record<string, unknown>;
  const vehicleLabel = [item.year, item.make, item.model].filter(Boolean).join(' ');
  const label = String(
    item.text || item.name || item.title || item.nickname || vehicleLabel || item.feeling || item.context || item.label || item.id || '(item)',
  );
  const parts: string[] = [label];
  if (item.completed === true) parts.push('[done]');
  if (typeof item.person === 'string' && item.person) parts.push(`(${item.person})`);
  if (typeof item.quantity === 'string' && item.quantity) parts.push(`x${item.quantity}`);
  if (typeof item.date === 'string' && item.date) parts.push(`on ${item.date}`);
  if (typeof item.dueDate === 'string' && item.dueDate) parts.push(`due ${item.dueDate}`);
  if (item.amount !== undefined && item.amount !== null) parts.push(`$${String(item.amount)}`);
  return `- ${parts.join(' ')}`;
}

function capSummary(lines: string[], emptyText: string): string {
  if (lines.length === 0) return emptyText;
  let out = '';
  for (const line of lines) {
    const next = out ? `${out}\n${line}` : line;
    if (next.length > MAX_SUMMARY_CHARS) {
      return `${out}\n... (truncated)`;
    }
    out = next;
  }
  return out;
}

export async function executeServerQueryHousehold(
  caller: Pick<HermesCallerContext, 'householdId' | 'memberId' | 'role'>,
  params: Record<string, unknown>,
  deps: ServerQueryDeps = {},
): Promise<ServerQueryResult> {
  const getKey = deps.getKey ?? dbGet;
  const domain = String(params.domain ?? '').trim().toLowerCase();
  const isAdmin = isAdultRole(caller.role);

  if (domain === 'bills' && !isAdmin) {
    return {
      ok: false,
      result: 'Bills are not available to this account.',
      modelSummary: 'queryHousehold(bills): denied (admin required).',
      kind: 'read',
    };
  }

  if (domain === 'private') {
    if (!PRIVATE_ITEM_ROLES.has(caller.role)) {
      return {
        ok: false,
        result: 'Only adults can view private items.',
        modelSummary: 'queryHousehold(private): denied (adult role required).',
        kind: 'read',
      };
    }
    const perList = await Promise.all(
      PRIVATE_CONTEXT_LISTS.map(async ({ key, label }) => {
        const value = await getKey(ownerPrivateKey(key, caller.memberId), caller.householdId).catch(() => null);
        if (!Array.isArray(value)) return [] as string[];
        return value
          .filter(
            (row) =>
              row &&
              typeof row === 'object' &&
              !(row as { completed?: unknown }).completed &&
              !(row as { deletedAt?: unknown }).deletedAt,
          )
          .slice(0, MAX_PRIVATE_ITEMS)
          .map((row) => `- ${label}: ${formatItemLine(row).slice(2)}`);
      }),
    );
    const lines = perList.flat().slice(0, MAX_PRIVATE_ITEMS);
    const body = capSummary(lines, '(no open private items)');
    return {
      ok: true,
      result: `Checked private items (${lines.length} open).`,
      modelSummary: `queryHousehold(private) [${lines.length} items]:\n${body}`,
      kind: 'read',
    };
  }

  const storageKey = DOMAIN_KEY_MAP[domain];
  if (!storageKey) {
    return {
      ok: false,
      result: `Unknown household domain "${domain}".`,
      modelSummary: `queryHousehold(${domain || 'unknown'}): invalid domain.`,
      kind: 'read',
    };
  }

  if (!isAdmin && !CHILD_READABLE_KEYS.has(storageKey)) {
    return {
      ok: false,
      result: 'That list is not available to this account. Ask an adult.',
      modelSummary: `queryHousehold(${domain}): denied (adult role required).`,
      kind: 'read',
    };
  }

  const raw = await getKey(storageKey, caller.householdId);
  const adultTasks = isAdmin && domain === 'tasks' ? await getKey(HERMES_SNAPSHOT_KEYS.adultTasks, caller.householdId) : null;
  const all = Array.isArray(adultTasks) ? [...adultTasks, ...(Array.isArray(raw) ? raw : [])] : raw;
  const visible = filterVisibleFamilyItems(all, caller.memberId);
  const rows = Array.isArray(visible) ? visible : [];
  const active = rows.filter((r) => !(r && typeof r === 'object' && (r as { deletedAt?: unknown }).deletedAt)
    && (isAdmin || !isAdultReminder(r)));
  // Finished chores last, so the limit cuts those first.
  const isDone = (r: unknown) => Number((r as { completed?: unknown } | null)?.completed === true);
  const ordered = domain === 'tasks' ? [...active].sort((a, b) => isDone(a) - isDone(b)) : active;
  const capped = ordered.slice(0, MAX_SHARED_ITEMS);
  const lines = capped.map(formatItemLine);
  const body = capSummary(lines, `(no ${domain} items)`);

  return {
    ok: true,
    result: `Checked ${domain} (${active.length} item${active.length === 1 ? '' : 's'}).`,
    modelSummary: `queryHousehold(${domain}) [${active.length} items]:\n${body}`,
    kind: 'read',
  };
}
