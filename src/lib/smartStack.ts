// Deterministic, $0 client-side anticipatory moment engine for the Hermes Stack home screen.
// Reads existing household storage non-destructively (never seeds fake defaults) and ranks
// what needs attention next by time of day, urgency, role, and Brain Battery.

import {
  KEYS,
  POINT_VALUES,
  awardPoints,
  loadJSON,
  loadPointsBalance,
  loadTasks,
  nextRecurrence,
  resolveMemberIdByName,
  saveJSON,
  savePointsBalance,
  saveTasks,
  uid,
  type HouseholdMember,
  type Recurrence,
} from './familyos';
import type { BatteryLevel } from './brainBattery';
import { cachedHermesWeather } from './hermesWeather';
import { unpurchasedShoppingItems } from './shoppingCategories';
import { filterUncertainTransactions } from './transactionReview';
import {
  DAYS,
  MEALS_STORAGE_KEY,
  defaultPlan,
  type Day,
  type WeekPlan,
} from '@/components/familyos/sections/mealPlannerShared';
import {
  FAMILY_PETS_KEY,
  getSleepDayStr,
  loadPetFeedings,
  recordPetFeeding,
  saveFamilyPets,
  type FamilyPet,
  type PetFeedingLog,
} from './monsterDenData';
import {
  formatLocalDateKey,
  getCustodyDayDetails,
  loadCustodySchedule,
  loadCustodySwaps,
} from './custody';
import type { BulletinNote } from './bulletinBoard';
import { recordMemberActivityForToday } from './streaks';
import { logActivity } from './householdActivity';
import type { BentoModuleId } from './triadFusion';

export const OPEN_HERMES_EVENT = 'familyos:open-hermes';
export const HOME_VIEW_STORAGE_KEY = 'familyos_home_view';

export type HomeViewMode = 'stack' | 'grid';

export interface OpenHermesDetail {
  prompt?: string;
  startVoice?: boolean;
}

export function dispatchOpenHermes(detail: OpenHermesDetail = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<OpenHermesDetail>(OPEN_HERMES_EVENT, { detail }));
}

export function loadHomeView(): HomeViewMode {
  try {
    const raw = localStorage.getItem(HOME_VIEW_STORAGE_KEY);
    return raw === 'grid' ? 'grid' : 'stack';
  } catch {
    return 'stack';
  }
}

export function saveHomeView(view: HomeViewMode): void {
  try {
    localStorage.setItem(HOME_VIEW_STORAGE_KEY, view);
  } catch {
    // ignore storage errors
  }
}

export type TimeBlockKey = 'morning' | 'midday' | 'evening' | 'bedtime';

export interface TimeBlockInfo {
  key: TimeBlockKey;
  label: string;
  clock: string;
}

export function getTimeBlock(now: Date = new Date()): TimeBlockInfo {
  const h = now.getHours();
  const clock = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (h >= 5 && h < 12) return { key: 'morning', label: 'Morning', clock };
  if (h >= 12 && h < 17) return { key: 'midday', label: 'Afternoon', clock };
  if (h >= 17 && h < 20) return { key: 'evening', label: 'Evening', clock };
  return {
    key: 'bedtime',
    label: h >= 20 && h < 23 ? 'Bedtime' : 'Late Night',
    clock,
  };
}

export type StackDomain =
  | 'health'
  | 'pets'
  | 'home'
  | 'kitchen'
  | 'money'
  | 'family'
  | 'schedule'
  | 'kids';

export type StackActionKind =
  | 'complete-task'
  | 'feed-pet'
  | 'log-med'
  | 'complete-promise'
  | 'complete-activity'
  | 'open-module';

export interface StackMoment {
  id: string;
  domain: StackDomain;
  label: string;
  title: string;
  why: string;
  who: string;
  eta: string;
  estimatedMinutes: number;
  ctaLabel: string;
  doneLabel: string;
  score: number;
  actionKind: StackActionKind;
  targetId?: string;
  mealType?: 'breakfast' | 'dinner';
  moduleId: BentoModuleId;
  canUndo?: boolean;
}

export interface StackTaskRecord {
  id: string;
  text: string;
  person?: string;
  priority?: string;
  category?: string;
  room?: string;
  properStorage?: string;
  haEntityId?: string;
  dueDate?: number | null;
  dueEstimate?: string;
  completed?: boolean;
  completedAt?: number;
  createdAt?: number;
  recurrence?: Recurrence | null;
  parentId?: string;
  steps?: string[];
  stepsCompleted?: boolean[];
  estimatedMinutes?: number;
  snoozedUntil?: number | null;
}

export interface StackActivityRecord {
  id: string;
  name?: string;
  person?: string;
  scheduledAt?: number;
  completed?: boolean;
}

export interface StackAppointmentRecord {
  id: string;
  person?: string;
  type?: string;
  doctor?: string;
  date?: string;
  dateTs?: number;
  time?: string;
  deletedAt?: number;
}

export interface StackPromiseRecord {
  id: string;
  text?: string;
  person?: string;
  completed?: boolean;
  completedAt?: number;
  dueDate?: number | null;
  dueEstimate?: string;
}

export interface StackMedicationRecord {
  id: string;
  person: string;
  name: string;
  dosage?: string;
  frequency?: string;
  deletedAt?: number;
}

export interface StackMedDoseRecord {
  id: string;
  medicationId: string;
  medicationName: string;
  person: string;
  dosage: string;
  givenBy: string;
  timestamp: number;
  deletedAt?: number;
}

export interface StackBillRecord {
  id: string;
  name?: string;
  amount?: number | string;
  dueDate?: string | number | null;
  paid?: boolean;
  deletedAt?: number;
}

export interface StackCustodySignal {
  isSplitDay: boolean;
  summaryLabel: string;
  pendingSwaps: number;
  transitionTime?: string;
}

