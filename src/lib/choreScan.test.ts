import { describe, expect, it } from 'vitest';
import { parseScanReply, toBox, trackingRule } from './choreScan';

const size = { width: 800, height: 400 };

describe('toBox', () => {
  it('reads pixels as left, top, right, bottom and the 0-1000 grid as top, left, bottom, right', () => {
    const same = { left: 0.25, top: 0.5, right: 0.5, bottom: 0.75 };
    expect(toBox([200, 200, 400, 300], 'pixels', size)).toEqual(same);
    expect(toBox([500, 250, 750, 500], 'grid1000', size)).toEqual(same);
  });

  it('cuts off what is outside the photo and refuses what is not a box', () => {
    expect(toBox([-50, 0, 900, 400], 'pixels', size)).toEqual({ left: 0, top: 0, right: 1, bottom: 1 });
    for (const bad of [null, 'x', [1, 2, 3], [400, 0, 200, 300], [0, 0, 0, 0], [0, 0, NaN, 5], ['0', 0, 9, 9], [900, 0, 990, 300]]) {
      expect(toBox(bad, 'pixels', size)).toBeNull();
    }
  });
});

describe('parseScanReply', () => {
  const chore = { chore: 'Pick up shoes', detail: 'By the door', priority: 'low', items: [{ label: 'white shoes', box: [0, 0, 400, 200] }] };

  it('reads the plain list, also inside a code fence', () => {
    const reply = parseScanReply(`\`\`\`json\n${JSON.stringify([chore])}\n\`\`\``, 'pixels', size)!;
    expect(reply.chores[0]).toMatchObject({ chore: 'Pick up shoes', priority: 'low', items: [{ label: 'white shoes', box: { left: 0, top: 0, right: 0.5, bottom: 0.5 } }] });
    expect(reply.seen).toEqual([]);
  });

  it('reads the object, also when there are no chores', () => {
    expect(parseScanReply('{"chores":[],"seen":[{"storageId":"g1","items":["candles",7,""]},{"storageId":"","items":["x"]},{"items":[]}]}'))
      .toEqual({ chores: [], seen: [{ storageId: 'g1', items: ['candles'] }] });
  });

  it('keeps a chore whose box is unusable, without a place in the photo', () => {
    const reply = parseScanReply(JSON.stringify([{ ...chore, priority: 'urgent', items: [{ box: [9] }] }, { detail: 'no chore' }]), 'pixels', size)!;
    expect(reply.chores).toHaveLength(1);
    expect(reply.chores[0]).toMatchObject({ priority: 'medium', items: [] });
    expect(parseScanReply(JSON.stringify([chore]))!.chores[0].items).toEqual([]);
  });

  it.each(['', 'The room looks clean.', '[{"chore":"cut o'])('gives null for %j', (text) => {
    expect(parseScanReply(text)).toBeNull();
  });
});

it('also names the places whose contents are not known', () => {
  expect(trackingRule([{ id: 'g3', label: 'Tin box', contents: [] }])).toContain('g3 | Tin box | not known yet');
});
