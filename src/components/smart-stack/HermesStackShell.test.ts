// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HermesStackShell } from './HermesStackShell';
import { BentoGridProvider } from '@/components/bento/BentoGridContext';
import { OPEN_HERMES_EVENT } from '@/lib/smartStack';
import { KEYS } from '@/lib/familyos';
import {
  buttonByText,
  click,
  hasButton,
  renderEl,
  setupHarness,
  teardownHarness,
  typeInto,
  type Harness,
} from '@/test/renderHarness';

const deps = vi.hoisted(() => ({
  role: 'admin' as string | null,
  custodyEnabled: false,
  onSwitchToGrid: vi.fn(),
  onOpenBattery: vi.fn(),
}));

vi.mock('@/contexts/AppContext', () => ({
  useAppContext: () => ({
    currentUser: { id: 'u1', name: 'Michael', color: 'indigo' },
    currentRole: deps.role,
    householdMembers: [
      { id: 'u1', name: 'Michael', role: 'admin' },
      { id: 'k1', name: 'Abriana', role: 'child' },
    ],
    householdId: 'house-1',
    subscriptionStatus: 'active',
    bypassBilling: false,
    voiceUnlocked: false,
  }),
}));
vi.mock('@/lib/featureFlags', () => ({
  useFeatureFlag: (key: string) => (key === 'custody_calendar' ? deps.custodyEnabled : false),
}));
vi.mock('@/lib/voice', () => ({
  getVoiceProvider: () => ({ supported: false }),
}));
vi.mock('@/lib/confetti', () => ({ triggerConfetti: vi.fn() }));
vi.mock('@/components/bento/BentoModuleModals', () => ({
  BentoModuleModals: () => createElement('div', null, 'Module modals stub'),
}));

let h: Harness;

function seedTasks() {
  localStorage.setItem(
    KEYS.tasks,
    JSON.stringify([
      { id: 't1', text: 'Unload dishwasher', person: 'Michael', priority: 'High', completed: false, createdAt: 1 },
      { id: 't2', text: 'Fold laundry', person: 'Michael', priority: 'Low', completed: false, createdAt: 2 },
    ])
  );
  localStorage.setItem(
    'familyos_bills',
    JSON.stringify([{ id: 'b1', name: 'Electric', amount: 142.5, paid: false, dueDate: '2027-01-10' }])
  );
  localStorage.setItem(
    'familyos_shopping',
    JSON.stringify([{ id: 's1', name: 'Milk', completed: false }])
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  deps.role = 'admin';
  deps.custodyEnabled = false;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }))));
  h = setupHarness();
});

afterEach(async () => {
  await teardownHarness(h);
  vi.restoreAllMocks();
});

function renderShell() {
  return renderEl(
    h,
    createElement(
      BentoGridProvider,
      null,
      createElement(HermesStackShell, {
        onSwitchToGrid: deps.onSwitchToGrid,
        onOpenBattery: deps.onOpenBattery,
        batteryLevel: 'medium',
      })
    )
  );
}

describe('HermesStackShell', () => {
  it('renders the Hermes whisper, active card, peeking card, hubs, and composer', async () => {
    seedTasks();
    await renderShell();
    expect(h.host.textContent).toContain('Hermes');
    expect(h.host.textContent).toContain('Right Now');
    expect(h.host.textContent).toContain('Unload dishwasher');
    expect(h.host.textContent).toContain('Up next:');
    expect(hasButton(h.host, 'Kitchen')).toBe(true);
    expect(hasButton(h.host, 'Money')).toBe(true);
    expect(h.host.querySelector('input[placeholder="Tell Hermes anything…"]')).not.toBeNull();
  });

  it('completes a task, advances the stack, and restores it on Undo', async () => {
    seedTasks();
    await renderShell();
    await click(buttonByText(h.host, 'Done ✓'));
    expect(JSON.parse(localStorage.getItem(KEYS.tasks) || '[]').find((t: any) => t.id === 't1').completed).toBe(true);
    expect(h.host.textContent).toContain('Done: Unload dishwasher');
    await click(buttonByText(h.host, 'Undo'));
    expect(JSON.parse(localStorage.getItem(KEYS.tasks) || '[]').find((t: any) => t.id === 't1').completed).toBe(false);
    expect(h.host.textContent).toContain('Unload dishwasher');
  });

  it('rotates the active card to the back on Later and pulls peek card forward on click', async () => {
    seedTasks();
    await renderShell();
    const initialTitle = h.host.querySelector('h2')?.textContent;
    expect(initialTitle).toBe('Unload dishwasher');
    await click(buttonByText(h.host, 'Later →'));
    expect(h.host.querySelector('h2')?.textContent).not.toBe('Unload dishwasher');
    const peekBtn = Array.from(h.host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Up next:')
    );
    const peekText = peekBtn?.textContent || '';
    await click(peekBtn);
    expect(peekText).toContain(h.host.querySelector('h2')?.textContent || 'NOMATCH');
  });

  it('omits Money hub and bill cards from DOM for non-admins', async () => {
    seedTasks();
    deps.role = 'child';
    await renderShell();
    expect(hasButton(h.host, 'Money')).toBe(false);
    expect(h.host.textContent).not.toContain('Electric');
  });

  it('dispatches familyos:open-hermes when submitting the bottom composer', async () => {
    seedTasks();
    const listener = vi.fn();
    window.addEventListener(OPEN_HERMES_EVENT, listener);
    try {
      await renderShell();
      const input = h.host.querySelector('input[placeholder="Tell Hermes anything…"]') as HTMLInputElement;
      await typeInto(input, 'What is for dinner?');
      await click(buttonByText(h.host, 'Send'));
      expect(listener).toHaveBeenCalledOnce();
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ prompt: 'What is for dinner?' });
    } finally {
      window.removeEventListener(OPEN_HERMES_EVENT, listener);
    }
  });

  it('calls onSwitchToGrid from All Cards and opens Battery modal callback', async () => {
    seedTasks();
    await renderShell();
    await click(buttonByText(h.host, 'All Cards'));
    expect(deps.onSwitchToGrid).toHaveBeenCalledOnce();
    await click(buttonByText(h.host, 'Cruising'));
    expect(deps.onOpenBattery).toHaveBeenCalledOnce();
  });
});
