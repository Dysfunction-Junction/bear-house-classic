/**
 * Server-side execution of one Hermes chat tool call:
 * validate, authorize, check the run, claim the step, write, re-read, record.
 *
 * Nothing calls this yet. Only the tools in KEY_BY_TOOL write data; any other
 * allowed tool returns unsupported_server_tool.
 *
 * Idempotency: the step is claimed before any write, with the planned item id
 * stored in its result ({ pendingItemId, ... }). If the process dies while a
 * step is 'executing', a retry with the same key first checks whether that
 * item actually landed: found -> the outcome is adopted and recorded;
 * absent -> the step is marked failed ('stale_execution') and the caller must
 * retry with a new key rather than risking a blind re-run. A step is stale
 * after HERMES_STEP_STALE_MS; execution here is only database writes (no
 * model call), so five minutes is a wide margin over the few REST calls.
 *
 * Near-duplicates merge like the browser executor (src/lib/hermesDedupe.ts):
 * addTask, addShopping and addAppointment patch the existing open item
 * instead of adding a second one. The action record then restores the
 * previous item on undo, instead of removing it.
 *
 * List order: new items land first. That is the family_data merge function's
 * job (20261212120000 migration), matching the browser executor; this code
 * only upserts by id.
 */
import { dbGet } from './_db.js';
import {
  dbFamilyDataRemoveItem,
  dbFamilyDataUpsertItem,
  dbGetHermesChatRun,
  dbGetHermesRunStepByIdempotency,
  dbInsertHermesAction,
  dbInsertHermesRunStep,
  dbUpdateHermesRunStep,
} from './_hermesDb.js';
import {
  HERMES_TOOLS,
  NON_ADMIN_ALLOWED_TOOLS,
  isValidCall,
  sanitizeToolParams,
} from './_hermesTools.js';
import {
  HERMES_CHAT_ORIGIN,
  type HermesActionRow,
  type HermesChatRunRow,
  type HermesRunStepRow,
} from './_hermesTypes.js';
import { inferDateFromText, parseHouseholdDate } from '../src/lib/householdDates.js';
import { normalizeShoppingCategory } from '../src/lib/shoppingCategories.js';
import { ADULT_TASKS_KEY } from '../src/lib/childKeys.js';
import { changedFields, findNearMatch } from '../src/lib/hermesDedupe.js';

/**
 * How long an 'executing' step may sit before a same-key retry treats it as
 * abandoned and recovers it (adopt-or-fail) instead of answering
 * execution_in_progress forever. Feature choice, revisit if the executor
 * ever runs model calls: execution is DB writes only.
 */
export const HERMES_STEP_STALE_MS = 5 * 60_000;

export interface HermesCallerContext {
  householdId: string;
  memberId: string;
  /** Used when the model does not say who an item is for. */
  memberName?: string;
  role: string;
  canControlDevices: boolean;
}

export interface HermesToolRequest {
  name: string;
  input: Record<string, unknown>;
}

export type HermesExecutionDecision = 'executed' | 'proposal' | 'denied' | 'failed';

// A type alias, not an interface, so it can be stored in the step's jsonb result.
export type HermesToolExecutionResult = {
  decision: HermesExecutionDecision;
  ok: boolean;
  verified: boolean;
  actionId: string | null;
  stepId: string | null;
  targetKey: string | null;
  targetItemId: string | null;
  result: Record<string, unknown>;
  errorCode?: string;
};

export interface ExecuteChatToolOptions {
  runId: string;
  stepIndex: number;
  idempotencyKey: string;
  now?: () => number;
  /**
   * The caller sets this when the user asked for privacy or any action in
   * the batch is private (the browser computes it via hasPrivateRequest).
   * Non-safe writes are then held back with 'private_turn_holdback' so a
   * private reply cannot copy private words into shared lists. Mirrors
   * SAFE_WITH_PRIVATE / the privateTurn guard in the browser executor
   * (src/lib/hermesActionExecutor.ts).
   */
  privateTurn?: boolean;
}

