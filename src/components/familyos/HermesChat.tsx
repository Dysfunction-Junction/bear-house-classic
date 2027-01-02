import { parseHermesReply } from '@/lib/hermesReply';
import { hermesModelIdForTier, type HermesModelTier } from '@/lib/hermesModels';
import { buildSystemPrompt, extractClientSnapshot } from '@/lib/hermesPrompt';
import { executeAction, type Action, type ActionType } from '@/lib/hermesActionExecutor';
import HermesPrivateCard from './HermesPrivateCard';
import { deviceActionNeedsConfirmation } from '@/lib/hermesDeviceSafety';
import { hasPrivateRequest } from '@/lib/hermesPrivate';
import { applyServerUpdatedLists } from '@/lib/sync';
import { collectKnownLabels } from '@/lib/hermesKnownLabels';
import { composeHermesReply } from '@/lib/hermesTruth';
import { useOptionalBentoGrid } from '@/components/bento/BentoGridContext';
import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Loader2, Bot, ChevronDown, CheckCircle2, AlertCircle, Zap, Brain, Mic, MicOff, Volume2, VolumeX, History } from 'lucide-react';
import { fetchHermesPickups, postHermesActionOp, type HermesChatRunSummary } from '@/lib/hermesPickups';
import { HermesChatActivityList } from './HermesChatActivityList';
import { KEYS, loadJSON, saveJSON, uid } from '@/lib/familyos';
import { useAppContext } from '@/contexts/AppContext';
import { getAccessToken } from '@/lib/householdAuth';
import { defaultPlan, MEALS_STORAGE_KEY, applyMealCooked, type WeekPlan } from '@/components/familyos/sections/mealPlannerShared';
import { CARS_STORAGE_KEY } from '@/components/familyos/sections/carMaintenanceKeys';
import { runGenericAction, setMealPlanAction } from '@/lib/hermesActions';
import { loadPantry, decrementPantry, savePantry } from '@/lib/familyos';
import { apiUrl } from '@/lib/api';
import { getVoiceProvider } from '@/lib/voice';
import { loadHermesMemory, ensureHermesMemoryLoaded, cachedHermesMemory, addHermesMemory, clearHermesMemory } from '@/lib/hermesMemory';
import { loadHermesWeather } from '@/lib/hermesWeather';
import { buildMorningBrief } from '@/lib/morningBrief';
import { useFeatureFlag } from '@/lib/featureFlags';
import { detectCalmReplyIntent, extractDraftFromChatPrompt } from '@/lib/calmReplyIntent';
import { OPEN_HERMES_EVENT, type OpenHermesDetail } from '@/lib/smartStack';
import CalmReplyModal from '@/components/calm-reply/CalmReplyModal';
import BiffToneCheckModal from './sections/BiffToneCheckModal';

// ─── Action types ────────────────────────────────────────────────────────────
interface ExecutedAction extends Action {
  result: string;
  ok: boolean;
  kind?: 'write' | 'read' | 'report';
}

interface Message {
  role: 'user' | 'assistant';
  text: string;
  ts: number;
  actions?: ExecutedAction[];
  offerCalmReply?: { draft: string };
}

interface HermesResponse {
  text: string;
  actions?: Action[];
  serverExecutedActions?: ExecutedAction[];
  updatedLists?: Record<string, unknown[]>;
  runId?: string;
}

function nextClientRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch { /* fallback below */ }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ─── Action executor ─────────────────────────────────────────────────────────
function chatTimeoutSignal(): AbortSignal | undefined {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      return AbortSignal.timeout(70_000);
    }
  } catch {
    // Older runtimes without AbortSignal.timeout still get a reply or a network error.
  }
  return undefined;
}

