import { beforeEach, describe, expect, it, vi } from 'vitest';

const dbGetHouseholdMembersByHouseholdId = vi.fn();
const dbGetHouseholdMemory = vi.fn();
const dbGet = vi.fn();
vi.mock('./_db.js', () => ({
  dbGet: (...args: unknown[]) => dbGet(...args),
  dbGetHouseholdMembersByHouseholdId: (...args: unknown[]) => dbGetHouseholdMembersByHouseholdId(...args),
  dbGetHouseholdMemory: (...args: unknown[]) => dbGetHouseholdMemory(...args),
}));

import { CHILD_READABLE_KEYS } from '../src/lib/childKeys.js';
import { buildHermesContext, buildCapabilityManifest, formatHermesSnapshot, normalizeSurfaceLine } from './_hermesContext.js';

const base = {
  householdId: 'house-1',
  callerRole: 'admin',
  canControlDevices: true,
  surface: 'floating-chat',
  enableTools: true,
  neutralMode: false,
  modelId: 'claude-sonnet-5-5',
};

describe('buildHermesContext', () => {
  beforeEach(() => {
    dbGet.mockReset().mockResolvedValue(null);
    dbGetHouseholdMembersByHouseholdId.mockReset().mockResolvedValue([
      { id: 'member-1', name: 'Lucy', role: 'pet' },
    ]);
    dbGetHouseholdMemory.mockReset().mockResolvedValue([
      { id: 'memory-1', text: 'Lucy prefers her blue leash.', source: 'manual', created_at: '2026-01-01' },
    ]);
  });

  it('builds a server snapshot for fresh clients and excludes past appointments', async () => {
    dbGet.mockImplementation(async (key: string) => ({
      household_tasks: [
        ...Array.from({ length: 23 }, (_, i) => ({ id: `t${i}`, text: `Task ${i}`, priority: i < 9 ? 'High' : 'Low' })),
      ],
      familyos_shopping: [{ name: 'Apples', quantity: 2 }],
      familyos_appointments: [
        { date: '2000-10-20', person: 'Lucy', title: 'Old visit' },
        { date: '2099-10-22', person: 'Lucy', title: 'Upcoming visit' },
      ],
      family_promises: [],
    } as Record<string, unknown>)[key] ?? null);
    const context = await buildHermesContext({ ...base, clientSnapshot: undefined });
    expect(context.system).toContain('OPEN TASKS (23 total');
    expect(context.system).toContain('Apples ×2');
    expect(context.system).toContain('Upcoming visit');
    expect(context.system).not.toContain('Old visit');
    expect(dbGet).toHaveBeenCalledTimes(11);
  });

  it('reports hidden low-priority tasks honestly in a server snapshot', () => {
    const snapshot = formatHermesSnapshot({
      tasks: [
        ...Array.from({ length: 23 }, (_, i) => ({ id: `t${i}`, text: `Task ${i}`, priority: i < 9 ? 'High' : i < 14 ? 'Medium' : 'Low' })),
      ],
    }, new Date('2026-10-21T12:00:00Z'));
    expect(snapshot).toContain('OPEN TASKS (23 total, showing 23)');
    expect(snapshot).toContain('Task 22');
  });

  it('builds household identity, roster, memory, and a manifest from executable tools', async () => {
    const context = await buildHermesContext({ ...base, clientSnapshot: 'LIVE DATA\nshopping: apples' });
    expect(context.system).toContain('You are speaking through: floating-chat.');
    expect(context.system).toContain('Lucy (pet)');
    expect(context.system).toContain('Lucy prefers her blue leash.');
    expect(context.system).toContain('shopping: apples');
    expect(context.tools.map((tool) => tool.name)).toContain('updateMemory');
    expect(context.tools.map((tool) => tool.name)).not.toContain('queryTriad');
    expect(context.system).toContain('- updateMemory:');
  });

  it('answers surface and app-map questions from generated self-knowledge', async () => {
    const context = await buildHermesContext({ ...base, clientSnapshot: 'LIVE DATA\nshopping: apples' });
    expect(context.system).toMatch(/floating Hermes button on signed-in pages/i);
    expect(context.system).toContain('Hermes Copilot AI [hermes-chat; Floating button + Bento card + Directory; data: household_memory (table); Hermes: read-write]');
    expect(context.system).toContain('this household');
  });

  it('differs between household surfaces only by the generated surface line', async () => {
    const snapshot = 'LIVE DATA\nshopping: apples';
    const floating = await buildHermesContext({ ...base, surface: 'floating-chat', clientSnapshot: snapshot });
    const bento = await buildHermesContext({ ...base, surface: 'bento-copilot', clientSnapshot: snapshot });
    expect(normalizeSurfaceLine(floating.system)).toBe(normalizeSurfaceLine(bento.system));
  });

  it('keeps the sealed Monster persona isolated and does not query household data', async () => {
    const context = await buildHermesContext({
      ...base,
      surface: 'kids-monster',
      sealedPersona: 'Verified Monster Translator persona',
      clientSnapshot: 'MUST NOT APPEAR',
      enableTools: true,
    });
    expect(context.system).toBe('Verified Monster Translator persona');
    expect(context.tools).toEqual([]);
    expect(context.memoryCount).toBe(0);
    expect(dbGetHouseholdMembersByHouseholdId).not.toHaveBeenCalled();
    expect(dbGetHouseholdMemory).not.toHaveBeenCalled();
  });

  it('keeps memory and admin-only tools out of child contexts', async () => {
    const context = await buildHermesContext({ ...base, callerRole: 'child', clientSnapshot: 'FINANCE: $900; BILLS UNPAID: rent' });
    expect(context.system).toContain('Child Safety Persona Active');
    expect(context.system).toContain('one or two simple ideas in plain sentences');
    expect(context.system).toContain('no markdown lists');
    expect(context.system).not.toContain('$900');
    expect(context.system).toContain('FINANCE: not available to this account');
    expect(context.memoryCount).toBe(0);
    expect(context.tools.map((tool) => tool.name)).not.toContain('updateMemory');
    expect(context.tools.map((tool) => tool.name)).not.toContain('notifyPerson');
  });

  it.each([
    ['admin', false, undefined, true],
    ['superadmin', false, undefined, true],
    ['pet', true, undefined, true],
    ['pet', false, undefined, false],
    ['child', true, undefined, false],
    ['admin', true, 'child', false],
  ] as const)('smart-home tools: role %s, device permission %s, requested role %s, offered %s', async (callerRole, canControlDevices, requestedRole, offered) => {
    const context = await buildHermesContext({ ...base, callerRole, canControlDevices, requestedRole });
    const names = context.tools.map((tool) => tool.name);
    expect(names.includes('controlDevice')).toBe(offered);
    expect(names.includes('discoverSmartHome')).toBe(offered);
  });

  it('keeps neutral co-parent mode BIFF-only with no wit or preamble', async () => {
    const context = await buildHermesContext({ ...base, neutralMode: true, clientSnapshot: 'LIVE DATA' });
    expect(context.system).toContain('[Hermes Neutral Co-Parent Mode Active]');
    expect(context.system).toContain('BIFF');
    expect(context.system).toContain('do not take sides or use wit');
    expect(context.system).toContain('ONLY the ready-to-send message text');
  });

  it('keeps surface parity after normalizing the surface identity line', async () => {
    const a = await buildHermesContext({ ...base, surface: 'floating-chat' });
    const b = await buildHermesContext({ ...base, surface: 'bento-copilot' });
    const normalizeSurfaceLine = (system: string) => system.replace(/You are speaking through: [^\n]+\./, 'You are speaking through: SURFACE.');
    expect(normalizeSurfaceLine(a.system)).toBe(normalizeSurfaceLine(b.system));
  });

  it('reports no action tools in the capability manifest when the tool list is empty', () => {
    expect(buildCapabilityManifest([])).toBe(
      '═══ YOUR CAPABILITIES ═══\nYou have no action tools on this surface. You may answer using only the context above and must never claim to have performed an action.',
    );
  });

  it('sorts upcoming appointments by date and lists open promises in a server snapshot', () => {
    const snapshot = formatHermesSnapshot({
      appointments: [
        { date: '2099-10-22', person: 'Dad', title: 'Dentist' },
        { date: '2099-10-20', person: 'Mum', title: 'School pickup' },
      ],
      promises: [
        { person: 'Dad', text: 'Fix the fence' },
        { person: 'Mum', text: 'Call the vet', completed: true },
      ],
    }, new Date('2026-10-21T12:00:00Z'));
    const apptLine = snapshot.split('\n').find((line) => line.startsWith('APPOINTMENTS'));
    expect(apptLine).toBe('APPOINTMENTS (2 upcoming shown): Mum: School pickup (2099-10-20) | Dad: Dentist (2099-10-22)');
    const promiseLine = snapshot.split('\n').find((line) => line.startsWith('OPEN PROMISES'));
    expect(promiseLine).toBe('OPEN PROMISES (1 total, showing 1): Dad: "Fix the fence"');
  });

  it('reads the admin viewer\'s own private items back, even with a client snapshot', async () => {
    dbGet.mockImplementation(async (key: string) => (
      key === 'household_tasks:owner:member-1'
        ? [{ id: 'p1', text: 'Buy the ring', visibility: 'owner', ownerMemberId: 'member-1' }]
        : null
    ));
    const context = await buildHermesContext({ ...base, viewerMemberId: 'member-1', clientSnapshot: 'LIVE DATA\nshopping: apples' });
    expect(context.system).toContain('THIS PERSON\'S PRIVATE ITEMS');
    expect(context.system).toContain('Buy the ring');
    expect(dbGet).toHaveBeenCalledWith('household_tasks:owner:member-1', 'house-1');
    const requestedKeys = dbGet.mock.calls.map((call) => String(call[0]));
    expect(requestedKeys.filter((key) => key.includes(':owner:')).every((key) => key.endsWith(':owner:member-1'))).toBe(true);
  });

  it('never loads private items for a child viewer', async () => {
    const context = await buildHermesContext({ ...base, callerRole: 'child', viewerMemberId: 'member-1', clientSnapshot: 'LIVE DATA' });
    expect(context.system).not.toContain('PRIVATE ITEMS');
    const requestedKeys = dbGet.mock.calls.map((call) => String(call[0]));
    expect(requestedKeys.some((key) => key.includes(':owner:'))).toBe(false);
  });

  it('loads members, memory, and the server snapshot when no client snapshot is supplied', async () => {
    const context = await buildHermesContext({ ...base, clientSnapshot: undefined });
    expect(context.system).toContain('Lucy (pet)');
    expect(context.system).toContain('Lucy prefers her blue leash.');
    expect(context.memoryCount).toBe(1);
    // No client snapshot → the server snapshot was loaded from the DB.
    expect(dbGet).toHaveBeenCalledTimes(11);
  });

  it('keeps the money-free server snapshot and finance/988 guidance for child callers without a client snapshot', async () => {
    const context = await buildHermesContext({ ...base, callerRole: 'child', clientSnapshot: undefined });
    expect(context.system).toContain('FINANCE: not available to this account');
    expect(context.system).toContain('cannot access bills or household finances on a child account');
    expect(context.system).toContain('988');
    expect(dbGet.mock.calls.some((call) => call[0] === 'familyos_bills')).toBe(false);
  });

  describe('a login that is not an adult', () => {
    const ADULT_LISTS = ['familyos_shopping', 'familyos_appointments', 'family_promises', 'familyos_meals', 'familyos_bills', 'familyos_pantry', 'familyos_activities_kids', 'familyos_cars', 'familyos_home_maintenance'];

    beforeEach(() => {
      dbGet.mockImplementation(async (key: string) => ({
        household_tasks: [
          { id: 't1', text: 'Feed the dog', person: 'Sam' },
          { id: 't2', text: 'Pay SECRET-BILL', person: 'General', source: 'daily-brain' },
          { id: 't3', text: 'SECRET-EMAIL subject', person: 'Dad', source: 'daily-brain-gmail' },
          { id: 't4', text: 'SECRET-PARENTS item', person: 'Dad', source: 'hermes', visibility: 'parents' },
        ],
        household_adult_tasks: [{ id: 't5', text: 'SECRET-ADULT-LIST', person: 'General', source: 'daily-brain' }],
        familyos_homework: [{ kid: 'Sam', subject: 'Maths', task: 'Page 12' }],
        familyos_routines: [{ title: 'Morning', steps: [{ title: 'Brush teeth' }] }],
        quality_activities: [{ person: 'Sam', name: 'Bike ride' }],
      } as Record<string, unknown>)[key] ?? [{ name: 'SECRET-ROW', title: 'SECRET-ROW', text: 'SECRET-ROW', kid: 'Sam' }]);
    });

    it.each([
      ['a child', { callerRole: 'child' }],
      ['a pet', { callerRole: 'pet' }],
      ['an adult account in a child mode', { callerRole: 'admin', requestedRole: 'child' }],
    ])('%s gets only the lists the child screens use', async (_who, who) => {
      const context = await buildHermesContext({ ...base, ...who, clientSnapshot: 'SHOPPING: SECRET-CLIENT' });
      for (const shown of ['Feed the dog', 'Page 12', 'Brush teeth', 'Bike ride']) expect(context.system).toContain(shown);
      expect(context.system).not.toContain('SECRET');
      expect(context.system).toContain('SHOPPING, APPOINTMENTS, PROMISES, MEALS, PANTRY: not available to this account');
      expect(context.system).not.toContain('WEEK MEALS');
      expect(context.system).not.toMatch(/planMeals|saveHouseholdBatch|addShopping|updateBill/);
      const keys = dbGet.mock.calls.map((call) => String(call[0]));
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((key) => !CHILD_READABLE_KEYS.has(key))).toEqual([]);
      expect(keys.filter((key) => ADULT_LISTS.includes(key))).toEqual([]);
      const lookup = context.tools.find((tool) => tool.name === 'queryHousehold');
      expect((lookup?.input_schema.properties as any).domain.enum.sort()).toEqual(['activities', 'homework', 'routines', 'tasks']);
    });

    it('an adult still sees every list and the automatic reminders', async () => {
      const context = await buildHermesContext({ ...base, clientSnapshot: undefined });
      expect(context.system).toContain('Pay SECRET-BILL');
      expect(context.system).toContain('SECRET-ADULT-LIST');
      expect(context.system).toContain('Feed the dog');
      expect(context.system).toContain('WEEK MEALS');
      expect(context.system).toContain('BILLS UNPAID: (1 total');
      expect(context.tools.map((tool) => tool.name)).toContain('addShopping');
    });
  });

  it('includes queryHousehold lookup and immediate planMeals rules for admin contexts', async () => {
    const context = await buildHermesContext({ ...base, clientSnapshot: 'LIVE DATA' });
    expect(context.system).toContain('call queryHousehold with the matching domain');
    expect(context.system).toContain('call planMeals immediately with ingredients and shop:true instead of asking them to list recipes first');
  });
});