export interface SmartStackSignals {
  now: Date;
  currentUserName: string;
  currentMemberId: string | null;
  isAdult: boolean;
  batteryLevel: BatteryLevel;
  medTrackerEnabled: boolean;
  custodyEnabled: boolean;
  transactionReviewEnabled: boolean;
  tasks: StackTaskRecord[];
  completedTasksToday: StackTaskRecord[];
  activities: StackActivityRecord[];
  appointments: StackAppointmentRecord[];
  promises: StackPromiseRecord[];
  shopping: { id?: string; name?: string; text?: string }[];
  todayMeal: { Dinner?: string; cook?: string; cookedAt?: Partial<Record<'Breakfast' | 'Lunch' | 'Dinner', number>> } | null;
  medications: StackMedicationRecord[];
  medDoses: StackMedDoseRecord[];
  pets: FamilyPet[];
  petFeedings: PetFeedingLog[];
  bills: StackBillRecord[];
  uncertainExpensesCount: number;
  custody: StackCustodySignal | null;
  bulletinNotes: BulletinNote[];
  weatherAlerts: string[];
  snoozedIds?: string[];
  pinnedId?: string | null;
  sessionDoneLabels?: string[];
}

export interface SmartStackResult {
  timeBlock: TimeBlockInfo;
  moments: StackMoment[];
  handledToday: string[];
  counts: {
    openTasks: number;
    shopping: number;
    unpaidBills: number;
    unpaidBillsTotal: number;
    pendingSwaps: number;
    uncertainExpenses: number;
  };
}

export type StackUndoToken =
  | { kind: 'task'; taskId: string; completedAt?: number; spawnedTaskId?: string; awardedMemberId?: string; awardedPoints?: number }
  | { kind: 'promise'; promiseId: string }
  | { kind: 'activity'; activityId: string };

export interface StackActionResult {
  ok: boolean;
  message: string;
  doneLabel?: string;
  undoToken?: StackUndoToken;
}

function isSameLocalDay(ts: number, now: Date): boolean {
  const d = new Date(ts);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function parseClockHint(timeHint: string | undefined): { hh: number; mm: number } | null {
  if (!timeHint || !timeHint.trim()) return null;
  const tm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(timeHint.trim());
  if (!tm) return null;
  let hh = Number(tm[1]);
  const mm = tm[2] ? Number(tm[2]) : 0;
  const meridiem = tm[3]?.toLowerCase();
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm < 0 || mm > 59) return null;
  if (meridiem) {
    if (hh < 1 || hh > 12) return null;
    if (meridiem === 'pm' && hh < 12) hh += 12;
    if (meridiem === 'am' && hh === 12) hh = 0;
  } else if (hh < 0 || hh > 23) {
    return null;
  }
  return { hh, mm };
}