/** Tools that may still run in a private turn. Mirrors the browser list. */
export const SAFE_WITH_PRIVATE_TOOLS = new Set(['queryHousehold', 'controlDevice', 'discoverSmartHome', 'rememberObject', 'findObject', 'forgetObject', 'undoObjectMove', 'nameObject', 'lookForObject']);

export interface HermesExecDeps {
  getKey?: (key: string, householdId: string) => Promise<unknown>;
  upsertItem?: (
    householdId: string,
    key: string,
    item: Record<string, unknown>,
    ownerMemberId?: string | null,
  ) => Promise<unknown[]>;
  removeItem?: (householdId: string, key: string, itemId: string) => Promise<unknown[]>;
  getRun?: (householdId: string, runId: string) => Promise<HermesChatRunRow | null>;
  getStepByIdempotency?: (householdId: string, key: string) => Promise<HermesRunStepRow | null>;
  insertStep?: (
    row: Omit<HermesRunStepRow, 'id' | 'created_at'>,
  ) => Promise<{ row: HermesRunStepRow; created: boolean }>;
  updateStep?: (
    householdId: string,
    stepId: string,
    patch: Partial<HermesRunStepRow>,
  ) => Promise<HermesRunStepRow | null>;
  insertAction?: (
    row: Omit<HermesActionRow, 'id' | 'created_at' | 'updated_at'>,
  ) => Promise<HermesActionRow>;
  generateId?: () => string;
}

const ADMIN_ROLES = new Set(['admin', 'superadmin']);
const ADMIN_TOOLS = new Set(['addBill', 'updateBill', 'markBillPaid', 'manageMember', 'notifyPerson', 'clearWeekMeals']);
const PROPOSAL_TOOLS = new Set([...ADMIN_TOOLS, 'deleteTask']);
const DEVICE_TOOLS = new Set(['controlDevice', 'discoverSmartHome']);

// Must match the keys the app reads (KEYS in src/lib/familyos.ts).
export const KEY_BY_TOOL: Record<string, string> = {
  addTask: 'household_tasks',
  addShopping: 'familyos_shopping',
  addAppointment: 'familyos_appointments',
  addPromise: 'family_promises',
  logEmotion: 'emotion_logs',
};

function isAdmin(caller: HermesCallerContext): boolean {
  return ADMIN_ROLES.has(caller.role);
}

export function toolsAllowedForCaller(caller: HermesCallerContext): Set<string> {
  if (isAdmin(caller)) return new Set(HERMES_TOOLS.map((tool) => tool.name));
  const allowed = new Set<string>(NON_ADMIN_ALLOWED_TOOLS);
  if (caller.canControlDevices && caller.role !== 'child') {
    for (const tool of DEVICE_TOOLS) allowed.add(tool);
  }
  return allowed;
}

export interface AuthorizationResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
}

export function authorizeChatTool(
  caller: HermesCallerContext,
  name: string,
  input: Record<string, unknown>,
): AuthorizationResult {
  if (!toolsAllowedForCaller(caller).has(name)) {
    return { allowed: false, requiresApproval: false, reason: 'tool_not_allowed' };
  }
  // Toggling a cover can open a garage door.
  const opensSomething = name === 'controlDevice' && (
    input.service === 'unlock'
    || input.service === 'open_cover'
    || (input.domain === 'cover' && input.service === 'toggle')
  );
  const clearsList = name === 'genericAction' && input.op === 'clear';
  return { allowed: true, requiresApproval: opensSomething || clearsList || PROPOSAL_TOOLS.has(name) };
}

function fail(errorCode: string, stepId: string | null = null): HermesToolExecutionResult {
  const broke = errorCode === 'execution_failed' || errorCode === 'verification_failed' || errorCode === 'stale_execution';
  return {
    decision: broke ? 'failed' : 'denied',
    ok: false,
    verified: false,
    actionId: null,
    stepId,
    targetKey: null,
    targetItemId: null,
    result: errorCode === 'execution_failed' ? { message: 'Execution failed' } : {},
    errorCode,
  };
}

