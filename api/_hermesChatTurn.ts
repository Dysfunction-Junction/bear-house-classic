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
import {
  PRIVATE_ITEM_ROLES,
  PRIVATE_UPDATE_LIST_BY_TOOL,
  renamePrivateItem,
  savePrivateItem,
  type PrivateMember,
  type SavePrivateItemDeps,
} from './_hermesPrivateCore.js';
import { executeObjectTool, OBJECT_TOOLS, OBJECT_TURN_GOAL, savesPrivateObject, type ObjectTurnState } from './_hermesObjects.js';
import { executeServerQueryHousehold, type ServerQueryDeps } from './_hermesQuery.js';
import { logError } from './_log.js';
import { formatChatProposalLabel, SUPPORTED_CHAT_PROPOSAL_TOOLS } from './_hermesResume.js';
import { createHermesChatRun, setHermesChatRunGoal, transitionHermesChatRun } from './_hermesRuns.js';
import { CHILD_READABLE_KEYS, isAdultRole } from '../src/lib/childKeys.js';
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
  pendingApproval?: boolean;
}

export interface ExecuteHermesChatTurnInput {
  caller: HermesCallerContext;
  userText: string;
  actions: ChatTurnAction[];
  clientRequestId?: string;
  /** Links log lines only. Never part of an idempotency key. */
  requestId?: string;
  existingRunId?: string | null;
  stepOffset?: number;
  deferTransition?: boolean;
  forcePrivateTurn?: boolean;
  /** An earlier step of this turn used an object tool, so the user's words must not be stored. */
  objectTurn?: boolean;
  /** What the user said just before userText. A short answer can depend on it. */
  earlierUserText?: string;
  /** Shared by the steps of one turn. The object tools change it. */
  objectState?: ObjectTurnState;
}

export interface ExecuteHermesChatTurnResult {
  serverExecutedActions: ServerExecutedAction[];
  remainingActions: ChatTurnAction[];
  updatedLists: Record<string, unknown[]>;
  runId: string | null;
  serverExecSkipped: boolean;
  modelToolFeedback: string[];
  hadReads: boolean;
  /** An object tool named a private object, so later steps must not write to shared lists. */
  touchedPrivate?: boolean;
  sharedSucceeded: number;
  sharedFailed: number;
  nextStepOffset: number;
  privateTurn: boolean;
  proposalsCreated: number;
  pendingProposals: Array<{ actionId: string; stepId: string | null; toolName: string; label: string }>;
}

export interface HermesChatTurnDeps
  extends HermesExecDeps,
    Omit<SavePrivateItemDeps, 'getKey' | 'upsertItem' | 'removeItem' | 'generateId'> {
  createRun?: typeof createHermesChatRun;
  transitionRun?: typeof transitionHermesChatRun;
  setRunGoal?: typeof setHermesChatRunGoal;
  objectTool?: typeof executeObjectTool;
  executeTool?: typeof executeChatTool;
  savePrivate?: typeof savePrivateItem;
  queryHousehold?: (
    caller: Pick<HermesCallerContext, 'householdId' | 'memberId' | 'role'>,
    params: Record<string, unknown>,
    deps?: ServerQueryDeps,
  ) => ReturnType<typeof executeServerQueryHousehold>;
  now?: () => number;
}

const SERVER_SHARED_TOOLS = new Set([...Object.keys(KEY_BY_TOOL), ...SUPPORTED_CHAT_PROPOSAL_TOOLS]);
const PRIVATE_UNSUPPORTED_MSG =
  'Only new tasks, shopping items, appointments, promises and moods can be private. Nothing was saved.';
const PRIVATE_HOLDBACK_MSG =
  'Held back so your private details stay private. If the family can see this one, ask for it in a separate message.';

function isPrivateAction(params: Record<string, unknown>): boolean {
  return params.private === true || (typeof params.shareWith === 'string' && params.shareWith.trim().length > 0);
}

function privateLabel(params: Record<string, unknown>): string {
  return String(params.text || params.title || params.name || params.emotion || 'that');
}

async function shortPayloadHash(tool: string, params: Record<string, unknown>): Promise<string> {
  const raw = JSON.stringify([tool, params]);
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(digest))
        .slice(0, 6)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch { /* deterministic fallback below */ }
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function stripForeignOwnerItems(rows: unknown[], memberId: string): unknown[] {
  return rows.filter((row) => {
    if (!row || typeof row !== 'object') return true;
    const item = row as { visibility?: unknown; ownerMemberId?: unknown };
    return item.visibility !== 'owner' || item.ownerMemberId === memberId;
  });
}

