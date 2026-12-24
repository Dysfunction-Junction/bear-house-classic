import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ getTokens: vi.fn(), deleteToken: vi.fn() }));
vi.mock('./_db.js', () => ({ dbGetPushTokensByHouseholdId: db.getTokens, dbDeletePushToken: db.deleteToken }));

const lines: string[] = [];
let pem = '';

beforeEach(async () => {
  lines.length = 0;
  vi.resetModules();
  db.getTokens.mockReset().mockResolvedValue(['push-device-1']);
  db.deleteToken.mockReset().mockResolvedValue(undefined);
  for (const method of ['warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => { lines.push(String(line)); });
  }
  if (!pem) {
    const pair = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true, ['sign', 'verify'],
    ) as CryptoKeyPair;
    const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    pem = btoa(String.fromCharCode(...der));
  }
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', JSON.stringify({ client_email: 'svc@test.example', private_key: pem, project_id: 'p' }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubFetch(sendResponse: () => Response, tokenStatus = 200) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('oauth2')
    ? new Response(JSON.stringify({ access_token: 'at-1', expires_in: 3600 }), { status: tokenStatus })
    : sendResponse()));
}

describe('notification failures leave a trace', () => {
  it('logs a refused push without the device token or the message', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), { status: 403 }));
    const { notifyPush } = await import('./_notify.js');
    await notifyPush('hh-1', 'Private title', 'Private body');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ route: 'notify', status: 403, fcmStatus: 'PERMISSION_DENIED' });
    expect(lines[0]).not.toMatch(/push-device-1|Private|at-1/);
  });

  it('treats an uninstalled app as normal cleanup', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: { status: 'UNREGISTERED' } }), { status: 404 }));
    const { notifyPush } = await import('./_notify.js');
    await notifyPush('hh-1', 't', 'b');
    expect(db.deleteToken).toHaveBeenCalledWith('push-device-1');
    expect(lines).toHaveLength(0);
  });

  it('logs a failed sign-in to FCM and still returns 0', async () => {
    stubFetch(() => new Response('{}'), 401);
    const { sendPushToTokens } = await import('./_notify.js');
    expect(await sendPushToTokens(['push-device-1'], 't', 'b')).toBe(0);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'error', op: 'sendPush', devices: 1 });
  });

  it('logs a broken service account without quoting it', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', 'SUPERSECRET{');
    const { sendPushToTokens } = await import('./_notify.js');
    expect(await sendPushToTokens(['x'], 't', 'b')).toBe(0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('SUPERSECRET');
  });

  it('logs an IFTTT refusal without the key', async () => {
    vi.stubEnv('IFTTT_WEBHOOKS_KEY', 'IFKEY');
    stubFetch(() => new Response('no', { status: 401 }));
    const { notifyIFTTT } = await import('./_notify.js');
    await notifyIFTTT('event', 'Private');
    expect(JSON.parse(lines[0])).toMatchObject({ route: 'notify', status: 401 });
    expect(lines[0]).not.toMatch(/IFKEY|Private/);
  });
});
