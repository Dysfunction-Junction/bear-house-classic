// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HermesPrivateCard from './HermesPrivateCard';
import { buttonByText, click, renderEl, setupHarness, teardownHarness, typeInto, type Harness } from '@/test/renderHarness';

const changePrivate = vi.fn(async () => ({ ok: true as const }));
const renamePrivate = vi.fn(async () => ({ ok: true as const }));
vi.mock('@/lib/hermesPrivate', async (original) => ({
  ...(await original<typeof import('@/lib/hermesPrivate')>()),
  changePrivate: (...args: unknown[]) => changePrivate(...(args as [])),
  renamePrivate: (...args: unknown[]) => renamePrivate(...(args as [])),
}));
vi.mock('@/lib/sync', () => ({ onSyncUpdate: () => () => {}, pushToCloud: async () => {} }));

let h: Harness;

beforeEach(() => {
  localStorage.clear();
  changePrivate.mockClear();
  renamePrivate.mockClear();
  h = setupHarness();
});

afterEach(async () => {
  await teardownHarness(h);
});

describe('HermesPrivateCard', () => {
  it('shows nothing when there are no private items', async () => {
    await renderEl(h, createElement(HermesPrivateCard, { memberId: 'me' }));
    expect(h.host.firstChild).toBeNull();
  });

  it('lists my private items and not another person\'s', async () => {
    localStorage.setItem('household_tasks:owner:me', JSON.stringify([{ id: '1', text: 'Buy the ring', sharedWithName: 'Sam' }]));
    localStorage.setItem('familyos_shopping:owner:me', JSON.stringify([{ id: '2', name: 'Candles', sharedByName: 'Alex' }]));
    localStorage.setItem('household_tasks:owner:someone-else', JSON.stringify([{ id: '3', text: 'Not mine' }]));
    localStorage.setItem('household_tasks', JSON.stringify([{ id: '4', text: 'Family chore' }]));

    await renderEl(h, createElement(HermesPrivateCard, { memberId: 'me' }));

    const text = h.host.textContent ?? '';
    expect(text).toContain('Buy the ring');
    expect(text).toContain('Shared with Sam');
    expect(text).toContain('Candles');
    expect(text).toContain('From Alex');
    expect(text).not.toContain('Not mine');
    expect(text).not.toContain('Family chore');
  });

  it('deletes through the private route', async () => {
    localStorage.setItem('household_tasks:owner:me', JSON.stringify([{ id: '1', text: 'Buy the ring' }]));
    await renderEl(h, createElement(HermesPrivateCard, { memberId: 'me' }));
    await click(buttonByText(h.host, 'Delete'));
    expect(changePrivate).toHaveBeenCalledWith('delete', 'household_tasks', '1');
  });

  it('renames inline through the private route and cancels without saving', async () => {
    localStorage.setItem('household_tasks:owner:me', JSON.stringify([{ id: '1', text: 'Buy the ring' }]));
    await renderEl(h, createElement(HermesPrivateCard, { memberId: 'me' }));

    await click(h.host.querySelector('button[aria-label="Rename: Buy the ring"]'));
    const input = h.host.querySelector('input[aria-label="New name for Buy the ring"]') as HTMLInputElement;
    expect(input.value).toBe('Buy the ring');

    await click(h.host.querySelector('button[aria-label="Cancel: Buy the ring"]'));
    expect(renamePrivate).not.toHaveBeenCalled();
    expect(h.host.textContent).toContain('Buy the ring');

    await click(h.host.querySelector('button[aria-label="Rename: Buy the ring"]'));
    const editInput = h.host.querySelector('input[aria-label="New name for Buy the ring"]') as HTMLInputElement;
    await typeInto(editInput, 'Buy sapphire ring');
    await click(h.host.querySelector('button[aria-label="Save: Buy the ring"]'));
    expect(renamePrivate).toHaveBeenCalledWith('household_tasks', '1', 'Buy sapphire ring');
  });

  it('disables other rename controls while a save is in flight', async () => {
    let resolveSave!: (v: { ok: true }) => void;
    renamePrivate.mockImplementationOnce(() => new Promise<{ ok: true }>((resolve) => { resolveSave = resolve; }));
    localStorage.setItem('household_tasks:owner:me', JSON.stringify([
      { id: '1', text: 'Item A' },
      { id: '2', text: 'Item B' },
    ]));
    await renderEl(h, createElement(HermesPrivateCard, { memberId: 'me' }));

    await click(h.host.querySelector('button[aria-label="Rename: Item A"]'));
    await typeInto(h.host.querySelector('input[aria-label="New name for Item A"]') as HTMLInputElement, 'Item A2');
    await click(h.host.querySelector('button[aria-label="Save: Item A"]'));

    const renameB = h.host.querySelector('button[aria-label="Rename: Item B"]') as HTMLButtonElement;
    expect(renameB.disabled).toBe(true);

    resolveSave({ ok: true });
    await Promise.resolve();
    await Promise.resolve();
  });
});