function parseDueMs(value: unknown, timeHint?: string): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Match householdDates.ts: UTC-midnight timestamps represent date-only values
    // and must stay on that calendar day rather than shifting a day early in Chicago.
    if (value % 86400000 === 0) {
      const ymd = new Date(value).toISOString().slice(0, 10);
      return parseDueMs(ymd, timeHint);
    }
    return value;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const clock = parseClockHint(timeHint);
    const hh = clock ? clock.hh : 23;
    const mm = clock ? clock.mm : 59;
    const dt = new Date(year, month - 1, day, hh, mm, 0, 0);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
      return null;
    }
    return dt.getTime();
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function daysFromToday(ms: number, now: Date): number {
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(ms);
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  return Math.round((startTarget - startToday) / 86400000);
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function isOwnOrShared(person: string | undefined, currentUserName: string): boolean {
  if (!person || !person.trim()) return true;
  const p = person.trim().toLowerCase();
  if (p === 'family' || p === 'general' || p === 'anyone' || p === 'everyone') return true;
  return p === currentUserName.trim().toLowerCase();
}

function shoppingItemLabel(item: { name?: string; text?: string }): string {
  return (item.name || item.text || '').trim();
}

export interface ReadSignalsOptions {
  now?: Date;
  currentUserName: string;
  currentMemberId: string | null;
  isAdult: boolean;
  batteryLevel: BatteryLevel;
  householdMembers: HouseholdMember[];
  medTrackerEnabled: boolean;
  custodyEnabled: boolean;
  transactionReviewEnabled: boolean;
  snoozedIds?: string[];
  pinnedId?: string | null;
  sessionDoneLabels?: string[];
}

/** Reads localStorage non-destructively — never seeds fake pets or demo notes. */
export function readSmartStackSignals(opts: ReadSignalsOptions): SmartStackSignals {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const allTasks = loadTasks<StackTaskRecord>();
  const tasks = allTasks.filter((t) => !t.completed && !(t.snoozedUntil && t.snoozedUntil > nowMs));
  const completedTasksToday = allTasks.filter(
    (t) => t.completed && typeof t.completedAt === 'number' && isSameLocalDay(t.completedAt, now)
  );

  const rawActivities = loadJSON<StackActivityRecord[]>(KEYS.activities, []);
  const activities = (Array.isArray(rawActivities) ? rawActivities : []).filter((a) => !a.completed);
  const rawAppointments = loadJSON<StackAppointmentRecord[]>('familyos_appointments', []);
  const appointments = (Array.isArray(rawAppointments) ? rawAppointments : []).filter(
    (a) => !a.deletedAt && (opts.isAdult || isOwnOrShared(a.person, opts.currentUserName))
  );
  const rawPromises = loadJSON<StackPromiseRecord[]>(KEYS.promises, []);
  const promises = (Array.isArray(rawPromises) ? rawPromises : []).filter((p) => !p.completed);
  const rawShopping = loadJSON<{ id?: string; name?: string; text?: string; completed?: boolean; bought?: boolean; deletedAt?: number }[]>(
    'familyos_shopping',
    []
  );
  const shopping = unpurchasedShoppingItems(Array.isArray(rawShopping) ? rawShopping : []);

  const todayDayName = DAYS[(now.getDay() + 6) % 7] as Day;
  const weekPlan = loadJSON<WeekPlan>(MEALS_STORAGE_KEY, defaultPlan());
  const todayMeal = weekPlan?.[todayDayName] ?? null;

  const rawMedications = opts.medTrackerEnabled ? loadJSON<StackMedicationRecord[]>(KEYS.medications, []) : [];
  const medications = (Array.isArray(rawMedications) ? rawMedications : []).filter(
    (m) => !m.deletedAt && (opts.isAdult || isOwnOrShared(m.person, opts.currentUserName))
  );
  const rawMedDoses = opts.medTrackerEnabled ? loadJSON<StackMedDoseRecord[]>(KEYS.medDoses, []) : [];
  const medDoses = (Array.isArray(rawMedDoses) ? rawMedDoses : []).filter(
    (d) => !d.deletedAt && (opts.isAdult || isOwnOrShared(d.person, opts.currentUserName))
  );

  // Read pets non-destructively — NEVER call loadFamilyPets() which writes demo pets!
  const rawPets = loadJSON<FamilyPet[]>(FAMILY_PETS_KEY, []);
  const pets: FamilyPet[] =
    Array.isArray(rawPets) && rawPets.length > 0
      ? rawPets
      : opts.householdMembers
          .filter((m) => m.role === 'pet')
          .map((p) => ({
            id: p.id,
            name: p.name,
            species: 'dog' as const,
            avatar: '🐾',
            feedTimes: ['breakfast', 'dinner'] as ('breakfast' | 'dinner')[],
          }));
  const petFeedings = loadPetFeedings();

  // Strictly gate adult financial and custody reads to adults.
  const rawBills = opts.isAdult ? loadJSON<StackBillRecord[]>('familyos_bills', []) : [];
  const bills = (Array.isArray(rawBills) ? rawBills : []).filter((b) => !b.paid && !b.deletedAt);
  let uncertainExpensesCount = 0;
  if (opts.isAdult && opts.transactionReviewEnabled) {
    const rawShared = loadJSON<unknown[]>('familyos_expenses', []);
    const sharedExpenses = Array.isArray(rawShared) ? rawShared : [];
    const rawPrivate = opts.currentMemberId
      ? loadJSON<unknown[]>(`familyos_expenses_${opts.currentMemberId}`, [])
      : [];
    const privateExpenses = Array.isArray(rawPrivate) ? rawPrivate : [];
    const seenExpenseIds = new Set<string>();
    const combinedExpenses = [...privateExpenses, ...sharedExpenses].filter((item) => {
      if (item && typeof item === 'object' && 'id' in item) {
        const id = (item as { id?: unknown }).id;
        if (typeof id === 'string' && id) {
          if (seenExpenseIds.has(id)) return false;
          seenExpenseIds.add(id);
        }
      }
      return true;
    }) as {
      deletedAt?: number;
      source?: string;
      category?: string;
      needsReview?: boolean;
      reviewed?: boolean;
    }[];
    uncertainExpensesCount = filterUncertainTransactions(combinedExpenses).length;
  }

  let custody: StackCustodySignal | null = null;
  if (opts.isAdult && opts.custodyEnabled) {
    try {
      const schedule = loadCustodySchedule();
      const swaps = loadCustodySwaps();
      const details = getCustodyDayDetails(formatLocalDateKey(now), schedule, swaps);
      const pendingSwaps = swaps.filter((s) => s.status === 'pending').length;
      custody = {
        isSplitDay: details.isSplitDay,
        summaryLabel: details.summaryLabel,
        pendingSwaps,
        transitionTime: schedule.transitionTime,
      };
    } catch {
      custody = null;
    }
  }

  // Read raw bulletin board — NEVER call loadBulletinNotes() which injects starter demo notes!
  const rawNotes = loadJSON<BulletinNote[]>(KEYS.bulletinBoard, []);
  const weekAgo = nowMs - 7 * 86400000;
  const bulletinNotes = Array.isArray(rawNotes)
    ? rawNotes.filter((n) => n.pinned || (n.category === 'urgent' && n.createdAt >= weekAgo))
    : [];

  const weatherAlerts = cachedHermesWeather()?.alerts ?? [];

  return {
    now,
    currentUserName: opts.currentUserName,
    currentMemberId: opts.currentMemberId,
    isAdult: opts.isAdult,
    batteryLevel: opts.batteryLevel,
    medTrackerEnabled: opts.medTrackerEnabled,
    custodyEnabled: opts.custodyEnabled,
    transactionReviewEnabled: opts.transactionReviewEnabled,
    tasks,
    completedTasksToday,
    activities,
    appointments,
    promises,
    shopping,
    todayMeal,
    medications,
    medDoses,
    pets,
    petFeedings,
    bills,
    uncertainExpensesCount,
    custody,
    bulletinNotes,
    weatherAlerts,
    snoozedIds: opts.snoozedIds,
    pinnedId: opts.pinnedId,
    sessionDoneLabels: opts.sessionDoneLabels,
  };
}

function adjustForBattery(moment: StackMoment, battery: BatteryLevel): number {
  const isSafety = moment.domain === 'health' || moment.domain === 'pets' || moment.id.startsWith('weather-');
  let score = moment.score;
  if (battery === 'fried') {
    if (moment.estimatedMinutes <= 5) score += 22;
    else if (moment.estimatedMinutes >= 15 && !isSafety) score -= 18;
  } else if (battery === 'low') {
    if (moment.estimatedMinutes <= 5) score += 12;
    else if (moment.estimatedMinutes >= 20 && !isSafety) score -= 8;
  } else if (battery === 'high') {
    if (moment.domain === 'home' && moment.score >= 70) score += 10;
  }
  return score;
}

export function buildSmartStack(signals: SmartStackSignals): SmartStackResult {
  const { now } = signals;
  const nowMs = now.getTime();
  const hour = now.getHours();
  const timeBlock = getTimeBlock(now);
  const candidates: StackMoment[] = [];

  // 1. Weather alerts (safety-critical)
  if (signals.weatherAlerts.length > 0) {
    candidates.push({
      id: 'weather-alert',
      domain: 'schedule',
      label: 'Alert',
      title: `Weather alert: ${signals.weatherAlerts[0]}`,
      why: signals.weatherAlerts.length > 1
        ? `${signals.weatherAlerts.length} active alerts — check plans before heading out`
        : 'Check timing and outdoor plans before heading out',
      who: 'Household',
      eta: 'Now',
      estimatedMinutes: 1,
      ctaLabel: 'View schedule →',
      doneLabel: 'Alert checked',
      score: 92,
      actionKind: 'open-module',
      moduleId: 'quality',
    });
  }

  // 2. Upcoming appointments (non-deleted, role-filtered)
  for (const appt of signals.appointments) {
    if (!signals.isAdult && !isOwnOrShared(appt.person, signals.currentUserName)) continue;
    const isAllDay = typeof appt.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(appt.date.trim()) && !parseClockHint(appt.time) && appt.dateTs === undefined;
    const when = parseDueMs(appt.dateTs ?? appt.date, appt.time);
    if (when === null) continue;
    const diffMs = when - nowMs;
    if (diffMs < -30 * 60000 || diffMs > 24 * 3600000) continue;
    const isSoon = !isAllDay && diffMs <= 2 * 3600000;
    const titleBase = [appt.type || 'Appointment', appt.doctor ? `with ${appt.doctor}` : ''].filter(Boolean).join(' ');
    candidates.push({
      id: `appt-${appt.id}`,
      domain: 'schedule',
      label: 'Schedule',
      title: titleBase,
      why: isAllDay
        ? daysFromToday(when, now) === 0 ? 'Scheduled today' : 'Scheduled tomorrow'
        : isSoon ? 'Coming up in under 2 hours' : `Scheduled for ${formatClock(when)}`,
      who: appt.person || 'Family',
      eta: isAllDay ? (daysFromToday(when, now) === 0 ? 'Today' : 'Tomorrow') : formatClock(when),
      estimatedMinutes: 5,
      ctaLabel: 'Open schedule →',
      doneLabel: titleBase,
      score: isSoon ? 95 : 65,
      actionKind: 'open-module',
      targetId: appt.id,
      moduleId: 'quality',
    });
  }

  // 3. Upcoming quality activities
  for (const act of signals.activities) {
    if (typeof act.scheduledAt !== 'number' || !Number.isFinite(act.scheduledAt)) continue;
    const diffMs = act.scheduledAt - nowMs;
    if (diffMs < -30 * 60000 || diffMs > 24 * 3600000) continue;
    const isSoon = diffMs <= 2 * 3600000;
    const name = act.name || 'Family activity';
    candidates.push({
      id: `activity-${act.id}`,
      domain: 'schedule',
      label: 'Schedule',
      title: name,
      why: isSoon ? 'Coming up in under 2 hours' : `Planned for ${formatClock(act.scheduledAt)}`,
      who: act.person || 'Family',
      eta: formatClock(act.scheduledAt),
      estimatedMinutes: 10,
      ctaLabel: 'Done ✓',
      doneLabel: name,
      score: isSoon ? 95 : 65,
      actionKind: 'complete-activity',
      targetId: act.id,
      moduleId: 'quality',
      canUndo: true,
    });
  }

  // 4. Medication dosing due (flag-gated, 60-min double-dose safety guard)
  if (signals.medTrackerEnabled) {
    const sixtyMinAgo = nowMs - 60 * 60 * 1000;
    for (const med of signals.medications) {
      const freq = (med.frequency || '').toLowerCase();
      if (freq !== 'daily' && freq !== 'twice daily') continue;
      const medDosesForMed = signals.medDoses.filter((d) => d.medicationId === med.id);
      if (medDosesForMed.some((d) => d.timestamp > sixtyMinAgo)) continue;

      const dosesToday = medDosesForMed.filter((d) => isSameLocalDay(d.timestamp, now)).length;
      const isDue =
        (freq === 'daily' && dosesToday === 0 && hour >= 5) ||
        (freq === 'twice daily' && ((dosesToday === 0 && hour >= 5) || (dosesToday === 1 && hour >= 17 && hour <= 22)));
      if (!isDue) continue;

      const score = hour >= 5 && hour < 12 ? 90 : hour >= 17 && hour <= 22 ? 88 : 76;
      const doseLabel = med.dosage ? ` ${med.dosage}` : '';
      candidates.push({
        id: `med-${med.id}`,
        domain: 'health',
        label: 'Health',
        title: `Give ${med.person} ${med.name}${doseLabel}`,
        why: dosesToday === 0 ? 'Daily dose not logged yet today' : 'Evening dose due — double-dose guard clear',
        who: med.person,
        eta: hour < 12 ? 'Morning' : hour >= 17 ? 'Evening' : 'Today',
        estimatedMinutes: 1,
        ctaLabel: 'Log dose ✓',
        doneLabel: `${med.name} logged`,
        score,
        actionKind: 'log-med',
        targetId: med.id,
        moduleId: 'emotions',
      });
    }
  }

  // 5. Pet feeding due (non-mutating pet list, 2-hr double-feed guard)
  const sleepDay = getSleepDayStr(now);
  const twoHoursAgo = nowMs - 2 * 60 * 60 * 1000;
  const mealWindow: 'breakfast' | 'dinner' | null =
    hour >= 5 && hour <= 11 ? 'breakfast' : hour >= 16 && hour <= 21 ? 'dinner' : null;
  if (mealWindow) {
    for (const pet of signals.pets) {
      if (!Array.isArray(pet.feedTimes) || !pet.feedTimes.includes(mealWindow)) continue;
      const logs = signals.petFeedings.filter((l) => l.petId === pet.id);
      const fedThisMeal = logs.some((l) => l.dateStr === sleepDay && l.mealType === mealWindow);
      const fedRecently = logs.some((l) => l.timestamp > twoHoursAgo);
      if (fedThisMeal || fedRecently) continue;

      candidates.push({
        id: `pet-${pet.id}-${mealWindow}`,
        domain: 'pets',
        label: 'Pets',
        title: `Feed ${pet.name} ${mealWindow}`,
        why: `${mealWindow === 'breakfast' ? 'Morning' : 'Evening'} meal open · 2-hr guard clear`,
        who: 'Family',
        eta: mealWindow === 'breakfast' ? 'Morning' : 'Evening',
        estimatedMinutes: 2,
        ctaLabel: 'Log meal ✓',
        doneLabel: `${pet.name} fed`,
        score: 86,
        actionKind: 'feed-pet',
        targetId: pet.id,
        mealType: mealWindow,
        moduleId: 'kids',
      });
    }
  }

  // 6. Custody (adults + flag-gated only)
  if (signals.isAdult && signals.custodyEnabled && signals.custody) {
    if (signals.custody.pendingSwaps > 0) {
      candidates.push({
        id: 'custody-swaps',
        domain: 'family',
        label: 'Custody',
        title: `${signals.custody.pendingSwaps} pending swap${signals.custody.pendingSwaps === 1 ? '' : 's'} to review`,
        why: signals.custody.summaryLabel,
        who: 'Parents',
        eta: 'Today',
        estimatedMinutes: 3,
        ctaLabel: 'Review swap →',
        doneLabel: 'Swap reviewed',
        score: 84,
        actionKind: 'open-module',
        moduleId: 'custody',
      });
    } else if (signals.custody.isSplitDay) {
      candidates.push({
        id: 'custody-handoff',
        domain: 'family',
        label: 'Custody',
        title: 'Today’s handoff & schedule',
        why: signals.custody.summaryLabel,
        who: 'Parents',
        eta: signals.custody.transitionTime || 'Today',
        estimatedMinutes: 2,
        ctaLabel: 'Open schedule →',
        doneLabel: 'Handoff checked',
        score: 80,
        actionKind: 'open-module',
        moduleId: 'custody',
      });
    }
  }

  // 7. Top 4 open tasks (keeps chores from drowning out other domains)
  const taskCandidates = signals.tasks
    .map((t) => {
      const dueMs = parseDueMs(t.dueDate);
      const isOverdueTask = dueMs !== null && dueMs < nowMs && daysFromToday(dueMs, now) < 0;
      const isDueToday = (dueMs !== null && daysFromToday(dueMs, now) === 0) || t.dueEstimate === 'Today';
      const own = isOwnOrShared(t.person, signals.currentUserName);
      let score = own ? 56 : 48;
      let why = t.room ? `${t.room} · ready when you are` : 'Open on the household list';
      let eta = 'Anytime';

      if (isOverdueTask) {
        score = own ? 85 : 78;
        const d = Math.abs(daysFromToday(dueMs!, now));
        why = d === 1 ? 'Overdue from yesterday' : `Overdue by ${d} days`;
        eta = 'Overdue';
      } else if (t.priority === 'High' || isDueToday) {
        score = own ? 74 : 66;
        why = t.priority === 'High' ? 'High priority on today’s list' : 'Due today';
        eta = 'Today';
      }

      const est = typeof t.estimatedMinutes === 'number' && t.estimatedMinutes > 0
        ? Math.round(t.estimatedMinutes)
        : 5;

      return {
        id: `task-${t.id}`,
        domain: 'home' as StackDomain,
        label: 'Home',
        title: t.text || 'Household chore',
        why,
        who: t.person || 'Anyone',
        eta,
        estimatedMinutes: est,
        ctaLabel: 'Done ✓',
        doneLabel: t.text || 'Chore done',
        score,
        actionKind: 'complete-task' as StackActionKind,
        targetId: t.id,
        moduleId: 'household' as BentoModuleId,
        canUndo: true,
      };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 4);
  candidates.push(...taskCandidates);

  // 8. Dinner prep window (4–7 PM)
  const dinner = signals.todayMeal?.Dinner?.trim();
  if (hour >= 16 && hour <= 19 && dinner && !signals.todayMeal?.cookedAt?.Dinner) {
    candidates.push({
      id: 'kitchen-dinner',
      domain: 'kitchen',
      label: 'Kitchen',
      title: `Start ${dinner}`,
      why: signals.todayMeal?.cook ? `Cook: ${signals.todayMeal.cook} · planned for tonight` : 'On tonight’s meal plan',
      who: signals.todayMeal?.cook || 'Kitchen',
      eta: 'Dinner',
      estimatedMinutes: 25,
      ctaLabel: 'Open plan →',
      doneLabel: 'Dinner checked',
      score: 79,
      actionKind: 'open-module',
      moduleId: 'meal-planner',
    });
  }

  // 9. Bills (adults only)
  const unpaidBillsTotal = signals.bills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  if (signals.isAdult && signals.bills.length > 0) {
    const withDue = signals.bills
      .map((b) => ({ bill: b, dueMs: parseDueMs(b.dueDate) }))
      .sort((a, b) => (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity));
    const soonest = withDue[0];
    const diffDays = soonest.dueMs !== null ? daysFromToday(soonest.dueMs, now) : null;
    let score = 54;
    let eta = 'Unpaid';
    let why = `${signals.bills.length} unpaid bill${signals.bills.length === 1 ? '' : 's'} · $${unpaidBillsTotal.toFixed(2)} total`;
    if (diffDays !== null && diffDays <= 3) {
      score = 83;
      eta = diffDays < 0 ? 'Overdue' : diffDays === 0 ? 'Due today' : `In ${diffDays}d`;
      why = `${soonest.bill.name || 'Bill'} ($${(Number(soonest.bill.amount) || 0).toFixed(2)}) ${diffDays < 0 ? 'is overdue' : diffDays === 0 ? 'is due today' : `due in ${diffDays} day${diffDays === 1 ? '' : 's'}`}`;
    } else if (diffDays !== null && diffDays <= 7) {
      score = 64;
      eta = `In ${diffDays}d`;
    }
    candidates.push({
      id: `bills-${soonest.bill.id}`,
      domain: 'money',
      label: 'Money',
      title: `${soonest.bill.name || 'Upcoming bill'} · $${(Number(soonest.bill.amount) || 0).toFixed(2)}`,
      why,
      who: 'Household',
      eta,
      estimatedMinutes: 3,
      ctaLabel: 'Open bills →',
      doneLabel: 'Bills opened',
      score,
      actionKind: 'open-module',
      moduleId: 'finance',
    });
  }

  // 10. Uncertain bank transactions (adults + flag-gated only)
  if (signals.isAdult && signals.transactionReviewEnabled && signals.uncertainExpensesCount > 0) {
    candidates.push({
      id: 'finance-review',
      domain: 'money',
      label: 'Money',
      title: `Review ${signals.uncertainExpensesCount} bank item${signals.uncertainExpensesCount === 1 ? '' : 's'}`,
      why: 'Quick 1-tap category confirmation in your Finance inbox',
      who: signals.currentUserName,
      eta: 'Inbox',
      estimatedMinutes: 2,
      ctaLabel: 'Review →',
      doneLabel: 'Inbox reviewed',
      score: 60,
      actionKind: 'open-module',
      moduleId: 'finance',
    });
  }

  // 11. Shopping list
  if (signals.shopping.length > 0) {
    const preview = signals.shopping
      .slice(0, 3)
      .map(shoppingItemLabel)
      .filter(Boolean)
      .join(', ');
    candidates.push({
      id: 'kitchen-shopping',
      domain: 'kitchen',
      label: 'Kitchen',
      title: `${signals.shopping.length} item${signals.shopping.length === 1 ? '' : 's'} on the shopping list`,
      why: preview ? preview : 'Ready for your next store run',
      who: 'Household',
      eta: hour >= 11 && hour <= 18 ? 'Errand' : 'Anytime',
      estimatedMinutes: 10,
      ctaLabel: 'Open list →',
      doneLabel: 'List checked',
      score: hour >= 11 && hour <= 18 ? 70 : 62,
      actionKind: 'open-module',
      moduleId: 'pantry-shopping',
    });
  }

  // 12. Top 2 open promises
  const promiseCandidates = signals.promises
    .map((p) => {
      const dueMs = parseDueMs(p.dueDate);
      const isDue = (dueMs !== null && daysFromToday(dueMs, now) <= 0) || p.dueEstimate === 'Today';
      return {
        id: `promise-${p.id}`,
        domain: 'family' as StackDomain,
        label: 'Promise',
        title: p.text || 'Keep a promise',
        why: isDue ? 'Commitment coming due today' : 'Open household promise',
        who: p.person || 'Family',
        eta: isDue ? 'Today' : 'Open',
        estimatedMinutes: 5,
        ctaLabel: 'Kept ✓',
        doneLabel: p.text || 'Promise kept',
        score: isDue ? 72 : 46,
        actionKind: 'complete-promise' as StackActionKind,
        targetId: p.id,
        moduleId: 'promises' as BentoModuleId,
        canUndo: true,
      };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 2);
  candidates.push(...promiseCandidates);

  // 13. Top 1 real urgent/pinned bulletin note (last 7 days)
  if (signals.bulletinNotes.length > 0) {
    const note = signals.bulletinNotes[0];
    candidates.push({
      id: `note-${note.id}`,
      domain: 'family',
      label: note.category === 'urgent' ? 'Urgent' : 'Pinned',
      title: note.title || 'Family note',
      why: note.content || `Posted by ${note.authorName}`,
      who: note.targetName || 'Everyone',
      eta: 'Note',
      estimatedMinutes: 1,
      ctaLabel: 'View family →',
      doneLabel: note.title || 'Note checked',
      score: 58,
      actionKind: 'open-module',
      moduleId: 'emotions',
    });
  }

  // Sort by Brain Battery adjusted score
  const ranked = candidates
    .map((m) => ({ moment: m, adjusted: adjustForBattery(m, signals.batteryLevel) }))
    .sort((a, b) => b.adjusted - a.adjusted || a.moment.id.localeCompare(b.moment.id))
    .map((x) => x.moment);

  // Apply snooze rotation (snoozed cards sink to the back in snooze order)
  const snoozedOrder = signals.snoozedIds ?? [];
  const snoozedSet = new Set(snoozedOrder);
  const fresh = ranked.filter((m) => !snoozedSet.has(m.id));
  const snoozed = snoozedOrder
    .map((id) => ranked.find((m) => m.id === id))
    .filter((m): m is StackMoment => Boolean(m));
  let moments = [...fresh, ...snoozed];

  // Apply pinned pull-to-front card
  if (signals.pinnedId) {
    const idx = moments.findIndex((m) => m.id === signals.pinnedId);
    if (idx > 0) {
      const [picked] = moments.splice(idx, 1);
      moments = [picked, ...moments];
    }
  }

  // Build deduplicated Handled Today chips (max 6)
  const handledSet = new Set<string>();
  const addHandled = (label: string) => {
    const clean = label.trim();
    if (!clean || handledSet.size >= 6) return;
    handledSet.add(clean);
  };
  for (const label of signals.sessionDoneLabels ?? []) addHandled(label);
  for (const t of signals.completedTasksToday) addHandled(t.text);
  for (const d of signals.medDoses) {
    if (isSameLocalDay(d.timestamp, now)) addHandled(`${d.medicationName} logged`);
  }
  for (const f of signals.petFeedings) {
    if (f.dateStr === sleepDay) addHandled(`${f.petName} ${f.mealType}`);
  }

  return {
    timeBlock,
    moments,
    handledToday: [...handledSet],
    counts: {
      openTasks: signals.tasks.length,
      shopping: signals.shopping.length,
      unpaidBills: signals.bills.length,
      unpaidBillsTotal,
      pendingSwaps: signals.custody?.pendingSwaps ?? 0,
      uncertainExpenses: signals.uncertainExpensesCount,
    },
  };
}

export function buildHermesWhisper(params: {
  moments: StackMoment[];
  timeBlock: TimeBlockInfo;
  batteryLevel: BatteryLevel;
}): string {
  const { moments, timeBlock, batteryLevel } = params;
  if (moments.length === 0) {
    return `Everything for ${timeBlock.label.toLowerCase()} is clear. Rest up until the next block.`;
  }
  const first = moments[0];
  if (batteryLevel === 'fried') {
    return `Low bandwidth mode — just one easy ${first.estimatedMinutes}-min win: ${first.title.toLowerCase()}.`;
  }
  if (moments.length === 1) {
    return `Just one thing left this block: ${first.title.toLowerCase()}.`;
  }
  return `${first.why} — start with ${first.title.toLowerCase()}, then ${moments[1].title.toLowerCase()}.`;
}

export function answerOfflineHermesQuery(
  query: string,
  signals: SmartStackSignals,
  moments: StackMoment[],
  isAdult: boolean
): string {
  const q = query.trim();
  // Check pet intent before bills so questions like "did the dog get water?" route to pets.
  if (/\b(pets?|dogs?|cats?|feed|fed|kibble)\b/i.test(q)) {
    if (signals.pets.length === 0) return 'No household pets are set up yet.';
    const sleepDay = getSleepDayStr(signals.now);
    const summary = signals.pets.map((pet) => {
      const todayLogs = signals.petFeedings.filter((l) => l.petId === pet.id && l.dateStr === sleepDay);
      if (todayLogs.length === 0) return `${pet.name} has not been fed yet today`;
      const last = todayLogs.sort((a, b) => b.timestamp - a.timestamp)[0];
      return `${pet.name} ate ${last.mealType} (${formatClock(last.timestamp)})`;
    });
    return `Offline snapshot: ${summary.join('; ')}.`;
  }

  if (/\b(bills?|money|electric|utilities|utility|expenses?|bank|pay|payment|due|water\s+bill)\b/i.test(q)) {
    if (!isAdult) return 'Bills are only available to adult accounts.';
    if (signals.bills.length === 0 && signals.uncertainExpensesCount === 0) {
      return 'Offline snapshot: all bills appear paid and there are no unreviewed bank items right now.';
    }
    const total = signals.bills.reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const parts: string[] = [];
    if (signals.bills.length > 0) {
      parts.push(`${signals.bills.length} unpaid bill${signals.bills.length === 1 ? '' : 's'} ($${total.toFixed(2)} total)`);
    }
    if (signals.uncertainExpensesCount > 0) {
      parts.push(`${signals.uncertainExpensesCount} bank item${signals.uncertainExpensesCount === 1 ? '' : 's'} to review`);
    }
    return `Offline snapshot: ${parts.join(' and ')}. Open Money for details.`;
  }

  if (/\b(dinner|meals?|food|eat|eating|grocer(y|ies)|shop|shopping)\b/i.test(q)) {
    const dinner = signals.todayMeal?.Dinner?.trim();
    const parts: string[] = [];
    if (dinner) parts.push(`Tonight’s dinner: ${dinner}`);
    if (signals.shopping.length > 0) {
      const preview = signals.shopping.slice(0, 4).map(shoppingItemLabel).filter(Boolean).join(', ');
      parts.push(`Shopping (${signals.shopping.length}): ${preview || 'items waiting'}`);
    }
    return parts.length > 0 ? `Offline snapshot: ${parts.join(' · ')}.` : 'No dinner planned or shopping items listed right now.';
  }

  const visibleMoments = isAdult
    ? moments
    : moments.filter((m) => m.domain !== 'money' && m.moduleId !== 'custody');
  if (visibleMoments.length > 0) {
    return `You’re offline. Best next step: ${visibleMoments[0].title} (${visibleMoments[0].why}).`;
  }
  return 'You’re offline and your stack is clear right now.';
}

function notifyStorageUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('storage'));
  }
}

