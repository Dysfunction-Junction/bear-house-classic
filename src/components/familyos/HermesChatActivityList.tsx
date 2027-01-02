import type { HermesChatRunSummary } from '@/lib/hermesPickups';

interface HermesChatActivityListProps {
  runs: HermesChatRunSummary[];
  busyId: string | null;
  onOp: (op: 'undo' | 'approve' | 'reject', actionId: string) => void;
  compact?: boolean;
}

const STATUS_BADGE: Record<HermesChatRunSummary['status'], { label: string; className: string }> = {
  waiting: {
    label: 'Waiting for approval',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  active: {
    label: 'Working',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  completed: {
    label: 'Done',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  failed: {
    label: 'Needs attention',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-surface-subtle text-ink-secondary border-line-subtle',
  },
};

function friendlyToolName(toolName: string | null): string {
  switch (toolName) {
    case 'addTask': return 'Added task';
    case 'addShopping': return 'Added to shopping';
    case 'addAppointment': return 'Added appointment';
    case 'addPromise': return 'Added promise';
    case 'logEmotion': return 'Logged mood';
    case 'addBill': return 'Add bill';
    case 'deleteTask': return 'Remove task';
    default: return toolName || 'Action';
  }
}

export function HermesChatActivityList({ runs, busyId, onOp, compact = false }: HermesChatActivityListProps) {
  const visibleRuns = runs.slice(0, 5);
  if (visibleRuns.length === 0) return null;

  return (
    <ul className="space-y-2">
      {visibleRuns.map((run) => {
        const badge = STATUS_BADGE[run.status] ?? STATUS_BADGE.completed;
        return (
          <li
            key={run.id}
            className="rounded-lg bg-surface-card border border-line-subtle p-2.5 text-sm space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink-primary truncate max-w-[70%]">{run.goal}</span>
              <span className={`px-2 py-0.5 text-[11px] font-medium rounded-full border ${badge.className}`}>
                {badge.label}
              </span>
            </div>

            {run.steps.length > 0 && (
              <ul className={compact ? 'space-y-1' : 'space-y-1.5'}>
                {run.steps.map((step) => {
                  const text = step.label || friendlyToolName(step.toolName);
                  return (
                    <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                      <span className="truncate max-w-[65%]">{text}</span>
                      <div className="flex items-center gap-1.5">
                        {step.status === 'awaiting_approval' && step.actionId && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === step.actionId}
                              onClick={() => onOp('approve', step.actionId!)}
                              className="min-h-8 px-2.5 py-0.5 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-black disabled:opacity-50 transition focus-ring"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === step.actionId}
                              onClick={() => onOp('reject', step.actionId!)}
                              className="min-h-8 px-2.5 py-0.5 text-xs rounded-md border border-line-strong bg-surface-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated disabled:opacity-50 transition focus-ring"
                            >
                              Not now
                            </button>
                          </>
                        )}
                        {step.undoable && step.actionId && (
                          <button
                            type="button"
                            disabled={busyId === step.actionId}
                            onClick={() => onOp('undo', step.actionId!)}
                            className="min-h-8 px-2.5 py-0.5 text-xs rounded-md border border-line-strong bg-surface-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated disabled:opacity-50 transition focus-ring"
                          >
                            Undo
                          </button>
                        )}
                        {step.status === 'rejected' && (
                          <span className="text-[11px] text-ink-muted">Skipped</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
