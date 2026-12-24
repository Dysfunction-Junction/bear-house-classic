import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./_haConfig.js', () => ({ resolveHaConfig: vi.fn() }));
vi.mock('./_aiKeys.js', () => ({ resolveAiKeys: vi.fn() }));
vi.mock('./_rateLimit.js', () => ({ checkRateLimit: vi.fn() }));
vi.mock('./_log.js', () => ({ logWarn: vi.fn() }));

import { resolveAiKeys } from './_aiKeys.js';
import { lookThroughCameras } from './_haCameraLook';
import { resolveHaConfig } from './_haConfig.js';
import { logWarn } from './_log.js';
import { checkRateLimit } from './_rateLimit.js';

const cam = (id: string, name: string, state = 'idle') => ({ entity_id: `camera.${id}`, state, attributes: { friendly_name: name } });
const STATES = [cam('kitchen_hd', 'Kitchen'), cam('kitchen_sd', 'Kitchen', 'unavailable'), cam('den', 'Den'), cam('barn', 'Barn', 'unavailable'), { entity_id: 'light.den', state: 'on' }];
const picture = () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
const says = (answer: unknown) => Response.json({ candidates: [{ content: { parts: [{ text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] } }] });

let fetchMock: ReturnType<typeof vi.fn>;
/** Answers each kind of request. A function that throws is a dead connection. */
function serve(on: { states?: () => Response; image?: () => Response; model?: () => Response } = {}) {
  fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('/api/states')) return (on.states ?? (() => Response.json(STATES)))();
    if (url.includes('/api/camera_proxy/')) return (on.image ?? picture)();
    return (on.model ?? (() => says({ found: true, picture: 1, place: 'on the counter' })))();
  });
  vi.stubGlobal('fetch', fetchMock);
}
const called = (part: string) => fetchMock.mock.calls.filter(([url]) => String(url).includes(part));
const look = (...names: string[]) => lookThroughCameras({ householdId: 'home', object: 'keys', pick: () => names });

beforeEach(() => {
  process.env.HOME_ASSISTANT_HOUSEHOLD_ID = 'home';
  vi.mocked(resolveHaConfig).mockResolvedValue({ haUrl: 'https://ha.test', haToken: 'secret', shared: true });
  vi.mocked(resolveAiKeys).mockResolvedValue({ anthropicKey: undefined, geminiKey: 'g' });
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(logWarn).mockReset();
  serve();
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.HOME_ASSISTANT_HOUSEHOLD_ID; });

describe('lookThroughCameras', () => {
  it('works as soon as Home Assistant answers again, with nothing to switch on', async () => {
    serve({ states: () => { throw new Error('down'); } });
    expect(await look('Kitchen')).toEqual({ status: 'offline' });
    serve();
    expect(await look('Kitchen')).toEqual({ status: 'looked', cameras: ['Kitchen'], sighting: { place: 'on the counter', camera: 'Kitchen' } });
    expect(called('camera_proxy').map(([url]) => url)).toEqual(['https://ha.test/api/camera_proxy/camera.kitchen_hd']);
  });

  it.each([[502, 'offline'], [401, 'bad_token'], [403, 'bad_token']])('reports status %i as %s', async (status, expected) => {
    serve({ states: () => new Response('', { status }) });
    expect(await look('Kitchen')).toEqual({ status: expected });
  });

  it('never shows the shared house to another household', async () => {
    const other = { householdId: 'other', object: 'keys', pick: () => ['Kitchen'] };
    expect(await lookThroughCameras(other)).toEqual({ status: 'not_connected' });
    delete process.env.HOME_ASSISTANT_HOUSEHOLD_ID;
    expect(await look('Kitchen')).toEqual({ status: 'not_connected' });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.mocked(resolveHaConfig).mockResolvedValue({ haUrl: 'https://own.test', haToken: 't' });
    expect(await lookThroughCameras(other)).toMatchObject({ status: 'looked' });
  });

  it('takes no picture until the user names a camera, and at most three', async () => {
    expect(await look()).toEqual({ status: 'choose', cameras: ['Kitchen', 'Den'] });
    serve({ states: () => Response.json(['A', 'B', 'C', 'D'].map((n) => cam(n, n))) });
    expect(await look('A', 'B', 'C', 'D')).toMatchObject({ status: 'choose' });
    expect(called('camera_proxy')).toHaveLength(0);
  });

  it('says so when there is no camera or no picture', async () => {
    expect(await look('Barn')).toEqual({ status: 'camera_off', cameras: ['Barn'] });
    serve({ image: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) });
    expect(await look('Den')).toEqual({ status: 'camera_off', cameras: ['Den'] });
    serve({ states: () => Response.json([]) });
    expect(await look('Den')).toEqual({ status: 'no_cameras' });
    expect(called('googleapis')).toHaveLength(0);
  });

  it('sends every named picture and maps the answer to its camera', async () => {
    serve({ model: () => says({ found: true, picture: 2, place: ' on\nthe "sofa" ' }) });
    expect(await look('Kitchen', 'Den')).toMatchObject({ sighting: { place: 'on the sofa', camera: 'Den' } });
    const body = JSON.parse(String(called('googleapis')[0][1].body));
    expect(body.contents[0].parts.filter((p: object) => 'inlineData' in p)).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('reads "not found" and refuses an answer that it cannot use', async () => {
    serve({ model: () => says({ found: false }) });
    expect(await look('Den')).toMatchObject({ status: 'looked', sighting: null });
    for (const bad of ['I see keys!', '{"found":true}', { found: 'yes', place: 'sofa' }]) {
      serve({ model: () => says(bad) });
      expect(await look('Den')).toEqual({ status: 'failed' });
    }
    serve({ model: () => says({ found: true, picture: 7, place: 'sofa' }) });
    expect(await look('Den', 'Kitchen')).toEqual({ status: 'failed' });
  });

  it('logs only the status when the image model fails', async () => {
    serve({ model: () => new Response('keys', { status: 500 }) });
    expect(await look('Den')).toEqual({ status: 'failed' });
    expect(JSON.stringify(vi.mocked(logWarn).mock.calls)).not.toContain('keys');
  });

  it('stops without a picture when there is no key or too many looks', async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
    expect(await look('Den')).toEqual({ status: 'busy' });
    vi.mocked(resolveAiKeys).mockResolvedValue({ anthropicKey: 'a', geminiKey: undefined });
    expect(await look('Den')).toEqual({ status: 'no_reader' });
    expect(called('camera_proxy')).toHaveLength(0);
  });

  it('gives up before the chat route runs out of time', async () => {
    vi.useFakeTimers();
    try {
      const timeout = vi.spyOn(AbortSignal, 'timeout');
      await look('Den');
      expect(Math.max(...timeout.mock.calls.map(([ms]) => ms))).toBeLessThanOrEqual(12_000);
      expect(called('googleapis')[0][1].signal).toBe(timeout.mock.results[0].value);
    } finally { vi.useRealTimers(); vi.restoreAllMocks(); }
  });
});
