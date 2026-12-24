// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HermesPickupsCard from './HermesPickupsCard';

vi.mock('@/lib/householdAuth', () => ({ getAccessToken: async () => 'fixture-token' }));
import { buttonByText, click, renderEl, setupHarness, teardownHarness, type Harness } from '@/test/renderHarness';
import type { HermesPickupsResponse } from '@/lib/hermesPickups';

let h: Harness;

beforeEach(() => {
  vi.resetAllMocks();
  h = setupHarness();
});

afterEach(async () => {
  await teardownHarness(h);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PR 10: HermesPickupsCard (A13)', () => {
  it('renders nothing when there are 0 items', async () => {
    await renderEl(h, createElement(HermesPickupsCard, { initialData: { digest: null, actions: [], pushDue: false } }));
    expect(h.host.firstChild).toBeNull();
  });

  it('renders headline, at most 3 next-up lines, Undo per auto item, Yes/Not now per proposal, and Source chip opening the quote', async () => {
    const onOp = vi.fn(async () => {});
    const initialData: HermesPickupsResponse = {
      pushDue: false,
      actions: [],
      digest: {
        headline: 'Hermes picked up 4 things overnight',
        push_after: null,
        pushed_at: null,
        lines: [
          {
            kind: 'action',
            actionId: 'a1',
            decision: 'auto',
            visibility: 'owner',
            text: 'TEST Bright Smiles appointment',
            evidence: { quote: 'TEST Bright Smiles: appointment Thursday, December 10 at 3:30 PM', link: null },
          },
          {
            kind: 'action',
            actionId: 'a2',
            decision: 'proposal',
            visibility: 'owner',
            text: 'TEST Electric bill $142.18',
            evidence: { quote: 'TEST Electric bill $142.18 due Dec 18', link: null },
          },
          { kind: 'action', actionId: 'a3', decision: 'auto', visibility: 'household', text: 'TEST Milk' },
          { kind: 'action', actionId: 'a4', decision: 'auto', visibility: 'household', text: 'TEST Fourth item hidden' },
        ],
      },
    };

    await renderEl(h, createElement(HermesPickupsCard, { initialData, onOp }));
    expect(h.host.textContent).toContain('Hermes picked up 4 things overnight');
    expect(h.host.textContent).toContain('TEST Bright Smiles appointment');
    expect(h.host.textContent).toContain('TEST Electric bill $142.18');
    expect(h.host.textContent).toContain('TEST Milk');
    expect(h.host.textContent).not.toContain('TEST Fourth item hidden');

    await click(buttonByText(h.host, 'Source'));
    expect(h.host.textContent).toContain('TEST Bright Smiles: appointment Thursday, December 10 at 3:30 PM');

    await click(buttonByText(h.host, 'Undo'));
    expect(onOp).toHaveBeenCalledWith('undo', 'a1');

    await click(buttonByText(h.host, 'Yes'));
    expect(onOp).toHaveBeenCalledWith('approve', 'a2');

    await click(buttonByText(h.host, 'Not now'));
    expect(onOp).toHaveBeenCalledWith('reject', 'a2');
  });

  it('renders recent Hermes chat activity with Approve, Not now, and Undo buttons', async () => {
    const onOp = vi.fn(async () => {});
    const initialData: HermesPickupsResponse = {
      pushDue: false,
      actions: [],
      digest: null,
      chatRuns: [
        {
          id: 'run-1',
          goal: 'Add electric bill and milk',
          status: 'waiting',
          waitReason: 'approval',
          currentStep: 2,
          iterationCount: 1,
          toolCallCount: 2,
          lastError: null,
          visibility: 'owner',
          createdAt: '2026-12-14T10:00:00Z',
          updatedAt: '2026-12-14T10:00:00Z',
          completedAt: null,
          steps: [
            {
              id: 's1',
              stepIndex: 0,
              toolName: 'addShopping',
              label: 'Milk',
              status: 'verified',
              actionId: 'act-shop-1',
              targetKey: 'familyos_shopping',
              targetItemId: 'item-1',
              undoable: true,
              errorCode: null,
              startedAt: null,
              finishedAt: null,
            },
            {
              id: 's2',
              stepIndex: 1,
              toolName: 'addBill',
              label: 'Electric ($120)',
              status: 'awaiting_approval',
              actionId: 'act-bill-1',
              targetKey: null,
              targetItemId: null,
              undoable: false,
              errorCode: null,
              startedAt: null,
              finishedAt: null,
            },
          ],
        },
      ],
    };

    await renderEl(h, createElement(HermesPickupsCard, { initialData, onOp }));
    expect(h.host.textContent).toContain('Recent Hermes activity');
    expect(h.host.textContent).toContain('Waiting for approval');
    expect(h.host.textContent).toContain('Electric ($120)');

    await click(buttonByText(h.host, 'Approve'));
    expect(onOp).toHaveBeenCalledWith('approve', 'act-bill-1');

    await click(buttonByText(h.host, 'Not now'));
    expect(onOp).toHaveBeenCalledWith('reject', 'act-bill-1');

    await click(buttonByText(h.host, 'Undo'));
    expect(onOp).toHaveBeenCalledWith('undo', 'act-shop-1');
  });
});

describe('HermesPickupsCard failures', () => {
  it('shows why an approval failed, then clears it when a retry works', async () => {
    const initialData: HermesPickupsResponse = {
      pushDue: false,
      actions: [],
      digest: {
        headline: 'TEST headline',
        push_after: null,
        pushed_at: null,
        lines: [{ kind: 'action', actionId: 'a1', decision: 'proposal', visibility: 'owner', text: 'TEST bill' }],
      },
    };
    const message = 'Could not check this request. Please try again.';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ error: message }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ action: {} }))
      .mockResolvedValueOnce(Response.json(initialData)));
    await renderEl(h, createElement(HermesPickupsCard, { initialData }));

    await click(buttonByText(h.host, 'Yes'));
    expect(h.host.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect((buttonByText(h.host, 'Yes') as HTMLButtonElement).disabled).toBe(false);

    await click(buttonByText(h.host, 'Yes'));
    expect(h.host.querySelector('[role="alert"]')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
