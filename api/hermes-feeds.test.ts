import { describe, expect, it, vi } from 'vitest';

vi.mock('./_rateLimit.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));
vi.mock('./_sources/feedsDb.js', () => ({
  dbListHermesFeeds: vi.fn(async () => []),
  dbListHermesSchedules: vi.fn(async () => []),
  dbGetHermesPlace: vi.fn(async () => null),
  dbInsertHermesFeed: vi.fn(async (row: { url: string; household_id: string }) => ({ id: 'f1', enabled: true, ...row })),
  dbDeleteHermesFeed: vi.fn(async () => {}),
  dbInsertHermesSchedule: vi.fn(async () => ({})),
  dbDeleteHermesSchedule: vi.fn(async () => {}),
  dbUpsertHermesPlace: vi.fn(async () => {}),
}));

import { handleHermesFeeds } from './hermes-feeds.js';
import { dbInsertHermesFeed } from './_sources/feedsDb.js';

const admin = {
  householdId: 'hh-real',
  memberId: 'm-parent-a',
  role: 'admin',
  canControlDevices: true,
};

describe('/api/hermes-feeds', () => {
  it('refuses a child and a private feed URL', async () => {
    const child = await handleHermesFeeds(new Request('https://example.test/api/hermes-feeds', {
      headers: { Authorization: 'Bearer c' },
    }), { resolveCaller: async () => ({ ...admin, role: 'child', memberId: 'm-child' }) });
    expect(child.status).toBe(403);

    const bad = await handleHermesFeeds(new Request('https://example.test/api/hermes-feeds', {
      method: 'POST',
      headers: { Authorization: 'Bearer a', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'addFeed', kind: 'ics', label: 'TEST', url: 'https://127.0.0.1/cal.ics' }),
    }), { resolveCaller: async () => admin });
    expect(bad.status).toBe(400);
    expect(dbInsertHermesFeed).not.toHaveBeenCalled();
  });

  it('saves a public https feed on the caller household', async () => {
    const res = await handleHermesFeeds(new Request('https://example.test/api/hermes-feeds', {
      method: 'POST',
      headers: { Authorization: 'Bearer a', 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'addFeed',
        kind: 'ics',
        label: 'TEST league',
        url: 'https://feeds.example.test/TEST.ics',
        householdId: 'hh-attacker',
      }),
    }), { resolveCaller: async () => admin });
    expect(res.status).toBe(200);
    expect(dbInsertHermesFeed).toHaveBeenCalledWith(expect.objectContaining({ household_id: 'hh-real' }));
  });
});