export interface ExecuteActionContext {
  memberId: string | null;
  memberName: string;
  householdMembers: HouseholdMember[];
  confirmDoubleDose?: (message: string) => boolean;
}

export function executeStackMomentAction(
  moment: StackMoment,
  ctx: ExecuteActionContext
): StackActionResult {
  const now = Date.now();

  if (moment.actionKind === 'complete-task' && moment.targetId) {
    const tasks = loadTasks<StackTaskRecord>();
    const target = tasks.find((t) => t.id === moment.targetId);
    if (!target || target.completed) {
      return { ok: false, message: 'That chore is already done.' };
    }
    const updated = tasks.map((t) =>
      t.id === target.id ? { ...t, completed: true, completedAt: now } : t
    );
    let spawnedTaskId: string | undefined;
    if (target.recurrence) {
      spawnedTaskId = uid();
      const nextAt = nextRecurrence(now, target.recurrence);
      const nextDueDate = target.dueDate ? nextRecurrence(target.dueDate, target.recurrence) : null;
      const nextInstance: StackTaskRecord = {
        ...target,
        id: spawnedTaskId,
        completed: false,
        completedAt: undefined,
        dueDate: nextDueDate,
        createdAt: nextAt,
        parentId: target.parentId || target.id,
        stepsCompleted: target.steps ? target.steps.map(() => false) : undefined,
        snoozedUntil: null,
      };
      saveTasks([nextInstance, ...updated]);
    } else {
      saveTasks(updated);
    }
    const awardedId = resolveMemberIdByName(ctx.householdMembers, target.person || '');
    const awardedPoints = awardedId ? POINT_VALUES.default : undefined;
    if (awardedId && awardedPoints) awardPoints(awardedId, awardedPoints);
    if (ctx.memberId) recordMemberActivityForToday(ctx.memberId, ctx.memberName);
    logActivity(ctx.memberName, `completed "${target.text}"`);
    notifyStorageUpdated();
    return {
      ok: true,
      message: `Checked off “${target.text}”.`,
      doneLabel: target.text,
      undoToken: {
        kind: 'task',
        taskId: target.id,
        completedAt: now,
        spawnedTaskId,
        awardedMemberId: awardedId || undefined,
        awardedPoints,
      },
    };
  }

  if (moment.actionKind === 'feed-pet' && moment.targetId) {
    const storedPets = loadJSON<FamilyPet[]>(FAMILY_PETS_KEY, []);
    const currentPets = Array.isArray(storedPets) ? storedPets : [];
    const hasStoredPet = currentPets.some((p) => p.id === moment.targetId);
    if (!hasStoredPet) {
      const rosterPets = ctx.householdMembers.filter((m) => m.role === 'pet');
      if (rosterPets.some((m) => m.id === moment.targetId)) {
        const missing = rosterPets
          .filter((rp) => !currentPets.some((sp) => sp.id === rp.id))
          .map((rp) => ({
            id: rp.id,
            name: rp.name,
            species: 'dog' as const,
            avatar: '🐾',
            feedTimes: ['breakfast', 'dinner'] as ('breakfast' | 'dinner')[],
          }));
        saveFamilyPets([...currentPets, ...missing]);
      }
    }
    const result = recordPetFeeding(
      moment.targetId,
      ctx.memberId || 'local',
      ctx.memberName,
      moment.mealType || 'breakfast'
    );
    if (result.success) notifyStorageUpdated();
    return {
      ok: result.success,
      message: result.success
        ? `${moment.doneLabel} (+${result.pointsAwarded} pts).`
        : result.reason || 'Could not log feeding right now.',
      doneLabel: result.success ? moment.doneLabel : undefined,
    };
  }

  if (moment.actionKind === 'log-med' && moment.targetId) {
    const meds = loadJSON<StackMedicationRecord[]>(KEYS.medications, []);
    const med = meds.find((m) => m.id === moment.targetId && !m.deletedAt);
    if (!med) return { ok: false, message: 'Medication not found.' };
    const current = loadJSON<StackMedDoseRecord[]>(KEYS.medDoses, []);
    const recent = current
      .filter((d) => !d.deletedAt && d.medicationId === med.id && now - d.timestamp < 60 * 60 * 1000)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (recent) {
      const minsAgo = Math.max(1, Math.round((now - recent.timestamp) / 60000));
      const prompt = `Safety Check: ${recent.givenBy} already recorded a dose of ${med.name} for ${med.person} ${minsAgo} minute(s) ago. Log another dose anyway?`;
      const proceed = ctx.confirmDoubleDose
        ? ctx.confirmDoubleDose(prompt)
        : typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(prompt)
          : false;
      if (!proceed) return { ok: false, message: 'Dose not logged (double-dose safety check).' };
    }
    // Re-read storage and timestamp after any blocking confirm so another tab's
    // write is preserved and the dose reflects when it was actually logged.
    const latestDoses = loadJSON<StackMedDoseRecord[]>(KEYS.medDoses, []);
    const loggedAt = Date.now();
    const entry: StackMedDoseRecord = {
      id: uid(),
      medicationId: med.id,
      medicationName: med.name,
      person: med.person,
      dosage: med.dosage || '',
      givenBy: ctx.memberName || 'Unknown',
      timestamp: loggedAt,
    };
    saveJSON(KEYS.medDoses, [entry, ...(Array.isArray(latestDoses) ? latestDoses : [])]);
    logActivity(ctx.memberName, `logged ${med.name} for ${med.person}`);
    notifyStorageUpdated();
    return {
      ok: true,
      message: `Logged ${med.name} for ${med.person}.`,
      doneLabel: `${med.name} logged`,
    };
  }

  if (moment.actionKind === 'complete-promise' && moment.targetId) {
    const promises = loadJSON<StackPromiseRecord[]>(KEYS.promises, []);
    const target = promises.find((p) => p.id === moment.targetId);
    if (!target || target.completed) return { ok: false, message: 'That promise is already closed.' };
    const next = promises.map((p) =>
      p.id === target.id ? { ...p, completed: true, completedAt: now } : p
    );
    saveJSON(KEYS.promises, next);
    logActivity(ctx.memberName, `kept promise "${target.text || ''}"`);
    notifyStorageUpdated();
    return {
      ok: true,
      message: `Promise kept: “${target.text || ''}”.`,
      doneLabel: target.text || 'Promise kept',
      undoToken: { kind: 'promise', promiseId: target.id },
    };
  }

  if (moment.actionKind === 'complete-activity' && moment.targetId) {
    const activities = loadJSON<StackActivityRecord[]>(KEYS.activities, []);
    const target = activities.find((a) => a.id === moment.targetId);
    if (!target || target.completed) return { ok: false, message: 'That activity is already marked done.' };
    const next = activities.map((a) => (a.id === target.id ? { ...a, completed: true } : a));
    saveJSON(KEYS.activities, next);
    notifyStorageUpdated();
    return {
      ok: true,
      message: `Checked off “${target.name || 'activity'}”.`,
      doneLabel: target.name || 'Activity done',
      undoToken: { kind: 'activity', activityId: target.id },
    };
  }

  return { ok: false, message: 'Open this module to handle it.' };
}