async function callHermes(history: { role: string; content: string }[], householdMembers: { id: string; name: string; role: string }[], currentUserName: string | undefined, modelTier: HermesModelTier, currentRole?: string | null, neutralMode?: boolean, currentModule?: string): Promise<HermesResponse> {
  try {
    const token = await getAccessToken();
    const systemPrompt = buildSystemPrompt(householdMembers, currentUserName, currentRole);
    const res = await fetch(apiUrl('/api/chat'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        messages: history,
        system: systemPrompt, // Backward-compatible until the server context builder consumes clientSnapshot.
        surface: 'floating-chat',
        currentModule,
        clientSnapshot: extractClientSnapshot(systemPrompt),
        enableTools: true,
        serverExec: true,
        clientRequestId: nextClientRequestId(),
        neutralMode: neutralMode === true,
        maxTokens: 4096, // several meal recipes plus shopping items overran 1200
        model: hermesModelIdForTier(modelTier),
      }),
      signal: chatTimeoutSignal(),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({} as { error?: unknown }));
      const detail = typeof errBody?.error === 'string' ? errBody.error.trim() : '';
      return { text: detail || 'Hermes could not complete that request. Try again.' };
    }
    const data = await res.json();
    const rawText = (data.text || '').trim();

    let result: HermesResponse;
    if (Array.isArray(data.actions) || Array.isArray(data.serverExecutedActions)) {
      result = {
        text: rawText,
        actions: Array.isArray(data.actions) ? data.actions : [],
        serverExecutedActions: Array.isArray(data.serverExecutedActions) ? data.serverExecutedActions : undefined,
        updatedLists: data.updatedLists && typeof data.updatedLists === 'object' ? data.updatedLists : undefined,
        runId: typeof data.runId === 'string' ? data.runId : undefined,
      };
    } else {
      const parsed = parseHermesReply<Action>(rawText);
      result = {
        text: parsed.text || rawText,
        actions: parsed.actions,
      };
    }
    if (!result.text && !(result.actions && result.actions.length)) {
      result.text = data.toolsDegraded
        ? 'Hermes tools are temporarily degraded.'
        : 'Hermes did not send a reply. Try again.';
    }

    if (typeof data.notice === 'string' && data.notice.trim()) {
      result.text = result.text ? `${data.notice.trim()}\n\n${result.text}` : data.notice.trim();
    }
    if (data.toolsDegraded) {
      const banner = '*(Hermes tools are temporarily in text mode; no actions were executed.)*';
      result.text = result.text ? `${result.text}\n\n${banner}` : banner;
    } else if (data.truncated || (data.droppedActions && data.droppedActions > 0)) {
      const warning = data.droppedActions
        ? '*(Some requested actions could not be validated or were cut off by token limits. Please verify or repeat.)*'
        : '*(Response was cut off by token limits. Please verify or repeat.)*';
      result.text = result.text ? `${result.text}\n\n${warning}` : warning;
    }

    return result;
  } catch (e: unknown) {
    const name = (e as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { text: 'Hermes took too long to answer. If Claude is out of quota, switch to Gemini in Settings → Hermes Reasoning and try again.' };
    }
    return { text: 'Network error. Check your connection.' };
  }
}

// ─── Component ────────────────────────────────────────────────────────────────
const STARTERS = [
  "What's on my plate today?",
  "Any overdue tasks?",
  "What do we need from the store?",
  "How are the kids doing?",
  "Summarize our bills",
  "Add: take out trash",
  "Help me reply calmly",
];

const ACTION_ICONS: Partial<Record<ActionType, string>> = {
  addTask: '📋', completeTask: '✅', uncompleteTask: '🔄', deleteTask: '🗑️',
  addShopping: '🛒', completeShoppingItem: '✅',
  addBill: '💸', markBillPaid: '💚',
  addAppointment: '📅',
  addPromise: '🤝', completePromise: '✅',
  logEmotion: '💭',
  updateMemory: '🧠',
  clearWeekMeals: '🍽️',
  setMealPlan: '🍽️',
  markMealCooked: '✅',
  addCarMaintenanceEntry: '🚗',
  genericAction: '⚡',
  controlDevice: '🏠',
  discoverSmartHome: '🔍',
  notifyPerson: '📲',
  manageMember: '👥',
};

