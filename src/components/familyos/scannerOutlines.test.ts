// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tryOnDeviceVision } from '@/lib/onDeviceVision';
import { callClaudeVision } from '@/lib/familyos';
import { correctPlace, HOUSE_LAYOUT_KEY, recordSightings } from '@/lib/houseLayout';
import ChoreScanner from './ChoreScanner';
import HouseholdBrain from './HouseholdBrain';
import HouseLayoutPanel from './HouseLayoutPanel';

const state = vi.hoisted(() => ({ role: 'admin', trace: vi.fn(), sync: (_key: string) => {} }));
vi.mock('@/lib/sync', async (original) => ({ ...(await original<object>()), onSyncUpdate: (listener: (key: string) => void) => { state.sync = listener; return () => {}; } }));
vi.mock('@/lib/onDeviceVision', () => ({ tryOnDeviceVision: vi.fn() }));
vi.mock('@/lib/confetti', () => ({ triggerConfetti: vi.fn() }));
vi.mock('@/components/familyos/CameraViewer', () => ({ default: () => null }));
vi.mock('@/lib/outlineTracer', () => ({ createTracer: () => ({ trace: state.trace, stop: vi.fn() }) }));
vi.mock('@/lib/familyos', async (original) => ({ ...(await original<object>()), callClaudeVision: vi.fn() }));
vi.mock('@/lib/houseLayout', async (original) => ({ ...(await original<object>()), recordSightings: vi.fn(), correctPlace: vi.fn() }));
vi.mock('@/contexts/AppContext', () => ({
  useAppContext: () => ({ currentUser: { id: 'm1', name: 'Maya' }, currentRole: state.role, householdMembers: [] }),
}));

// An invented house. Never put a real layout here: this repo is public.
const layout = { rooms: [
  { name: 'Galley', storageLocations: [
    { id: 'g1', description: 'Blue crate', contents: [{ name: 'tea towels' }, { name: 'rope', source: 'scanner', timesSeen: 1 }] },
    { id: 'g2', description: 'Tin box', contents: [] },
    { id: 'g3', description: 'Bare hook', contents: [], locked: true },
  ] },
  { name: 'Attic', storageLocations: [{ id: 'a1', description: 'Trunk', contents: [], locked: true }] },
] };
const chore = (name: string, box: number[]) => ({ chore: name, detail: 'Here', priority: 'low', items: [{ label: name, box }] });
const answer = (body: unknown) => ({ ok: true, text: JSON.stringify(body), boxFormat: 'pixels' as const });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const data = new Map<string, string>([[HOUSE_LAYOUT_KEY, JSON.stringify(layout)]]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, String(v)); },
    removeItem: (k: string) => { data.delete(k); },
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size; },
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(2);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1920);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(1080);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,fixture-frame');
  state.role = 'admin';
  state.trace.mockReset().mockResolvedValue([[[0.1, 0.4], [0.2, 0.3], [0.3, 0.5]]]);
  vi.mocked(tryOnDeviceVision).mockReset().mockResolvedValue({ ok: false, source: 'on-device', text: '' } as never);
  vi.mocked(callClaudeVision).mockReset();
  vi.mocked(recordSightings).mockReset().mockImplementation(async (s) => s);
  vi.mocked(correctPlace).mockReset().mockResolvedValue();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Reflect.deleteProperty(navigator, 'mediaDevices');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const buttons = () => Array.from(host.querySelectorAll('button'));
const button = (name: RegExp) => buttons().find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent!.trim()));
async function click(name: RegExp) {
  const item = button(name);
  if (!item) throw new Error(`Missing button ${name}`);
  await act(async () => item.click());
}
async function pick(name: string, value: string) {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
  await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
}
const openScanner = () => act(async () => root.render(createElement(ChoreScanner, { onClose: vi.fn(), onSave: vi.fn() })));
const marks = () => [...host.querySelectorAll('[data-mark]')].map((g) => [g.getAttribute('data-mark'), g.querySelectorAll('polygon')[1].getAttribute('stroke')]);

