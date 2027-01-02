import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import {
  Camera,
  Check,
  LayoutGrid,
  Mic,
  Send,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppContext } from '@/contexts/AppContext';
import { useFeatureFlag } from '@/lib/featureFlags';
import { BATTERY_LEVELS, type BatteryLevel } from '@/lib/brainBattery';
import { loadTasks, saveTasks, uid } from '@/lib/familyos';
import { triggerConfetti } from '@/lib/confetti';
import { getVoiceProvider } from '@/lib/voice';
import { getAccessToken } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import {
  answerOfflineHermesQuery,
  buildHermesWhisper,
  buildSmartStack,
  dispatchOpenHermes,
  executeStackMomentAction,
  readSmartStackSignals,
  undoStackMomentAction,
  type StackMoment,
  type StackTaskRecord,
  type StackUndoToken,
} from '@/lib/smartStack';
import { useBentoGrid } from '@/components/bento/BentoGridContext';
import { BentoModuleModals } from '@/components/bento/BentoModuleModals';
import type { DetectedChore } from '@/components/familyos/ChoreScanner';

const ChoreScanner = lazy(() => import('@/components/familyos/ChoreScanner'));

export interface HermesStackShellProps {
  onSwitchToGrid: () => void;
  onOpenBattery: () => void;
  batteryLevel: BatteryLevel;
}

