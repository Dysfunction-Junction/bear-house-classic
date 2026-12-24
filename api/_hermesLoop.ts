/**
 * Bounded server-side Hermes agent loop (Increment 4):
 * model -> validate -> authorize -> execute -> verify -> minimal feedback -> repeat,
 * until completed, handed off to client, or a hard safety cap trips.
 */
import {
  executeHermesChatTurn,
  type ChatTurnAction,
  type HermesChatTurnDeps,
  type ServerExecutedAction,
} from './_hermesChatTurn.js';
import { KEY_BY_TOOL, type HermesCallerContext } from './_hermesExec.js';
import { OBJECT_TOOLS, OBJECT_TURN_GOAL, chatSightings, savesPrivateObject, type ObjectTurnState } from './_hermesObjects.js';
import { SUPPORTED_CHAT_PROPOSAL_TOOLS } from './_hermesResume.js';
import { logError } from './_log.js';
import { createHermesChatRun, setHermesChatRunGoal, transitionHermesChatRun } from './_hermesRuns.js';
import { hasPrivateRequest } from '../src/lib/hermesPrivacyDetect.js';

export const HERMES_LOOP_LIMITS = {
  maxIterations: 4,
  maxToolCalls: 24,
  maxIdenticalRepeats: 2,
  maxConsecutiveFailures: 2,
  maxDroppedActions: 6,
  wallClockBudgetMs: 25_000,
} as const;

export type HermesLoopStopReason =
  | 'completed'
  | 'awaiting_approval'
  | 'client_handoff'
  | 'max_iterations'
  | 'max_tool_calls'
  | 'repeat_limit'
  | 'consecutive_failures'
  | 'malformed_limit'
  | 'wall_clock_budget'
  | 'provider_error';

export interface LoopModelStepResult {
  text: string;
  actions: ChatTurnAction[];
  stopReason?: string | null;
  usage?: { cacheRead: number; cacheCreated: number };
  truncated: boolean;
  droppedActions: number;
  toolsDegraded?: boolean;
}

export interface RunHermesAgentLoopInput {
  caller: HermesCallerContext;
  messages: { role: string; content: string }[];
  userText: string;
  clientRequestId?: string;
  /** Links log lines only. Never part of an idempotency key. */
  requestId?: string;
  limits?: Partial<typeof HERMES_LOOP_LIMITS>;
  callModel: (messages: { role: string; content: string }[]) => Promise<LoopModelStepResult>;
}

export interface RunHermesAgentLoopResult {
  text: string;
  actions: ChatTurnAction[];
  serverExecutedActions: ServerExecutedAction[];
  updatedLists: Record<string, unknown[]>;
  runId: string | null;
  serverExecSkipped: boolean;
  iterations: number;
  loopStopReason: HermesLoopStopReason;
  truncated: boolean;
  droppedActions: number;
  toolsDegraded: boolean;
  stopReason: string | null;
  usage: { cacheRead: number; cacheCreated: number };
  notice?: string;
}

const SERVER_SHARED_TOOLS = new Set([...Object.keys(KEY_BY_TOOL), ...SUPPORTED_CHAT_PROPOSAL_TOOLS]);

