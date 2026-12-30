import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./_rateLimit.js', () => ({ checkRateLimit: vi.fn() }));
vi.mock('./_db.js', () => ({ resolveCallerMember: vi.fn(), dbGetRow: vi.fn() }));
vi.mock('./_hermesDb.js', () => ({ dbFamilyDataUpsertItem: vi.fn() }));

import handler from './data-write';
import { checkRateLimit } from './_rateLimit.js';
import { dbGetRow, resolveCallerMember } from './_db.js';
import { dbFamilyDataUpsertItem } from './_hermesDb.js';

function signInAs(role: string) {
  vi.mocked(resolveCallerMember).mockResolvedValue({
    householdId: 'household-1', memberId: 'member-1', role, canControlDevices: false,
  });
}

function req(body: unknown, opts: { secret?: string | null; auth?: string } = {}) {
  const { secret = 'test-write-secret', auth = 'Bearer valid-token' } = opts;
  return new Request('https://example.com/api/data-write', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: auth,
      ...(secret ? { 'x-write-secret': secret } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', vi.fn());
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  process.env.DATA_WRITE_SECRET = 'test-write-secret';
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  signInAs('admin');
});

describe('POST /api/data-write', () => {
  it('rejects with 500 when DATA_WRITE_SECRET is not configured', async () => {
    delete process.env.DATA_WRITE_SECRET;
    const res = await handler(req({ key: 'chores', value: {} }));
    expect(res.status).toBe(500);
  });

  it('rejects with 401 when x-write-secret is missing', async () => {
    const res = await handler(req({ key: 'chores', value: {} }, { secret: null }));
    expect(res.status).toBe(401);
  });

  it('rejects with 401 when x-write-secret does not match', async () => {
    const res = await handler(req({ key: 'chores', value: {} }, { secret: 'wrong-secret' }));
    expect(res.status).toBe(401);
  });

  it('rejects with 401 when there is no bearer token, even with a valid write secret', async () => {
    vi.mocked(resolveCallerMember).mockResolvedValue(null);
    const res = await handler(req({ key: 'chores', value: {} }, { auth: '' }));
    expect(res.status).toBe(401);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('rejects with 401 when the token does not resolve to a household', async () => {
    vi.mocked(resolveCallerMember).mockResolvedValue(null);
    const res = await handler(req({ key: 'chores', value: {} }));
    expect(res.status).toBe(401);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('never trusts a client-supplied householdId — always resolves it from the access token', async () => {
    // Regression guard for the cross-household read/write hole: a client
    // naming a different household's id in the body must not affect which
    // household's row gets written.
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, text: async () => '' } as Response);

    await handler(req({ key: 'chores', value: { done: true }, householdId: 'attacker-controlled-household' } as any));

    const writeCall = vi.mocked(fetch).mock.calls[0];
    const sentBody = JSON.parse(writeCall[1]!.body as string);
    expect(sentBody.household_id).toBe('household-1');
  });

  it('rejects with 403 when the key is server-managed (e.g. simplefin_access_)', async () => {
    // Regression guard: a generic client write to a server-managed key would
    // either strip owner_member_id (leaking per-member finance data to the
    // whole household) or clobber a sync job's value out from under it.
    const res = await handler(req({ key: 'simplefin_access_123', value: {} }));
    expect(res.status).toBe(403);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it.each(['ratelimit_chat', 'system_health', 'health_alert_state', 'familyos_house_layout'])('rejects with 403 for server-managed key %s', async (key) => {
    const res = await handler(req({ key, value: {} }));
    expect(res.status).toBe(403);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it('rejects with 429 when the household is rate-limited', async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSeconds: 5 });
    const res = await handler(req({ key: 'chores', value: {} }));
    expect(res.status).toBe(429);
  });

  it('writes successfully and returns 200 with an updatedAt', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, text: async () => '' } as Response);
    const res = await handler(req({ key: 'chores', value: { done: true } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.updatedAt).toBe('string');
  });

  it('returns 409 with the current value when expectedUpdatedAt does not match', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => [{ value: { done: false }, updated_at: '2026-01-01T00:00:00.000Z' }],
    } as Response);

    const res = await handler(req({
      key: 'chores', value: { done: true }, expectedUpdatedAt: '2025-01-01T00:00:00.000Z',
    }));

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.currentUpdatedAt).toBe('2026-01-01T00:00:00.000Z');
    // Only the version-check GET happened, no write PATCH/POST followed.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('proceeds with the write when expectedUpdatedAt matches the current version', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ value: { done: false }, updated_at: '2026-01-01T00:00:00.000Z' }],
      } as Response)
      .mockResolvedValueOnce({ ok: true, text: async () => '' } as Response);

    const res = await handler(req({
      key: 'chores', value: { done: true }, expectedUpdatedAt: '2026-01-01T00:00:00.000Z',
    }));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats the same instant in a different format (Z vs +00:00) as a match', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ value: { done: false }, updated_at: '2026-01-01T00:00:00.123+00:00' }],
      } as Response)
      .mockResolvedValueOnce({ ok: true, text: async () => '' } as Response);

    const res = await handler(req({
      key: 'chores', value: { done: true }, expectedUpdatedAt: '2026-01-01T00:00:00.123Z',
    }));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns 502 when the Supabase write fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 500, statusText: 'error', text: async () => 'db down' } as Response);
    const res = await handler(req({ key: 'chores', value: {} }));
    expect(res.status).toBe(502);
  });
});

