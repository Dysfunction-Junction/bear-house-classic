import { afterEach, describe, expect, it, vi } from 'vitest';
import { authedFetch } from './householdAuth';
import { correctPlace, HOUSE_LAYOUT_KEY, layoutRooms, recordSightings, resolveStorage, storagePlaces, withStoragePlaces } from './houseLayout';

vi.mock('./householdAuth', () => ({ authedFetch: vi.fn(), getAccessToken: vi.fn() }));

// An invented house. Never put a real layout here: this repo is public.
const layout = {
  rooms: [
    {
      name: 'Galley',
      storageLocations: [
        { id: 'g1', description: 'Blue crate', contents: [{ name: 'tea towels' }, { name: 'aprons' }] },
        { id: 'g2', description: 'Locked chest', accessibility: 'closed', contents: [] },
      ],
    },
    { name: 'Attic', storageLocations: [{ id: 'a1', description: 'Tin trunk', contents: [{ name: 'board\n games' }] }] },
  ],
};

describe('storagePlaces', () => {
  it('lists places with known contents and leaves out the unknown ones', () => {
    expect(storagePlaces(layout)).toEqual([
      { id: 'g1', label: 'Galley: Blue crate', contents: ['tea towels', 'aprons'] },
      { id: 'a1', label: 'Attic: Tin trunk', contents: ['board games'] },
    ]);
  });

  it.each([null, undefined, 'x', 7, [], {}, { rooms: 'x' }, { rooms: [null, 3, {}] },
    { rooms: [{ name: 'A', storageLocations: [{ id: 5, description: 'B', contents: [{ name: 'c' }] }, { id: 'd', contents: 'e' }] }] },
  ])('ignores a malformed layout: %j', (bad) => {
    expect(storagePlaces(bad)).toEqual([]);
  });

  it('keeps the first place when an id repeats, and limits the list', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `s${i % 70}`, description: `Box ${i}`, contents: [{ name: 'x' }] }));
    const places = storagePlaces({ rooms: [{ name: 'Shed', storageLocations: many }] });
    expect(places).toHaveLength(60);
    expect(places[0].label).toBe('Shed: Box 0');
  });
});

describe('withStoragePlaces', () => {
  it('returns the prompt unchanged without places', () => {
    expect(withStoragePlaces('Scan.', [])).toBe('Scan.');
  });

  it('adds every place after the prompt', () => {
    const prompt = withStoragePlaces('Scan.', storagePlaces(layout));
    expect(prompt.startsWith('Scan.\n')).toBe(true);
    expect(prompt).toContain('g1 | Galley: Blue crate | tea towels, aprons');
    expect(prompt).toContain('a1 | Attic: Tin trunk | board games');
    expect(prompt).not.toContain('Locked chest');
  });
});

describe('resolveStorage', () => {
  it('accepts only an id from the list', () => {
    const places = storagePlaces(layout);
    expect(resolveStorage('a1', places)).toBe('Attic: Tin trunk');
    for (const bad of ['g2', 'made-up', '', null, undefined, 4, {}]) expect(resolveStorage(bad, places)).toBeUndefined();
  });
});

describe('what the scanner saw', () => {
  const seen = (timesSeen: number) => ({ rooms: [{ name: 'Galley', storageLocations: [
    { id: 'g1', description: 'Blue crate', contents: [{ name: 'tea towels' }, { name: 'rope', source: 'scanner', timesSeen }] },
    { id: 'g2', description: 'Tin box', contents: [], locked: true },
  ] }] });

  it('suggests a place for it only from the second visit', () => {
    expect(storagePlaces(seen(1))[0].contents).toEqual(['tea towels']);
    expect(storagePlaces(seen(2))[0].contents).toEqual(['tea towels', 'rope']);
  });

  it('shows it and the empty places to a parent', () => {
    const [room] = layoutRooms(seen(1));
    expect(room.places.map((p) => [p.id, p.locked, p.contents.map((c) => c.fromScanner)])).toEqual([['g1', false, [false, true]], ['g2', true, []]]);
  });
});

describe('changing the layout', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.mocked(authedFetch).mockReset(); });

  it('keeps the layout that the server returns and reports what it recorded', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    vi.mocked(authedFetch).mockResolvedValue(new Response(JSON.stringify({ ok: true, layout, recorded: [{ storageId: 'g1', items: ['rope'] }] })));
    expect(await recordSightings([{ storageId: 'g1', items: ['rope', 'pills'] }])).toEqual([{ storageId: 'g1', items: ['rope'] }]);
    expect(setItem).toHaveBeenCalledWith(HOUSE_LAYOUT_KEY, JSON.stringify(layout));
    expect(JSON.parse(vi.mocked(authedFetch).mock.calls[0][1]!.body as string)).toEqual({ op: 'observe', sightings: [{ storageId: 'g1', items: ['rope', 'pills'] }] });
  });

  it('keeps the old copy when the server refuses', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    vi.mocked(authedFetch).mockResolvedValue(new Response(JSON.stringify({ error: 'Only a parent can do this' }), { status: 403 }));
    await expect(correctPlace({ storageId: 'g1', locked: true })).rejects.toThrow('Only a parent can do this');
    expect(setItem).not.toHaveBeenCalled();
  });
});
