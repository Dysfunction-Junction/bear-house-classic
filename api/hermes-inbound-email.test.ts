import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./_ipRateLimit.js', () => ({
  checkIpRateLimit: vi.fn(async () => ({ allowed: true })),
  extractClientIp: () => '127.0.0.1',
}));
vi.mock('./_rateLimit.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}));

import { handleInboundEmail } from './hermes-inbound-email.js';
import { signInboundBody } from './_sources/inboundSignature.js';
import type { HermesInboxRow } from './_hermesTypes.js';

const SECRET = 'test-inbound-secret';
const MARKER = 'DROPPED-RAW-MARKER';

const inbox: HermesInboxRow = {
  household_id: 'hh-real',
  owner_member_id: 'm-parent-a',
  local_part: 'habcdefgh',
  enabled: true,
  created_at: '2026-12-14T00:00:00Z',
};

async function signedRequest(body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  const signature = await signInboundBody(secret, raw);
  return new Request('https://example.test/api/hermes-inbound-email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hermes-signature': signature },
    body: raw,
  });
}

describe('POST /api/hermes-inbound-email', () => {
  afterEach(() => {
    delete process.env.HERMES_INBOUND_EMAIL_SECRET;
    vi.restoreAllMocks();
  });

  it('rejects a missing or bad signature', async () => {
    process.env.HERMES_INBOUND_EMAIL_SECRET = SECRET;
    const res = await handleInboundEmail(new Request('https://example.test/api/hermes-inbound-email', {
      method: 'POST',
      body: '{}',
    }));
    expect(res.status).toBe(401);
  });

  it('stores the classified quote for the address owner and drops the raw marker', async () => {
    process.env.HERMES_INBOUND_EMAIL_SECRET = SECRET;
    const inserted: Array<{ household_id: string; body: string | null; visibility: string }> = [];
    const res = await handleInboundEmail(await signedRequest({
      to: 'habcdefgh@in.hotmessexpress.lol',
      from: 'billing@example.test',
      subject: 'TEST Electric bill',
      text: `TEST Amount due $42.00 due December 20, 2026.\n${MARKER}`,
      messageId: 'TEST-msg-1',
      householdId: 'hh-attacker',
    }), {
      getInbox: async () => inbox,
      getMemberSettings: async () => null,
      insertPending: async (row) => {
        inserted.push(row);
        return { created: true };
      },
    });
    expect(res.status).toBe(200);
    const json = await res.json() as { stored: number };
    expect(json.stored).toBe(1);
    expect(inserted[0].household_id).toBe('hh-real');
    expect(inserted[0].visibility).toBe('owner');
    expect(inserted[0].body).toContain('December 20, 2026');
    expect(inserted[0].body).not.toContain(MARKER);
    expect(JSON.stringify(inserted)).not.toContain('hh-attacker');
  });
});