it('traces each listed item and gives it the same number and color in the photo and the list', async () => {
  vi.mocked(callClaudeVision).mockResolvedValue(answer([chore('Fold jeans', [0, 0, 784, 441]), chore('Wash cup', [784, 441, 1568, 882])]));
  await openScanner();
  await click(/Capture & Analyze/);
  expect(vi.mocked(callClaudeVision).mock.calls[0][3]).toEqual({ width: 1568, height: 882 });
  expect(state.trace.mock.calls.map((c) => c[1])).toEqual([
    { left: 0, top: 0, right: 0.5, bottom: 0.5 }, { left: 0.5, top: 0.5, right: 1, bottom: 1 },
  ]);
  expect(marks()).toEqual([['1', '#ff2d55'], ['2', '#00e5ff']]);
  expect(button(/^Item 2: Wash cup$/)).toBeTruthy();
  await click(/^Wash cup/);
  expect([...host.querySelectorAll('[data-mark]')].map((g) => g.getAttribute('opacity'))).toEqual(['0.2', '1']);
  await click(/Back to camera/);
  expect(marks()).toEqual([]);
  await click(/^Fold jeans/);
  expect(marks()).toHaveLength(2);
});

it('never draws a box: an item without a shape gets only its number', async () => {
  state.trace.mockResolvedValue([]);
  vi.mocked(callClaudeVision).mockResolvedValue(answer([chore('Dry pan', [0, 0, 784, 441])]));
  await openScanner();
  await click(/Capture & Analyze/);
  expect(host.querySelectorAll('polygon')).toHaveLength(0);
  expect(button(/^Item 1: Dry pan$/)).toBeTruthy();
});

it('keeps the number of a chore that is seen again', async () => {
  vi.mocked(callClaudeVision).mockResolvedValueOnce(answer([chore('Fold jeans', [0, 0, 784, 441])]))
    .mockResolvedValueOnce(answer([chore('Wash cup', [784, 441, 1568, 882]), chore('Fold jeans', [0, 0, 700, 441])]));
  await openScanner();
  await click(/Capture & Analyze/);
  await click(/Capture & Analyze/);
  expect(vi.mocked(callClaudeVision).mock.calls[1][2]).toContain('- Fold jeans');
  expect(marks().map((m) => m[0]).sort()).toEqual(['1', '2']);
  expect(host.textContent!.match(/Fold jeans/g)).toHaveLength(1);
});

it('sends a photo that the phone read itself only after the user asks for outlines', async () => {
  vi.mocked(tryOnDeviceVision).mockResolvedValue({ ok: true, source: 'on-device', text: JSON.stringify([{ chore: 'Fold jeans', detail: 'Bed', priority: 'low' }]) });
  vi.mocked(callClaudeVision).mockResolvedValue(answer([chore('Fold the blue jeans', [0, 0, 784, 441])]));
  await openScanner();
  await click(/Capture & Analyze/);
  expect(callClaudeVision).not.toHaveBeenCalled();
  await click(/Outline these items/);
  expect(marks()).toHaveLength(1);
  expect(host.textContent).toContain('Fold the blue jeans');
  expect(host.textContent).not.toContain('Fold jeans');
});

it('keeps the list when the outline request fails, and when the answer uses the same words', async () => {
  vi.mocked(tryOnDeviceVision).mockResolvedValue({ ok: true, source: 'on-device', text: JSON.stringify([{ chore: 'Fold jeans', detail: 'Bed', priority: 'low' }]) });
  vi.mocked(callClaudeVision).mockResolvedValueOnce({ ok: false, text: 'busy' })
    .mockResolvedValueOnce(answer([chore('Fold jeans', [0, 0, 784, 441])]));
  await openScanner();
  await click(/Capture & Analyze/);
  await click(/Outline these items/);
  expect(host.textContent).toContain('Fold jeans');
  await click(/Outline these items/);
  expect(host.textContent!.match(/Fold jeans/g)).toHaveLength(1);
  expect(marks()).toHaveLength(1);
});

it('records what is in the picked room once, also when there are no chores', async () => {
  vi.mocked(callClaudeVision).mockResolvedValue(answer({ chores: [], seen: [
    { storageId: 'g1', items: ['candles'] }, { storageId: 'g3', items: ['keys'] }, { storageId: 'invented', items: ['x'] },
  ] }));
  await openScanner();
  await click(/Capture & Analyze/);
  expect(vi.mocked(callClaudeVision).mock.calls[0][2]).not.toContain('"seen"');
  expect(recordSightings).not.toHaveBeenCalled();
  const rooms = [...host.querySelectorAll('select[aria-label="Track storage in"] option')].map((o) => o.getAttribute('value'));
  expect(rooms).toEqual(['', 'Galley']);
  await pick('Track storage in', 'Galley');
  await click(/Capture & Analyze/);
  await click(/Capture & Analyze/);
  const prompt = vi.mocked(callClaudeVision).mock.calls[1][2];
  expect(prompt).toContain('g2 | Tin box | not known yet');
  expect(prompt).not.toContain('g3 |');
  expect(vi.mocked(recordSightings).mock.calls).toEqual([[[{ storageId: 'g1', items: ['candles'] }]]]);
  expect(host.textContent).toContain('Blue crate: candles');
});