/** JSON with sorted keys: the database does not keep key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v
  ));
}

/** What the claim stored in the step's result while execution was pending. */
interface PendingStepResult {
  pendingItemId: string | null;
  duplicate?: boolean;
  changed?: boolean;
  previousItem?: Record<string, unknown> | null;
  /** The exact item the claim planned to write; stale recovery compares the
   * stored row against it so a duplicate merge whose patch never landed is
   * not adopted as verified. Absent on steps claimed before this was stored. */
  plannedItem?: Record<string, unknown> | null;
  /** The list the item goes to. Absent on steps claimed before this was stored. */
  targetKey?: string | null;
}

function isStaleExecuting(step: HermesRunStepRow, nowMs: number): boolean {
  if (step.status !== 'executing') return false;
  const started = Date.parse(step.started_at || step.created_at || '');
  return Number.isFinite(started) && nowMs - started > HERMES_STEP_STALE_MS;
}

/**
 * Answer a repeated idempotency key from the stored step. Never runs anything.
 * Returns null for a stale 'executing' step: the caller must recover it
 * (adopt-or-fail) instead of replaying.
 */
function replayStep(
  step: HermesRunStepRow,
  caller: HermesCallerContext,
  options: ExecuteChatToolOptions,
  toolName: string,
  input: Record<string, unknown>,
  nowMs: number,
): HermesToolExecutionResult | null {
  const sameCall = step.run_id === options.runId
    && step.owner_member_id === caller.memberId
    && step.step_index === options.stepIndex
    && step.tool_name === toolName
    && canonical(step.tool_input) === canonical(input);
  if (!sameCall) return fail('idempotency_scope_mismatch');
  const finished = step.status === 'verified' || step.status === 'awaiting_approval';
  if (finished && step.result) {
    return { ...(step.result as HermesToolExecutionResult), stepId: step.id };
  }
  if (step.status === 'failed') return fail('previous_attempt_failed', step.id);
  if (isStaleExecuting(step, nowMs)) return null;
  return fail('execution_in_progress', step.id);
}

/**
 * Plan a write against the current list, mirroring the browser executor:
 * a near-duplicate open item is patched in place instead of duplicated.
 * `candidate` is the freshly made item; only fields the caller actually
 * supplied patch the existing row (browser: changedFields on the provided
 * fields), so defaults in the candidate never overwrite stored values.
 */
export function planDedupe(
  name: string,
  input: Record<string, unknown>,
  candidate: Record<string, unknown>,
  existingList: Record<string, unknown>[],
): { item: Record<string, unknown>; previousItem: Record<string, unknown> | null; duplicate: boolean; changed: boolean } {
  const fresh = { item: candidate, previousItem: null, duplicate: false, changed: true };
  const rows = existingList.filter((row) => row && typeof row === 'object' && typeof row.id === 'string');
  if (name === 'addTask') {
    const open = rows.filter((task) => !task.completed && !task.deletedAt);
    const existing = findNearMatch(open, String(candidate.text || ''), (task) => String(task.text || ''));
    if (!existing) return fresh;
    const provided: Record<string, unknown> = {};
    if (input.person) provided.person = candidate.person;
    if (input.priority) provided.priority = candidate.priority;
    if (input.category) provided.category = candidate.category;
    if (input.dueDate || (!existing.dueDate && candidate.dueDate)) provided.dueDate = candidate.dueDate;
    const patch = changedFields(existing, provided);
    return {
      item: Object.keys(patch).length ? { ...existing, ...patch } : existing,
      previousItem: existing,
      duplicate: true,
      changed: Object.keys(patch).length > 0,
    };
  }
  if (name === 'addShopping') {
    const open = rows.filter((item) => !item.completed && !item.deletedAt);
    const existing = findNearMatch(open, String(candidate.name || ''), (item) => String(item.name || ''));
    if (!existing) return fresh;
    const patch = changedFields(existing, {
      ...(input.quantity ? { quantity: String(input.quantity) } : {}),
      ...(input.assignedTo ? { assignedTo: candidate.assignedTo } : {}),
    });
    return {
      item: Object.keys(patch).length ? { ...existing, ...patch } : existing,
      previousItem: existing,
      duplicate: true,
      changed: Object.keys(patch).length > 0,
    };
  }
  if (name === 'addAppointment') {
    const open = rows.filter((appt) => !appt.deletedAt);
    const sameDay = open.filter((appt) => {
      if (!candidate.date) return true;
      const existingDay = typeof appt.date === 'string' ? appt.date : '';
      return !existingDay || existingDay === candidate.date;
    });
    const existing = findNearMatch(sameDay, String(candidate.title || ''), (appt) => String(appt.title || appt.type || ''));
    if (!existing) return fresh;
    const patch = changedFields(existing, {
      ...(candidate.date ? { date: candidate.date, dateTs: candidate.dateTs } : {}),
      ...(candidate.time ? { time: candidate.time } : {}),
      ...(input.person ? { person: candidate.person } : {}),
      ...(input.notes ? { notes: candidate.notes } : {}),
      ...(input.doctor ? { doctor: candidate.doctor } : {}),
    });
    return {
      item: Object.keys(patch).length ? { ...existing, ...patch } : existing,
      previousItem: existing,
      duplicate: true,
      changed: Object.keys(patch).length > 0,
    };
  }
  return fresh;
}

