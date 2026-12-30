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
const DEVICE_KEYS = /^(arcade_|familyos_kid_journal_|sync_|gemini_daily_count$)/;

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

it.each(SCREENS)('%s reads only lists that the database lets a child read', async (label) => {
  const getItem = vi.spyOn(Storage.prototype, 'getItem');
  await renderEl(h, createElement(KidsWorldShell, { onExitKidMode: () => {} }));
  const before = new Set<Element>(buttons());
  await click(activities().find((b) => b.textContent?.includes(label)));
  const inside = buttons().filter((b) => !before.has(b));
  expect(inside.length, 'the screen opened').toBeGreaterThan(0);
  for (const button of inside) {
    if (button.isConnected && !button.disabled) await click(button);
  }
  const read = new Set(getItem.mock.calls.map(([key]) => key).filter((key) => !DEVICE_KEYS.test(key)));
  expect(read.size).toBeGreaterThan(0);
  expect([...read].filter((key) => !CHILD_READABLE_KEYS.has(key))).toEqual([]);
});