// ─── Proactive greeting ─────────────────────────────────────────────────────
// Deterministic "here's what needs attention" summary shown when the chat
// opens with no messages. Reads the same live local JSON the system prompt
// uses — no API call, no keys. Updates itself as the household's data
// changes between visits.
function buildProactiveGreeting(userName: string | undefined): string {
  const brief = buildMorningBrief();
  const name = userName ? userName.split(' ')[0] : 'there';
  const lines: string[] = [`Hey ${name}. Here's the lay of the land today:`, ...brief.map(l => `${l.emoji} ${l.text}`)];

  if (brief.length === 0) {
    lines.push('Nothing urgent on the board right now — the coast is clear.');
  } else {
    lines.push('Want me to dive into any of these?');
  }
  return lines.join('\n');
}

// Proactive greeting keyed per member so each household member sees the
// summary once per chat-session-per-day instead of every single open.
function greetingKey(userId: string | undefined): string {
  const today = new Date().toISOString().slice(0, 10);
  return `hermes_greeting_${userId ?? 'anon'}_${today}`;
}
function shouldShowGreeting(userId: string | undefined): boolean {
  return localStorage.getItem(greetingKey(userId)) !== '1';
}
function markGreetingShown(userId: string | undefined) {
  localStorage.setItem(greetingKey(userId), '1');
}

// ─── Quick-reply chips ──────────────────────────────────────────────────────
// Shown under each assistant reply so the user can continue without typing.
// Each maps to a follow-up prompt that likely needs no further context.
const FOLLOW_UP_PROMPTS = [
  'Add a task',
  'Add to shopping',
];

// Context-aware follow-ups based on what the last reply touched, so the
// chip row never suggests an irrelevant action. Keyed by the action types
// present in the last response.
function followUpsFor(lastMsg: Message | undefined): string[] {
  const base = [...FOLLOW_UP_PROMPTS];
  const types = new Set((lastMsg?.actions || []).map(a => a.type));
  if (types.has('markBillPaid') || types.has('addBill')) base.push('Show unpaid bills');
  if (types.has('addShopping') || types.has('completeShoppingItem')) base.push('Show shopping list');
  if (types.has('addTask') || types.has('completeTask')) base.push('Show open tasks');
  return base.slice(0, 4);
}

export interface HermesChatProps {
  hideLauncher?: boolean;
}

