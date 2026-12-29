import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./_db.js', () => ({
  resolveHouseholdId: vi.fn(),
  resolveCallerMember: vi.fn(),
  dbGetDeviceTokensByPersonId: vi.fn(),
  dbGetHouseholdMemberById: vi.fn(),
}));
vi.mock('./_notify.js', () => ({ sendPushToTokens: vi.fn() }));
vi.mock('./_rateLimit.js', () => ({ checkRateLimit: vi.fn() }));

import handler from './notify-person';
import { resolveHouseholdId, resolveCallerMember, dbGetDeviceTokensByPersonId, dbGetHouseholdMemberById } from './_db.js';
import { sendPushToTokens } from './_notify.js';
import { checkRateLimit } from './_rateLimit.js';

const PERSON = '11111111-1111-4111-8111-111111111111';

function req(auth = 'Bearer valid-token') {
  return new Request('https://example.com/api/notify-person', {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify({ personId: PERSON, title: 'Hi', body: 'Dinner' }),
  });
}

function callerIs(role: string, canControlDevices = false) {
  vi.mocked(resolveCallerMember).mockResolvedValue({ householdId: 'household-1', memberId: 'm1', role, canControlDevices });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveHouseholdId).mockResolvedValue('household-1');
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(dbGetHouseholdMemberById).mockResolvedValue({ id: PERSON, household_id: 'household-1', name: 'Sam' } as never);
  vi.mocked(dbGetDeviceTokensByPersonId).mockResolvedValue(['device-1'] as never);
  vi.mocked(sendPushToTokens).mockResolvedValue(1);
});

describe('POST /api/notify-person', () => {
  it.each(['child', 'pet', 'unknown-role', ''])('refuses the role "%s" and sends nothing', async (role) => {
    callerIs(role);
    const res = await handler(req());
    expect(res.status).toBe(403);
    expect(dbGetHouseholdMemberById).not.toHaveBeenCalled();
    expect(sendPushToTokens).not.toHaveBeenCalled();
  });

  it('refuses a child who may control devices', async () => {
    callerIs('child', true);
    expect((await handler(req())).status).toBe(403);
    expect(sendPushToTokens).not.toHaveBeenCalled();
  });

  it('does not let a refused call use up the household rate limit', async () => {
    callerIs('child');
    await handler(req());
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it.each(['admin', 'superadmin'])('lets the role "%s" send', async (role) => {
    callerIs(role);
    const res = await handler(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deviceCount: 1 });
    expect(sendPushToTokens).toHaveBeenCalledWith(['device-1'], 'Hi', 'Dinner');
  });

  it('answers 401 when the login is not valid', async () => {
    vi.mocked(resolveHouseholdId).mockResolvedValue(null);
    vi.mocked(resolveCallerMember).mockResolvedValue(null);
    expect((await handler(req())).status).toBe(401);
    expect((await handler(req(''))).status).toBe(401);
  });

  it('answers 404 for a member of another household', async () => {
    callerIs('admin');
    vi.mocked(dbGetHouseholdMemberById).mockResolvedValue({ id: PERSON, household_id: 'household-2', name: 'Sam' } as never);
    expect((await handler(req())).status).toBe(404);
    expect(sendPushToTokens).not.toHaveBeenCalled();
  });
});
