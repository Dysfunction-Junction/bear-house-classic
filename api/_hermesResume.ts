/**
 * Pause/approve/reject/resume for Hermes chat proposals (Increment 5).
 * Re-authorizes the current caller at approval time, executes against
 * family_data with re-read verification, updates the same hermes_actions row
 * and hermes_run_steps row, and transitions the parent hermes_chat_runs row.
 */
import { dbAddHouseholdActivity, dbGet } from './_db.js';
import {
  dbFamilyDataRemoveItem,
  dbFamilyDataUpsertItem,
  dbGetHermesChatRun,
  dbGetHermesRunStepByActionId,
  dbListHermesRunStepsForRuns,
  dbUpdateHermesAction,
  dbUpdateHermesRunStep,
} from './_hermesDb.js';
import { authorizeChatTool, type HermesCallerContext } from './_hermesExec.js';
import { safeActivityText } from './_hermesPrivacy.js';
import { logError, swallow } from './_log.js';
import { transitionHermesChatRun } from './_hermesRuns.js';
import type { HermesActionRow, HermesChatRunRow, HermesRunStepRow } from './_hermesTypes.js';
import { ADULT_TASKS_KEY } from '../src/lib/childKeys.js';
import { changedFields, findNearMatch } from '../src/lib/hermesDedupe.js';
import { inferDateFromText, parseHouseholdDate } from '../src/lib/householdDates.js';

const ROUTE = 'hermes-resume';

export const SUPPORTED_CHAT_PROPOSAL_TOOLS = new Set(['addBill', 'deleteTask']);

export function formatChatProposalLabel(toolName: string, input: Record<string, unknown>): string {
  if (toolName === 'addBill') {
    const name = String(input.name || 'Unnamed bill');
    const amount = typeof input.amount === 'number' ? input.amount : Number.parseFloat(String(input.amount ?? ''));
    return Number.isFinite(amount) ? `Add bill "${name}" ($${amount})` : `Add bill "${name}"`;
  }
  if (toolName === 'deleteTask') {
    const target = String(input.match || input.id || 'task');
    return `Delete task "${target}"`;
  }
  return toolName;
}

export interface ChatProposalDeps {
  dbGetKey?: typeof dbGet;
  upsertItem?: typeof dbFamilyDataUpsertItem;
  removeItem?: typeof dbFamilyDataRemoveItem;
  updateAction?: typeof dbUpdateHermesAction;
  getChatRun?: typeof dbGetHermesChatRun;
  getStepByActionId?: typeof dbGetHermesRunStepByActionId;
  listRunSteps?: typeof dbListHermesRunStepsForRuns;
  updateStep?: typeof dbUpdateHermesRunStep;
  transitionRun?: typeof transitionHermesChatRun;
  addActivity?: typeof dbAddHouseholdActivity;
  generateId?: () => string;
  now?: () => number;
}

export interface ChatProposalInput {
  caller: HermesCallerContext;
  actorName: string;
  action: HermesActionRow;
}

export type ChatProposalResult =
  | { status: 200; action: HermesActionRow }
  | { status: 403 | 409 | 500 | 503; error: string };

function defaultGenerateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function approveChatProposal(
  input: ChatProposalInput,
  deps: ChatProposalDeps = {},
): Promise<ChatProposalResult> {
  const { caller, actorName, action } = input;
  if (!SUPPORTED_CHAT_PROPOSAL_TOOLS.has(action.action_type)) {
    return { status: 409, error: 'This request cannot be approved here yet' };
  }
  if (action.decision !== 'proposal') {
    return { status: 409, error: 'Action is no longer pending review' };
  }

  const payload = (action.payload ?? {}) as Record<string, unknown>;
  const auth = authorizeChatTool(caller, action.action_type, payload);
  if (!auth.allowed) {
    return { status: 403, error: 'You do not have permission to approve this action' };
  }

  const dbGetKey = deps.dbGetKey ?? dbGet;
  const upsertItem = deps.upsertItem ?? dbFamilyDataUpsertItem;
  const removeItem = deps.removeItem ?? dbFamilyDataRemoveItem;
  const updateAction = deps.updateAction ?? dbUpdateHermesAction;
  const getChatRun = deps.getChatRun ?? dbGetHermesChatRun;
  const getStepByActionId = deps.getStepByActionId ?? dbGetHermesRunStepByActionId;
  const listRunSteps = deps.listRunSteps ?? dbListHermesRunStepsForRuns;
  const updateStep = deps.updateStep ?? dbUpdateHermesRunStep;
  const transitionRun = deps.transitionRun ?? transitionHermesChatRun;
  const addActivity = deps.addActivity ?? dbAddHouseholdActivity;
  const generateId = deps.generateId ?? defaultGenerateId;
  const nowMs = (deps.now ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  const baseLog = { householdId: caller.householdId, actionId: action.id };
  // If the state cannot be read, stop. The step may be handled already, or the run cancelled.
  const lookupFailed: ChatProposalResult = { status: 503, error: 'Could not check this request. Please try again.' };
  let step: HermesRunStepRow | null;
  try {
    step = await getStepByActionId(caller.householdId, action.id);
  } catch (error) {
    logError(ROUTE, error, { ...baseLog, op: 'approve.getStep' });
    return lookupFailed;
  }
  const log = { ...baseLog, runId: step?.run_id };
  if (step && step.status !== 'awaiting_approval') {
    return { status: 409, error: 'This step is no longer awaiting approval' };
  }

  let run: HermesChatRunRow | null = null;
  if (step?.run_id) {
    try {
      run = await getChatRun(caller.householdId, step.run_id);
    } catch (error) {
      logError(ROUTE, error, { ...log, op: 'approve.getRun' });
      return lookupFailed;
    }
  }
  if (run && (run.status === 'cancelled' || run.status === 'failed')) {
    return { status: 409, error: 'This run was cancelled or failed' };
  }

  let transitionedToActive = false;
  if (run && run.status === 'waiting') {
    try {
      await transitionRun({
        caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
        runId: run.id,
        status: 'active',
        blocker: null,
      });
      transitionedToActive = true;
    } catch (error) {
      logError(ROUTE, error, { ...log, op: 'approve.activateRun' });
      return { status: 409, error: 'Run state changed; please retry' };
    }
  }

  const revertToWaiting = async () => {
    if (transitionedToActive && run) {
      await transitionRun({
        caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
        runId: run.id,
        status: 'waiting',
        waitReason: 'approval',
        blocker: run.blocker,
      }).catch(swallow(ROUTE, 'approve.revertToWaiting', undefined, log));
    }
  };

  let targetKey = '';
  let targetItemId = '';
  let undoPayload: Record<string, unknown> = {};
  let updated: HermesActionRow | null = null;

  try {
    if (action.action_type === 'addBill') {
      targetKey = 'familyos_bills';
      const rawBills = await dbGetKey(targetKey, caller.householdId);
      const bills = Array.isArray(rawBills) ? (rawBills as Record<string, unknown>[]) : [];
      const name = String(payload.name || 'Unnamed bill');
      const parsedAmount = typeof payload.amount === 'number'
        ? payload.amount
        : Number.parseFloat(String(payload.amount ?? ''));
      const amount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
      const due = parseHouseholdDate(typeof payload.dueDate === 'string' ? payload.dueDate : undefined)
        ?? inferDateFromText(name);
      const open = bills.filter((b) => b && typeof b === 'object' && !b.paid && !b.deletedAt);
      const existing = findNearMatch(open, name, (b) => String(b.name || ''));

      let item: Record<string, unknown>;
      let previousItem: Record<string, unknown> | null = null;
      let duplicate = false;

      if (existing && typeof existing.id === 'string') {
        duplicate = true;
        previousItem = existing;
        const patch = changedFields(existing, {
          amount,
          ...(due ? { dueDate: due.noonTs } : {}),
          ...(typeof payload.recurring === 'boolean' ? { recurring: payload.recurring } : {}),
        });
        item = Object.keys(patch).length > 0 ? { ...existing, ...patch } : existing;
      } else {
        item = {
          id: generateId(),
          createdAt: nowMs,
          paid: false,
          source: 'hermes',
          name,
          amount,
          dueDate: due?.noonTs ?? null,
          recurring: Boolean(payload.recurring),
          category: String(payload.category || 'General'),
        };
      }

      targetItemId = String(item.id);
      await upsertItem(caller.householdId, targetKey, item, null);
      const after = await dbGetKey(targetKey, caller.householdId);
      const verified = Array.isArray(after) && after.some((r) => r && typeof r === 'object' && (r as { id?: unknown }).id === targetItemId);
      if (!verified) {
        if (duplicate && previousItem) {
          await upsertItem(caller.householdId, targetKey, previousItem, null).catch(swallow(ROUTE, 'approve.restoreItem', undefined, log));
        } else {
          await removeItem(caller.householdId, targetKey, targetItemId).catch(swallow(ROUTE, 'approve.removeUnverifiedItem', undefined, log));
        }
        await revertToWaiting();
        return { status: 500, error: 'Could not verify saved bill' };
      }

      undoPayload = duplicate
        ? { targetKey, itemId: targetItemId, mode: 'restore', previousItem }
        : { targetKey, itemId: targetItemId, mode: 'remove', previousItem: null };
    } else if (action.action_type === 'deleteTask') {
      const matchText = typeof payload.match === 'string' ? payload.match.toLowerCase() : '';
      const targetId = typeof payload.id === 'string' ? payload.id : '';
      const open: { key: string; task: Record<string, unknown> }[] = [];
      for (const key of ['household_tasks', ADULT_TASKS_KEY]) {
        const rows = await dbGetKey(key, caller.householdId);
        for (const task of Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []) {
          if (task && typeof task === 'object' && !task.deletedAt) open.push({ key, task });
        }
      }
      // The exact chore in either list comes before one that only has similar text.
      const found = open.find(({ task }) => Boolean(targetId) && task.id === targetId)
        ?? open.find(({ task }) => Boolean(matchText) && typeof task.text === 'string' && task.text.toLowerCase().includes(matchText));
      const matched = found?.task;
      targetKey = found?.key ?? 'household_tasks';
      if (!matched || typeof matched.id !== 'string') {
        await revertToWaiting();
        return { status: 409, error: 'Matching task was not found' };
      }
      targetItemId = matched.id;
      await removeItem(caller.householdId, targetKey, targetItemId);
      const after = await dbGetKey(targetKey, caller.householdId);
      const stillPresent = Array.isArray(after) && after.some((r) => r && typeof r === 'object' && (r as { id?: unknown }).id === targetItemId);
      if (stillPresent) {
        await revertToWaiting();
        return { status: 500, error: 'Could not verify task removal' };
      }
      undoPayload = { targetKey, itemId: targetItemId, mode: 'restore', previousItem: matched };
    }

    updated = await updateAction(action.id, {
      decision: 'approved',
      verified: true,
      target_key: targetKey,
      target_item_id: targetItemId,
      undo_payload: undoPayload,
    });
  } catch (error) {
    logError(ROUTE, error, { ...log, op: 'approve.apply', actionType: action.action_type });
    await revertToWaiting();
    return { status: 500, error: 'Could not apply approved action' };
  }
  const finalAction: HermesActionRow = updated ?? {
    ...action,
    decision: 'approved',
    verified: true,
    target_key: targetKey,
    target_item_id: targetItemId,
    undo_payload: undoPayload,
  };

  if (step) {
    await updateStep(caller.householdId, step.id, {
      status: 'verified',
      action_id: action.id,
      result: {
        decision: 'executed',
        ok: true,
        verified: true,
        actionId: action.id,
        stepId: step.id,
        targetKey,
        targetItemId,
      },
      finished_at: nowIso,
    }).catch(swallow(ROUTE, 'approve.updateStep', undefined, log));
  }

  if (step?.run_id && run) {
    const allSteps = await listRunSteps(caller.householdId, [step.run_id]).catch(swallow(ROUTE, 'approve.listSteps', [], log));
    const remaining = allSteps.filter((s) => s.id !== step.id && s.status === 'awaiting_approval');
    if (remaining.length > 0) {
      await transitionRun({
        caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
        runId: run.id,
        status: 'waiting',
        waitReason: 'approval',
        blocker: {
          type: 'approval',
          actionIds: remaining.map((s) => s.action_id).filter(Boolean),
        },
      }).catch(swallow(ROUTE, 'approve.keepWaiting', undefined, log));
    } else {
      await transitionRun({
        caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
        runId: run.id,
        status: 'completed',
        blocker: null,
        pendingWork: [],
      }).catch(swallow(ROUTE, 'approve.completeRun', undefined, log));
    }
  }

  await addActivity(caller.householdId, actorName, safeActivityText(finalAction, 'Approved'))
    .catch(swallow(ROUTE, 'approve.addActivity', undefined, log));
  return { status: 200, action: finalAction };
}

export async function rejectChatProposal(
  input: ChatProposalInput,
  deps: ChatProposalDeps = {},
): Promise<{ status: 200; action: HermesActionRow }> {
  const { caller, action } = input;
  const updateAction = deps.updateAction ?? dbUpdateHermesAction;
  const getStepByActionId = deps.getStepByActionId ?? dbGetHermesRunStepByActionId;
  const updateStep = deps.updateStep ?? dbUpdateHermesRunStep;
  const getChatRun = deps.getChatRun ?? dbGetHermesChatRun;
  const listRunSteps = deps.listRunSteps ?? dbListHermesRunStepsForRuns;
  const transitionRun = deps.transitionRun ?? transitionHermesChatRun;
  const nowIso = new Date((deps.now ?? Date.now)()).toISOString();

  const updated = await updateAction(action.id, { decision: 'rejected' });
  const finalAction: HermesActionRow = updated ?? { ...action, decision: 'rejected' };

  const baseLog = { householdId: caller.householdId, actionId: action.id };
  const step = await getStepByActionId(caller.householdId, action.id).catch(swallow(ROUTE, 'reject.getStep', null, baseLog));
  const log = { ...baseLog, runId: step?.run_id };
  if (step) {
    await updateStep(caller.householdId, step.id, {
      status: 'rejected',
      finished_at: nowIso,
    }).catch(swallow(ROUTE, 'reject.updateStep', undefined, log));

    if (step.run_id) {
      const run = await getChatRun(caller.householdId, step.run_id).catch(swallow(ROUTE, 'reject.getRun', null, log));
      if (run && (run.status === 'waiting' || run.status === 'active')) {
        const allSteps = await listRunSteps(caller.householdId, [step.run_id]).catch(swallow(ROUTE, 'reject.listSteps', [], log));
        const remaining = allSteps.filter((s) => s.id !== step.id && s.status === 'awaiting_approval');
        if (remaining.length === 0) {
          const hasVerified = allSteps.some((s) => s.id !== step.id && s.status === 'verified');
          if (hasVerified) {
            const activate = run.status === 'waiting'
              ? transitionRun({
                  caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
                  runId: run.id,
                  status: 'active',
                  blocker: null,
                })
              : Promise.resolve(run);
            await activate
              .then(() =>
                transitionRun({
                  caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
                  runId: run.id,
                  status: 'completed',
                  blocker: null,
                  pendingWork: [],
                }),
              )
              .catch(swallow(ROUTE, 'reject.completeRun', undefined, log));
          } else {
            await transitionRun({
              caller: { householdId: caller.householdId, memberId: run.owner_member_id, role: caller.role },
              runId: run.id,
              status: 'cancelled',
              blocker: null,
              pendingWork: [],
            }).catch(swallow(ROUTE, 'reject.cancelRun', undefined, log));
          }
        }
      }
    }
  }

  return { status: 200, action: finalAction };
}