const DEDUPE_TOOLS = new Set(['addTask', 'addShopping', 'addAppointment']);

/** Build the item in the same shape the browser executor saves. */
export function makeItem(
  caller: HermesCallerContext,
  name: string,
  input: Record<string, unknown>,
  nowMs: number,
  id: string,
): Record<string, unknown> {
  const text = (value: unknown, fallback = '') => String(value || fallback);
  const base = { id, createdAt: nowMs, source: 'hermes' };
  const person = text(input.person, caller.memberName || 'General');

  if (name === 'addTask') {
    const title = text(input.text);
    const due = input.dueDate ? parseHouseholdDate(input.dueDate, nowMs) : inferDateFromText(title, nowMs);
    return {
      ...base,
      completed: false,
      text: title,
      person,
      priority: text(input.priority, 'Medium'),
      category: text(input.category, 'General'),
      dueEstimate: text(input.dueEstimate, due ? 'This Week' : 'No Deadline'),
      dueDate: due?.noonTs ?? null,
    };
  }
  if (name === 'addShopping') {
    const itemName = text(input.name);
    return {
      ...base,
      completed: false,
      name: itemName,
      category: normalizeShoppingCategory(input.category, itemName),
      quantity: text(input.quantity, '1'),
      assignedTo: text(input.assignedTo, 'General'),
    };
  }
  if (name === 'addAppointment') {
    const title = text(input.title, 'Appointment');
    const date = parseHouseholdDate(input.date, nowMs)
      ?? inferDateFromText(`${title} ${text(input.notes)} ${text(input.time)}`, nowMs);
    return {
      ...base,
      person,
      title,
      type: text(input.type, 'General'),
      doctor: text(input.doctor),
      date: date?.date ?? null,
      dateTs: date?.noonTs ?? null,
      time: text(input.time, date?.time),
      notes: text(input.notes),
    };
  }
  if (name === 'addPromise') {
    return {
      ...base,
      completed: false,
      person,
      text: text(input.text),
      dueDate: parseHouseholdDate(input.dueDate, nowMs)?.noonTs ?? null,
      priority: text(input.priority, 'Medium'),
    };
  }
  // The mood screen reads feeling/context on a 1-10 scale; the tool takes 1-5.
  const strength = Math.round(Number(input.intensity));
  return {
    ...base,
    person,
    feeling: text(input.emotion, 'neutral'),
    context: text(input.note),
    intensity: strength ? Math.min(5, Math.max(1, strength)) * 2 : 5,
  };
}