export function undoStackMomentAction(token: StackUndoToken): boolean {
  if (token.kind === 'task') {
    const tasks = loadTasks<StackTaskRecord>();
    const target = tasks.find((t) => t.id === token.taskId);
    if (!target || !target.completed) return false;
    if (token.completedAt !== undefined && target.completedAt !== token.completedAt) return false;
    const filtered = token.spawnedTaskId
      ? tasks.filter((t) => t.id !== token.spawnedTaskId)
      : tasks;
    const restored = filtered.map((t) =>
      t.id === token.taskId ? { ...t, completed: false, completedAt: undefined } : t
    );
    saveTasks(restored);
    if (token.awardedMemberId && token.awardedPoints) {
      const balance = loadPointsBalance();
      const prev = balance[token.awardedMemberId] ?? 0;
      balance[token.awardedMemberId] = Math.max(0, prev - token.awardedPoints);
      savePointsBalance(balance);
    }
    notifyStorageUpdated();
    return true;
  }
  if (token.kind === 'promise') {
    const promises = loadJSON<StackPromiseRecord[]>(KEYS.promises, []);
    const target = promises.find((p) => p.id === token.promiseId);
    if (!target || !target.completed) return false;
    const restored = promises.map((p) =>
      p.id === token.promiseId ? { ...p, completed: false, completedAt: undefined } : p
    );
    saveJSON(KEYS.promises, restored);
    notifyStorageUpdated();
    return true;
  }
  if (token.kind === 'activity') {
    const activities = loadJSON<StackActivityRecord[]>(KEYS.activities, []);
    const target = activities.find((a) => a.id === token.activityId);
    if (!target || !target.completed) return false;
    const restored = activities.map((a) =>
      a.id === token.activityId ? { ...a, completed: false } : a
    );
    saveJSON(KEYS.activities, restored);
    notifyStorageUpdated();
    return true;
  }
  return false;
}
