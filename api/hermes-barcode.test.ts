import { describe, expect, it, vi } from 'vitest';

vi.mock('./_ipRateLimit.js', () => ({
  checkIpRateLimit: vi.fn(async () => ({ allowed: true })),
  extractClientIp: () => '127.0.0.1',
}));
vi.mock('./_rateLimit.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));

import { handleHermesBarcode } from './hermes-barcode.js';

describe('POST /api/hermes-barcode', () => {
  it('adds a TEST product to the caller pantry', async () => {
    const upserts: Array<{ householdId: string; name: string }> = [];
    const res = await handleHermesBarcode(new Request('https://example.test/api/hermes-barcode', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ code: '00012345678905', householdId: 'hh-attacker' }),
    }), {
      resolveCaller: async () => ({
        householdId: 'hh-real', memberId: 'm-parent-a', role: 'admin', canControlDevices: true,
      }),
      lookup: async () => 'TEST Milk',
      upsertPantry: async (householdId, _key, item) => {
        upserts.push({ householdId, name: String(item.name) });
        return [];
      },
      insertPending: async () => ({ created: true }),
    });
    expect(res.status).toBe(200);
    expect(upserts).toEqual([{ householdId: 'hh-real', name: 'TEST Milk' }]);
  });
});
