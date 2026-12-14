/**
 * Server-side chat turn executor:
 * - Routes private writes through `savePrivateItem`
 * - Enforces `privateTurn` holdback on non-safe actions
 * - Executes shared direct-write tools (`KEY_BY_TOOL`) via `executeChatTool`
 * - Leaves all other actions (updates, completions, proposals, meals, smart home, queries)
 *   in `remainingActions` for the client until Increments 4-5.
 */
import { dbGet } from './_db.js';
import {
  executeChatTool,
  KEY_BY_TOOL,
  SAFE_WITH_PRIVATE_TOOLS,
  type HermesCallerContext,
  type HermesExecDeps,
  type HermesToolExecutionResult,
} from './_hermesExec.js';
import { savePrivateItem, type SavePrivateItemDeps } from './_hermesPrivateCore.js';
import { createHermesChatRun, transitionHermesChatRun } from './_hermesRuns.js';
import { hasPrivateRequest } from '../src/lib/hermesPrivacyDetect.js';

export interface ChatTurnAction {
  type: string;
  params: Record<string, unknown>;
}

export interface ServerExecutedAction extends ChatTurnAction {
  result: string;
  ok: boolean;
  kind?: 'write' | 'read' | 'report';
  actionId?: string | null;
  stepId?: string | null;
}

export interface ExecuteHermesChatTurnInput {
  caller: HermesCallerContext;
  userText: string;
  actions: ChatTurnAction[];
  clientRequestId?: string;
}

export interface ExecuteHermesChatTurnResult {
  serverExecutedActions: ServerExecutedAction[];
  remainingActions: ChatTurnAction[];
  updatedLists: Record<string, unknown[]>;
  runId: string | null;
  serverExecSkipped: boolean;
}

export interface HermesChatTurnDeps
  extends HermesExecDeps,
    Omit<SavePrivateItemDeps, 'getKey' | 'upsertItem' | 'removeItem' | 'generateId'> {
  createRun?: typeof createHermesChatRun;
  transitionRun?: typeof transitionHermesChatRun;
  executeTool?: typeof executeChatTool;
  savePrivate?: typeof savePrivateItem;
}

const SERVER_SHARED_TOOLS = new Set(Object.keys(KEY_BY_TOOL));
const PRIVATE_UNSUPPORTED_MSG =
  'Only new tasks, shopping items, appointments, promises and moods can be private. Nothing was saved.';
const PRIVATE_HOLDBACK_MSG =
  'Held back so your private details stay private. If the family can see this one, ask for it in a separate message.';

function privateLabel(params: Record<string, unknown>): string {
  return String(params.text || params.title || params.name || params.emotion || 'that');
}

function formatSharedOutcome(
  action: ChatTurnAction,
  outcome: HermesToolExecutionResult,
  caller: HermesCallerContext,
): { result: string; kind: 'write' | 'report' } {
  const p = action.params ?? {};
  const duplicate = outcome.result?.duplicate === true;
  const changed = outcome.result?.changed !== false;

  if (!outcome.ok) {
    return {
      result: `Could not save ${action.type} (${outcome.errorCode || 'execution_failed'}).`,
      kind: 'report',
    };
  }

  if (action.type === 'addTask') {
    const label = String(p.text || 'Untitled task');
    if (duplicate && !changed) return { result: `Already on the list: "${label}"`, kind: 'report' };
    if (duplicate) return { result: `Updated existing task "${label}"`, kind: 'report' };
    return { result: `Added task: "${label}" for ${String(p.person || caller.memberName || 'Family')}`, kind: 'write' };
  }

  if (action.type === 'addShopping') {
    const label = String(p.item || p.text || 'Item');
    if (duplicate && !changed) return { result: `Already on shopping list: "${label}"`, kind: 'report' };
    if (duplicate) return { result: `Updated shopping item "${label}"`, kind: 'report' };
    return { result: `Added to shopping: "${label}"`, kind: 'write' };
  }

  if (action.type === 'addAppointment') {
    const label = String(p.title || p.text || 'Appointment');
    if (duplicate && !changed) return { result: `Already on calendar: "${label}"`, kind: 'report' };
    if (duplicate) return { result: `Updated appointment "${label}"`, kind: 'report' };
    return { result: `Added appointment: "${label}"`, kind: 'write' };
  }

  if (action.type === 'addPromise') {
    const label = String(p.text || 'Promise');
    return { result: `Added promise: "${label}"`, kind: 'write' };
  }

  if (action.type === 'logEmotion') {
    const feeling = String(p.emotion || p.feeling || 'feeling');
    return { result: `Logged mood: ${feeling}`, kind: 'write' };
  }

  return { result: `Completed ${action.type}`, kind: 'write' };
}

