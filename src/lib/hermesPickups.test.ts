import { afterEach, describe, expect, it, vi } from 'vitest';
import { postHermesActionOp } from './hermesPickups';

const auth = vi.hoisted(() => ({ token: 'fixture-token' as string | null }));
vi.mock('./householdAuth', () => ({ getAccessToken: async () => auth.token }));
vi.mock('./api', () => ({ apiUrl: (p: string) => p }));

afterEach(() => {
  auth.token = 'fixture-token';
  vi.unstubAllGlobals();
});

const run = (respond: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(respond));
  return postHermesActionOp('approve', 'act-1');
};

describe('postHermesActionOp', () => {
  it('reports success', async () => {
    expect(await run(async () => Response.json({ action: {} }))).toEqual({ ok: true });
  });

  it('passes on the reason from the server', async () => {
    expect(await run(async () => Response.json({ error: 'This step is no longer awaiting approval' }, { status: 409 })))
      .toEqual({ ok: false, error: 'This step is no longer awaiting approval' });
  });

  it('uses a general message for a 401, an unreadable reply and for no connection', async () => {
    const general = { ok: false, error: expect.stringContaining('try again') };
    expect(await run(async () => Response.json({ error: 'Unauthorized' }, { status: 401 }))).toEqual(general);
    expect(await run(async () => new Response('<html>', { status: 502 }))).toEqual(general);
    expect(await run(async () => { throw new TypeError('Failed to fetch'); })).toEqual(general);
  });

  it('asks a signed-out person to sign in', async () => {
    auth.token = null;
    expect(await run(async () => Response.json({}))).toEqual({ ok: false, error: 'Please sign in again.' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