const HermesChat: React.FC<HermesChatProps> = ({ hideLauncher = false }) => {
  const { currentUser, currentRole, householdMembers, voiceUnlocked, hermesModelTier } = useAppContext();
  const bentoContext = useOptionalBentoGrid();
  const isAdult = currentRole === 'admin' || currentRole === 'superadmin';
  const neutralFlagEnabled = useFeatureFlag('hermes_neutral');
  const [neutralMode, setNeutralMode] = useState(false);
  const effectiveNeutralMode = neutralFlagEnabled && neutralMode;
  const [toneCheckOpen, setToneCheckOpen] = useState(false);
  const [calmReplyOpen, setCalmReplyOpen] = useState(false);
  const [calmReplyDraft, setCalmReplyDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [memoryCount, setMemoryCount] = useState(0);
  const [listening, setListening] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(() => localStorage.getItem('hermes_voice_output') === '1');
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockCode, setUnlockCode] = useState('');
  const [unlockStatus, setUnlockStatus] = useState<'idle' | 'checking' | 'error'>('idle');
  const [activityOpen, setActivityOpen] = useState(false);
  const [chatRuns, setChatRuns] = useState<HermesChatRunSummary[]>([]);
  const [activityBusyId, setActivityBusyId] = useState<string | null>(null);
  const [activityError, setActivityError] = useState<string | null>(null);

  const refreshActivity = async () => {
    const res = await fetchHermesPickups(false).catch(() => null);
    if (res?.chatRuns) setChatRuns(res.chatRuns);
  };

  const toggleActivity = () => {
    const next = !activityOpen;
    setActivityOpen(next);
    setActivityError(null);
    if (next) void refreshActivity();
  };

  const handleActivityOp = async (op: 'undo' | 'approve' | 'reject', actionId: string) => {
    if (activityBusyId) return;
    setActivityBusyId(actionId);
    setActivityError(null);
    try {
      const result = await postHermesActionOp(op, actionId);
      if (result.ok === false) setActivityError(result.error);
      else await refreshActivity();
    } finally {
      setActivityBusyId(null);
    }
  };
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const sendRef = useRef<(override?: string) => Promise<void>>(async () => {});
  const toggleListeningRef = useRef<() => void>(() => {});
  const listeningRef = useRef(false);
  const voice = getVoiceProvider(voiceUnlocked, getAccessToken, apiUrl);

  useEffect(() => {
    void loadHermesWeather(); // fire-and-forget, cachedHermesWeather() reads whatever lands
    void (async () => {
      // One-time migration: if this device has an old localStorage memory
      // blob and the household hasn't got any server-side memory yet,
      // import it, then remove the local copy so it doesn't re-import.
      const legacy = localStorage.getItem('hermes_memory');
      const notes = await loadHermesMemory();
      if (legacy && notes.length === 0) {
        const lines = legacy.split('\n').filter(Boolean);
        const writes = await Promise.all(lines.map((line) => addHermesMemory(line)));
        if (writes.every(Boolean)) localStorage.removeItem('hermes_memory');
        setMemoryCount(cachedHermesMemory().length);
      } else {
        setMemoryCount(notes.length);
      }
    })();
  }, [open]);

  useEffect(() => {
    if (open) {
      setUnread(0);
      setTimeout(() => inputRef.current?.focus(), 100);
      // Proactive greeting: the first time this member opens the chat
      // today (and no conversation is in flight), lead with a deterministic
      // household summary instead of a blank input.
      if (messages.length === 0 && shouldShowGreeting(currentUser?.id)) {
        markGreetingShown(currentUser?.id);
        setMessages([{ role: 'assistant', text: buildProactiveGreeting(currentUser?.name), ts: Date.now() }]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const send = async (override?: string) => {
    const msg = (override || input).trim();
    if (!msg || loading) return;
    setInput('');

    const userMsg: Message = { role: 'user', text: msg, ts: Date.now() };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setLoading(true);

    try {
    // The prompt reads the memory cache synchronously, so guarantee the cold
    // load (and any outbox retries) finish before creating a request.
    await ensureHermesMemoryLoaded();

    // Build history for API (last 12 turns, user/assistant only, stripping any UI warning banners)
    const history = nextMessages.slice(-12).map(m => ({
      role: m.role as 'user' | 'assistant',
      content: m.text.replace(/\n\n\*\((?:Some requested actions|Response was cut off).*?\)\*$/s, ''),
    }));

    let response: HermesResponse;
    try {
      response = await callHermes(history, householdMembers, currentUser?.name, hermesModelTier, currentRole, effectiveNeutralMode, bentoContext?.lastExpandedModule || undefined);
    } catch {
      response = { text: 'Hermes hit an unexpected error. Try again.' };
    }

    // Apply server-executed list updates and seed executed outcomes before any remaining client actions.
    applyServerUpdatedLists(response.updatedLists);
    const executed: ExecutedAction[] = [...(response.serverExecutedActions || [])];
    const defaultPerson = currentUser?.name || householdMembers[0]?.name || 'General';
    const canControlDevices = isAdult || currentUser?.canControlDevices === true;
    try {
    for (const action of response.actions || []) {
      if (!isAdult && (action.type === 'manageMember' || action.type === 'notifyPerson' || action.type === 'addBill' || action.type === 'updateBill' || action.type === 'markBillPaid' || action.type === 'clearWeekMeals' || (action.type === 'queryHousehold' && action.params?.domain === 'bills'))) {
        executed.push({ ...action, result: 'Permission denied (admin required)', ok: false });
        continue;
      }
      if (!canControlDevices && (action.type === 'controlDevice' || action.type === 'discoverSmartHome')) {
        executed.push({ ...action, result: 'Permission denied (smart home access required)', ok: false });
        continue;
      }
      if (action.type === 'controlDevice') {
        const svc = String(action.params?.service || '');
        if (deviceActionNeedsConfirmation(action.params)) {
          const confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(`Hermes wants to ${svc.replace('_', ' ')} ${action.params?.entityId}. Confirm?`)
            : true;
          if (!confirmed) {
            executed.push({ ...action, result: 'Cancelled by user (security confirmation declined)', ok: false });
            continue;
          }
        }
      }
      if (action.type === 'clearWeekMeals') {
        const confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('Hermes wants to clear the entire weekly meal plan. Confirm?')
          : true;
        if (!confirmed) {
          executed.push({ ...action, result: 'Cancelled by user (clear confirmation declined)', ok: false });
          continue;
        }
      }
      if (action.type === 'genericAction' && action.params?.op === 'clear') {
        const confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(`Hermes wants to clear all items in ${action.params?.domain}. Confirm?`)
          : true;
        if (!confirmed) {
          executed.push({ ...action, result: 'Cancelled by user (clear confirmation declined)', ok: false });
          continue;
        }
      }
      const allTurnActions = [...(response.serverExecutedActions || []), ...(response.actions || [])];
      const { result, ok, kind } = await executeAction(action, defaultPerson, householdMembers, currentUser?.id, { allowMoney: isAdult, privateTurn: hasPrivateRequest(allTurnActions, msg) });
      executed.push({ ...action, result, ok, kind });
      // Update memory counter if memory was updated
      if (action.type === 'updateMemory') {
        setMemoryCount(cachedHermesMemory().length);
      }
    }
    } catch {
      executed.push({
        type: 'genericAction',
        params: {},
        result: 'An action failed before it finished. Check what was saved, then try again.',
        ok: false,
      });
    }

    const reply = composeHermesReply(response.text, executed, collectKnownLabels());
    const shouldOfferCalmReply =
      detectCalmReplyIntent(msg) || /\bcalm\s+reply\b/i.test(reply || '');
    const assistantMsg: Message = {
      role: 'assistant',
      text: reply || response.text || 'Hermes did not send a reply. Try again.',
      ts: Date.now(),
      actions: executed.length ? executed : undefined,
      ...(shouldOfferCalmReply ? { offerCalmReply: { draft: extractDraftFromChatPrompt(msg) } } : {}),
    };

    setMessages(prev => [...prev, assistantMsg]);
    if (!openRef.current) setUnread(n => n + 1);
    if (voiceOutput) {
      try { voice.speak(assistantMsg.text); } catch { /* speaking is optional */ }
    }
    } catch {
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: 'Hermes hit an unexpected error. Try again.',
        ts: Date.now(),
      }]);
    } finally {
      setLoading(false);
    }
  };

  const toggleListening = () => {
    if (listening) {
      voice.stopListening();
      setListening(false);
      return;
    }
    if (!voice.supported) return;
    setListening(true);
    voice.startListening(
      (transcript) => { setInput(transcript); void send(transcript); },
      () => setListening(false)
    );
  };

  useEffect(() => {
    sendRef.current = send;
    toggleListeningRef.current = toggleListening;
    listeningRef.current = listening;
  });

  useEffect(() => {
    const onOpenHermes = (e: Event) => {
      const detail = (e as CustomEvent<OpenHermesDetail>).detail;
      openRef.current = true;
      setOpen(true);
      if (detail?.prompt && detail.prompt.trim()) {
        void sendRef.current(detail.prompt.trim());
      } else if (detail?.startVoice && voice.supported && !listeningRef.current) {
        listeningRef.current = true;
        toggleListeningRef.current();
      }
    };
    window.addEventListener(OPEN_HERMES_EVENT, onOpenHermes);
    return () => window.removeEventListener(OPEN_HERMES_EVENT, onOpenHermes);
  }, [voice.supported]);

  const toggleVoiceOutput = () => {
    setVoiceOutput(v => {
      const next = !v;
      localStorage.setItem('hermes_voice_output', next ? '1' : '0');
      if (!next) voice.stopSpeaking();
      return next;
    });
  };

  const redeemVoiceCode = async () => {
    if (!/^\d{6}$/.test(unlockCode)) { setUnlockStatus('error'); return; }
    setUnlockStatus('checking');
    try {
      const token = await getAccessToken();
      const res = await fetch(apiUrl('/api/voice-unlock'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ code: unlockCode }),
      });
      if (!res.ok) { setUnlockStatus('error'); return; }
      // Full unlock takes effect on next session load (AppContext reads it
      // from Supabase); reload so the whole household sees it immediately.
      window.location.reload();
    } catch {
      setUnlockStatus('error');
    }
  };

  const clearChat = () => {
    setMessages([]);
    setInput('');
  };

  // Household-wide and destructive, so adults only — and kept off the main
  // header so it can't be mistaken for "clear chat".
  const clearMemory = async () => {
    if (confirm('Clear Hermes memory for the whole household? He will forget all learned preferences on every device.')) {
      await clearHermesMemory();
      setMemoryCount(0);
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
  };

  return (
    <>
      {/* Floating button */}
      {!hideLauncher && (
        <button
          onClick={() => setOpen(o => !o)}
          aria-label={unread > 0 ? `Ask Hermes, ${unread} unread` : 'Ask Hermes'}
          aria-expanded={open}
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 sm:bottom-[max(1.5rem,env(safe-area-inset-bottom))] sm:right-6 z-40 w-14 h-14 rounded-2xl bg-amber-500 hover:bg-amber-400 shadow-xl shadow-amber-500/25 flex items-center justify-center transition active:scale-95 border border-amber-400/50 group focus-ring"
          title="Ask Hermes"
        >
          <Bot className="w-6 h-6 text-black group-hover:scale-110 transition-transform" />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 rounded-full text-[10px] text-white flex items-center justify-center font-bold shadow-md">
              {unread}
            </span>
          )}
        </button>
      )}

      {/* Panel */}
      {open && (
        <div
          className={`fixed ${
            hideLauncher
              ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] h-[min(560px,calc(100vh-4.5rem))] supports-[height:100dvh]:h-[min(560px,calc(100dvh-4.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top)))]'
              : 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] sm:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] h-[min(540px,calc(100vh-6.5rem))] supports-[height:100dvh]:h-[min(540px,calc(100dvh-6.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top)))]'
          } left-3 right-3 sm:left-auto sm:right-6 sm:w-full sm:max-w-md z-50 flex flex-col bg-surface-card backdrop-blur-xl border border-line-strong rounded-2xl shadow-2xl overflow-hidden`}
        >
          {/* Header */}
          <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3 bg-surface-header/90 border-b border-line-subtle flex-shrink-0">
            <div className="w-9 h-9 rounded-2xl bg-amber-500 flex items-center justify-center flex-shrink-0 shadow-sm">
              <Bot className="w-5 h-5 text-black" />
            </div>
            <div className="flex-1 min-w-[7rem]">
              <div className="text-sm font-bold text-ink-primary flex items-center gap-1.5 tracking-tight">
                Hermes Copilot
                <Zap className="w-3 h-3 text-amber-300 fill-amber-400" />
              </div>
              <div className="text-[10px] font-semibold text-amber-300 flex items-center gap-1">
                <Brain className="w-2.5 h-2.5 text-amber-300" />
                {memoryCount > 0 ? `${memoryCount} memories learned` : 'Active & learning…'}
                {isAdult && memoryCount > 0 && (
                  <button onClick={clearMemory} className="ml-1 underline text-ink-muted hover:text-rose-300" title="Forget everything Hermes has learned about the household">
                    forget
                  </button>
                )}
              </div>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close Hermes chat" className="min-h-9 min-w-9 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink-primary hover:bg-surface-subtle/60 p-1.5 transition-colors flex-shrink-0">
              <ChevronDown className="w-5 h-5" />
            </button>
            <div className="flex w-full flex-wrap items-center gap-1.5 pt-1 border-t border-line-subtle/60">
              {isAdult && (
                <button
                  onClick={() => {
                    setCalmReplyDraft(input);
                    setCalmReplyOpen(true);
                  }}
                  title="Open Calm Reply"
                  className="text-[10px] font-bold px-2 py-1 rounded-lg transition-colors border bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20"
                >
                  🕊️ Calm Reply
                </button>
              )}
              {neutralFlagEnabled && (
                <button
                  onClick={() => setNeutralMode((n) => !n)}
                  title={effectiveNeutralMode ? 'Neutral Co-Parent Mode Active' : 'Enable Neutral Co-Parent Mode'}
                  className={`text-[10px] font-bold px-2 py-1 rounded-lg transition-colors border ${
                    effectiveNeutralMode
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-surface-subtle/60 border-line-subtle text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  🌿 Neutral
                </button>
              )}
              {messages.length > 0 && (
                <button
                  onClick={clearChat}
                  className="text-xs text-ink-muted hover:text-ink-primary px-2 py-1 rounded-lg transition-colors"
                >
                  clear chat
                </button>
              )}
              <div className="ml-auto flex items-center gap-1">
                <button
                  onClick={toggleActivity}
                  title="Recent Hermes activity"
                  aria-label="Recent Hermes activity"
                  className={`p-1.5 rounded-xl transition-colors ${activityOpen ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}
                >
                  <History className="w-4 h-4" />
                </button>
                <button
                  onClick={toggleVoiceOutput}
                  title={voiceOutput ? 'Voice replies on' : 'Voice replies off'}
                  className={`p-1.5 rounded-xl transition-colors ${voiceOutput ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}
                >
                  {voiceOutput ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                {!voiceUnlocked && (
                  <button
                    onClick={() => setUnlockOpen(o => !o)}
                    title="Unlock premium voice"
                    className="text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 px-2 py-1 rounded-lg transition-colors"
                  >
                    upgrade
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Neutral mode active banner */}
          {effectiveNeutralMode && (
            <div className="bg-emerald-500/10 border-b border-emerald-500/25 px-4 py-1.5 flex items-center justify-between text-[11px] text-emerald-300 flex-shrink-0">
              <span className="flex items-center gap-1.5 font-medium">
                <span>🌿 BIFF Neutral Mode Active</span>
              </span>
              <button
                onClick={() => setToneCheckOpen(true)}
                className="underline hover:text-ink-primary font-semibold text-[10px]"
              >
                Tone Check Draft
              </button>
            </div>
          )}

          {/* Voice unlock */}
          {unlockOpen && !voiceUnlocked && (
            <div className="px-4 py-2.5 border-b border-line-subtle flex-shrink-0 flex items-center gap-2 bg-amber-500/10">
              <input
                value={unlockCode}
                onChange={e => { setUnlockCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setUnlockStatus('idle'); }}
                placeholder="6-digit code"
                inputMode="numeric"
                maxLength={6}
                className={`min-h-11 flex-1 bg-surface-subtle/60 border rounded-xl px-3 py-1.5 text-base sm:text-xs text-ink-primary placeholder:text-ink-muted outline-none transition-colors ${
                  unlockStatus === 'error' ? 'border-rose-500' : 'border-line-strong focus:border-amber-500'
                }`}
              />
              <button
                onClick={redeemVoiceCode}
                disabled={unlockStatus === 'checking' || unlockCode.length !== 6}
                className="min-h-11 text-xs font-bold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black px-3.5 py-1.5 rounded-xl transition-colors shadow-sm"
              >
                {unlockStatus === 'checking' ? '...' : 'Unlock'}
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
            {activityOpen && (
              <div className="rounded-xl border border-line-subtle bg-surface-subtle/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-primary">Recent Hermes activity</span>
                  <button
                    type="button"
                    onClick={() => setActivityOpen(false)}
                    className="text-[11px] text-ink-muted hover:text-ink-primary"
                  >
                    Hide
                  </button>
                </div>
                {activityError && <p role="alert" className="text-xs text-rose-300">{activityError}</p>}
                {chatRuns.length === 0 ? (
                  <p className="text-xs text-ink-muted">No recent chat actions yet.</p>
                ) : (
                  <HermesChatActivityList
                    runs={chatRuns}
                    busyId={activityBusyId}
                    onOp={(op, actionId) => void handleActivityOp(op, actionId)}
                    compact
                  />
                )}
              </div>
            )}
            <HermesPrivateCard memberId={currentUser?.id} />
            {messages.length === 0 && (
              <div className="text-center py-6">
                <div className="w-12 h-12 mx-auto mb-2 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center">
                  <Bot className="w-6 h-6 text-amber-300" />
                </div>
                <p className="text-xs text-ink-secondary font-medium max-w-xs mx-auto">
                  I coordinate tasks, meals, shopping, and home devices. Ask or tell me anything!
                </p>
              </div>
            )}
            {!messages.some(m => m.role === 'user') && (
              <div className="grid grid-cols-2 gap-2">
                {STARTERS.map(s => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="min-h-11 text-left text-xs bg-surface-subtle/60 hover:bg-amber-500/15 border border-line-subtle hover:border-amber-500/35 rounded-2xl px-3.5 py-2.5 text-ink-secondary hover:text-ink-primary transition-colors leading-snug font-medium shadow-sm active:scale-95"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-1.5`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-amber-500 text-black rounded-br-xs shadow-sm font-medium'
                      : 'bg-surface-subtle/70 border border-line-subtle text-ink-primary rounded-bl-xs'
                  }`}
                >
                  {m.text}
                </div>

                {/* Action results */}
                {m.actions && m.actions.length > 0 && (
                  <div className="max-w-[88%] flex flex-col gap-1.5">
                    {m.actions.map((a, ai) => (
                      <div
                        key={ai}
                        className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-xl border font-medium ${
                          a.ok
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        {a.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0 text-emerald-300" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 text-rose-300" />
                        )}
                        <span>{ACTION_ICONS[a.type] || '⚡'} {a.result}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Calm Reply offer */}
                {m.role === 'assistant' && m.offerCalmReply && (
                  <button
                    type="button"
                    onClick={() => {
                      setCalmReplyDraft(m.offerCalmReply?.draft || '');
                      setCalmReplyOpen(true);
                    }}
                    className="text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 rounded-xl px-3 py-1.5 transition-colors active:scale-95"
                  >
                    🕊️ Open Calm Reply
                  </button>
                )}

                {/* Quick-reply chips */}
                {m.role === 'assistant' && i !== messages.length - 1 && (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {followUpsFor(m).map(p => (
                      <button
                        key={p}
                        onClick={() => send(p)}
                        className="text-[11px] font-medium bg-surface-subtle/60 hover:bg-amber-500/15 border border-line-subtle hover:border-amber-500/35 rounded-full px-3 py-1 text-ink-secondary hover:text-amber-300 transition-colors active:scale-95"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-start gap-2">
                <div className="bg-surface-subtle/70 border border-line-subtle rounded-2xl rounded-bl-xs px-4 py-2.5 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin text-amber-300" />
                  <span className="text-xs text-ink-muted">Hermes is thinking…</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="px-3 py-3 border-t border-line-subtle flex items-center gap-2 flex-shrink-0 bg-surface-header/90">
            <input
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKey}
              placeholder={listening ? 'Listening…' : 'Ask or tell Hermes anything…'}
              className="min-h-11 flex-1 min-w-0 bg-surface-subtle/60 border border-line-strong focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 rounded-xl px-4 py-2.5 text-base sm:text-sm text-ink-primary placeholder:text-ink-muted outline-none transition-colors"
            />
            {voice.supported && (
              <button
                onClick={toggleListening}
                title={listening ? 'Stop listening' : 'Speak to Hermes'}
                className={`min-h-11 min-w-11 w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors ${
                  listening
                    ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-md shadow-rose-500/30'
                    : 'bg-surface-subtle/60 border border-line-strong hover:border-amber-500/40 text-ink-secondary hover:text-amber-300'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4 text-white" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
            <button
              onClick={() => send()}
              disabled={!input.trim() || loading}
              aria-label="Send message"
              className="min-h-11 min-w-11 w-11 h-11 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 flex items-center justify-center flex-shrink-0 transition shadow-sm active:scale-95"
            >
              <Send className="w-4 h-4 text-black" />
            </button>
          </div>
        </div>
      )}

      <CalmReplyModal
        open={calmReplyOpen}
        onOpenChange={setCalmReplyOpen}
        initialText={calmReplyDraft}
        onApplyText={(cleanText) => setInput(cleanText)}
      />

      {neutralFlagEnabled && (
        <BiffToneCheckModal
          open={toneCheckOpen}
          onOpenChange={setToneCheckOpen}
          initialText={input}
          onApplyText={(cleanText) => setInput(cleanText)}
        />
      )}
    </>
  );
};

export default HermesChat;
