import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, Mic, MicOff, Trash2, CheckCircle2, Sparkles, Activity, AlertTriangle, Repeat, ChevronDown, Calendar as CalendarIcon, X, ScanLine, Printer, Clock, Home, Power, Loader2, LayoutList, Map, Archive } from 'lucide-react';
import ChoreScanner, { type DetectedChore } from '@/components/familyos/ChoreScanner';
import HouseLayoutPanel from '@/components/familyos/HouseLayoutPanel';
import { HOUSE_LAYOUT_KEY, loadLayoutRooms } from '@/lib/houseLayout';
import RoomMapView from '@/components/familyos/RoomMapView';
import {
  KEYS,
  loadTasks,
  saveTasks,
  isTaskUpdate,
  householdPersons,
  PRIORITIES,
  TASK_CATEGORIES,
  ROOMS,
  RECURRENCE_OPTIONS,
  loadJSON,
  saveJSON,
  uid,
  callClaude,
  tryParseJSON,
  isOverdue,
  formatDate,
  nextRecurrence,
  describeRecurrence,
  daysUntilDue,
  formatDueBadge,
  dateInputValue,
  parseDateInput,
  Recurrence,
  awardPoints,
  POINT_VALUES,
  getHaEntitiesForRoom,
  matchHaEntityForChore,
  triggerHaDevice,
  resolveMemberIdByName,
} from '@/lib/familyos';
import { useAppContext } from '@/contexts/AppContext';
import { onSyncUpdate } from '@/lib/sync';
import { logActivity } from '@/lib/householdActivity';
import { triggerConfetti } from '@/lib/confetti';
import { toast } from 'sonner';
import AlertModal from './AlertModal';
import FocusMode from './FocusMode';
import ExportChoresModal from './ExportChoresModal';

interface Task {
  id: string;
  text: string;
  person: string;
  priority: string;
  category: string;
  room?: string;
  properStorage?: string;
  haEntityId?: string;
  dueEstimate?: string; // legacy
  dueDate?: number | null;
  completed: boolean;
  createdAt: number;
  completedAt?: number;
  recurrence?: Recurrence | null;
  parentId?: string;
  steps?: string[];
  stepsCompleted?: boolean[];
  estimatedMinutes?: number;
  snoozedUntil?: number | null;
}

export { resolveMemberIdByName };

const PRIORITY_COLORS: Record<string, string> = {
  High: 'border-l-rose-500',
  Medium: 'border-l-amber-500',
  Low: 'border-l-line-strong',
};

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const DUE_TONE: Record<string, string> = {
  overdue: 'bg-rose-500 text-white',
  today: 'bg-amber-500 text-black', // literal black, not slate-900 — that shade inverts with the theme and this badge always needs dark text on its bright chip
  soon: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  future: 'bg-surface-subtle text-ink-secondary border border-line-subtle',
};