function formatSharedOutcome(
  action: ChatTurnAction,
  outcome: HermesToolExecutionResult,
  caller: HermesCallerContext,
): { result: string; kind: 'write' | 'report' } {
  const p = action.params ?? {};
  const duplicate = outcome.result?.duplicate === true;
  const changed = outcome.result?.changed !== false;

  if (!outcome.ok || !outcome.verified) {
    return {
      result: 'Could not save that item right now. Please try again.',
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
    const label = String(p.name || p.item || p.text || 'Item');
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
  const objectTool = deps.objectTool ?? executeObjectTool;
  const queryHousehold = deps.queryHousehold ?? executeServerQueryHousehold;

  const privateDeps: SavePrivateItemDeps = {
    getMembers: deps.getMembers,
    members: deps.members as PrivateMember[] | undefined,
    getKey: deps.getKey,
    upsertItem: deps.upsertItem,
    removeItem: deps.removeItem,
    generateId: deps.generateId,
    now: deps.now,
  };

  const privateTurn = input.forcePrivateTurn === true || hasPrivateRequest(actions, userText) || savesPrivateObject(actions, userText);
  const needsSharedRun = !input.existingRunId && actions.some((action) => {
    const p = action.params ?? {};
    if (isPrivateAction(p)) return false;
    if (privateTurn && !SAFE_WITH_PRIVATE_TOOLS.has(action.type)) return false;
    return SERVER_SHARED_TOOLS.has(action.type);
  });

  let runId: string | null = input.existingRunId ?? null;
  const logFailure = (op: string, error: unknown, extra: Record<string, unknown> = {}) =>
    logError('hermes-chat-turn', error, { op, requestId: input.requestId, runId, householdId: caller.householdId, ...extra });
  let serverExecSkipped = false;
  if (needsSharedRun) {
    try {
      const goal = privateTurn
        ? 'Private chat turn'
        : input.objectTurn || actions.some((action) => OBJECT_TOOLS.has(action.type))
          ? OBJECT_TURN_GOAL
          : (userText.trim() || 'Hermes chat turn').slice(0, 4000);
      const run = await createRun({
        caller,
        goal,
        visibility: 'owner',
      });
      runId = run.id;
    } catch (error) {
      logFailure('createRun', error);
      serverExecSkipped = true;
    }
  }

  const serverExecutedActions: ServerExecutedAction[] = [];
  const remainingActions: ChatTurnAction[] = [];
  const updatedLists: Record<string, unknown[]> = {};
  const modelToolFeedback: string[] = [];
  const touchedSharedKeys = new Set<string>();
  let hadReads = false;
  let touchedPrivate = false;
  let sharedSucceeded = 0;
  let sharedFailed = 0;
  let proposalsCreated = 0;
  const pendingProposals: Array<{ actionId: string; stepId: string | null; toolName: string; label: string }> = [];
  let stepIndex = input.stepOffset ?? 0;

  try {
    for (let actionIndex = 0; actionIndex < actions.length; actionIndex++) {
      const action = actions[actionIndex];
      const params = action.params ?? {};

      if (OBJECT_TOOLS.has(action.type)) {
        const isRead = action.type === 'findObject' || action.type === 'lookForObject';
        if (isRead) hadReads = true;
        try {
          const outcome = await objectTool(caller, action.type, params, {
            now: deps.now, userText, earlierUserText: input.earlierUserText, turn: input.objectState,
          });
          const { private: isPrivate, ...shown } = outcome;
          if (isPrivate) touchedPrivate = true;
          serverExecutedActions.push({ ...action, ...shown });
          modelToolFeedback.push(`${action.type}: ${outcome.ok ? 'verified' : 'failed'} — ${outcome.result}`);
        } catch (error) {
          logFailure('objectTool', error, { tool: action.type });
          const msg = isRead
            ? 'Could not look up object locations right now.'
            : 'Could not update that object right now. Please try again.';
          serverExecutedActions.push({ ...action, result: msg, ok: false, kind: isRead ? 'read' : 'report' });
          modelToolFeedback.push(`${action.type}: failed — ${msg}`);
        }
        continue;
      }

      if (isPrivateAction(params)) {
        if (Object.hasOwn(PRIVATE_UPDATE_LIST_BY_TOOL, action.type)) {
          if (!PRIVATE_ITEM_ROLES.has(caller.role)) {
            const msg = 'Only adults can keep items private right now. Nothing was saved.';
            serverExecutedActions.push({ ...action, result: msg, ok: false, kind: 'report' });
            modelToolFeedback.push(`${action.type}: failed — ${msg}`);
            continue;
          }
          if (typeof params.shareWith === 'string' && params.shareWith.trim().length > 0) {
            const msg = 'Sharing cannot be changed during a rename. Nothing was changed.';
            serverExecutedActions.push({ ...action, result: msg, ok: false, kind: 'report' });
            modelToolFeedback.push(`${action.type}: failed — ${msg}`);
            continue;
          }
          const { list, valueKey } = PRIVATE_UPDATE_LIST_BY_TOOL[action.type];
          const rawText = params[valueKey];
          const newText = typeof rawText === 'string' ? rawText.trim() : '';
          const match = typeof params.match === 'string' ? params.match : undefined;
          const itemId = typeof params.id === 'string' ? params.id : undefined;
          try {
            const renamed = await renamePrivateItem(caller, { list, itemId, match, text: newText }, privateDeps);
            if (renamed.ok) {
              for (const [key, rows] of Object.entries(renamed.lists)) {
                updatedLists[key] = rows;
              }
              const msg = `Renamed private item to "${renamed.newText}".`;
              serverExecutedActions.push({ ...action, result: msg, ok: true, kind: 'report' });
              modelToolFeedback.push(`${action.type}: verified — ${msg}`);
            } else {
              serverExecutedActions.push({ ...action, result: renamed.error, ok: false, kind: 'report' });
              modelToolFeedback.push(`${action.type}: failed — ${renamed.error}`);
            }
          } catch (error) {
            logFailure('privateRename', error);
            const msg = 'Could not rename that private item. Please try again.';
            serverExecutedActions.push({ ...action, result: msg, ok: false, kind: 'report' });
            modelToolFeedback.push(`${action.type}: failed — ${msg}`);
          }
          continue;
        }
        if (!Object.hasOwn(KEY_BY_TOOL, action.type)) {
          serverExecutedActions.push({
            ...action,
            result: PRIVATE_UNSUPPORTED_MSG,
            ok: false,
            kind: 'report',
          });
          continue;
        }
        try {
          const saved = await savePrivate(caller, action.type, params, privateDeps);
          if (saved.ok) {
            for (const [key, rows] of Object.entries(saved.lists)) {
              updatedLists[key] = rows;
            }
            const who = saved.sharedWith ? `you and ${saved.sharedWith}` : 'you';
            const msg = `Saved "${privateLabel(params)}" privately. Only ${who} can see it.`;
            serverExecutedActions.push({
              ...action,
              result: msg,
              ok: true,
              kind: 'report',
            });
            modelToolFeedback.push(`${action.type}: verified — ${msg}`);
          } else {
            serverExecutedActions.push({
              ...action,
              result: saved.error,
              ok: false,
              ...(saved.uncertain ? { kind: 'report' as const } : {}),
            });
            modelToolFeedback.push(`${action.type}: failed — ${saved.error}`);
          }
        } catch (error) {
          logFailure('privateSave', error);
          const msg = 'Could not save that privately. Please try again.';
          serverExecutedActions.push({
            ...action,
            result: msg,
            ok: false,
            kind: 'report',
          });
          modelToolFeedback.push(`${action.type}: failed — ${msg}`);
        }
        continue;
      }

      if (privateTurn && !SAFE_WITH_PRIVATE_TOOLS.has(action.type)) {
        serverExecutedActions.push({
          ...action,
          result: PRIVATE_HOLDBACK_MSG,
          ok: false,
          kind: 'report',
        });
        modelToolFeedback.push(`${action.type}: held back — ${PRIVATE_HOLDBACK_MSG}`);
        continue;
      }

      if (action.type === 'queryHousehold') {
        hadReads = true;
        try {
          const q = await queryHousehold(caller, params, { getKey: deps.getKey });
          serverExecutedActions.push({
            ...action,
            result: q.result,
            ok: q.ok,
            kind: 'read',
          });
          modelToolFeedback.push(q.modelSummary);
        } catch (error) {
          logFailure('queryHousehold', error);
          const msg = 'Could not read that household list right now.';
          serverExecutedActions.push({
            ...action,
            result: msg,
            ok: false,
            kind: 'read',
          });
          modelToolFeedback.push(`queryHousehold: failed — ${msg}`);
        }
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

      const payloadHash = await shortPayloadHash(action.type, params);
      const idempotencyKey = `${caller.memberId.slice(0, 12)}:${(clientRequestId || runId).slice(0, 80)}:${actionIndex}:${payloadHash}`;
      const currentStep = stepIndex;
      stepIndex += 1;

      try {
        const outcome = await executeTool(
          caller,
          { name: action.type, input: params },
          { runId, stepIndex: currentStep, idempotencyKey, privateTurn },
          deps,
        );

        if (outcome.decision === 'proposal' && outcome.ok && outcome.actionId) {
          const label = formatChatProposalLabel(action.type, params);
          proposalsCreated += 1;
          pendingProposals.push({
            actionId: outcome.actionId,
            stepId: outcome.stepId,
            toolName: action.type,
            label,
          });
          serverExecutedActions.push({
            ...action,
            result: `Waiting for your approval: ${label}`,
            ok: true,
            kind: 'report',
            actionId: outcome.actionId,
            stepId: outcome.stepId,
            pendingApproval: true,
          });
          modelToolFeedback.push(`${action.type}: awaiting_approval — paused until member approves.`);
          continue;
        }

        if (outcome.ok && outcome.verified) {
          sharedSucceeded += 1;
          if (outcome.targetKey) touchedSharedKeys.add(outcome.targetKey);
        } else {
          sharedFailed += 1;
        }

        const formatted = formatSharedOutcome(action, outcome, caller);
        const stepOk = outcome.ok && outcome.verified;
        serverExecutedActions.push({
          ...action,
          result: formatted.result,
          ok: stepOk,
          kind: formatted.kind,
          actionId: outcome.actionId,
          stepId: outcome.stepId,
        });
        modelToolFeedback.push(`${action.type}: ${stepOk ? 'verified' : 'failed'} — ${formatted.result}`);
      } catch (error) {
        logFailure('sharedTool', error, { tool: action.type });
        sharedFailed += 1;
        const msg = 'Could not save that item right now. Please try again.';
        serverExecutedActions.push({
          ...action,
          result: msg,
          ok: false,
          kind: 'report',
        });
        modelToolFeedback.push(`${action.type}: failed — ${msg}`);
      }
    }

    for (const targetKey of touchedSharedKeys) {
      if (!isAdultRole(caller.role) && !CHILD_READABLE_KEYS.has(targetKey)) continue;
      try {
        const rows = await getKey(targetKey, caller.householdId);
        if (Array.isArray(rows)) {
          updatedLists[targetKey] = stripForeignOwnerItems(rows, caller.memberId);
        }
      } catch (error) {
        logFailure('readUpdatedList', error, { targetKey });
      }
    }
  } finally {
    if (runId && !input.deferTransition) {
      if (proposalsCreated > 0) {
        await transitionRun({
          caller,
          runId,
          status: 'waiting',
          waitReason: 'approval',
          pendingWork: pendingProposals,
          blocker: { type: 'approval', actionIds: pendingProposals.map((p) => p.actionId) },
          currentStep: stepIndex,
          toolCallCount: stepIndex,
        }).catch((error) => {
          logFailure('setRunWaiting', error);
        });
      } else {
        const finalStatus = sharedFailed > 0 && sharedSucceeded === 0 ? 'failed' : 'completed';
        await transitionRun({
          caller,
          runId,
          status: finalStatus,
          currentStep: stepIndex,
          toolCallCount: stepIndex,
        }).catch((error) => {
          logFailure('finishRun', error);
        });
      }
    }
  }

  return {
    serverExecutedActions,
    remainingActions,
    updatedLists,
    runId,
    serverExecSkipped,
    modelToolFeedback,
    hadReads,
    touchedPrivate,
    sharedSucceeded,
    sharedFailed,
    nextStepOffset: stepIndex,
    privateTurn,
    proposalsCreated,
    pendingProposals,
  };
}
