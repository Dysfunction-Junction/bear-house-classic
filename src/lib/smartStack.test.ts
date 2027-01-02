// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerOfflineHermesQuery,
  buildHermesWhisper,
  buildSmartStack,
  executeStackMomentAction,
  getTimeBlock,
  loadHomeView,
  readSmartStackSignals,
  saveHomeView,
  undoStackMomentAction,
  type SmartStackSignals,
} from './smartStack';
import { FAMILY_PETS_KEY, PET_FEEDINGS_KEY, getSleepDayStr } from './monsterDenData';
import { KEYS } from './familyos';

function baseSignals(overrides: Partial<SmartStackSignals> = {}): SmartStackSignals {
  return {
    now: new Date(2027, 0, 2, 13, 0, 0),
    currentUserName: 'Michael',
    currentMemberId: 'u1',
    isAdult: true,
    batteryLevel: 'medium',
    medTrackerEnabled: true,
    custodyEnabled: true,
    transactionReviewEnabled: true,
    tasks: [],
    completedTasksToday: [],
    activities: [],
    appointments: [],
    promises: [],
    shopping: [],
    todayMeal: null,
    medications: [],
    medDoses: [],
    pets: [],
    petFeedings: [],
    bills: [],
    uncertainExpensesCount: 0,
    custody: null,
    bulletinNotes: [],
    weatherAlerts: [],
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }))));
});

describe('getTimeBlock', () => {
  it('classifies morning, afternoon, evening, bedtime, and late night', () => {
    expect(getTimeBlock(new Date(2027, 0, 2, 7, 30)).key).toBe('morning');
    expect(getTimeBlock(new Date(2027, 0, 2, 13, 28)).key).toBe('midday');
    expect(getTimeBlock(new Date(2027, 0, 2, 18, 0)).key).toBe('evening');
    expect(getTimeBlock(new Date(2027, 0, 2, 21, 15)).label).toBe('Bedtime');
    expect(getTimeBlock(new Date(2027, 0, 2, 2, 0)).label).toBe('Late Night');
  });
});

describe('home view persistence', () => {
  it('defaults to stack and persists grid toggle', () => {
    expect(loadHomeView()).toBe('stack');
    saveHomeView('grid');
    expect(loadHomeView()).toBe('grid');
  });
});