const HouseholdBrain: React.FC = () => {
  const { householdMembers, currentUser, currentRole } = useAppContext();
  const isParent = currentRole === 'admin' || currentRole === 'superadmin';
  const [hasLayout, setHasLayout] = useState(() => loadLayoutRooms().length > 0);
  const [showStorage, setShowStorage] = useState(false);
  const PERSONS = householdPersons(householdMembers);
  const TABS = ['Today', ...PERSONS.filter((p) => p !== 'Family' && p !== 'General'), 'Recurring', 'All'];
  const [tasks, setTasks] = useState<Task[]>(() => loadTasks());
  const [text, setText] = useState('');
  const [tab, setTab] = useState('Today');
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [modal, setModal] = useState({ open: false, title: '', body: '', loading: false });

  // Due date picker state
  const [dueDateInput, setDueDateInput] = useState<string>('');

  // Recurrence picker state
  const [recurType, setRecurType] = useState<'none' | 'daily' | 'weekly' | 'monthly' | 'custom'>('none');
  const [customDays, setCustomDays] = useState<number[]>([]);
  const [showRecur, setShowRecur] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [roomInput, setRoomInput] = useState<string>('');
  const [haEntityInput, setHaEntityInput] = useState<string>('');
  const [haBusyId, setHaBusyId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [showExport, setShowExport] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  // No signal to prefer one household member over another for a given chore type,
  // so spread new chores evenly across the roster rather than guessing.
  let autoAssignCursor = 0;
  const autoAssign = (): string => {
    if (PERSONS.length === 0) return 'General';
    const assignee = PERSONS[autoAssignCursor % PERSONS.length];
    autoAssignCursor++;
    return assignee;
  };

  const handleScanSave = (detected: DetectedChore[], room: string) => {
    const roomEntities = getHaEntitiesForRoom(room);
    const newTasks: Task[] = detected.map(d => {
      const matchedEntity = matchHaEntityForChore(d.chore, roomEntities, room);
      return {
        id: uid(),
        text: d.chore,
        person: autoAssign(),
        priority: d.priority === 'high' ? 'High' : d.priority === 'low' ? 'Low' : 'Medium',
        category: 'Maintenance',
        room,
        haEntityId: matchedEntity,
        dueEstimate: 'Today',
        dueDate: null,
        completed: false,
        createdAt: d.addedAt,
        properStorage: d.properStorage,
        source: 'chore_scanner',
      } as Task;
    });
    setTasks(prev => [...newTasks, ...prev]);
  };

  const addTaskForRoom = (choreText: string, roomName: string, haEntityId?: string) => {
    if (!choreText.trim()) return;
    const baseTask: Task = {
      id: uid(),
      text: choreText.trim(),
      person: autoAssign(),
      priority: 'Medium',
      category: 'Maintenance',
      room: roomName,
      haEntityId: haEntityId || undefined,
      dueDate: null,
      completed: false,
      createdAt: Date.now(),
    };
    setTasks((prev) => [baseTask, ...prev]);
  };

  const handleTriggerHa = async (entityId: string) => {
    setHaBusyId(entityId);
    try {
      const res = await triggerHaDevice(entityId);
      if (!res.ok) {
        setModal({
          open: true,
          title: 'Home Assistant Error',
          body: res.error || 'Failed to trigger device',
          loading: false,
        });
      }
      return res;
    } finally {
      setHaBusyId(null);
    }
  };

  const [presentToday, setPresentToday] = useState<{ yes: number; no: number }>(() => {
    const log = loadJSON<any[]>(KEYS.presenceLog, []);
    const weekAgo = Date.now() - 7 * 86400000;
    const recent = log.filter((l) => l.ts > weekAgo);
    const yes = recent.filter((l) => l.present).length;
    const no = recent.length - yes;
    return { yes, no };
  });

  // Tracks the JSON we last wrote (whether from a local edit or an incoming
  // sync update) so the save-effect below can skip re-pushing a value that
  // just arrived from another device — otherwise every realtime update would
  // bounce straight back to the server as a redundant write.
  const lastAppliedJSON = useRef<string>(JSON.stringify(tasks));

  useEffect(() => {
    const json = JSON.stringify(tasks);
    if (json === lastAppliedJSON.current) return;
    lastAppliedJSON.current = json;
    saveTasks(tasks);
  }, [tasks]);

  // Cross-device sync: another device's edit lands in localStorage (via
  // pullFromCloud or the realtime subscription in sync.ts), then this
  // listener re-reads it into state so the list actually updates on screen.
  useEffect(() => {
    return onSyncUpdate((key) => {
      if (key === HOUSE_LAYOUT_KEY || key === '*') setHasLayout(loadLayoutRooms().length > 0);
      if (!isTaskUpdate(key)) return;
      const next = loadTasks<Task>();
      lastAppliedJSON.current = JSON.stringify(next);
      setTasks(next);
    });
  }, []);

  useEffect(() => {
    setFocusMode(false);
  }, [tab]);

  const filteredTasks = useMemo(() => {
    const now = Date.now();
    // "All" still shows snoozed tasks (so nothing is ever fully hidden),
    // every other tab hides a task until its snooze expires.
    const open = tasks.filter((t) => !t.completed && (tab === 'All' || !t.snoozedUntil || t.snoozedUntil <= now));
    if (tab === 'All') return open;
    if (tab === 'Today') {
      return open.filter((t) => {
        if (t.priority === 'High') return true;
        if (t.dueDate) {
          const d = daysUntilDue(t.dueDate);
          return d <= 0; // due today or overdue
        }
        return t.dueEstimate === 'Today';
      });
    }
    if (tab === 'Recurring') return open.filter((t) => t.recurrence);
    return open.filter((t) => t.person === tab);
  }, [tasks, tab]);

  const buildRecurrence = (): Recurrence | null => {
    if (recurType === 'none') return null;
    if (recurType === 'custom') {
      if (customDays.length === 0) return null;
      return { type: 'custom', customDays: [...customDays].sort((a, b) => a - b) };
    }
    return { type: recurType };
  };

  const addTask = async (rawText: string) => {
    if (!rawText.trim()) return;
    const recurrence = buildRecurrence();
    const dueDate = parseDateInput(dueDateInput);
    const baseTask: Task = {
      id: uid(),
      text: rawText.trim(),
      person: 'General',
      priority: 'Medium',
      category: 'General',
      room: roomInput || undefined,
      haEntityId: haEntityInput.trim() || undefined,
      dueDate,
      completed: false,
      createdAt: Date.now(),
      recurrence,
    };
    setTasks((prev) => [baseTask, ...prev]);
    setText('');
    setDueDateInput('');
    setRoomInput('');
    setHaEntityInput('');
    setShowRecur(false);
    setRecurType('none');
    setCustomDays([]);

    setAiBusy(true);
    const prompt = `Categorize this household task and break it into concrete steps. Return ONLY JSON: {"category":"one of: ${TASK_CATEGORIES.join(', ')}","priority":"High|Medium|Low","person":"one of: ${PERSONS.join(', ')}","steps":["2 to 4 short, concrete sub-steps"],"estimatedMinutes":number}\n\nTask: "${rawText}"`;
    const { ok, text: aiText } = await callClaude(prompt);
    if (ok) {
      const parsed = tryParseJSON<Partial<Task>>(aiText, {});
      const validSteps = Array.isArray(parsed.steps) && parsed.steps.length >= 2 && parsed.steps.length <= 4
        ? parsed.steps.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : undefined;
      const validEstimate = typeof parsed.estimatedMinutes === 'number' && parsed.estimatedMinutes > 0
        ? Math.round(parsed.estimatedMinutes)
        : undefined;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === baseTask.id
            ? {
                ...t,
                category: parsed.category && TASK_CATEGORIES.includes(parsed.category) ? parsed.category : t.category,
                priority: parsed.priority && PRIORITIES.includes(parsed.priority) ? parsed.priority : t.priority,
                person: parsed.person && PERSONS.includes(parsed.person) ? parsed.person : t.person,
                steps: validSteps,
                stepsCompleted: validSteps ? validSteps.map(() => false) : undefined,
                estimatedMinutes: validEstimate,
              }
            : t
        )
      );
    }
    setAiBusy(false);
  };

  const startVoice = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input not supported in this browser');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (e: any) => {
      const transcript = e.results[0][0].transcript;
      setText(transcript);
    };
    rec.start();
  };

  const completeTask = (id: string) => {
    const target = tasks.find((t) => t.id === id);
    if (!target) return;
    const now = Date.now();
    const updated = tasks.map((t) => (t.id === id ? { ...t, completed: true, completedAt: now } : t));
    if (currentUser) logActivity(currentUser.name, `completed "${target.text}"`);

    const memberId = resolveMemberIdByName(householdMembers, target.person);
    if (memberId) awardPoints(memberId, POINT_VALUES.default);

    triggerConfetti(window.innerWidth / 2, window.innerHeight * 0.35, 60);
    toast.success('Chore completed! 🔥', {
      description: `"${target.text}" is done. +10 points!`,
      duration: 3000,
    });
    // If recurring, generate next instance
    if (target.recurrence) {
      const nextAt = nextRecurrence(now, target.recurrence);
      // Roll the dueDate forward too if there was one
      const nextDueDate = target.dueDate ? nextRecurrence(target.dueDate, target.recurrence) : null;
      const nextInstance: Task = {
        id: uid(),
        text: target.text,
        person: target.person,
        priority: target.priority,
        category: target.category,
        room: target.room,
        haEntityId: target.haEntityId,
        estimatedMinutes: target.estimatedMinutes,
        steps: target.steps,
        stepsCompleted: target.steps ? target.steps.map(() => false) : undefined,
        dueDate: nextDueDate,
        completed: false,
        createdAt: nextAt,
        recurrence: target.recurrence,
        parentId: target.parentId || target.id,
      };
      setTasks([nextInstance, ...updated]);
    } else {
      setTasks(updated);
    }
  };

  const deleteTask = (id: string) => setTasks(tasks.filter((t) => t.id !== id));

  // Push a task out of sight until tomorrow morning without completing or
  // deleting it — a lighter touch than either extreme for "not now, but not
  // gone either." Clears automatically once snoozedUntil passes.
  const snoozeTask = (id: string) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(8, 0, 0, 0);
    setTasks(tasks.map((t) => (t.id === id ? { ...t, snoozedUntil: tomorrow.getTime() } : t)));
  };

  const startEditTask = (t: Task) => { setEditingId(t.id); setEditText(t.text); };
  const saveEditTask = () => {
    const text = editText.trim();
    if (editingId && text) setTasks(tasks.map((t) => (t.id === editingId ? { ...t, text } : t)));
    setEditingId(null);
  };

  const toggleTaskStep = (taskId: string, stepIndex: number) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId || !t.stepsCompleted) return t;
        const nextCompleted = t.stepsCompleted.map((done, i) => (i === stepIndex ? !done : done));
        return { ...t, stepsCompleted: nextCompleted };
      })
    );
  };

  const presenceTotal = presentToday.yes + presentToday.no;
  const presencePct = presenceTotal ? Math.round((presentToday.yes / presenceTotal) * 100) : 0;

  const checkPresence = () => {
    const present = window.confirm('Are you present?');
    const log = loadJSON<any[]>(KEYS.presenceLog, []);
    log.push({ ts: Date.now(), present });
    saveJSON(KEYS.presenceLog, log);
    if ((navigator as any).vibrate) (navigator as any).vibrate(200);
    setPresentToday((p) => (present ? { ...p, yes: p.yes + 1 } : { ...p, no: p.no + 1 }));
  };

  const morningBrief = async () => {
    setModal({ open: true, title: 'Morning Brief', body: '', loading: true });
    const open = tasks.filter((t) => !t.completed);
    const prompt = `You are a calm morning assistant. The household has these open tasks:\n${open.map((t) => `- [${t.priority}] ${t.text} (${t.person}${t.dueDate ? `, due ${formatDate(t.dueDate)}` : ''})`).join('\n')}\n\nGive a 3-sentence morning brief: top 3 priorities, one piece of encouragement.`;
    const { text } = await callClaude(prompt);
    setModal({ open: true, title: 'Morning Brief', body: text, loading: false });
  };

  const overdueAlert = async () => {
    const overdue = tasks.filter((t) => !t.completed && isOverdue(t));
    if (overdue.length === 0) {
      setModal({ open: true, title: 'Overdue Check', body: 'Nothing overdue. Nicely done.', loading: false });
      return;
    }
    setModal({ open: true, title: 'Overdue Tasks', body: '', loading: true });
    const prompt = `These household tasks are overdue:\n${overdue.map((t) => `- ${t.text} (${t.person})`).join('\n')}\n\nWrite a short, kind nudge in 2-3 sentences.`;
    const { text } = await callClaude(prompt);
    setModal({ open: true, title: 'Overdue Tasks', body: text, loading: false });
  };

  const toggleCustomDay = (d: number) => {
    setCustomDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  };

  const recurringCount = tasks.filter((t) => !t.completed && t.recurrence).length;
  const recurLabel = (() => {
    if (recurType === 'none') return 'No Repeat';
    if (recurType === 'custom') return customDays.length ? `Custom (${customDays.length})` : 'Custom Days';
    return RECURRENCE_OPTIONS.find((o) => o.id === recurType)?.label || 'No Repeat';
  })();

  const todayStr = dateInputValue(Date.now());

  return (
    <div className="space-y-5">
      <AlertModal {...modal} accent="orange" onClose={() => setModal({ ...modal, open: false })} />

      {showScanner && (
        <ChoreScanner
          onClose={() => setShowScanner(false)}
          onSave={(chores, room) => { handleScanSave(chores, room); setShowScanner(false); }}
        />
      )}

      {isParent && showStorage && <HouseLayoutPanel onClose={() => setShowStorage(false)} />}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1">
          <h2 className="text-2xl font-bold font-display text-ink-primary">Household Brain</h2>
          <p className="text-sm text-ink-muted">Capture, categorize, and clear what's on your plate.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* View Mode Toggle: List vs Floor Plan / Map */}
          <div className="flex items-center bg-surface-subtle border border-line-subtle rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List View"
              className={`min-h-10 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'list'
                  ? 'bg-orange-500 text-black shadow-sm'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              aria-label="Floor Plan / Map View"
              className={`min-h-10 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                viewMode === 'map'
                  ? 'bg-orange-500 text-black shadow-sm'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <Map className="w-3.5 h-3.5" />
              <span>Floor Plan / Map</span>
            </button>
          </div>

          <button onClick={() => setShowScanner(true)} className="min-h-10 bg-violet-500 hover:bg-violet-400 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors">
            <ScanLine className="w-4 h-4" /> Scan Room
          </button>
          {isParent && hasLayout && (
            <button onClick={() => setShowStorage(true)} className="min-h-10 bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-teal-300 px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors">
              <Archive className="w-4 h-4" /> Storage
            </button>
          )}
          <button onClick={() => setShowExport(true)} className="min-h-10 bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors">
            <Printer className="w-4 h-4" /> Export
          </button>
          <button onClick={morningBrief} className="min-h-10 bg-orange-500 hover:bg-orange-400 text-black px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors">
            <Sparkles className="w-4 h-4" /> Brief
          </button>
        </div>
      </div>

      {showExport && (
        <ExportChoresModal
          tasks={tasks}
          defaultTab={tab}
          onClose={() => setShowExport(false)}
        />
      )}

      {/* Presence */}
      <div className="bg-gradient-to-br from-orange-500/10 to-surface-card border border-orange-500/30 rounded-2xl p-4 flex items-center gap-4">
        <div className="relative w-16 h-16">
          <svg className="w-16 h-16 -rotate-90">
            <circle cx="32" cy="32" r="26" className="stroke-line-strong" strokeWidth="6" fill="none" />
            <circle cx="32" cy="32" r="26" stroke="rgb(249,115,22)" strokeWidth="6" fill="none" strokeDasharray={`${(presencePct / 100) * 163} 163`} strokeLinecap="round" />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-ink-primary font-bold text-sm">{presencePct}%</div>
        </div>
        <div className="flex-1">
          <div className="text-ink-primary font-semibold">Weekly Presence</div>
          <div className="text-xs text-ink-muted">{presentToday.yes} present, {presentToday.no} not present this week</div>
        </div>
        <button onClick={checkPresence} className="min-h-10 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-orange-300 rounded-lg px-3 py-2 text-xs font-semibold flex items-center gap-1 transition-colors">
          <Activity className="w-3.5 h-3.5" /> Check-in
        </button>
      </div>

      {/* Add task */}
      <div className="bg-surface-card border border-line-subtle rounded-2xl p-4 shadow-sm">
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addTask(text)}
            placeholder="Add a task... (Press N to focus)"
            className="min-h-11 flex-1 bg-surface-subtle/60 border border-line-strong rounded-lg px-4 py-2.5 text-ink-primary placeholder:text-ink-muted text-base sm:text-sm focus:border-orange-500 outline-none"
          />
          <button
            onClick={startVoice}
            aria-label={listening ? 'Listening for voice input' : 'Start voice input'}
            className={`min-h-11 min-w-11 flex items-center justify-center p-2.5 rounded-lg transition-colors ${listening ? 'bg-rose-500 text-white' : 'bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary'}`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button onClick={() => addTask(text)} className="min-h-11 bg-orange-500 hover:bg-orange-400 text-black font-semibold px-4 py-2.5 rounded-lg flex items-center gap-2 text-sm transition-colors">
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>

        {/* Due date + Recurrence pickers */}
        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <select
            value={roomInput}
            onChange={(e) => {
              const r = e.target.value;
              setRoomInput(r);
              const roomEntities = getHaEntitiesForRoom(r);
              if (roomEntities.length > 0 && !haEntityInput) {
                setHaEntityInput(roomEntities[0]);
              }
            }}
            className={`text-base sm:text-xs px-2.5 py-1.5 rounded-md border transition-colors outline-none ${
              roomInput
                ? 'bg-orange-500/15 border-orange-500/35 text-orange-300'
                : 'bg-surface-subtle border-line-strong text-ink-secondary'
            }`}
          >
            <option value="">Room (optional)</option>
            {ROOMS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>

          <div className="flex items-center gap-1">
            <Home className="w-3.5 h-3.5 text-ink-muted" />
            <input
              type="text"
              value={haEntityInput}
              onChange={(e) => setHaEntityInput(e.target.value)}
              placeholder="HA entity (e.g. light.kitchen)"
              list="ha-entity-suggestions"
              className={`text-base sm:text-xs px-2 py-1.5 rounded-md border transition-colors outline-none w-44 ${
                haEntityInput
                  ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                  : 'bg-surface-subtle border-line-strong text-ink-secondary placeholder:text-ink-muted'
              }`}
            />
            <datalist id="ha-entity-suggestions">
              {getHaEntitiesForRoom(roomInput).map((ent) => (
                <option key={ent} value={ent} />
              ))}
            </datalist>
          </div>
          <label
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer ${
              dueDateInput
                ? 'bg-orange-500/15 border-orange-500/35 text-orange-300'
                : 'bg-surface-subtle border-line-strong text-ink-secondary hover:border-orange-500/40'
            }`}
            title="Set a due date"
          >
            <CalendarIcon className="w-3.5 h-3.5" />
            <span>Due:</span>
            <input
              type="date"
              value={dueDateInput}
              min={todayStr}
              onChange={(e) => setDueDateInput(e.target.value)}
              className="bg-transparent border-none outline-none text-base sm:text-xs text-current [color-scheme:light] dark:[color-scheme:dark]"
            />
            {dueDateInput && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setDueDateInput('');
                }}
                className="ml-1 text-ink-muted hover:text-rose-300"
                aria-label="Clear due date"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </label>

          <button
            onClick={() => setShowRecur((s) => !s)}
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border transition-colors ${
              recurType !== 'none'
                ? 'bg-orange-500/15 border-orange-500/35 text-orange-300'
                : 'bg-surface-subtle border-line-strong text-ink-secondary hover:border-orange-500/40'
            }`}
            title="Repeat options"
          >
            <Repeat className="w-3.5 h-3.5" />
            Repeats: {recurLabel}
            <ChevronDown className={`w-3 h-3 transition ${showRecur ? 'rotate-180' : ''}`} />
          </button>
          {showRecur && (
            <div className="w-full bg-surface-elevated border border-line-subtle rounded-lg p-3 space-y-2">
              <div className="flex gap-1.5 flex-wrap">
                {RECURRENCE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setRecurType(opt.id as any)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      recurType === opt.id ? 'bg-orange-500 text-black' : 'bg-surface-card border border-line-subtle text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {recurType === 'custom' && (
                <div className="flex gap-1 flex-wrap">
                  {DAY_LABELS.map((lbl, i) => (
                    <button
                      key={i}
                      onClick={() => toggleCustomDay(i)}
                      className={`w-10 h-10 rounded-md text-xs font-bold transition-colors ${
                        customDays.includes(i) ? 'bg-orange-500 text-black' : 'bg-surface-card border border-line-subtle text-ink-muted hover:text-ink-primary'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {aiBusy && <div className="text-xs text-orange-300 mt-2 flex items-center gap-2"><Sparkles className="w-3 h-3 motion-safe:animate-pulse" /> Categorizing...</div>}
      </div>

      {viewMode === 'map' ? (
        <RoomMapView
          tasks={tasks}
          onCompleteTask={completeTask}
          onAddTaskToRoom={addTaskForRoom}
          onTriggerHaDevice={handleTriggerHa}
          haBusyId={haBusyId}
        />
      ) : (
        <>
          {/* Tabs */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {TABS.map((t) => {
              const count =
                t === 'All'
                  ? tasks.filter((x) => !x.completed).length
                  : t === 'Today'
                  ? tasks.filter((x) => {
                      if (x.completed) return false;
                      if (x.priority === 'High') return true;
                      if (x.dueDate) return daysUntilDue(x.dueDate) <= 0;
                      return x.dueEstimate === 'Today';
                    }).length
                  : t === 'Recurring'
                  ? recurringCount
                  : tasks.filter((x) => !x.completed && x.person === t).length;
              return (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`min-h-10 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all duration-200 flex items-center gap-1.5 shadow-sm ${
                    tab === t ? 'bg-amber-500 text-black font-bold shadow-amber-500/25 scale-[1.02]' : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated border border-line-subtle'
                  }`}
                >
                  {t === 'Recurring' && <Repeat className="w-3.5 h-3.5" />}
                  {t} <span className="opacity-70 ml-1 font-mono text-xs">{count}</span>
                </button>
              );
            })}
            <button
              onClick={() => setFocusMode((f) => !f)}
              disabled={filteredTasks.length === 0}
              className={`min-h-10 ml-auto px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed ${
                focusMode ? 'bg-amber-500 text-black shadow-amber-500/25' : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Sprint
            </button>
            <button onClick={overdueAlert} className="min-h-10 bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500/25 text-rose-300 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors shadow-sm">
              <AlertTriangle className="w-3.5 h-3.5" /> Overdue
            </button>
          </div>

          {/* Task list */}
          {focusMode ? (
            <FocusMode
              tasks={filteredTasks}
              onComplete={completeTask}
              onToggleStep={toggleTaskStep}
              onExit={() => setFocusMode(false)}
            />
          ) : (
          <div className="space-y-2.5">
            {filteredTasks.length === 0 ? (
              <div className="bg-surface-subtle/50 border border-dashed border-line-strong rounded-3xl p-10 text-center text-ink-muted">
                <CheckCircle2 className="w-12 h-12 mx-auto mb-3 text-amber-400/70" />
                <p className="font-bold text-lg text-ink-primary font-display">All clear here! 🎉</p>
                <p className="text-xs text-ink-muted mt-1">Zero chore chaos in this view. Enjoy the dopamine!</p>
              </div>
            ) : (
              filteredTasks.map((t) => {
                const dueBadge = t.dueDate ? formatDueBadge(t.dueDate) : null;
                return (
                  <div
                    key={t.id}
                    className={`bg-surface-card hover:bg-surface-elevated/80 border-l-4 ${PRIORITY_COLORS[t.priority]} border-r border-y border-line-subtle rounded-2xl p-4 flex items-start gap-3.5 transition-all duration-200 hover:scale-[1.01] shadow-sm`}
                  >
                    <button onClick={() => completeTask(t.id)} className="text-ink-muted hover:text-emerald-300 mt-0.5 transition-transform hover:scale-110 active:scale-95" title="Mark chore done">
                      <CheckCircle2 className="w-5 h-5" />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-ink-primary text-sm font-medium flex items-center gap-1.5">
                        {t.recurrence && <Repeat className="w-3.5 h-3.5 text-orange-300 shrink-0" aria-label="Recurring" />}
                        {editingId === t.id ? (
                          <input
                            value={editText}
                            onChange={e => setEditText(e.target.value)}
                            onBlur={saveEditTask}
                            onKeyDown={e => { if (e.key === 'Enter') saveEditTask(); if (e.key === 'Escape') setEditingId(null); }}
                            onClick={e => e.stopPropagation()}
                            className="flex-1 bg-surface-subtle border border-emerald-500 rounded px-1.5 py-0.5 text-ink-primary text-sm outline-none"
                          />
                        ) : (
                          <button onClick={() => startEditTask(t)} className="text-left hover:underline focus-ring" title="Click to edit">
                            {t.text}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="text-[10px] uppercase tracking-wide bg-surface-subtle border border-line-subtle text-ink-secondary px-1.5 py-0.5 rounded">{t.person}</span>
                        <span className="text-[10px] uppercase tracking-wide bg-orange-500/15 border border-orange-500/30 text-orange-300 px-1.5 py-0.5 rounded">{t.category}</span>
                        {t.room && (
                          <span className="text-[10px] uppercase tracking-wide bg-teal-500/15 border border-teal-500/30 text-teal-300 px-1.5 py-0.5 rounded">{t.room}</span>
                        )}
                        {t.properStorage && (
                          <span className="text-[10px] bg-surface-subtle border border-line-subtle text-teal-300 px-1.5 py-0.5 rounded">Goes in {t.properStorage}</span>
                        )}
                        {t.haEntityId && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await handleTriggerHa(t.haEntityId!);
                            }}
                            disabled={haBusyId === t.haEntityId}
                            title={`Trigger ${t.haEntityId} in Home Assistant`}
                            className="text-[10px] uppercase tracking-wide bg-sky-500/15 border border-sky-500/30 text-sky-300 hover:bg-sky-500/25 px-1.5 py-0.5 rounded flex items-center gap-1 transition-colors"
                          >
                            <Home className="w-2.5 h-2.5 text-sky-300" />
                            <span>{t.haEntityId}</span>
                            {haBusyId === t.haEntityId ? <Loader2 className="w-2.5 h-2.5 motion-safe:animate-spin" /> : <Power className="w-2.5 h-2.5 text-emerald-300" />}
                          </button>
                        )}
                        {!t.haEntityId && t.room && getHaEntitiesForRoom(t.room).length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const ents = getHaEntitiesForRoom(t.room);
                              setTasks((prev) =>
                                prev.map((item) => (item.id === t.id ? { ...item, haEntityId: ents[0] } : item))
                              );
                            }}
                            title={`Link device for ${t.room}`}
                            className="text-[10px] uppercase tracking-wide bg-surface-subtle border border-dashed border-line-strong hover:border-sky-500/60 text-ink-muted hover:text-sky-300 px-1.5 py-0.5 rounded flex items-center gap-1 transition-colors"
                          >
                            <Home className="w-2.5 h-2.5 text-ink-muted" />
                            <span>+ Link HA</span>
                          </button>
                        )}
                        {t.steps && t.steps.length > 0 && (
                          <span className="text-[10px] uppercase tracking-wide bg-violet-500/15 border border-violet-500/30 text-violet-300 px-1.5 py-0.5 rounded">
                            {t.stepsCompleted?.filter(Boolean).length ?? 0}/{t.steps.length} steps
                          </span>
                        )}
                        {dueBadge ? (
                          <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded flex items-center gap-1 ${DUE_TONE[dueBadge.tone]}`}>
                            <CalendarIcon className="w-2.5 h-2.5" />
                            {formatDate(t.dueDate!)} · {dueBadge.label}
                          </span>
                        ) : (
                          t.dueEstimate && t.dueEstimate !== 'No Deadline' && (
                            <span className="text-[10px] uppercase tracking-wide bg-surface-subtle border border-line-subtle text-ink-secondary px-1.5 py-0.5 rounded">{t.dueEstimate}</span>
                          )
                        )}
                        {t.recurrence && (
                          <span className="text-[10px] uppercase tracking-wide bg-orange-500/15 border border-orange-500/30 text-orange-300 px-1.5 py-0.5 rounded flex items-center gap-1">
                            <Repeat className="w-2.5 h-2.5" /> {describeRecurrence(t.recurrence)}
                          </span>
                        )}
                        <span className="text-[10px] text-ink-muted ml-auto">{formatDate(t.createdAt)}</span>
                      </div>
                    </div>
                    {tab !== 'All' && (
                      <button onClick={() => snoozeTask(t.id)} title="Snooze until tomorrow" className="text-ink-muted hover:text-amber-300 transition-colors">
                        <Clock className="w-4 h-4" />
                      </button>
                    )}
                    <button onClick={() => deleteTask(t.id)} aria-label="Delete task" className="text-ink-muted hover:text-rose-300 transition-colors">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
          )}
        </>
      )}
    </div>
  );
};

export default HouseholdBrain;