function canonicalActionKey(action: ChatTurnAction): string {
  const sorted = JSON.stringify(action.params ?? {}, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
  return `${action.type}:${sorted}`;
}

function buildMinimalToolResultPrompt(iteration: number, feedback: string[]): string {
  return [
    `[Verified tool results from step ${iteration}]`,
    ...feedback,
    'Use ONLY these verified results. Do not claim any unverified write. Take the next needed step, or give a concise final answer.',
  ].join('\n');
}

export async function runHermesAgentLoop(
  input: RunHermesAgentLoopInput,
  deps: HermesChatTurnDeps = {},
): Promise<RunHermesAgentLoopResult> {
  const limits = { ...HERMES_LOOP_LIMITS, ...(input.limits ?? {}) };
  const now = deps.now ?? Date.now;
  const createRun = deps.createRun ?? createHermesChatRun;
  const transitionRun = deps.transitionRun ?? transitionHermesChatRun;
  const setRunGoal = deps.setRunGoal ?? setHermesChatRunGoal;
  const startedAt = now();

  const workingMessages = input.messages.map((m) => ({ ...m }));
  const callRepeatCounts = new Map<string, number>();
  const accumulatedServerActions: ServerExecutedAction[] = [];
  const accumulatedRemainingActions: ChatTurnAction[] = [];
  const accumulatedUpdatedLists: Record<string, unknown[]> = {};

  let iteration = 0;
  let totalToolCalls = 0;
  let totalDroppedActions = 0;
  let consecutiveFailures = 0;
  let stepOffset = 0;
  let totalSharedSucceeded = 0;
  let totalSharedFailed = 0;
  let totalProposalsCreated = 0;
  const accumulatedPendingProposals: Array<{ actionId: string; stepId: string | null; toolName: string; label: string }> = [];
  let turnPrivate = hasPrivateRequest([], input.userText);
  let objectTurn = false;
  let goalNeedsRewrite = false;
  const forgotten = new Set<string>();
  const objectState: ObjectTurnState = { forgottenNames: new Set(), askedWhich: false, sightings: chatSightings(input.messages) };
  const earlierUserText = input.messages.filter((m) => m.role === 'user').slice(-3, -1).map((m) => m.content).join('\n');
  let runId: string | null = null;
  const logFailure = (op: string, error: unknown) =>
    logError('hermes-loop', error, { op, requestId: input.requestId, runId, householdId: input.caller.householdId });
  let runCreationFailed = false;
  let totalCacheRead = 0;
  let totalCacheCreated = 0;
  let anyTruncated = false;
  let anyToolsDegraded = false;
  let lastText = '';
  let lastStopReason: string | null = null;
  let loopStopReason: HermesLoopStopReason = 'completed';
  let loopNotice: string | undefined;

  try {
    while (iteration < limits.maxIterations) {
      if (iteration > 0 && now() - startedAt >= limits.wallClockBudgetMs) {
        loopStopReason = 'wall_clock_budget';
        break;
      }

      let step: LoopModelStepResult;
      try {
        step = await input.callModel(workingMessages);
      } catch (err) {
        if (iteration === 0) throw err;
        logFailure('callModel', err);
        loopStopReason = 'provider_error';
        loopNotice =
          'Hermes paused after completing earlier steps because the AI service had a hiccup. Check what was saved above.';
        break;
      }

      iteration += 1;
      if (step.usage) {
        totalCacheRead += step.usage.cacheRead || 0;
        totalCacheCreated += step.usage.cacheCreated || 0;
      }
      if (step.truncated) anyTruncated = true;
      if (step.toolsDegraded) anyToolsDegraded = true;
      totalDroppedActions += step.droppedActions || 0;
      if (step.stopReason !== undefined) lastStopReason = step.stopReason;
      if (step.text.trim()) lastText = step.text;

      if (totalDroppedActions > limits.maxDroppedActions) {
        loopStopReason = 'malformed_limit';
        break;
      }

      if (step.actions.length === 0) {
        loopStopReason = 'completed';
        break;
      }

      const remainingBudget = limits.maxToolCalls - totalToolCalls;
      if (remainingBudget <= 0) {
        loopStopReason = 'max_tool_calls';
        break;
      }
      // A repeated forget would report "Forgot keys", then "No saved location for keys".
      // A failed one may run again, so that a database error does not end in a false "Done".
      const inBatch = new Set<string>();
      const allowedBatch = step.actions.slice(0, remainingBudget).filter((action) => {
        if (action.type !== 'forgetObject') return true;
        const key = canonicalActionKey(action);
        if (forgotten.has(key) || inBatch.has(key)) return false;
        inBatch.add(key);
        return true;
      });
      if (allowedBatch.length === 0) {
        loopStopReason = 'completed';
        break;
      }

      let hitRepeat = false;
      for (const action of allowedBatch) {
        const key = canonicalActionKey(action);
        const nextCount = (callRepeatCounts.get(key) ?? 0) + 1;
        callRepeatCounts.set(key, nextCount);
        if (nextCount > limits.maxIdenticalRepeats) {
          hitRepeat = true;
          break;
        }
      }
      if (hitRepeat) {
        loopStopReason = 'repeat_limit';
        break;
      }

      turnPrivate = turnPrivate || hasPrivateRequest(allowedBatch, input.userText) || savesPrivateObject(allowedBatch, input.userText);

      if (!objectTurn && allowedBatch.some((a) => OBJECT_TOOLS.has(a.type))) {
        objectTurn = true;
        if (runId) {
          // An earlier step already stored the user's words as the goal.
          await setRunGoal(input.caller.householdId, runId, OBJECT_TURN_GOAL)
            .catch((error) => {
              goalNeedsRewrite = true;
              logFailure('setRunGoal', error);
            });
        }
      }

      const batchNeedsRun =
        !runId &&
        !runCreationFailed &&
        allowedBatch.some((a) => {
          const p = a.params ?? {};
          if (p.private === true || (typeof p.shareWith === 'string' && p.shareWith.trim().length > 0)) return false;
          return SERVER_SHARED_TOOLS.has(a.type);
        });

      if (batchNeedsRun) {
        try {
          const goal = turnPrivate
            ? 'Private chat turn'
            : objectTurn
              ? OBJECT_TURN_GOAL
              : (input.userText.trim() || 'Hermes chat turn').slice(0, 4000);
          const run = await createRun({
            caller: input.caller,
            goal,
            visibility: 'owner',
          });
          runId = run.id;
        } catch (error) {
          logFailure('createRun', error);
          runCreationFailed = true;
        }
      }

      const turn = await executeHermesChatTurn(
        {
          caller: input.caller,
          userText: input.userText,
          actions: allowedBatch,
          clientRequestId: input.clientRequestId ? `${input.clientRequestId}:i${iteration}` : undefined,
          requestId: input.requestId,
          existingRunId: runId,
          stepOffset,
          deferTransition: true,
          forcePrivateTurn: turnPrivate,
          objectTurn,
          earlierUserText,
          objectState,
        },
        deps,
      );

      // The turn retries run creation after a failure here. Adopt that run so it is finished too.
      runId = runId ?? turn.runId;
      stepOffset = turn.nextStepOffset;
      turnPrivate = turnPrivate || turn.touchedPrivate === true;
      totalToolCalls += allowedBatch.length;
      totalSharedSucceeded += turn.sharedSucceeded;
      totalSharedFailed += turn.sharedFailed;
      totalProposalsCreated += turn.proposalsCreated;
      accumulatedPendingProposals.push(...turn.pendingProposals);
      // The model tries other names after a refused forget. The user needs to read the refusal once.
      accumulatedServerActions.push(...turn.serverExecutedActions.filter((a) =>
        a.type !== 'forgetObject' || a.ok || !accumulatedServerActions.some((b) => b.type === a.type && b.result === a.result)));
      for (const done of turn.serverExecutedActions) {
        if (done.type === 'forgetObject' && done.ok) forgotten.add(canonicalActionKey(done));
      }
      accumulatedRemainingActions.push(...turn.remainingActions);
      for (const [k, rows] of Object.entries(turn.updatedLists)) {
        accumulatedUpdatedLists[k] = rows;
      }

      if (turn.serverExecutedActions.length > 0 && turn.serverExecutedActions.every((a) => !a.ok)) {
        consecutiveFailures += 1;
        if (consecutiveFailures >= limits.maxConsecutiveFailures) {
          loopStopReason = 'consecutive_failures';
          break;
        }
      } else if (turn.serverExecutedActions.some((a) => a.ok)) {
        consecutiveFailures = 0;
      }

      if (turn.proposalsCreated > 0) {
        loopStopReason = 'awaiting_approval';
        break;
      }

      if (turn.serverExecutedActions.length === 0) {
        loopStopReason = 'client_handoff';
        break;
      }

      const hasRetryableFailure = turn.serverExecutedActions.some((a) => !a.ok && a.kind !== 'read');
      if (!turn.hadReads && !hasRetryableFailure && step.text.trim().length > 0) {
        loopStopReason = 'completed';
        break;
      }

      if (iteration >= limits.maxIterations) {
        loopStopReason = 'max_iterations';
        break;
      }

      workingMessages.push(
        { role: 'assistant', content: step.text.trim() || 'Checking household data and applying updates.' },
        { role: 'user', content: buildMinimalToolResultPrompt(iteration, turn.modelToolFeedback) },
      );
    }
  } finally {
    if (runId && goalNeedsRewrite) {
      await setRunGoal(input.caller.householdId, runId, OBJECT_TURN_GOAL)
        .catch((error) => logFailure('setRunGoalRetry', error));
    }
    if (runId) {
      if (totalProposalsCreated > 0) {
        await transitionRun({
          caller: input.caller,
          runId,
          status: 'waiting',
          waitReason: 'approval',
          pendingWork: accumulatedPendingProposals,
          blocker: {
            type: 'approval',
            actionIds: accumulatedPendingProposals.map((p) => p.actionId),
          },
          lastError: null,
          currentStep: stepOffset,
          iterationCount: iteration,
          toolCallCount: totalToolCalls,
        }).catch((error) => {
          logFailure('setRunWaiting', error);
        });
      } else {
        const hardFailure =
          loopStopReason === 'provider_error' ||
          (totalSharedFailed > 0 && totalSharedSucceeded === 0) ||
          (loopStopReason === 'consecutive_failures' && totalSharedSucceeded === 0);
        await transitionRun({
          caller: input.caller,
          runId,
          status: hardFailure ? 'failed' : 'completed',
          lastError:
            loopStopReason === 'completed' || loopStopReason === 'client_handoff'
              ? null
              : `Loop stopped: ${loopStopReason}`,
          currentStep: stepOffset,
          iterationCount: iteration,
          toolCallCount: totalToolCalls,
        }).catch((error) => {
          logFailure('finishRun', error);
        });
      }
    }
  }

  return {
    text: lastText,
    actions: accumulatedRemainingActions,
    serverExecutedActions: accumulatedServerActions,
    updatedLists: accumulatedUpdatedLists,
    runId,
    serverExecSkipped: runCreationFailed,
    iterations: iteration,
    loopStopReason,
    truncated: anyTruncated,
    droppedActions: totalDroppedActions,
    toolsDegraded: anyToolsDegraded,
    stopReason: lastStopReason,
    usage: { cacheRead: totalCacheRead, cacheCreated: totalCacheCreated },
    ...(loopNotice ? { notice: loopNotice } : {}),
  };
}
