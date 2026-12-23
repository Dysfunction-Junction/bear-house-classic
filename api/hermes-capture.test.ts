import { describe, expect, it, vi } from 'vitest';
import { handleHermesCapture } from './hermes-capture.js';

vi.mock('./_ipRateLimit.js', () => ({
  checkIpRateLimit: vi.fn(async () => ({ allowed: true })),
  extractClientIp: () => '127.0.0.1',
}));
vi.mock('./_rateLimit.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));

const caller = {
  householdId: 'hh-real',
  memberId: 'm-parent-a',
  role: 'admin',
  canControlDevices: true,
};

describe('POST /api/hermes-capture', () => {
  it('queues shared text and does not send it to a model', async () => {
    const readImage = vi.fn();
    const stored: Array<{ body: string | null; source_key: string; household_id: string }> = [];
    const res = await handleHermesCapture(new Request('https://example.test/api/hermes-capture', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'share',
        title: 'TEST Soccer',
        text: 'TEST Soccer practice is on December 18, 2026 at 4:00 PM.',
        householdId: 'hh-attacker',
      }),
    }), {
      resolveCaller: async () => caller,
      getMemberSettings: async () => null,
      readImage,
      insertPending: async (row) => {
        stored.push(row);
        return { created: true };
      },
    });
    expect(res.status).toBe(200);
    expect(readImage).not.toHaveBeenCalled();
    expect(stored[0].household_id).toBe('hh-real');
    expect(stored[0].source_key).toBe('share');
    expect(stored[0].body).toContain('December 18, 2026');
    expect(JSON.stringify(stored)).not.toContain('hh-attacker');
  });

  it('reads a photo once, stores the quote, and drops the image bytes', async () => {
    const image = 'a'.repeat(40);
    const stored: Array<{ body: string | null; source_key: string }> = [];
    const res = await handleHermesCapture(new Request('https://example.test/api/hermes-capture', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'photo', imageBase64: image, mediaType: 'image/jpeg' }),
    }), {
      resolveCaller: async () => caller,
      getSettings: async () => null,
      getMemberSettings: async () => null,
      getGeminiKey: async () => 'test-key',
      readImage: async () => 'TEST Permission slip is due January 9, 2027.',
      insertPending: async (row) => {
        stored.push({ body: row.body, source_key: row.source_key });
        expect(JSON.stringify(row)).not.toContain(image);
        return { created: true };
      },
    });
    expect(res.status).toBe(200);
    expect(stored[0].source_key).toBe('photo');
    expect(stored[0].body).toContain('January 9, 2027');
    expect(stored[0].body).not.toContain(image);
  });

  it.each(['photo', 'voice', 'share'] as const)('stores and sends nothing for a %s when settings cannot be read', async (kind) => {
    const payload = {
      photo: { kind, imageBase64: 'a'.repeat(40), mediaType: 'image/jpeg' },
      voice: { kind, audioBase64: 'a'.repeat(40), mediaType: 'audio/webm' },
      share: { kind, title: 'TEST', text: 'TEST private note' },
    }[kind];
    const down = async () => { throw new Error('database down'); };
    const read = vi.fn(async () => 'TEST text');
    const insertPending = vi.fn(async () => ({ created: true }));
    const post = (deps: Parameters<typeof handleHermesCapture>[1]) => handleHermesCapture(new Request('https://example.test/api/hermes-capture', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }), { resolveCaller: async () => caller, getGeminiKey: async () => 'k', readImage: read, readAudio: read, insertPending, ...deps });

    expect((await post({ getMemberSettings: down, getSettings: async () => null })).status).toBe(503);
    if (kind !== 'share') {
      expect((await post({ getMemberSettings: async () => null, getSettings: down })).status).toBe(503);
    }
    expect(read).not.toHaveBeenCalled();
    expect(insertPending).not.toHaveBeenCalled();
  });

  it('refuses photo reading when the household turned cloud scanning off', async () => {
    const readImage = vi.fn();
    const res = await handleHermesCapture(new Request('https://example.test/api/hermes-capture', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'photo', imageBase64: 'a'.repeat(40), mediaType: 'image/jpeg' }),
    }), {
      resolveCaller: async () => caller, getMemberSettings: async () => null,
      getSettings: async () => ({ minors_cloud: 'off' } as never),
      readImage,
    });
    expect(res.status).toBe(409);
    expect(readImage).not.toHaveBeenCalled();
  });
});
