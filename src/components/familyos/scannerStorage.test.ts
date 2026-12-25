// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tryOnDeviceVision } from '@/lib/onDeviceVision';
import { HOUSE_LAYOUT_KEY } from '@/lib/houseLayout';
import HouseholdBrain from './HouseholdBrain';
import HomeMaintenance from './sections/HomeMaintenance';

vi.mock('@/lib/onDeviceVision', () => ({ tryOnDeviceVision: vi.fn() }));
vi.mock('@/lib/confetti', () => ({ triggerConfetti: vi.fn() }));
vi.mock('@/components/familyos/CameraViewer', () => ({ default: () => null }));
vi.mock('@/contexts/AppContext', () => ({
  useAppContext: () => ({ currentUser: { id: 'm1', name: 'Maya' }, currentRole: 'admin', householdMembers: [{ id: 'm1', name: 'Maya', role: 'admin' }] }),
}));

const layout = { rooms: [{ name: 'Galley', storageLocations: [{ id: 'g1', description: 'Blue crate', contents: [{ name: 'tea towels' }] }] }] };
const reply = JSON.stringify([
  { chore: 'Put away tea towels', detail: 'On the floor', priority: 'low', storageId: 'g1' },
  { chore: 'Put away hat', detail: 'On a chair', priority: 'low', storageId: 'invented' },
  { chore: 'Wipe spill', detail: 'By the door', priority: 'high', storageId: null },
]);

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, String(v)); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size; },
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(2);
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(640);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(480);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,fixture-frame');
  vi.mocked(tryOnDeviceVision).mockReset().mockResolvedValue({ ok: true, source: 'on-device', text: reply });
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

async function click(name: RegExp) {
  const item = Array.from(document.querySelectorAll('button')).find((b) => name.test(b.textContent?.trim() ?? ''));
  if (!item) throw new Error(`Missing button ${name}`);
  await act(async () => item.click());
}

const savedTasks = () => JSON.parse(localStorage.getItem('household_tasks') ?? '[]')
  .map((t: { text: string; properStorage?: string }) => [t.text, t.properStorage]);

it.each([
  { name: 'Household Brain', view: HouseholdBrain, open: /Scan/ },
  { name: 'Home Maintenance', view: HomeMaintenance, open: /Scan/ },
])('$name shows and saves only storage places from the layout', async ({ view, open }) => {
  localStorage.setItem(HOUSE_LAYOUT_KEY, JSON.stringify(layout));
  await act(async () => root.render(createElement(view)));
  await click(open);
  await click(/Capture & Analyze/);
  expect(vi.mocked(tryOnDeviceVision).mock.calls[0][1]).toContain('g1 | Galley: Blue crate | tea towels');
  expect(host.textContent?.match(/Goes in/g)).toHaveLength(1);
  expect(host.textContent).toContain('Goes in Galley: Blue crate');
  await click(/Save All/);
  expect(savedTasks()).toEqual([
    ['Put away tea towels', 'Galley: Blue crate'], ['Put away hat', undefined], ['Wipe spill', undefined],
  ]);
});

it('sends the old prompt and shows no place when the household has no layout', async () => {
  await act(async () => root.render(createElement(HouseholdBrain)));
  await click(/Scan/);
  await click(/Capture & Analyze/);
  const prompt = vi.mocked(tryOnDeviceVision).mock.calls[0][1];
  expect(prompt.endsWith('Focus only on what is clearly visible.')).toBe(true);
  expect(prompt).not.toContain('storageId');
  expect(host.textContent).toContain('Wipe spill');
  expect(host.textContent).not.toContain('Goes in');
});
