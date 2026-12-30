import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./householdAuth', () => ({ authedFetch: vi.fn(), getAccessToken: vi.fn() }));
vi.mock('./sync', () => ({ pushToCloud: vi.fn(async () => true) }));

import { ADULT_TASKS_KEY, CHILD_READABLE_KEYS, CHILD_WRITABLE_KEYS } from './childKeys';
import { KEYS, isTaskUpdate, loadTasks, saveTasks } from './familyos';
import { pushToCloud } from './sync';
import { MERGEABLE_ARRAY_KEYS } from './syncMerge';

const chore = { id: 'c1', text: 'Feed the dog' };
const bill = { id: 'b1', text: 'Pay Electric', source: 'daily-brain' };
const store = new Map<string, string>();
const put = (key: string, value: unknown) => store.set(key, JSON.stringify(value));
const pushes = () => vi.mocked(pushToCloud).mock.calls;

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

describe('chores in two lists', () => {
  it('shows an adult both lists, and a chore that is in both once', () => {
    put(KEYS.tasks, [bill, chore]);
    put(ADULT_TASKS_KEY, [{ ...bill, completed: true }]);
    expect(loadTasks()).toEqual([{ ...bill, completed: true }, chore]);
  });

  it('saves each chore to its own list, and only the list that changed', () => {
    put(KEYS.tasks, [chore]);
    put(ADULT_TASKS_KEY, [bill]);
    saveTasks(loadTasks().map((task) => (task.id === 'b1' ? { ...task, completed: true } : task)));
    expect(pushes()).toEqual([[ADULT_TASKS_KEY, [{ ...bill, completed: true }]]]);
    vi.clearAllMocks();
    saveTasks([{ id: 'c2', text: 'New' }, ...loadTasks()]);
    expect(pushes()).toEqual([[KEYS.tasks, [{ id: 'c2', text: 'New' }, chore]]]);
  });

  it('deletes a chore from the list it is in', () => {
    put(KEYS.tasks, [chore]);
    put(ADULT_TASKS_KEY, [bill]);
    saveTasks([chore]);
    expect(pushes()).toEqual([[ADULT_TASKS_KEY, []]]);
  });

  it('leaves the split to the server when this device does not hold the adults list', () => {
    put(KEYS.tasks, [bill, chore]);
    saveTasks(loadTasks());
    expect(pushes()).toEqual([[KEYS.tasks, [bill, chore]]]);
    expect(store.has(ADULT_TASKS_KEY)).toBe(false);
  });

  it('refreshes screens for a change in either list', () => {
    expect([KEYS.tasks, ADULT_TASKS_KEY, '*', 'familyos_bills'].map(isTaskUpdate)).toEqual([true, true, true, false]);
  });

  it('keeps the adults list from a child, and merges it like the shared one', () => {
    expect(CHILD_READABLE_KEYS.has(ADULT_TASKS_KEY) || CHILD_WRITABLE_KEYS.has(ADULT_TASKS_KEY)).toBe(false);
    expect(MERGEABLE_ARRAY_KEYS.has(ADULT_TASKS_KEY)).toBe(true);
  });
});

// Saving a list from loadTasks with saveJSON would put the adults' chores in the shared list.
it('no file loads both lists and saves only the shared one', () => {
  const root = resolve(import.meta.dirname, '..');
  const files = (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith('familyos.ts'))
    .map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
  const savesShared = files.filter(({ text }) => /saveJSON\(\s*(KEYS\.tasks|'household_tasks')/.test(text));
  expect(savesShared.length).toBeGreaterThan(0);
  expect(savesShared.filter(({ text }) => text.includes('loadTasks')).map(({ file }) => file)).toEqual([]);
});