it('says that the phone cannot check storage, and offers the cloud also without chores', async () => {
  vi.mocked(tryOnDeviceVision).mockResolvedValue({ ok: true, source: 'on-device', text: '[]' });
  vi.mocked(callClaudeVision).mockResolvedValue(answer({ chores: [], seen: [{ storageId: 'g2', items: ['candles'] }] }));
  await openScanner();
  await pick('Track storage in', 'Galley');
  await click(/Capture & Analyze/);
  expect(host.textContent).toContain('Storage not checked');
  await click(/^Check storage and outline items \(sends this and future photos to Claude\)$/);
  expect(host.textContent).toContain('Tin box: candles');
  await click(/^Turn off$/);
  await click(/Capture & Analyze/);
  expect(callClaudeVision).toHaveBeenCalledTimes(1);
});

it('starts no tracing when the answer comes after the scanner was closed', async () => {
  let reply!: (value: ReturnType<typeof answer>) => void;
  vi.mocked(callClaudeVision).mockReturnValue(new Promise((done) => { reply = done; }));
  await openScanner();
  await click(/Capture & Analyze/);
  await act(async () => root.render(null));
  await act(async () => reply(answer([chore('Fold jeans', [0, 0, 784, 441])])));
  expect(state.trace).not.toHaveBeenCalled();
});

it('does not cover the live camera with a late answer', async () => {
  let reply!: (value: ReturnType<typeof answer>) => void;
  vi.mocked(callClaudeVision).mockReturnValue(new Promise((done) => { reply = done; }));
  await openScanner();
  await click(/Capture & Analyze/);
  await click(/Live$/);
  await act(async () => reply(answer([chore('Fold jeans', [0, 0, 784, 441])])));
  expect(button(/Back to camera/)).toBeUndefined();
  await click(/^Fold jeans/);
  expect(marks()).toHaveLength(1);
});

it('keeps what the other parent changed while the form was open', async () => {
  await act(async () => root.render(createElement(HouseLayoutPanel, { onClose: vi.fn() })));
  await click(/^Blue crate/);
  const newer = structuredClone(layout) as { rooms: { storageLocations: Record<string, unknown>[] }[] };
  Object.assign(newer.rooms[0].storageLocations[0], { locked: true, description: 'Red crate', contents: [{ name: 'tea towels' }, { name: 'maps' }] });
  localStorage.setItem(HOUSE_LAYOUT_KEY, JSON.stringify(newer));
  await act(async () => state.sync(HOUSE_LAYOUT_KEY));
  await click(/^Remove tea towels$/);
  await click(/^Save$/);
  expect(correctPlace).toHaveBeenLastCalledWith({ storageId: 'g1', remove: ['tea towels'], confirm: ['rope'] });
});

it.each(['child', 'pet', null])('leaves storage tracking and corrections out of the page for %s', async (role) => {
  state.role = role as string;
  await openScanner();
  expect(host.querySelector('select[aria-label="Track storage in"]')).toBeNull();
  await act(async () => root.render(createElement(HouseholdBrain)));
  expect(button(/^Storage$/)).toBeUndefined();
});

it('lets a parent open the storage places from Household Brain', async () => {
  await act(async () => root.render(createElement(HouseholdBrain)));
  await click(/^Storage$/);
  expect(host.querySelector('[role="dialog"]')!.textContent).toContain('Nothing goes here');
});

it('sends only what a parent changed', async () => {
  await act(async () => root.render(createElement(HouseLayoutPanel, { onClose: vi.fn() })));
  await click(/^Blue crate/);
  await click(/^Remove rope$/);
  await click(/^Save$/);
  expect(correctPlace).toHaveBeenLastCalledWith({ storageId: 'g1', remove: ['rope'] });
  await click(/^Tin box/);
  await click(/^Nothing goes here$/);
  await click(/^Save$/);
  expect(correctPlace).toHaveBeenLastCalledWith({ storageId: 'g2', empty: true, locked: true });
  await click(/^Bare hook/);
  await click(/^Save$/);
  expect(correctPlace).toHaveBeenCalledTimes(2);
});