describe('readSmartStackSignals', () => {
  it('does not seed default pets or starter bulletin notes when storage is empty', () => {
    const signals = readSmartStackSignals({
      now: new Date(2027, 0, 2, 9, 0),
      currentUserName: 'Michael',
      currentMemberId: 'u1',
      isAdult: true,
      batteryLevel: 'medium',
      householdMembers: [{ id: 'u1', name: 'Michael', role: 'admin' }],
      medTrackerEnabled: true,
      custodyEnabled: false,
      transactionReviewEnabled: true,
    });
    expect(signals.pets).toEqual([]);
    expect(signals.bulletinNotes).toEqual([]);
    expect(localStorage.getItem(FAMILY_PETS_KEY)).toBeNull();
    expect(localStorage.getItem(KEYS.bulletinBoard)).toBeNull();
  });

  it('hides bills, uncertain expenses, and custody from non-adults', () => {
    localStorage.setItem('familyos_bills', JSON.stringify([{ id: 'b1', name: 'Electric', amount: 142.5, paid: false }]));
    localStorage.setItem('familyos_expenses_k1', JSON.stringify([{ id: 'e1', source: 'simplefin', category: 'Other', needsReview: true }]));
    const signals = readSmartStackSignals({
      now: new Date(2027, 0, 2, 13, 0),
      currentUserName: 'Abriana',
      currentMemberId: 'k1',
      isAdult: false,
      batteryLevel: 'medium',
      householdMembers: [{ id: 'k1', name: 'Abriana', role: 'child' }],
      medTrackerEnabled: false,
      custodyEnabled: true,
      transactionReviewEnabled: true,
    });
    expect(signals.bills).toEqual([]);
    expect(signals.uncertainExpensesCount).toBe(0);
    expect(signals.custody).toBeNull();
  });

  it('loads custody details with the real (dateStr, schedule, swaps) signature for adults', () => {
    localStorage.setItem('familyos_custody_schedule', JSON.stringify({
      id: 'c1',
      pattern: '2-2-3',
      startDate: '2027-01-01',
      primaryHouseName: "Dad's House",
      secondaryHouseName: "Mom's House",
      primaryParentName: 'Michael',
      secondaryParentName: 'Gwen',
      transitionTime: '18:00',
    }));
    localStorage.setItem('familyos_custody_swaps', JSON.stringify([
      { id: 'sw1', childName: 'Abriana', requesterId: 'u2', requesterName: 'Gwen', targetHouse: 'secondary', currentDate: '2027-01-08', status: 'pending', createdAt: 1 },
    ]));
    const signals = readSmartStackSignals({
      now: new Date(2027, 0, 2, 13, 0),
      currentUserName: 'Michael',
      currentMemberId: 'u1',
      isAdult: true,
      batteryLevel: 'medium',
      householdMembers: [{ id: 'u1', name: 'Michael', role: 'admin' }],
      medTrackerEnabled: false,
      custodyEnabled: true,
      transactionReviewEnabled: false,
    });
    expect(signals.custody).not.toBeNull();
    expect(signals.custody?.pendingSwaps).toBe(1);
  });

  it('excludes soft-deleted unpaid bills and combines shared + private uncertain expenses for adults', () => {
    localStorage.setItem(
      'familyos_bills',
      JSON.stringify([
        { id: 'b1', name: 'Electric', amount: 142.5, paid: false },
        { id: 'b2', name: 'Deleted Water', amount: 60, paid: false, deletedAt: 12345 },
      ])
    );
    localStorage.setItem(
      'familyos_expenses',
      JSON.stringify([
        { id: 'e-shared', source: 'simplefin', category: 'Other', needsReview: true },
        { id: 'e-dup', source: 'simplefin', category: 'Other', needsReview: true },
      ])
    );
    localStorage.setItem(
      'familyos_expenses_u1',
      JSON.stringify([
        { id: 'e-dup', source: 'simplefin', category: 'Other', needsReview: true },
        { id: 'e-priv', source: 'simplefin', category: 'Other', needsReview: true },
      ])
    );
    const signals = readSmartStackSignals({
      now: new Date(2027, 0, 2, 13, 0),
      currentUserName: 'Michael',
      currentMemberId: 'u1',
      isAdult: true,
      batteryLevel: 'medium',
      householdMembers: [{ id: 'u1', name: 'Michael', role: 'admin' }],
      medTrackerEnabled: false,
      custodyEnabled: false,
      transactionReviewEnabled: true,
    });
    expect(signals.bills.map((b) => b.id)).toEqual(['b1']);
    expect(signals.uncertainExpensesCount).toBe(3);
  });
});

