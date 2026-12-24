/**
 * Durable Hermes chat runs: creation and allowed status changes.
 * Household and member ids come from the verified caller, never from the model.
 */
import {
  dbGetHermesChatRun,
  dbInsertHermesChatRun,
  dbUpdateHermesChatRun,
} from './_hermesDb.js';
import { canMemberSeeAction } from './_hermesDigest.js';
import type { HermesMemberSettings } from './_hermesSettings.js';
import type {
  HermesActionRow,
  HermesChatRunRow,
  HermesChatRunStatus,
  HermesChatRunWaitReason,
  HermesRunStepRow,
  HermesVisibility,
} from './_hermesTypes.js';

export interface HermesRunCaller {
  householdId: string;
  memberId: string;
  role: string;
}

export interface CreateHermesChatRunInput {
  caller: HermesRunCaller;
  goal: string;
  visibility?: HermesVisibility;
}

const TERMINAL = new Set<HermesChatRunStatus>(['completed', 'failed', 'cancelled']);

const ALLOWED_TRANSITIONS: Record<HermesChatRunStatus, Set<HermesChatRunStatus>> = {
  active: new Set(['waiting', 'completed', 'failed', 'cancelled']),
  waiting: new Set(['active', 'failed', 'cancelled']),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set(),
};

export async function createHermesChatRun(
  input: CreateHermesChatRunInput,
): Promise<HermesChatRunRow> {
  const goal = input.goal.trim();
  if (!goal || goal.length > 4000) {
    throw new Error('Hermes chat run goal must be 1..4000 characters');
  }
  const visibility = input.visibility ?? 'owner';
  if (visibility !== 'owner' && input.caller.role === 'child') {
    throw new Error('Child callers may create owner-visible runs only');
  }
  return dbInsertHermesChatRun({
    household_id: input.caller.householdId,
    owner_member_id: input.caller.memberId,
    visibility,
    goal,
    status: 'active',
    wait_reason: null,
    current_step: 0,
    pending_work: [],
    blocker: null,
    resume_after: null,
    iteration_count: 0,
    tool_call_count: 0,
    last_error: null,
    completed_at: null,
  });
}

export interface TransitionHermesChatRunInput {
  caller: HermesRunCaller;
  runId: string;
  status: HermesChatRunStatus;
  waitReason?: HermesChatRunWaitReason | null;
  pendingWork?: unknown[];
  blocker?: Record<string, unknown> | null;
  resumeAfter?: string | null;
  lastError?: string | null;
  currentStep?: number;
  iterationCount?: number;
  toolCallCount?: number;
}

export async function transitionHermesChatRun(
  input: TransitionHermesChatRunInput,
): Promise<HermesChatRunRow> {
  const current = await dbGetHermesChatRun(input.caller.householdId, input.runId);
  if (!current) throw new Error('Hermes chat run not found');
  if (current.owner_member_id !== input.caller.memberId) {
    throw new Error('Hermes chat run owner mismatch');
  }
  if (!ALLOWED_TRANSITIONS[current.status].has(input.status)) {
    throw new Error(`Invalid run transition ${current.status} -> ${input.status}`);
  }
  if (input.status === 'waiting' && !input.waitReason) {
    throw new Error('Waiting runs require a wait reason');
  }
  if (input.status !== 'waiting' && input.waitReason) {
    throw new Error('Only waiting runs may have a wait reason');
  }
  if (TERMINAL.has(input.status) && input.resumeAfter) {
    throw new Error('Terminal runs cannot have resume_after');
  }

  const updated = await dbUpdateHermesChatRun(
    input.caller.householdId,
    input.runId,
    {
      status: input.status,
      wait_reason: input.status === 'waiting' ? input.waitReason ?? null : null,
      pending_work: input.pendingWork ?? current.pending_work,
      blocker: input.blocker === undefined ? current.blocker : input.blocker,
      resume_after: input.status === 'waiting' ? input.resumeAfter ?? null : null,
      last_error: input.lastError === undefined ? current.last_error : input.lastError,
      current_step: input.currentStep ?? current.current_step,
      iteration_count: input.iterationCount ?? current.iteration_count,
      tool_call_count: input.toolCallCount ?? current.tool_call_count,
      completed_at: TERMINAL.has(input.status) ? new Date().toISOString() : null,
    },
    // Another request may have changed the run since the read above.
    current.status,
  );
  if (!updated) throw new Error('Hermes chat run transition updated no row');
  return updated;
}

/** Replace the stored user text of an active run, for a turn whose words must not be kept. */
export async function setHermesChatRunGoal(householdId: string, runId: string, goal: string): Promise<void> {
  const updated = await dbUpdateHermesChatRun(householdId, runId, { goal }, 'active');
  if (!updated) throw new Error('Hermes chat run goal updated no row');
}