export async function executeChatTool(
  caller: HermesCallerContext,
  request: HermesToolRequest,
  options: ExecuteChatToolOptions,
  deps: HermesExecDeps = {},
): Promise<HermesToolExecutionResult> {
  const getKey = deps.getKey ?? dbGet;
  const upsertItem = deps.upsertItem ?? dbFamilyDataUpsertItem;
  const removeItem = deps.removeItem ?? dbFamilyDataRemoveItem;
  const getRun = deps.getRun ?? dbGetHermesChatRun;
  const getStep = deps.getStepByIdempotency ?? dbGetHermesRunStepByIdempotency;
  const insertStep = deps.insertStep ?? dbInsertHermesRunStep;
  const updateStep = deps.updateStep ?? dbUpdateHermesRunStep;
  const insertAction = deps.insertAction ?? dbInsertHermesAction;
  const generateId = deps.generateId ?? (() => crypto.randomUUID());

  if (!isValidCall(request.name, request.input, toolsAllowedForCaller(caller), isAdmin(caller))) {
    return fail('invalid_tool_call');
  }
  const input = sanitizeToolParams(request.name, request.input);
  // This path writes to the shared lists. Private items go through
  // api/hermes-private.ts until this executor learns to save them itself;
  // routing private calls there (and setting privateTurn for the rest of
  // the batch) is the wiring contract for whoever calls this from chat.
  if (input.private || input.shareWith) return fail('private_not_supported_yet');
  if (options.privateTurn && !SAFE_WITH_PRIVATE_TOOLS.has(request.name)) {
    return fail('private_turn_holdback');
  }
  const auth = authorizeChatTool(caller, request.name, input);
  if (!auth.allowed) return fail(auth.reason ?? 'not_authorized');

  const nowMs = (options.now ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  const targetKeyForTool = KEY_BY_TOOL[request.name] ?? null;

  const actionRowFor = (visibility: HermesChatRunRow['visibility']) => ({
    household_id: caller.householdId,
    owner_member_id: caller.memberId,
    run_id: null,
    observation_id: null,
    visibility,
    shared_at: null,
    shared_by: null,
    action_type: request.name,
    confidence: null,
    payload: input,
    evidence: { origin: HERMES_CHAT_ORIGIN },
  });

  const markStepFailed = async (stepRowId: string, errorCode: string, message: string) => {
    await updateStep(caller.householdId, stepRowId, {
      status: 'failed',
      error_code: errorCode,
      error_message: message.slice(0, 1000),
      finished_at: nowIso,
    }).catch((error) => console.error('Hermes step could not be marked failed:', error));
    return fail(errorCode, stepRowId);
  };

  // A same-key retry found the previous attempt 'executing' past the stale
  // window. Adopt its outcome if the planned item landed; otherwise fail the
  // step closed — never blind re-run (the original process may still write).
  const recoverStaleStep = async (step: HermesRunStepRow): Promise<HermesToolExecutionResult> => {
    const pending = (step.result ?? {}) as unknown as PendingStepResult;
    const pendingItemId = pending.pendingItemId ?? null;
    const pendingKey = pending.targetKey ?? targetKeyForTool;
    if (auth.requiresApproval || !pendingKey || !pendingItemId) {
      return markStepFailed(step.id, 'stale_execution', 'Step abandoned while executing; retry with a new idempotency key');
    }
    try {
      const current = await getKey(pendingKey, caller.householdId);
      const stored = Array.isArray(current)
        ? current.find((row) => row?.id === pendingItemId)
        : undefined;
      // A near-duplicate merge patches a row that already existed, so the
      // row merely existing proves nothing: the stored row must match the
      // planned patched item exactly. A legacy step with no planned item
      // stored fails closed rather than guessing the patch landed.
      const patchLanded = !(pending.duplicate === true && pending.changed === true)
        || (pending.plannedItem != null && canonical(stored) === canonical(pending.plannedItem));
      if (!stored || !patchLanded) {
        return markStepFailed(step.id, 'stale_execution', 'Step abandoned while executing; retry with a new idempotency key');
      }
      const run = await getRun(caller.householdId, options.runId);
      const visibility: HermesChatRunRow['visibility'] = run?.visibility ?? 'owner';
      const duplicate = pending.duplicate === true;
      const action = await insertAction({
        ...actionRowFor(visibility),
        decision: 'auto',
        verified: true,
        undo_payload: duplicate
          ? { targetKey: pendingKey, itemId: pendingItemId, mode: 'restore', previousItem: pending.previousItem ?? null }
          : { targetKey: pendingKey, itemId: pendingItemId, mode: 'remove', previousItem: null },
        target_key: pendingKey,
        target_item_id: pendingItemId,
      });
      const outcome: HermesToolExecutionResult = {
        decision: 'executed',
        ok: true,
        verified: true,
        actionId: action.id,
        stepId: step.id,
        targetKey: pendingKey,
        targetItemId: pendingItemId,
        result: { changed: pending.changed ?? true, ...(duplicate ? { duplicate: true } : {}) },
      };
      await updateStep(caller.householdId, step.id, {
        status: 'verified',
        action_id: action.id,
        result: outcome,
        finished_at: nowIso,
      }).catch((error) => console.error('Hermes recovered step could not be finalized:', error));
      return outcome;
    } catch (error) {
      console.error('Hermes stale step recovery failed:', error);
      return fail('execution_failed', step.id);
    }
  };

  let stepId: string;
  let visibility: HermesChatRunRow['visibility'];
  // The write planned before the claim, so its item id can be stored on the
  // step for stale recovery. For a near-duplicate this is the patched
  // existing item (previousItem kept for undo/cleanup restore).
  let plannedItem: Record<string, unknown> | null = null;
  let plannedPreviousItem: Record<string, unknown> | null = null;
  let plannedDuplicate = false;
  let plannedChanged = true;
  let targetKey = targetKeyForTool;
  try {
    const existing = await getStep(caller.householdId, options.idempotencyKey);
    if (existing) {
      const replay = replayStep(existing, caller, options, request.name, input, nowMs);
      if (replay) return replay;
      return recoverStaleStep(existing);
    }

    const run = await getRun(caller.householdId, options.runId);
    if (!run || run.owner_member_id !== caller.memberId) return fail('run_not_found');
    if (run.status !== 'active') return fail('run_not_active');
    // The activity record is visible to the same people as the run and its steps.
    visibility = run.visibility;

    if (!auth.requiresApproval && targetKeyForTool) {
      const candidate = makeItem(caller, request.name, input, nowMs, generateId());
      if (DEDUPE_TOOLS.has(request.name)) {
        const before = await getKey(targetKeyForTool, caller.householdId);
        const beforeList = Array.isArray(before) ? (before as Record<string, unknown>[]) : [];
        let plan = planDedupe(request.name, input, candidate, beforeList);
        // An adult may be naming a chore that is already on the adults' list.
        if (request.name === 'addTask' && isAdmin(caller) && !plan.duplicate) {
          const adultRows = await getKey(ADULT_TASKS_KEY, caller.householdId);
          const adultPlan = planDedupe(request.name, input, candidate, Array.isArray(adultRows) ? adultRows : []);
          if (adultPlan.duplicate) {
            plan = adultPlan;
            targetKey = ADULT_TASKS_KEY;
          }
        }
        plannedItem = plan.item;
        plannedPreviousItem = plan.previousItem;
        plannedDuplicate = plan.duplicate;
        plannedChanged = plan.changed;
      } else {
        plannedItem = candidate;
      }
    }

    const claimed = await insertStep({
      run_id: options.runId,
      household_id: caller.householdId,
      owner_member_id: caller.memberId,
      step_index: options.stepIndex,
      attempt: 1,
      idempotency_key: options.idempotencyKey,
      tool_name: request.name,
      tool_input: input,
      status: auth.requiresApproval ? 'awaiting_approval' : 'executing',
      action_id: null,
      result: auth.requiresApproval ? null : {
        pendingItemId: plannedItem ? String(plannedItem.id) : null,
        duplicate: plannedDuplicate,
        changed: plannedChanged,
        previousItem: plannedPreviousItem,
        plannedItem,
        targetKey,
      } satisfies PendingStepResult,
      error_code: null,
      error_message: null,
      started_at: nowIso,
      finished_at: null,
    });
    if (!claimed.created) {
      // Lost the claim race: the winner just started, answer in-progress.
      return replayStep(claimed.row, caller, options, request.name, input, nowMs)
        ?? fail('execution_in_progress', claimed.row.id);
    }
    stepId = claimed.row.id;
  } catch (error) {
    console.error('Hermes step claim failed:', error);
    return fail('execution_failed');
  }

  const failStep = (errorCode: string, message: string) => markStepFailed(stepId, errorCode, message);

  const actionRow = actionRowFor(visibility);

  if (!auth.requiresApproval && !targetKey) {
    return failStep('unsupported_server_tool', request.name);
  }

  // Set while a brand-new item may be saved without an action record that can
  // undo it. A merged near-duplicate instead restores previousItem on failure:
  // removing it would delete a row that existed before this call.
  let unrecordedItemId: string | null = null;
  let outcome: HermesToolExecutionResult;
  try {
    if (auth.requiresApproval) {
      const action = await insertAction({
        ...actionRow,
        decision: 'proposal',
        verified: false,
        undo_payload: null,
        target_key: targetKey,
        target_item_id: null,
      });
      outcome = {
        decision: 'proposal',
        ok: true,
        verified: false,
        actionId: action.id,
        stepId,
        targetKey,
        targetItemId: null,
        result: { approvalRequired: true },
      };
    } else {
      // plannedItem was built before the claim (its id is on the step). The
      // fallback only fires if planning was skipped for a tool with a key.
      const item = plannedItem ?? makeItem(caller, request.name, input, nowMs, generateId());
      const itemId = String(item.id);
      if (!plannedDuplicate) unrecordedItemId = itemId;
      if (!(plannedDuplicate && !plannedChanged)) {
        // Row owner stays null: setting it on a shared key would hide the whole list.
        await upsertItem(caller.householdId, targetKey, item, null);
        const after = await getKey(targetKey, caller.householdId);
        if (!Array.isArray(after) || !after.some((row) => row?.id === itemId)) {
          if (plannedDuplicate && plannedPreviousItem) {
            await upsertItem(caller.householdId, targetKey, plannedPreviousItem, null)
              .catch((cleanup) => console.error('Hermes merged item could not be restored after a verification failure:', cleanup));
          } else {
            await removeItem(caller.householdId, targetKey, itemId);
          }
          return failStep('verification_failed', 'Target item missing after write');
        }
      }
      const action = await insertAction({
        ...actionRow,
        decision: 'auto',
        verified: true,
        undo_payload: plannedDuplicate
          ? { targetKey, itemId, mode: 'restore', previousItem: plannedPreviousItem }
          : { targetKey, itemId, mode: 'remove', previousItem: null },
        target_key: targetKey,
        target_item_id: itemId,
      });
      unrecordedItemId = null;
      outcome = {
        decision: 'executed',
        ok: true,
        verified: true,
        actionId: action.id,
        stepId,
        targetKey,
        targetItemId: itemId,
        result: { changed: plannedChanged, ...(plannedDuplicate ? { duplicate: true } : {}) },
      };
    }
  } catch (error) {
    if (targetKey && unrecordedItemId) {
      await removeItem(caller.householdId, targetKey, unrecordedItemId)
        .catch((cleanup) => console.error('Hermes item could not be removed after a failure:', cleanup));
    } else if (targetKey && plannedDuplicate && plannedChanged && plannedPreviousItem) {
      await upsertItem(caller.householdId, targetKey, plannedPreviousItem, null)
        .catch((cleanup) => console.error('Hermes merged item could not be restored after a failure:', cleanup));
    }
    return failStep('execution_failed', error instanceof Error ? error.message : String(error));
  }

  // The change is saved and recorded, so report it even if this update fails.
  await updateStep(caller.householdId, stepId, {
    status: auth.requiresApproval ? 'awaiting_approval' : 'verified',
    action_id: outcome.actionId,
    result: outcome,
    finished_at: nowIso,
  }).catch((error) => console.error('Hermes step could not be finalized:', error));
  return outcome;
}