describe('buildSmartStack', () => {
  it('surfaces morning meds and pet breakfast first', () => {
    const now = new Date(2027, 0, 2, 7, 30);
    const result = buildSmartStack(
      baseSignals({
        now,
        medications: [{ id: 'm1', person: 'Abriana', name: 'Vitamin D', dosage: '1000 IU', frequency: 'Daily' }],
        pets: [{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }],
        tasks: [{ id: 't1', text: 'Fold laundry', priority: 'Low', person: 'Michael' }],
      })
    );
    expect(result.moments[0].id).toBe('med-m1');
    expect(result.moments[1].id).toBe('pet-p1-breakfast');
  });

  it('suppresses pets fed within 2 hours and meds logged within 60 minutes', () => {
    const now = new Date(2027, 0, 2, 8, 30);
    const result = buildSmartStack(
      baseSignals({
        now,
        medications: [{ id: 'm1', person: 'Abriana', name: 'Vitamin D', frequency: 'Daily' }],
        medDoses: [{ id: 'd1', medicationId: 'm1', medicationName: 'Vitamin D', person: 'Abriana', dosage: '', givenBy: 'Michael', timestamp: now.getTime() - 20 * 60000 }],
        pets: [{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }],
        petFeedings: [{ id: 'f1', petId: 'p1', petName: 'Barnaby', mealType: 'dinner', fedByMemberId: 'u1', fedByName: 'Michael', timestamp: now.getTime() - 60 * 60000, dateStr: getSleepDayStr(now) }],
      })
    );
    expect(result.moments.some((m) => m.id === 'med-m1')).toBe(false);
    expect(result.moments.some((m) => m.id === 'pet-p1-breakfast')).toBe(false);
  });

  it('surfaces evening dinner prep and dinner feeding', () => {
    const now = new Date(2027, 0, 2, 17, 30);
    const result = buildSmartStack(
      baseSignals({
        now,
        pets: [{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }],
        todayMeal: { Dinner: 'Crispy Salmon Tacos', cook: 'Gwen' },
      })
    );
    expect(result.moments.some((m) => m.id === 'pet-p1-dinner')).toBe(true);
    expect(result.moments.some((m) => m.id === 'kitchen-dinner')).toBe(true);
  });

  it('prioritizes quick wins in fried battery mode', () => {
    const result = buildSmartStack(
      baseSignals({
        batteryLevel: 'fried',
        tasks: [
          { id: 'big', text: 'Deep clean garage', priority: 'High', person: 'Michael', estimatedMinutes: 45 },
          { id: 'tiny', text: 'Put mug in sink', priority: 'Low', person: 'Michael', estimatedMinutes: 2 },
        ],
      })
    );
    expect(result.moments[0].id).toBe('task-tiny');
  });

  it('excludes money and custody cards for non-adults even if passed signals', () => {
    const result = buildSmartStack(
      baseSignals({
        isAdult: false,
        bills: [{ id: 'b1', name: 'Electric', amount: 142.5, paid: false, dueDate: '2027-01-03' }],
        uncertainExpensesCount: 2,
        custody: { isSplitDay: true, summaryLabel: 'With Dad', pendingSwaps: 1 },
      })
    );
    expect(result.moments.some((m) => m.domain === 'money')).toBe(false);
    expect(result.moments.some((m) => m.moduleId === 'custody')).toBe(false);
  });

  it('rotates snoozed cards to the back and pins pulled-forward card to front', () => {
    const result = buildSmartStack(
      baseSignals({
        tasks: [
          { id: 't1', text: 'First', priority: 'High', person: 'Michael' },
          { id: 't2', text: 'Second', priority: 'Medium', person: 'Michael' },
          { id: 't3', text: 'Third', priority: 'Low', person: 'Michael' },
        ],
        snoozedIds: ['task-t1'],
        pinnedId: 'task-t3',
      })
    );
    expect(result.moments.map((m) => m.id)).toEqual(['task-t3', 'task-t2', 'task-t1']);
  });

  it('keeps UTC-midnight numeric dueDate on the intended local calendar day', () => {
    const now = new Date(2027, 0, 2, 13, 0);
    const result = buildSmartStack(
      baseSignals({
        now,
        tasks: [{ id: 't-utc', text: 'Same-day chore', priority: 'Medium', person: 'Michael', dueDate: Date.UTC(2027, 0, 2) }],
      })
    );
    expect(result.moments[0].eta).toBe('Today');
    expect(result.moments[0].why).toBe('Due today');
  });
});