const PRIORITY_MAP: Record<DetectedChore['priority'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const HermesStackShell: React.FC<HermesStackShellProps> = ({
  onSwitchToGrid,
  onOpenBattery,
  batteryLevel,
}) => {
  const { currentUser, currentRole, householdMembers, voiceUnlocked } = useAppContext();
  const { expandModule } = useBentoGrid();
  const isAdult = currentRole === 'admin' || currentRole === 'superadmin';
  const medTrackerEnabled = useFeatureFlag('med_tracker');
  const custodyEnabled = useFeatureFlag('custody_calendar');
  const transactionReviewEnabled = useFeatureFlag('transaction_review');
  const voice = getVoiceProvider(voiceUnlocked, getAccessToken, apiUrl);

  const [now, setNow] = useState(() => new Date());
  const [tick, setTick] = useState(0);
  const [snoozedIds, setSnoozedIds] = useState<string[]>([]);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [sessionDoneLabels, setSessionDoneLabels] = useState<string[]>([]);
  const [lastDone, setLastDone] = useState<{ label: string; token?: StackUndoToken } | null>(null);
  const [inlineNote, setInlineNote] = useState('');
  const [promptInput, setPromptInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const lastActionAtRef = useRef(0);

  useEffect(() => {
    const refresh = () => setTick((t) => t + 1);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
        refresh();
      }
    };
    const clock = setInterval(() => setNow(new Date()), 30_000);
    window.addEventListener('storage', refresh);
    window.addEventListener('familyos:sync-updated', refresh);
    window.addEventListener('familyos:bulletin-updated', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(clock);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('familyos:sync-updated', refresh);
      window.removeEventListener('familyos:bulletin-updated', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const signals = useMemo(
    () =>
      readSmartStackSignals({
        now,
        currentUserName: currentUser?.name || 'Guest',
        currentMemberId: currentUser?.id ?? null,
        isAdult,
        batteryLevel,
        householdMembers,
        medTrackerEnabled,
        custodyEnabled,
        transactionReviewEnabled,
        snoozedIds,
        pinnedId,
        sessionDoneLabels,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      now,
      tick,
      currentUser?.name,
      currentUser?.id,
      isAdult,
      batteryLevel,
      householdMembers,
      medTrackerEnabled,
      custodyEnabled,
      transactionReviewEnabled,
      snoozedIds,
      pinnedId,
      sessionDoneLabels,
    ]
  );

  const stack = useMemo(() => buildSmartStack(signals), [signals]);
  const { timeBlock, moments, handledToday, counts } = stack;
  const activeMoment = moments[0] ?? null;
  const nextMoment = moments[1] ?? null;
  const isFried = batteryLevel === 'fried';

  const whisper = useMemo(
    () => buildHermesWhisper({ moments, timeBlock, batteryLevel }),
    [moments, timeBlock, batteryLevel]
  );

  const handlePrimaryAction = (moment: StackMoment) => {
    const ts = Date.now();
    if (ts - lastActionAtRef.current < 500) return;
    lastActionAtRef.current = ts;
    if (moment.actionKind === 'open-module') {
      expandModule(moment.moduleId);
      return;
    }
    const result = executeStackMomentAction(moment, {
      memberId: currentUser?.id ?? null,
      memberName: currentUser?.name || 'Guest',
      householdMembers,
    });
    setInlineNote(result.message);
    if (!result.ok) return;

    setPinnedId(null);
    setSnoozedIds((prev) => prev.filter((id) => id !== moment.id));
    if (result.doneLabel) {
      setSessionDoneLabels((prev) => [result.doneLabel!, ...prev.filter((l) => l !== result.doneLabel)].slice(0, 6));
      setLastDone({ label: result.doneLabel, token: result.undoToken });
    } else {
      setLastDone(null);
    }
    setTick((t) => t + 1);
    if (typeof window !== 'undefined') {
      triggerConfetti(window.innerWidth / 2, window.innerHeight * 0.3, 45);
    }
  };

  const handleSnooze = (moment: StackMoment) => {
    setPinnedId(null);
    setSnoozedIds((prev) => [...prev.filter((id) => id !== moment.id), moment.id]);
    setInlineNote(`Moved “${moment.title}” to the back of your stack.`);
  };

  const handlePullToFront = (moment: StackMoment) => {
    setPinnedId(moment.id);
    setSnoozedIds((prev) => prev.filter((id) => id !== moment.id));
  };

  const handleUndo = () => {
    if (!lastDone?.token) return;
    const undone = undoStackMomentAction(lastDone.token);
    if (!undone) {
      setInlineNote(`Could not undo “${lastDone.label}” — it may have changed.`);
      setLastDone(null);
      return;
    }
    setSessionDoneLabels((prev) => prev.filter((l) => l !== lastDone.label));
    setInlineNote(`Restored “${lastDone.label}” to your stack.`);
    setLastDone(null);
    setTick((t) => t + 1);
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = promptInput.trim();
    if (!q) return;
    setPromptInput('');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setInlineNote(answerOfflineHermesQuery(q, signals, moments, isAdult));
      return;
    }
    dispatchOpenHermes({ prompt: q });
  };

  const handleSaveScannedChores = (chores: DetectedChore[], room: string) => {
    if (chores.length > 0) {
      const existing = loadTasks<StackTaskRecord>();
      const added: StackTaskRecord[] = chores.map((c) => ({
        id: uid(),
        text: c.chore,
        person: 'General',
        priority: PRIORITY_MAP[c.priority] || 'Medium',
        category: 'General',
        room: room || undefined,
        properStorage: c.properStorage,
        completed: false,
        createdAt: Date.now(),
      }));
      saveTasks([...added, ...existing]);
      window.dispatchEvent(new Event('storage'));
      toast.success(`Added ${added.length} chore${added.length === 1 ? '' : 's'} to your stack`);
      setTick((t) => t + 1);
    }
    setScannerOpen(false);
  };

  const softenClass = isFried ? 'opacity-45 transition-opacity' : 'transition-opacity';
  const batteryCfg = BATTERY_LEVELS[batteryLevel];

  return (
    <div className="w-full min-w-0 max-w-xl mx-auto px-4 pt-1 pb-4 sm:pt-3 space-y-2.5 sm:space-y-3 text-stack-ink">
      {/* Compact Hermes Header Strip */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-extrabold text-xs text-stack-brass-ink shadow-sm"
            style={{ background: 'radial-gradient(circle at 30% 30%, #F7D47A, #B57913)' }}
            aria-hidden="true"
          >
            H
          </div>
          <div className="min-w-0">
            <div className="font-serif text-[24px] leading-none text-stack-ink tracking-tight">
              Hermes
            </div>
            <div className="text-[11px] text-stack-muted mt-0.5 whitespace-nowrap">
              {timeBlock.label} · {timeBlock.clock}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenBattery}
            title="Adjust Brain Battery"
            className="min-h-8 px-2 py-1 rounded-full border border-stack-brass/45 bg-stack-whisper text-stack-brass text-[10.5px] font-bold flex items-center gap-1 hover:bg-stack-brass/10 transition focus-ring whitespace-nowrap"
          >
            <span aria-hidden="true">{batteryCfg.emoji}</span>
            <span>{batteryCfg.label}</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToGrid}
            className="min-h-8 px-2 py-1 rounded-full border border-stack-line bg-stack-whisper text-stack-secondary hover:text-stack-ink text-[10.5px] font-semibold flex items-center gap-1 transition focus-ring whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>All Cards</span>
          </button>
        </div>
      </div>

      {/* Live 1-Line Hermes Contextual Whisper */}
      <div
        role="status"
        aria-live="polite"
        className="bg-stack-whisper border border-stack-brass/25 rounded-[20px] rounded-bl-[6px] px-4 py-2.5 shadow-sm"
      >
        <div className="font-mono text-[10px] uppercase tracking-[0.09em] text-stack-brass mb-0.5 flex items-center gap-1.5">
          <Sparkles className="w-3 h-3" />
          <span>Right Now</span>
        </div>
        <p className="font-serif text-[20px] sm:text-[22px] leading-[1.2] text-stack-ink">
          {whisper}
        </p>
      </div>

      {/* Just-Done Undo Pill */}
      {lastDone && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold">
          <span className="truncate flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Done: {lastDone.label}</span>
          </span>
          {lastDone.token && (
            <button
              type="button"
              onClick={handleUndo}
              className="shrink-0 font-extrabold underline hover:text-stack-ink focus-ring rounded px-1"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Layered Smart Stack Deck */}
      <div className="relative pb-[52px] pt-0.5">
        {/* Active Front Card (first in DOM so Tab order hits primary CTA before peeking card) */}
        {activeMoment ? (
          <div
            key={activeMoment.id}
            className="relative z-10 rounded-[24px] bg-gradient-to-br from-stack-card to-stack-card-alt border border-stack-brass/55 p-4 sm:p-5 shadow-xl space-y-2.5 stack-card-enter"
          >
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
              <span className="text-stack-brass uppercase tracking-[0.08em] font-bold">
                {activeMoment.label} · {activeMoment.eta}
              </span>
              <span className="text-stack-muted truncate">
                {activeMoment.who} · ~{activeMoment.estimatedMinutes} min
              </span>
            </div>

            <h2 className="text-[21px] sm:text-[23px] font-bold leading-tight tracking-tight text-stack-ink break-words">
              {activeMoment.title}
            </h2>

            <p className="text-[13px] text-stack-secondary leading-relaxed">
              {activeMoment.why}
            </p>

            <div className="grid grid-cols-[1.35fr_0.85fr] gap-2 pt-1">
              <button
                type="button"
                onClick={() => handlePrimaryAction(activeMoment)}
                className="min-h-11 px-4 py-2.5 rounded-xl bg-stack-brass-fill hover:brightness-105 text-stack-brass-ink font-extrabold text-sm transition active:scale-[0.98] shadow-sm focus-ring"
              >
                {activeMoment.ctaLabel}
              </button>
              <button
                type="button"
                onClick={() => handleSnooze(activeMoment)}
                className="min-h-11 px-3 py-2.5 rounded-xl bg-stack-whisper hover:bg-stack-back1 border border-stack-line text-stack-secondary hover:text-stack-ink font-semibold text-sm transition active:scale-[0.98] focus-ring"
              >
                Later →
              </button>
            </div>

            {activeMoment.actionKind !== 'open-module' && (
              <div className="flex items-center justify-end pt-0.5">
                <button
                  type="button"
                  onClick={() => expandModule(activeMoment.moduleId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-stack-muted hover:text-stack-brass transition focus-ring rounded px-1"
                >
                  <span>Open details</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="relative z-10 rounded-[24px] bg-gradient-to-br from-stack-card to-stack-card-alt border border-stack-brass/40 p-6 shadow-xl space-y-3 text-center">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-stack-brass font-bold">
              Clear · {timeBlock.label}
            </div>
            <h2 className="text-xl font-bold text-stack-ink">
              Queue clear for {timeBlock.label}
            </h2>
            <p className="text-sm text-stack-secondary">
              Nothing urgent needs you right now. Ask Hermes below or open any hub.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => dispatchOpenHermes()}
                className="min-h-11 px-4 rounded-xl bg-stack-brass-fill text-stack-brass-ink font-extrabold text-sm transition focus-ring"
              >
                Ask Hermes
              </button>
              <button
                type="button"
                onClick={onSwitchToGrid}
                className="min-h-11 px-4 rounded-xl border border-stack-line bg-stack-whisper text-stack-secondary font-semibold text-sm transition focus-ring"
              >
                All Cards
              </button>
            </div>
          </div>
        )}

        {/* Back layer 1 (clickable peek card — explicit z-[2] so it always renders above back layer 2) */}
        {nextMoment ? (
          <button
            type="button"
            onClick={() => handlePullToFront(nextMoment)}
            className="absolute z-[2] inset-x-2.5 bottom-2.5 h-[108px] rounded-[22px] bg-stack-back1 border border-stack-brass/25 hover:border-stack-brass/50 flex items-end justify-between gap-2 px-4 py-2.5 text-left transition shadow-sm focus-ring"
          >
            <span className="text-xs font-semibold text-stack-brass truncate">
              Up next: {nextMoment.title}
            </span>
            <span className="font-mono text-[10px] text-stack-muted shrink-0">
              {nextMoment.eta}
            </span>
          </button>
        ) : (
          <div className="absolute z-[2] inset-x-2.5 bottom-2.5 h-[108px] rounded-[22px] bg-stack-back1 border border-stack-brass/20 flex items-end justify-between gap-2 px-4 py-2.5">
            <span className="text-xs font-medium text-stack-muted">
              {activeMoment ? 'Clear after this card' : 'Nothing queued right now'}
            </span>
            <span className="font-mono text-[10px] text-stack-muted">✓</span>
          </div>
        )}

        {/* Back layer 2 (depth cue) */}
        <div
          aria-hidden="true"
          className="absolute z-[1] inset-x-5 bottom-0 h-20 rounded-[22px] bg-stack-back2 border border-stack-line/70"
        />
      </div>

      {/* Inline Action / Offline Reply Strip */}
      {inlineNote && (
        <div
          role="status"
          className="bg-stack-whisper border-l-2 border-stack-brass rounded-r-xl px-3.5 py-2.5 text-xs text-stack-secondary leading-relaxed shadow-sm"
        >
          {inlineNote}
        </div>
      )}

      {/* Handled Today Pills */}
      {handledToday.length > 0 && (
        <div className={`space-y-1.5 ${softenClass}`}>
          <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-stack-muted px-0.5">
            Handled Today
          </div>
          <div className="flex flex-wrap gap-1.5">
            {handledToday.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-semibold"
              >
                <Check className="w-3 h-3 shrink-0" />
                <span className="max-w-[180px] truncate">{item}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Quick-Hub Pills (open real Bear House slide-up sheets) */}
      <div className={`flex flex-wrap gap-2 pt-0.5 ${softenClass}`}>
        <button
          type="button"
          onClick={() => expandModule('pantry-shopping')}
          className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
        >
          Kitchen{counts.shopping > 0 ? ` · ${counts.shopping}` : ''}
        </button>
        <button
          type="button"
          onClick={() => expandModule('household')}
          className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
        >
          Chores{counts.openTasks > 0 ? ` · ${counts.openTasks}` : ''}
        </button>
        <button
          type="button"
          onClick={() => expandModule('emotions')}
          className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
        >
          Family
        </button>
        {isAdult && (
          <button
            type="button"
            onClick={() => expandModule('finance')}
            className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
          >
            Money{counts.unpaidBills > 0 ? ` · ${counts.unpaidBills}` : ''}
          </button>
        )}
        {isAdult && custodyEnabled && (
          <button
            type="button"
            onClick={() => expandModule('custody')}
            className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
          >
            Custody{counts.pendingSwaps > 0 ? ` · ${counts.pendingSwaps}` : ''}
          </button>
        )}
        <button
          type="button"
          onClick={() => expandModule('kids')}
          className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-line hover:border-stack-brass/50 text-xs font-semibold text-stack-ink transition focus-ring"
        >
          Kids
        </button>
        <button
          type="button"
          onClick={() => dispatchOpenHermes()}
          className="min-h-9 px-3.5 py-1.5 rounded-full bg-stack-whisper border border-stack-brass/35 hover:border-stack-brass text-xs font-semibold text-stack-brass transition focus-ring"
        >
          Full chat
        </button>
      </div>

      {/* Persistent Docked Bottom Hermes Composer */}
      <div className="fixed bottom-0 inset-x-0 z-30 pointer-events-none bg-gradient-to-t from-stack-canvas via-stack-canvas/90 to-transparent pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] px-4">
        <form
          onSubmit={handlePromptSubmit}
          className="pointer-events-auto max-w-xl mx-auto rounded-full bg-stack-whisper/95 backdrop-blur-xl border border-stack-line shadow-xl px-2 py-1.5 flex items-center gap-1.5"
        >
          {voice.supported && (
            <button
              type="button"
              onClick={() => dispatchOpenHermes({ startVoice: true })}
              aria-label="Speak to Hermes"
              title="Speak to Hermes"
              className="w-8 h-8 rounded-full bg-stack-back1 hover:bg-stack-brass/15 text-stack-secondary hover:text-stack-brass flex items-center justify-center shrink-0 transition focus-ring"
            >
              <Mic className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="Scan a room"
            title="Scan a room for chores"
            className="w-8 h-8 rounded-full bg-stack-back1 hover:bg-stack-brass/15 text-stack-secondary hover:text-stack-brass flex items-center justify-center shrink-0 transition focus-ring"
          >
            <Camera className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Tell Hermes anything…"
            aria-label="Ask or tell Hermes anything"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-base sm:text-sm text-stack-ink placeholder:text-stack-muted px-1.5"
          />
          <button
            type="submit"
            disabled={!promptInput.trim()}
            aria-label="Send to Hermes"
            className="h-9 px-3 rounded-full bg-stack-brass-fill hover:brightness-105 disabled:opacity-100 disabled:bg-stack-back1 disabled:text-stack-muted disabled:border disabled:border-stack-line text-stack-brass-ink font-extrabold text-xs inline-flex items-center gap-1 shrink-0 transition focus-ring"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>

      {/* Slide-up Module Sheets */}
      <BentoModuleModals />

      {/* Room Chore Scanner */}
      {scannerOpen && (
        <Suspense fallback={null}>
          <ChoreScanner
            onClose={() => setScannerOpen(false)}
            onSave={handleSaveScannedChores}
          />
        </Suspense>
      )}
    </div>
  );
};
