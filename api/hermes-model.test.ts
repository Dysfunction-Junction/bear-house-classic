import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./_db.js', () => ({ resolveCallerMember: vi.fn(), dbSetHermesModelTier: vi.fn() }));
vi.mock('./_rateLimit.js', () => ({ checkRateLimit: vi.fn() }));

import handler from './hermes-model';
import { resolveCallerMember, dbSetHermesModelTier } from './_db.js';
import { checkRateLimit } from './_rateLimit.js';

const member = (role: string) => ({ householdId: 'household-1', memberId: 'm-1', role, canControlDevices: true });

function req() {
  return new Request('https://example.com/api/hermes-model', {
    method: 'POST',
    headers: { authorization: 'Bearer valid-token', 'content-type': 'application/json' },
    body: JSON.stringify({ tier: 'sonnet' }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
});

describe('POST /api/hermes-model', () => {
  it('answers 401 without a valid login', async () => {
    vi.mocked(resolveCallerMember).mockResolvedValue(null);
    expect((await handler(req())).status).toBe(401);
  });

  it.each(['child', 'pet'])('refuses a %s login and changes nothing', async (role) => {
    vi.mocked(resolveCallerMember).mockResolvedValue(member(role));
    expect((await handler(req())).status).toBe(403);
    expect(dbSetHermesModelTier).not.toHaveBeenCalled();
  });

  it.each(['admin', 'superadmin'])('lets an %s change the model', async (role) => {
    vi.mocked(resolveCallerMember).mockResolvedValue(member(role));
    expect((await handler(req())).status).toBe(200);
    expect(dbSetHermesModelTier).toHaveBeenCalledWith('household-1', 'sonnet');
  });
});