describe('buildHermesWhisper & answerOfflineHermesQuery', () => {
  it('adapts whisper for empty, single, multi, and fried states', () => {
    const block = getTimeBlock(new Date(2027, 0, 2, 13, 0));
    expect(buildHermesWhisper({ moments: [], timeBlock: block, batteryLevel: 'medium' })).toContain('clear');
    const one = buildSmartStack(baseSignals({ tasks: [{ id: 't1', text: 'Empty sink', person: 'Michael' }] })).moments;
    expect(buildHermesWhisper({ moments: one, timeBlock: block, batteryLevel: 'medium' })).toContain('one thing left');
    expect(buildHermesWhisper({ moments: one, timeBlock: block, batteryLevel: 'fried' })).toContain('Low bandwidth mode');
    const two = buildSmartStack(baseSignals({ tasks: [{ id: 't1', text: 'Empty sink' }, { id: 't2', text: 'Wipe counter' }] })).moments;
    expect(buildHermesWhisper({ moments: two, timeBlock: block, batteryLevel: 'medium' })).toContain('then');
  });

  it('blocks bill info in offline query for non-adults and routes pet water questions to pets', () => {
    const signals = baseSignals({
      isAdult: false,
      bills: [{ id: 'b1', name: 'Electric', amount: 142.5, paid: false }],
      pets: [{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }],
    });
    expect(answerOfflineHermesQuery('How much is the electric bill?', signals, [], false)).toContain('adult accounts');
    expect(answerOfflineHermesQuery('Did the dog get water?', signals, [], false)).toContain('Barnaby');
    expect(answerOfflineHermesQuery('What about our vacation?', signals, [], false)).not.toContain('Barnaby');
  });

  it('parses AM/PM appointment hints accurately and shows date-only appointments as Today', () => {
    const now = new Date(2027, 0, 2, 13, 0);
    const result = buildSmartStack(
      baseSignals({
        now,
        appointments: [
          { id: 'ap1', person: 'Michael', type: 'Dentist', date: '2027-01-02', time: '3:00 PM' },
          { id: 'ap2', person: 'Michael', type: 'Oil change', date: '2027-01-02' },
        ],
      })
    );
    const dentist = result.moments.find((m) => m.id === 'appt-ap1');
    const allDay = result.moments.find((m) => m.id === 'appt-ap2');
    expect(dentist).toBeDefined();
    expect(dentist?.why).toContain('under 2 hours');
    expect(allDay?.eta).toBe('Today');
    expect(allDay?.why).toBe('Scheduled today');
  });

  it('filters other members appointments and medications out for non-adults', () => {
    const now = new Date(2027, 0, 2, 9, 0);
    const result = buildSmartStack(
      baseSignals({
        now,
        isAdult: false,
        currentUserName: 'Abriana',
        appointments: [{ id: 'ap-dad', person: 'Michael', type: 'Cardiology', date: '2027-01-02', time: '10:00 AM' }],
      })
    );
    expect(result.moments.some((m) => m.id === 'appt-ap-dad')).toBe(false);
  });
});

