import { describe, it, expect, vi } from 'vitest';
import { executeServerQueryHousehold } from './_hermesQuery';

const adminCaller = { householdId: 'hh-1', memberId: 'm-admin', role: 'admin' };
const childCaller = { householdId: 'hh-1', memberId: 'm-child', role: 'child' };

describe('executeServerQueryHousehold', () => {
  it('denies bills for child callers', async () => {
    const getKey = vi.fn();
    const res = await executeServerQueryHousehold(childCaller, { domain: 'bills' }, { getKey });
    expect(res.ok).toBe(false);
    expect(res.result).toBe('Bills are not available to this account.');
    expect(getKey).not.toHaveBeenCalled();
  });

  it.each(['shopping', 'meals', 'pantry', 'bills', 'appointments', 'promises', 'cars', 'homeMaintenance', 'private'])(
    'refuses %s to a child without reading it',
    async (domain) => {
      const getKey = vi.fn().mockResolvedValue([{ id: 'x', name: 'SECRET' }]);
      const res = await executeServerQueryHousehold(childCaller, { domain }, { getKey });
      expect(res.ok).toBe(false);
      expect(`${res.result} ${res.modelSummary}`).not.toContain('SECRET');
      expect(getKey).not.toHaveBeenCalled();
    },
  );

  it('answers a child about chores, without the reminders meant for adults', async () => {
    const getKey = vi.fn().mockResolvedValue([
      { id: 't1', text: 'Feed the dog' },
      { id: 't2', text: 'Pay Electric', source: 'daily-brain' },
      { id: 't3', text: 'Email subject', source: 'daily-brain-gmail' },
    ]);
    const forChild = await executeServerQueryHousehold(childCaller, { domain: 'tasks' }, { getKey });
    expect(forChild.result).toBe('Checked tasks (1 item).');
    expect(forChild.modelSummary).toContain('Feed the dog');
    expect(forChild.modelSummary).not.toMatch(/Electric|Email/);
    expect(getKey.mock.calls.map((call) => call[0])).toEqual(['household_tasks']);
  });

  it('answers an adult from both chore lists', async () => {
    const getKey = vi.fn().mockImplementation(async (key: string) => ({
      household_tasks: [{ id: 't1', text: 'Feed the dog' }],
      household_adult_tasks: [{ id: 't2', text: 'Pay Electric', source: 'daily-brain' }],
    } as Record<string, unknown>)[key]);
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'tasks' }, { getKey });
    expect(res.result).toBe('Checked tasks (2 items).');
    expect(res.modelSummary).toMatch(/Pay Electric[\s\S]*Feed the dog/);
  });

  it('lists open chores before finished ones, so the limit does not hide them', async () => {
    const done = Array.from({ length: 60 }, (_, i) => ({ id: `d${i}`, text: `Old bill ${i}`, completed: true }));
    const getKey = vi.fn().mockImplementation(async (key: string) => (key === 'household_adult_tasks'
      ? [...done, { id: 'n1', text: 'Pay Electric' }]
      : [{ id: 't1', text: 'Feed the dog' }]));
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'tasks' }, { getKey });
    expect(res.modelSummary).toMatch(/items\]:\n- Pay Electric\n- Feed the dog\n- Old bill 0/);
  });

  it('allows bills for admin callers and filters foreign owner items', async () => {
    const getKey = vi.fn().mockResolvedValue([
      { id: 'b1', name: 'Electric', amount: 120 },
      { id: 'b2', name: 'Secret', visibility: 'owner', ownerMemberId: 'other-member' },
    ]);
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'bills' }, { getKey });
    expect(res.ok).toBe(true);
    expect(res.modelSummary).toContain('Electric');
    expect(res.modelSummary).not.toContain('Secret');
  });

  it('denies private domain for child callers', async () => {
    const getKey = vi.fn();
    const res = await executeServerQueryHousehold(childCaller, { domain: 'private' }, { getKey });
    expect(res.ok).toBe(false);
    expect(res.result).toBe('Only adults can view private items.');
    expect(getKey).not.toHaveBeenCalled();
  });

  it('reads only the caller own private rows for private domain', async () => {
    const getKey = vi.fn().mockImplementation(async (key: string) => {
      if (key === 'household_tasks:owner:m-admin') {
        return [
          { id: 'p1', text: 'Buy gift' },
          { id: 'p2', text: 'Done task', completed: true },
        ];
      }
      return [];
    });
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'private' }, { getKey });
    expect(res.ok).toBe(true);
    expect(res.modelSummary).toContain('Buy gift');
    expect(res.modelSummary).not.toContain('Done task');
    expect(getKey).toHaveBeenCalledWith('household_tasks:owner:m-admin', 'hh-1');
  });

  it('caps shared domain output at 40 items', async () => {
    const many = Array.from({ length: 55 }, (_, i) => ({ id: `s-${i}`, name: `Item ${i}` }));
    const getKey = vi.fn().mockResolvedValue(many);
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'shopping' }, { getKey });
    expect(res.ok).toBe(true);
    expect(res.modelSummary).toContain('Item 0');
    expect(res.modelSummary).toContain('Item 39');
    expect(res.modelSummary).not.toContain('Item 40');
  });

  it('rejects unknown domains cleanly', async () => {
    const res = await executeServerQueryHousehold(adminCaller, { domain: 'unknown_xyz' });
    expect(res.ok).toBe(false);
    expect(res.result).toContain('Unknown household domain');
  });

  it('reads familyos_cars and familyos_home_maintenance', async () => {
    const getKey = vi.fn().mockImplementation(async (key: string) => {
      if (key === 'familyos_cars') return [{ id: 'c1', year: 2020, make: 'Subaru', model: 'Outback' }];
      if (key === 'familyos_home_maintenance') return [{ id: 'h1', name: 'Replace HVAC filter' }];
      return [];
    });
    const carsRes = await executeServerQueryHousehold(adminCaller, { domain: 'cars' }, { getKey });
    expect(carsRes.ok).toBe(true);
    expect(carsRes.modelSummary).toContain('2020 Subaru Outback');
    expect(getKey).toHaveBeenCalledWith('familyos_cars', 'hh-1');

    const homeRes = await executeServerQueryHousehold(adminCaller, { domain: 'homeMaintenance' }, { getKey });
    expect(homeRes.ok).toBe(true);
    expect(homeRes.modelSummary).toContain('Replace HVAC filter');
    expect(getKey).toHaveBeenCalledWith('familyos_home_maintenance', 'hh-1');
  });
});
