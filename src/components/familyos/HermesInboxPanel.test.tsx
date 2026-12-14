// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderEl, setupHarness, teardownHarness, type Harness } from '@/test/renderHarness';

const role = vi.hoisted(() => ({ current: 'child' as string | null }));

vi.mock('@/contexts/AppContext', () => ({
  useAppContext: () => ({ currentRole: role.current }),
}));
vi.mock('@/lib/householdAuth', () => ({
  authedFetch: vi.fn(async () => Response.json({ enabled: false, address: null })),
}));

import { HermesInboxPanel } from './HermesInboxPanel';

let h: Harness;

describe('HermesInboxPanel', () => {
  afterEach(async () => {
    if (h) await teardownHarness(h);
  });

  it('is absent from the DOM for a child', async () => {
    role.current = 'child';
    h = setupHarness();
    await renderEl(h, createElement(HermesInboxPanel));
    expect(h.host.textContent).toBe('');
  });

  it('shows the turn-on control for an admin', async () => {
    role.current = 'admin';
    h = setupHarness();
    await renderEl(h, createElement(HermesInboxPanel));
    expect(h.host.textContent).toContain('Forwarding inbox');
    expect(h.host.textContent).toContain('Turn on');
  });
});
