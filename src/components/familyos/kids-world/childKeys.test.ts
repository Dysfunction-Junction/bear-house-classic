// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KidsWorldShell } from './KidsWorldShell';
import { CHILD_READABLE_KEYS } from '@/lib/childKeys';
import { click, renderEl, setupHarness, teardownHarness, type Harness } from '@/test/renderHarness';

const CHILD = { id: 'k1', name: 'Kid One', role: 'child' };

vi.mock('@/contexts/AppContext', () => ({
  useAppContext: () => ({ currentUser: CHILD, currentRole: 'child', householdMembers: [CHILD, { id: 'u1', name: 'Parent', role: 'admin' }] }),
}));

// Kept on the device and never uploaded.
const DEVICE_KEYS = /^(arcade_|familyos_kid_journal_|sync_|gemini_daily_count$|sb-.+-auth-token$)/;

const SCREENS = ['Prize Wheel', 'Dress Up', 'Adventure', 'My Room', 'Arcade', 'Routines', 'Homework', 'Feed Pets', 'Ask Hermes', 'Bedtime'];

const buttons = () => [...document.querySelectorAll('button')];
const activities = () => [...document.querySelectorAll('[aria-label="Kids World activities"] button')];

let h: Harness;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no network in this test')));
  h = setupHarness();
});
afterEach(async () => { await teardownHarness(h); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('knows every Kids World screen', async () => {
  await renderEl(h, createElement(KidsWorldShell, { onExitKidMode: () => {} }));
  expect(activities()).toHaveLength(SCREENS.length);
});

/** Opens one screen and clicks each of its buttons, opening it again when a click closed it. */
async function useScreen(label: string, afterClick: () => void = () => {}) {
  await renderEl(h, createElement(KidsWorldShell, { onExitKidMode: () => {} }));
  const shell = new Set<Element>(buttons());
  const inside = () => buttons().filter((b) => !shell.has(b));
  const open = () => click(activities().find((b) => b.textContent?.includes(label)));
  await open();
  expect(inside().length, 'the screen opened').toBeGreaterThan(0);
  afterClick();
  for (let i = 0; i < Math.max(inside().length, 1) && i < 60; i++) {
    if (!inside().length) await open();
    const button = inside()[i];
    if (button && !button.disabled) await click(button);
    afterClick();
    if (!inside().length) await open();
  }
}

it.each(SCREENS)('%s never shows a reminder meant for adults', async (label) => {
  localStorage.setItem('household_tasks', JSON.stringify([
    { id: 't0', text: 'CHILD-CHORE', completed: false, person: CHILD.name },
    { id: 't1', text: 'ADULT-BILL', completed: false, source: 'daily-brain', person: CHILD.name },
    { id: 't2', text: 'ADULT-EMAIL', completed: false, source: 'daily-brain-gmail', person: CHILD.name },
    { id: 't3', text: 'ADULT-HERMES', completed: false, source: 'hermes', visibility: 'parents', person: CHILD.name },
  ]));
  let choreSeen = false;
  await useScreen(label, () => {
    choreSeen ||= document.body.innerHTML.includes('CHILD-CHORE');
    expect(document.body.innerHTML.match(/ADULT-\w+/g) ?? []).toEqual([]);
  });
  // Proves that the clicks reach the chore list.
  if (label === 'Adventure') expect(choreSeen).toBe(true);
});

it.each(SCREENS)('%s reads only lists that the database lets a child read', async (label) => {
  const getItem = vi.spyOn(Storage.prototype, 'getItem');
  await useScreen(label);
  const read = new Set(getItem.mock.calls.map(([key]) => key).filter((key) => !DEVICE_KEYS.test(key)));
  expect(read.size).toBeGreaterThan(0);
  expect([...read].filter((key) => !CHILD_READABLE_KEYS.has(key))).toEqual([]);
});
