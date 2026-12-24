import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  fetchHermesPickups,
  postHermesActionOp,
  subscribeHermesForegroundDelivery,
  type HermesPickupLine,
  type HermesPickupsResponse,
} from '@/lib/hermesPickups';
import { HermesChatActivityList } from './HermesChatActivityList';

interface HermesPickupsCardProps {
  initialData?: HermesPickupsResponse | null;
  onOp?: (op: 'undo' | 'approve' | 'reject' | 'share', actionId: string) => Promise<void>;
}

export default function HermesPickupsCard({ initialData, onOp }: HermesPickupsCardProps) {
  const [data, setData] = useState<HermesPickupsResponse | null>(initialData ?? null);
  const [openQuoteIdx, setOpenQuoteIdx] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialData !== undefined) {
      setData(initialData);
      return;
    }
    let mounted = true;
    void fetchHermesPickups(true).then((res) => {
      if (mounted && res) setData(res);
    });
    const unsub = subscribeHermesForegroundDelivery((res) => {
      if (mounted) setData(res);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [initialData]);

  const lines = data?.digest?.lines?.slice(0, 3) ?? [];
  const chatRuns = data?.chatRuns?.slice(0, 5) ?? [];
  if (lines.length === 0 && chatRuns.length === 0) {
    return null;
  }

  const runActionId = async (op: 'undo' | 'approve' | 'reject' | 'share', actionId: string) => {
    if (!actionId || busyId) return;
    setBusyId(actionId);
    setError(null);
    try {
      if (onOp) {
        await onOp(op, actionId);
      } else {
        const result = await postHermesActionOp(op, actionId);
        if (result.ok === false) {
          setError(result.error);
          return;
        }
        const refreshed = await fetchHermesPickups(false).catch(() => null);
        if (refreshed) setData(refreshed);
      }
    } finally {
      setBusyId(null);
    }
  };

  const runOp = async (op: 'undo' | 'approve' | 'reject' | 'share', line: HermesPickupLine) => {
    if (!line.actionId) return;
    await runActionId(op, line.actionId);
  };

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{error}</p>}
      {data?.digest && lines.length > 0 && (
        <section
          aria-label="Hermes morning pickups"
          className="rounded-xl border border-amber-200/70 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20 p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">{data.digest.headline}</h3>
          </div>

          <ul className="space-y-2">
            {lines.map((line, idx) => (
          <li
            key={line.actionId ?? `${line.kind}-${idx}`}
            className="rounded-lg bg-background/80 border border-border/60 p-2.5 text-sm space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">{line.text}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {line.evidence?.quote && (
                  <button
                    type="button"
                    onClick={() => setOpenQuoteIdx(openQuoteIdx === idx ? null : idx)}
                    className="px-2 py-0.5 text-xs rounded-full border border-border bg-muted/60 hover:bg-muted"
                  >
                    Source
                  </button>
                )}
                {line.decision === 'auto' && line.actionId && (
                  <button
                    type="button"
                    disabled={busyId === line.actionId}
                    onClick={() => void runOp('undo', line)}
                    className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted"
                  >
                    Undo
                  </button>
                )}
                {line.decision === 'proposal' && line.actionId && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === line.actionId}
                      onClick={() => void runOp('approve', line)}
                      className="px-2.5 py-1 text-xs rounded-md bg-primary text-primary-foreground hover:opacity-90"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      disabled={busyId === line.actionId}
                      onClick={() => void runOp('reject', line)}
                      className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted"
                    >
                      Not now
                    </button>
                  </>
                )}
                {line.canShare && line.visibility === 'owner' && line.actionId && (
                  <button
                    type="button"
                    disabled={busyId === line.actionId}
                    onClick={() => void runOp('share', line)}
                    className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted"
                  >
                    Share
                  </button>
                )}
              </div>
            </div>

            {openQuoteIdx === idx && line.evidence?.quote && (
              <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground space-y-1">
                <p>&ldquo;{line.evidence.quote}&rdquo;</p>
                {line.evidence.link && (
                  <a
                    href={line.evidence.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-primary"
                  >
                    Open source
                  </a>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
        </section>
      )}

      {chatRuns.length > 0 && (
        <section
          aria-label="Recent Hermes activity"
          className="rounded-xl border border-border/70 bg-card/80 p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">Recent Hermes activity</h3>
          </div>
          <HermesChatActivityList
            runs={chatRuns}
            busyId={busyId}
            onOp={(op, actionId) => void runActionId(op, actionId)}
          />
        </section>
      )}
    </div>
  );
}