describe('POST /api/data-write by role', () => {
  const written = () => new Response(null, { status: 201 });

  it.each([
    'household_tasks', 'household_points', 'quality_activities', 'familyos_homework',
    'familyos_kid_rooms', 'familyos_monster_den_profiles', 'familyos_family_pets',
    'familyos_pet_feedings', 'familyos_routine_runs', 'familyos_member_streaks',
  ])('lets a child save %s, which the child screens use', async (key) => {
    signInAs('child');
    vi.mocked(fetch).mockResolvedValueOnce(written());
    const res = await handler(req({ key, value: [] }));
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    'familyos_bills', 'familyos_expenses', 'familyos_budget', 'familyos_medications',
    'familyos_custody_schedule', 'familyos_coppa_consents', 'familyos_settings',
    'familyos_feature_flags', 'familyos_allowance', 'familyos_routines', 'a_key_nobody_listed',
  ])('refuses %s from a child before counting or reading anything', async (key) => {
    signInAs('child');
    const res = await handler(req({ key, value: [] }));
    expect(res.status).toBe(403);
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not answer a refused save with the saved value', async () => {
    signInAs('child');
    const res = await handler(req({
      key: 'familyos_bills', value: [], expectedUpdatedAt: '2025-01-01T00:00:00.000Z',
    }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Only an adult can save this' });
  });

  it.each(['pet', 'some_future_role', ''])('treats role "%s" as not an adult', async (role) => {
    signInAs(role);
    const res = await handler(req({ key: 'familyos_bills', value: [] }));
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['admin', 'superadmin'])('lets %s save adult lists', async (role) => {
    signInAs(role);
    vi.mocked(fetch).mockResolvedValueOnce(written());
    const res = await handler(req({ key: 'familyos_bills', value: [] }));
    expect(res.status).toBe(200);
  });
});

describe('POST /api/data-write keeps adult reminders out of the shared chores', () => {
  const VERSION = '2026-01-01T00:00:00.000Z';
  const chore = { id: 'c1', text: 'Feed the dog' };
  const bill = { id: 'b1', text: 'Pay Electric', source: 'daily-brain', completed: false };

  function stored(shared: unknown[], adult: unknown[] | null) {
    vi.mocked(dbGetRow).mockImplementation(async (key: string) => {
      const value = key === 'household_tasks' ? shared : adult;
      return value ? { value, updatedAt: VERSION } : null;
    });
    vi.mocked(fetch).mockImplementation(async (_url, init) => (init?.method === 'POST'
      ? new Response(null, { status: 201 })
      : new Response(JSON.stringify([{ value: shared, updated_at: VERSION }]))));
  }
  const savedShared = () => {
    const call = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
    return call ? JSON.parse(String(call[1]!.body)).value : undefined;
  };
  const save = (value: unknown[], expectedUpdatedAt?: string) =>
    handler(req({ key: 'household_tasks', value, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }));

  it('saves ordinary chores without reading either list', async () => {
    stored([chore], null);
    expect((await save([{ ...chore, completed: true }])).status).toBe(200);
    expect(dbGetRow).not.toHaveBeenCalled();
    expect(savedShared()).toEqual([{ ...chore, completed: true }]);
  });

  it('moves a reminder that is still in the shared list, with the change the adult made', async () => {
    stored([bill, chore], null);
    expect((await save([{ ...bill, completed: true }, chore], VERSION)).status).toBe(200);
    expect(vi.mocked(dbFamilyDataUpsertItem).mock.calls).toEqual([
      ['household-1', 'household_adult_tasks', { ...bill, completed: true }],
    ]);
    expect(savedShared()).toEqual([chore]);
  });

  it('moves the saved copy when a child sends it, not what the child wrote', async () => {
    signInAs('child');
    stored([bill, chore], null);
    const invented = { id: 'x', text: 'Pay the child', source: 'daily-brain' };
    expect((await save([{ ...bill, text: 'changed' }, invented, chore], VERSION)).status).toBe(200);
    expect(vi.mocked(dbFamilyDataUpsertItem).mock.calls).toEqual([['household-1', 'household_adult_tasks', bill]]);
    expect(savedShared()).toEqual([chore]);
  });

  it('drops an old copy: already moved, or gone from both lists', async () => {
    stored([chore], [bill]);
    expect((await save([bill, { ...bill, id: 'gone' }, chore])).status).toBe(200);
    expect(dbFamilyDataUpsertItem).not.toHaveBeenCalled();
    expect(savedShared()).toEqual([chore]);
  });

  it('keeps a new repeat of a reminder that an adult just made', async () => {
    stored([bill, chore], null);
    const next = { ...bill, id: 'b2' };
    expect((await save([next, bill, chore], VERSION)).status).toBe(200);
    expect(vi.mocked(dbFamilyDataUpsertItem).mock.calls.map((call) => call[2].id)).toEqual(['b2', 'b1']);
  });

  it('saves nothing when the reminder could not be moved, so the edit is sent again', async () => {
    stored([bill, chore], null);
    vi.mocked(dbFamilyDataUpsertItem).mockRejectedValue(new Error('down'));
    expect((await save([bill, chore], VERSION)).status).toBe(502);
    expect(savedShared()).toBeUndefined();
  });

  it('refuses the adults list to a child without showing it', async () => {
    signInAs('child');
    const res = await handler(req({ key: 'household_adult_tasks', value: [], expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }));
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
});