export function canMemberSeeChatRun(
  viewer: { id: string; role: string },
  run: Pick<HermesChatRunRow, 'owner_member_id' | 'visibility'>,
): boolean {
  if (run.owner_member_id === viewer.id) return true;
  if (run.visibility === 'owner') return false;
  if (run.visibility === 'parents') return viewer.role === 'admin' || viewer.role === 'superadmin';
  if (run.visibility === 'household') return true;
  return false;
}

export interface HermesChatRunStepSummary {
  id: string;
  stepIndex: number;
  toolName: string | null;
  label: string | null;
  status: HermesRunStepRow['status'];
  actionId: string | null;
  targetKey: string | null;
  targetItemId: string | null;
  undoable: boolean;
  errorCode: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface HermesChatRunSummary {
  id: string;
  goal: string;
  status: HermesChatRunStatus;
  waitReason: HermesChatRunWaitReason | null;
  currentStep: number;
  iterationCount: number;
  toolCallCount: number;
  lastError: string | null;
  visibility: HermesVisibility;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  steps: HermesChatRunStepSummary[];
}

function buildStepLabel(
  toolName: string | null,
  input: Record<string, unknown> | null | undefined,
): string | null {
  if (!input || typeof input !== 'object') return null;
  if (toolName === 'addTask') return typeof input.text === 'string' ? input.text : null;
  if (toolName === 'addShopping') return typeof input.name === 'string' ? input.name : null;
  if (toolName === 'addAppointment') return typeof input.title === 'string' ? input.title : null;
  if (toolName === 'addPromise') return typeof input.text === 'string' ? input.text : null;
  if (toolName === 'logEmotion') return typeof input.emotion === 'string' ? `Mood: ${input.emotion}` : null;
  if (toolName === 'addBill') {
    const name = typeof input.name === 'string' ? input.name : null;
    if (!name) return null;
    const amount = typeof input.amount === 'number' ? input.amount : Number.parseFloat(String(input.amount ?? ''));
    return Number.isFinite(amount) ? `${name} ($${amount})` : name;
  }
  if (toolName === 'deleteTask') {
    const target = typeof input.match === 'string' ? input.match : (typeof input.id === 'string' ? input.id : null);
    return target ? `Remove "${target}"` : null;
  }
  return null;
}

export function buildChatRunSummaries(
  runs: HermesChatRunRow[],
  steps: HermesRunStepRow[],
  actionsById: Map<string, HermesActionRow>,
  viewer: { id: string; role: string },
  memberSettings: HermesMemberSettings,
): HermesChatRunSummary[] {
  const stepsByRun = new Map<string, HermesRunStepRow[]>();
  for (const step of steps) {
    const list = stepsByRun.get(step.run_id);
    if (list) list.push(step);
    else stepsByRun.set(step.run_id, [step]);
  }

  return runs
    .filter((run) => canMemberSeeChatRun(viewer, run))
    .map((run) => {
      const runSteps = (stepsByRun.get(run.id) ?? [])
        .slice()
        .sort((a, b) => a.step_index - b.step_index)
        .map((step): HermesChatRunStepSummary => {
          const action = step.action_id ? actionsById.get(step.action_id) : undefined;
          const undoable = !!(
            action &&
            canMemberSeeAction(viewer, memberSettings, action) &&
            action.verified === true &&
            (action.decision === 'auto' || action.decision === 'approved') &&
            action.undo_payload !== null
          );
          // A shared run may contain an action that is private to its owner.
          const hidden = run.owner_member_id !== viewer.id
            && !!step.action_id
            && !(action && canMemberSeeAction(viewer, memberSettings, action));
          const label = hidden ? null : buildStepLabel(
            step.tool_name,
            (action?.payload as Record<string, unknown> | undefined) ?? step.tool_input,
          );
          return {
            id: step.id,
            stepIndex: step.step_index,
            toolName: step.tool_name,
            label,
            status: step.status,
            actionId: step.action_id,
            targetKey: hidden ? null : action?.target_key ?? null,
            targetItemId: hidden ? null : action?.target_item_id ?? null,
            undoable,
            errorCode: step.error_code,
            startedAt: step.started_at,
            finishedAt: step.finished_at,
          };
        });

      return {
        id: run.id,
        goal: run.goal,
        status: run.status,
        waitReason: run.wait_reason,
        currentStep: run.current_step,
        iterationCount: run.iteration_count,
        toolCallCount: run.tool_call_count,
        lastError: run.last_error,
        visibility: run.visibility,
        createdAt: run.created_at,
        updatedAt: run.updated_at,
        completedAt: run.completed_at,
        steps: runSteps,
      };
    });
}
