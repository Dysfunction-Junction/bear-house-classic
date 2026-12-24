import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dbGetHermesChatRun, dbGetHermesRunStepByActionId } from './_hermesDb.js';

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://db.test');
  vi.stubEnv('SUPABASE_SERVICE_KEY', 'service-key');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lookup = (response: Response) => {
  vi.stubGlobal('fetch', vi.fn(async () => response));
  return dbGetHermesRunStepByActionId('hh-1', 'act-1');
};

describe('dbGetHermesChatRun', () => {
  it('throws when the lookup fails, so approval cannot miss a cancelled run', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    await expect(dbGetHermesChatRun('hh-1', 'run-1')).rejects.toThrow('failed: 500');
  });
});

describe('dbGetHermesRunStepByActionId', () => {
  it('returns the step, or null when there is none', async () => {
    expect(await lookup(Response.json([{ id: 'step-1' }]))).toEqual({ id: 'step-1' });
    expect(await lookup(Response.json([]))).toBeNull();
  });

  it('throws when the lookup fails, so approval cannot mistake it for "no step"', async () => {
    await expect(lookup(new Response('{}', { status: 500 }))).rejects.toThrow('failed: 500');
    await expect(lookup(new Response('not json'))).rejects.toThrow();
    await expect(lookup(Response.json({}))).rejects.toThrow('returned no list');
  });
});
