import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./_db.js', () => ({ resolveCallerMember: vi.fn(), dbGetRow: vi.fn(), dbReplaceIfUnchanged: vi.fn() }));
vi.mock('./_rateLimit.js', () => ({ checkRateLimit: vi.fn() }));

import handler from './house-layout';
import { dbGetRow, dbReplaceIfUnchanged, resolveCallerMember } from './_db.js';
import { checkRateLimit } from './_rateLimit.js';

const layout = () => ({ rooms: [{ id: 'r1', name: 'Galley', storageLocations: [{ id: 'g1', description: 'Blue crate', contents: [] }] }] });
const observe = { op: 'observe', sightings: [{ storageId: 'g1', items: ['candles'] }] };
const correct = { op: 'correct', change: { storageId: 'g1', contents: ['tea towels'], locked: true } };

const post = (body: unknown, auth = 'Bearer t') => handler(new Request('https://example.com/api/house-layout', {
  method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body),
}));
const signedInAs = (role: string) => vi.mocked(resolveCallerMember)
  .mockResolvedValue({ householdId: 'h1', memberId: 'm1', role, canControlDevices: true });

beforeEach(() => {
  vi.resetAllMocks();
  signedInAs('admin');
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(dbGetRow).mockImplementation(async () => ({ value: layout(), updatedAt: 'v1' }));
  vi.mocked(dbReplaceIfUnchanged).mockResolvedValue(true);
});

describe('POST /api/house-layout', () => {
  it('needs a signed-in member', async () => {
    vi.mocked(resolveCallerMember).mockResolvedValue(null);
    expect((await post(correct)).status).toBe(401);
    expect((await post(correct, '')).status).toBe(401);
  });

  it.each(['child', 'pet', 'unknown'])('refuses a %s before it reads the layout', async (role) => {
    signedInAs(role);
    for (const body of [observe, correct]) expect((await post(body)).status).toBe(403);
    expect(dbGetRow).not.toHaveBeenCalled();
    expect(dbReplaceIfUnchanged).not.toHaveBeenCalled();
  });

  it.each(['admin', 'superadmin'])('lets an %s correct a place in their own household', async (role) => {
    signedInAs(role);
    const res = await post({ ...correct, householdId: 'someone-else' });
    expect(res.status).toBe(200);
    const [key, household, saved, version] = vi.mocked(dbReplaceIfUnchanged).mock.calls[0];
    expect([key, household, version]).toEqual(['familyos_house_layout', 'h1', 'v1']);
    expect(saved.rooms[0].storageLocations[0]).toMatchObject({ contents: [{ name: 'tea towels' }], locked: true });
    expect((await res.json()).layout).toEqual(saved);
  });

  it('records what a scan saw, and does not write when nothing is new', async () => {
    expect((await (await post(observe)).json()).recorded).toEqual(observe.sightings);
    vi.mocked(dbReplaceIfUnchanged).mockClear();
    const res = await post({ op: 'observe', sightings: [{ storageId: 'invented', items: ['hats'] }] });
    expect((await res.json()).recorded).toEqual([]);
    expect(dbReplaceIfUnchanged).not.toHaveBeenCalled();
  });

  it('applies the change again to the newer row when another device saved first', async () => {
    const newer = layout();
    newer.rooms[0].storageLocations[0].contents = [{ name: 'matches' }] as never[];
    vi.mocked(dbGetRow).mockResolvedValueOnce({ value: layout(), updatedAt: 'v1' }).mockResolvedValueOnce({ value: newer, updatedAt: 'v2' });
    vi.mocked(dbReplaceIfUnchanged).mockResolvedValueOnce(false);
    expect((await post(observe)).status).toBe(200);
    const [, , saved, version] = vi.mocked(dbReplaceIfUnchanged).mock.calls[1];
    expect(version).toBe('v2');
    expect(saved.rooms[0].storageLocations[0].contents.map((c: any) => c.name)).toEqual(['matches', 'candles']);
  });

  it('gives up with 409 when the row keeps changing', async () => {
    vi.mocked(dbReplaceIfUnchanged).mockResolvedValue(false);
    expect((await post(observe)).status).toBe(409);
  });

  it('never writes after a failed read, a missing row or a broken row', async () => {
    vi.mocked(dbGetRow).mockRejectedValueOnce(new Error('down'));
    expect((await post(correct)).status).toBe(500);
    vi.mocked(dbGetRow).mockResolvedValueOnce(null);
    expect((await post(correct)).status).toBe(404);
    vi.mocked(dbGetRow).mockResolvedValueOnce({ value: 'broken', updatedAt: 'v1' });
    expect((await post(correct)).status).toBe(404);
    expect(dbReplaceIfUnchanged).not.toHaveBeenCalled();
  });

  it.each([
    {}, { op: 'replace', layout: {} }, { op: 'observe', sightings: [] },
    { op: 'correct', change: { storageId: 'g1', layout: {} } },
    { op: 'correct', change: { storageId: 'g1', contents: ['x'.repeat(61)] } },
  ])('rejects the body %j', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(dbReplaceIfUnchanged).not.toHaveBeenCalled();
  });
});
