import { describe, expect, it } from 'vitest';
import { applyCorrection, applySightings, itemKey } from './_houseLayout';

// An invented house: this repo is public.
const house = () => ({
  scanSummary: 'kept',
  rooms: [
    { id: 'r1', name: 'Galley', storageLocations: [
      { id: 'g1', description: 'Blue crate', type: 'crate', contents: [{ name: 'tea towels', category: 'linen' }] },
      { id: 'g2', description: 'Coat rail', contents: [], locked: true },
      { id: 'g3', description: 'Tin box', contents: [] },
    ] },
    { id: 'r2', name: 'Loft', storageLocations: [] },
  ],
});
const T = 1_800_000_000_000;
const HOUR = 3_600_000;
const place = (layout: any, id: string) => layout.rooms.flatMap((r: any) => r.storageLocations).find((p: any) => p.id === id);
const names = (layout: any, id: string) => place(layout, id).contents.map((c: any) => c.name);

it('treats case, spacing and a plural s as the same item', () => {
  expect(itemKey(' Tea  Towels')).toBe(itemKey('tea-towel'));
  expect(itemKey('glass')).toBe('glass');
});

describe('a scan', () => {
  it('adds new items as scanner items and leaves the rest of the layout alone', () => {
    const before = house();
    const result = applySightings(before, [{ storageId: 'g3', items: ['Candles'] }], T)!;
    expect(result.recorded).toEqual([{ storageId: 'g3', items: ['Candles'] }]);
    expect(place(result.layout, 'g3').contents).toEqual([{ name: 'Candles', source: 'scanner', timesSeen: 1, lastSeenAt: T }]);
    expect(place(result.layout, 'g1')).toEqual(place(before, 'g1'));
    expect(result.layout.scanSummary).toBe('kept');
    expect(before).toEqual(house());
  });

  it('never changes a locked place, so "nothing goes here" stays true', () => {
    expect(applySightings(house(), [{ storageId: 'g2', items: ['jackets'] }], T)).toBeNull();
  });

  it('ignores a place that is not in the layout, and private items', () => {
    expect(applySightings(house(), [
      { storageId: 'invented', items: ['hats'] },
      { storageId: 'g3', items: ['pill bottles', 'cash box', 'Birthday gifts'] },
    ], T)).toBeNull();
  });

  it('counts one visit once, and a later visit again', () => {
    const first = applySightings(house(), [{ storageId: 'g3', items: ['candles', 'Candle'] }], T)!.layout;
    expect(names(first, 'g3')).toEqual(['candles']);
    expect(applySightings(first, [{ storageId: 'g3', items: ['candle'] }], T + 10_000)).toBeNull();
    const later = applySightings(first, [{ storageId: 'g3', items: ['candle'] }], T + HOUR)!.layout;
    expect(place(later, 'g3').contents).toEqual([{ name: 'candles', source: 'scanner', timesSeen: 2, lastSeenAt: T + HOUR }]);
  });
});

describe('a correction', () => {
  it('removes an item for good: a later scan does not bring it back', () => {
    const scanned = applySightings(house(), [{ storageId: 'g3', items: ['candles', 'matches'] }], T)!.layout;
    const fixed = applyCorrection(scanned, { storageId: 'g3', contents: ['matches'] }, T + 1)!;
    expect(place(fixed, 'g3').contents).toEqual([{ name: 'matches', lastSeenAt: T }]);
    expect(applySightings(fixed, [{ storageId: 'g3', items: ['Candle'] }], T + 9 * HOUR)).toBeNull();
    const restored = applyCorrection(fixed, { storageId: 'g3', contents: ['matches', 'candles'] }, T + 2)!;
    expect(place(restored, 'g3').removed).toEqual([]);
  });

  it('keeps the details of an item that stays', () => {
    const fixed = applyCorrection(house(), { storageId: 'g1', contents: ['Tea towel', 'aprons'] }, T)!;
    expect(place(fixed, 'g1').contents).toEqual([{ name: 'Tea towel', category: 'linen' }, { name: 'aprons' }]);
  });

  it('moves a place to a room that exists, or to a new room, without a copy left behind', () => {
    const moved = applyCorrection(house(), { storageId: 'g1', roomName: 'loft' }, T)!;
    expect(moved.rooms.map((r: any) => [r.name, r.storageLocations.map((p: any) => p.id)])).toEqual([['Galley', ['g2', 'g3']], ['Loft', ['g1']]]);
    const created = applyCorrection(house(), { storageId: 'g1', roomName: 'Boat Shed' }, T)!;
    expect(created.rooms.at(-1)).toMatchObject({ name: 'Boat Shed', storageLocations: [{ id: 'g1', type: 'crate' }] });
    expect(created.rooms).toHaveLength(3);
  });

  it('gives nothing for a place that is not in the layout', () => {
    expect(applyCorrection(house(), { storageId: 'invented', locked: true }, T)).toBeNull();
  });
});
