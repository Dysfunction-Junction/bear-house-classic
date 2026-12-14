import { describe, expect, it, vi } from 'vitest';
import { handleHermesInbox } from './hermes-inbox.js';

vi.mock('./_rateLimit.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));

describe('/api/hermes-inbox', () => {
  it('hides the address from a child', async () => {
    const res = await handleHermesInbox(new Request('https://example.test/api/hermes-inbox', {
      headers: { Authorization: 'Bearer child' },
    }), {
      resolveCaller: async () => ({
        householdId: 'hh-1',
        memberId: 'm-child',
        role: 'child',
        canControlDevices: false,
      }),
    });
    expect(res.status).toBe(403);
  });

  it('enables an address for the signed-in household only', async () => {
    const saved: Array<{ household_id: string; local_part: string }> = [];
    const res = await handleHermesInbox(new Request('https://example.test/api/hermes-inbox', {
      method: 'POST',
      headers: { Authorization: 'Bearer admin', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'enable', householdId: 'hh-attacker' }),
    }), {
      resolveCaller: async () => ({
        householdId: 'hh-real',
        memberId: 'm-parent-a',
        role: 'admin',
        canControlDevices: true,
      }),
      getInbox: async () => null,
      upsertInbox: async (row) => {
        saved.push(row);
        return { ...row, created_at: '2026-12-14T00:00:00Z' };
      },
    });
    expect(res.status).toBe(200);
    const json = await res.json() as { address: string };
    expect(saved[0].household_id).toBe('hh-real');
    expect(json.address.startsWith(saved[0].local_part)).toBe(true);
    expect(json.address).not.toContain('hh-real');
    expect(json.address).not.toContain('hh-attacker');
  });
});
