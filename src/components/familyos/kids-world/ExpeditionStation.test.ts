// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExpeditionStation } from './ExpeditionStation';
import { getProfileForMember } from '@/lib/monsterDenData';
import { click, renderEl, setupHarness, teardownHarness, type Harness } from '@/test/renderHarness';

vi.mock('@/lib/monsterDenAudio', () => ({ monsterAudio: { playSound: vi.fn() } }));

const TASKS = [
  { id: 't1', text: 'Feed the dog', completed: false },
  { id: 't2', text: 'Pay Electric', completed: false, source: 'daily-brain' },
  { id: 't3', text: 'Email subject', completed: false, source: 'daily-brain-gmail' },
];

let h: Harness;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no network in this test')));
  localStorage.setItem('household_tasks', JSON.stringify(TASKS));
  h = setupHarness();
});
afterEach(async () => { await teardownHarness(h); vi.unstubAllGlobals(); });

it('hides the reminders meant for adults, and keeps them in the saved list', async () => {
  await renderEl(h, createElement(ExpeditionStation, {
    isOpen: true, onClose: () => {}, profile: getProfileForMember('kid-1'), onProfileUpdated: () => {},
  }));
  const buttons = () => [...document.querySelectorAll('button')];
  // Opens each tab until the chore list is on screen.
  for (const button of buttons()) {
    if (document.body.textContent?.includes('Feed the dog')) break;
    if (/fuel|chore/i.test(button.textContent || '')) await click(button);
  }
  expect(document.body.textContent).toContain('Feed the dog');
  expect(document.body.textContent).not.toMatch(/Electric|Email subject/);

  await click(document.querySelector('[title^="Tap to complete chore"]'));
  const saved = JSON.parse(localStorage.getItem('household_tasks') || '[]');
  expect(saved.map((t: { id: string; completed: boolean }) => [t.id, t.completed])).toEqual([['t1', true], ['t2', false], ['t3', false]]);
});