export async function executeHermesChatTurn(
  input: ExecuteHermesChatTurnInput,
  deps: HermesChatTurnDeps = {},
): Promise<ExecuteHermesChatTurnResult> {
  const { caller, userText, actions, clientRequestId } = input;
  const getKey = deps.getKey ?? dbGet;
  const createRun = deps.createRun ?? createHermesChatRun;
  const transitionRun = deps.transitionRun ?? transitionHermesChatRun;
  const executeTool = deps.executeTool ?? executeChatTool;
  const savePrivate = deps.savePrivate ?? savePrivateItem;

  const privateTurn = hasPrivateRequest(actions, userText);
  const needsSharedRun = actions.some((action) => {
    const p = action.params ?? {};
    if (p.private || p.shareWith) return false;
    if (privateTurn && !SAFE_WITH_PRIVATE_TOOLS.has(action.type)) return false;
    return SERVER_SHARED_TOOLS.has(action.type);
  });

  let runId: string | null = null;
  let serverExecSkipped = false;
  if (needsSharedRun) {
    try {
      const run = await createRun({
        caller,
        goal: (userText.trim() || 'Hermes chat turn').slice(0, 4000),
        visibility: 'owner',
      });
      runId = run.id;
    } catch (error) {
      console.error('Hermes chat run creation failed; falling back to client execution:', error);
      serverExecSkipped = true;
    }
  }

  const serverExecutedActions: ServerExecutedAction[] = [];
  const remainingActions: ChatTurnAction[] = [];
  const updatedLists: Record<string, unknown[]> = {};
  let sharedSucceeded = 0;
  let sharedFailed = 0;
  let stepIndex = 0;

  for (const action of actions) {
    const params = action.params ?? {};

    if (params.private || params.shareWith) {
      if (!Object.hasOwn(KEY_BY_TOOL, action.type)) {
        serverExecutedActions.push({
          ...action,
          result: PRIVATE_UNSUPPORTED_MSG,
          ok: false,
        });
        continue;
      }
      const saved = await savePrivate(caller, action.type, params, deps);
      if (saved.ok) {
        for (const [key, rows] of Object.entries(saved.lists)) {
          updatedLists[key] = rows;
        }
        const who = saved.sharedWith ? `you and ${saved.sharedWith}` : 'you';
        serverExecutedActions.push({
          ...action,
          result: `Saved "${privateLabel(params)}" privately. Only ${who} can see it.`,
          ok: true,
          kind: 'report',
        });
      } else {
        serverExecutedActions.push({
          ...action,
          result: saved.error,
          ok: false,
          ...(saved.uncertain ? { kind: 'report' as const } : {}),
        });
      }
      continue;
    }

    if (privateTurn && !SAFE_WITH_PRIVATE_TOOLS.has(action.type)) {
      serverExecutedActions.push({
        ...action,
        result: PRIVATE_HOLDBACK_MSG,
        ok: false,
      });
      continue;
    }

    if (!SERVER_SHARED_TOOLS.has(action.type)) {
      remainingActions.push(action);
      continue;
    }

    if (!runId) {
      remainingActions.push(action);
      continue;
    }

    const idempotencyKey = `${(clientRequestId || runId).slice(0, 140)}:step:${stepIndex}`;
    const outcome = await executeTool(
      caller,
      { name: action.type, input: params },
      { runId, stepIndex, idempotencyKey, privateTurn },
      deps,
    );
    stepIndex += 1;

    if (outcome.ok) {
      sharedSucceeded += 1;
      if (outcome.targetKey) {
        try {
          const rows = await getKey(outcome.targetKey, caller.householdId);
          if (Array.isArray(rows)) {
            updatedLists[outcome.targetKey] = rows;
          }
        } catch (error) {
          console.error(`Hermes updated list read failed for ${outcome.targetKey}:`, error);
        }
      }
    } else {
      sharedFailed += 1;
    }

    const formatted = formatSharedOutcome(action, outcome, caller);
    serverExecutedActions.push({
      ...action,
      result: formatted.result,
      ok: outcome.ok,
      kind: formatted.kind,
      actionId: outcome.actionId,
      stepId: outcome.stepId,
    });
  }

  if (runId) {
    const finalStatus = sharedFailed > 0 && sharedSucceeded === 0 ? 'failed' : 'completed';
    await transitionRun({
      caller,
      runId,
      status: finalStatus,
      currentStep: stepIndex,
      toolCallCount: stepIndex,
    }).catch((error) => {
      console.error('Hermes chat run transition failed:', error);
    });
  }

  return {
    serverExecutedActions,
    remainingActions,
    updatedLists,
    runId,
    serverExecSkipped,
  };
}