describe('executeStackMomentAction & undoStackMomentAction', () => {
  it('completes a recurring task, spawns next instance, and cleanly undoes both', () => {
    localStorage.setItem(
      KEYS.tasks,
      JSON.stringify([
        { id: 't1', text: 'Take out trash', person: 'Michael', priority: 'High', completed: false, recurrence: { type: 'daily' }, createdAt: 1 },
      ])
    );
    const moments = buildSmartStack(
      baseSignals({ tasks: JSON.parse(localStorage.getItem(KEYS.tasks) || '[]') })
    ).moments;
    const res = executeStackMomentAction(moments[0], {
      memberId: 'u1',
      memberName: 'Michael',
      householdMembers: [{ id: 'u1', name: 'Michael', role: 'admin' }],
    });
    expect(res.ok).toBe(true);
    expect(res.undoToken?.kind).toBe('task');
    expect(JSON.parse(localStorage.getItem(KEYS.points) || '{}').u1).toBe(10);
    const afterComplete = JSON.parse(localStorage.getItem(KEYS.tasks) || '[]');
    expect(afterComplete).toHaveLength(2);
    expect(afterComplete.find((t: any) => t.id === 't1').completed).toBe(true);

    expect(undoStackMomentAction(res.undoToken!)).toBe(true);
    const afterUndo = JSON.parse(localStorage.getItem(KEYS.tasks) || '[]');
    expect(afterUndo).toHaveLength(1);
    expect(afterUndo[0].completed).toBe(false);
    expect(JSON.parse(localStorage.getItem(KEYS.points) || '{}').u1).toBe(0);
  });

  it('clamps reversed points at zero when balance was already spent and ignores replay', () => {
    localStorage.setItem(KEYS.tasks, JSON.stringify([{ id: 't-spent', text: 'Done task', completed: true, completedAt: 500 }]));
    localStorage.setItem(KEYS.points, JSON.stringify({ u1: 4 }));
    const token = { kind: 'task' as const, taskId: 't-spent', completedAt: 500, awardedMemberId: 'u1', awardedPoints: 10 };
    expect(undoStackMomentAction(token)).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEYS.points) || '{}').u1).toBe(0);
    // Replaying the same token must be a no-op
    localStorage.setItem(KEYS.points, JSON.stringify({ u1: 25 }));
    expect(undoStackMomentAction(token)).toBe(false);
    expect(JSON.parse(localStorage.getItem(KEYS.points) || '{}').u1).toBe(25);
  });

  it('completes and undoes a promise', () => {
    localStorage.setItem(KEYS.promises, JSON.stringify([{ id: 'p1', text: 'Movie night', person: 'Michael', completed: false }]));
    const moments = buildSmartStack(
      baseSignals({ promises: JSON.parse(localStorage.getItem(KEYS.promises) || '[]') })
    ).moments;
    const res = executeStackMomentAction(moments[0], {
      memberId: 'u1',
      memberName: 'Michael',
      householdMembers: [],
    });
    expect(res.ok).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEYS.promises) || '[]')[0].completed).toBe(true);
    expect(undoStackMomentAction(res.undoToken!)).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEYS.promises) || '[]')[0].completed).toBe(false);
  });

  it('refuses a second medication dose within 60 minutes when user cancels safety prompt', () => {
    localStorage.setItem(KEYS.medications, JSON.stringify([{ id: 'm1', person: 'Abriana', name: 'Vitamin D', dosage: '1000 IU', frequency: 'Daily' }]));
    localStorage.setItem(KEYS.medDoses, JSON.stringify([{ id: 'd1', medicationId: 'm1', medicationName: 'Vitamin D', person: 'Abriana', dosage: '1000 IU', givenBy: 'Michael', timestamp: Date.now() - 10 * 60000 }]));
    const moment = buildSmartStack(
      baseSignals({ medications: [{ id: 'm1', person: 'Abriana', name: 'Vitamin D', dosage: '1000 IU', frequency: 'Daily' }] })
    ).moments[0];
    const confirmDoubleDose = vi.fn(() => false);
    const res = executeStackMomentAction(moment, {
      memberId: 'u1',
      memberName: 'Michael',
      householdMembers: [],
      confirmDoubleDose,
    });
    expect(res.ok).toBe(false);
    expect(confirmDoubleDose).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(KEYS.medDoses) || '[]')).toHaveLength(1);
  });

  it('logs a pet meal and enforces the 2-hour double-feed guard', () => {
    localStorage.setItem(FAMILY_PETS_KEY, JSON.stringify([{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }]));
    localStorage.setItem(PET_FEEDINGS_KEY, JSON.stringify([]));
    const moment = buildSmartStack(
      baseSignals({
        now: new Date(2027, 0, 2, 7, 30),
        pets: [{ id: 'p1', name: 'Barnaby', species: 'dog', avatar: '🐶', feedTimes: ['breakfast', 'dinner'] }],
      })
    ).moments[0];
    const first = executeStackMomentAction(moment, { memberId: 'u1', memberName: 'Michael', householdMembers: [] });
    expect(first.ok).toBe(true);
    const second = executeStackMomentAction(moment, { memberId: 'u1', memberName: 'Michael', householdMembers: [] });
    expect(second.ok).toBe(false);
  });

  it('feeds a household member pet when FAMILY_PETS_KEY is empty without seeding demo pets', () => {
    const moment = buildSmartStack(
      baseSignals({
        now: new Date(2027, 0, 2, 7, 30),
        pets: [{ id: 'pet-lucy', name: 'Lucy', species: 'dog', avatar: '🐾', feedTimes: ['breakfast', 'dinner'] }],
      })
    ).moments[0];
    const res = executeStackMomentAction(moment, {
      memberId: 'u1',
      memberName: 'Michael',
      householdMembers: [{ id: 'pet-lucy', name: 'Lucy', role: 'pet' }],
    });
    expect(res.ok).toBe(true);
    const savedPets = JSON.parse(localStorage.getItem(FAMILY_PETS_KEY) || '[]');
    expect(savedPets.map((p: any) => p.name)).toEqual(['Lucy']);
  });
});
