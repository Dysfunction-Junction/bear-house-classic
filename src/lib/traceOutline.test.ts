import { describe, expect, it } from 'vitest';
import { MinCut } from './maxFlow';
import type { Box, Point } from './choreScan';
import { cropAround, outerEdges, smooth, traceObject } from './traceOutline';

const W = 120;
const H = 90;
/** A drawn photo: a noisy floor with one shape on it. */
function photo(isObject: (x: number, y: number) => boolean, object: number[], floor: number[]) {
  const data = new Uint8ClampedArray(W * H * 4);
  let seed = 7;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const color = isObject(x + 0.5, y + 0.5) ? object : floor;
    for (let a = 0; a < 3; a++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      data[(y * W + x) * 4 + a] = color[a] + (seed / 2147483648 - 0.5) * 24;
    }
  }
  return { width: W, height: H, data };
}
const contains = (loop: Point[], x: number, y: number) => loop.reduce((odd, p, i) => {
  const q = loop[(i + 1) % loop.length];
  return (p[1] > y) !== (q[1] > y) && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0] ? !odd : odd;
}, false);
/** Shared area divided by total area: 1 is a perfect match. */
function match(loops: Point[][], isObject: (x: number, y: number) => boolean) {
  let both = 0;
  let either = 0;
  for (let y = 0.5; y < H; y++) for (let x = 0.5; x < W; x++) {
    const a = loops.some((l) => contains(l, x / W, y / H));
    const b = isObject(x, y);
    if (a && b) both++;
    if (a || b) either++;
  }
  return both / either;
}

describe('traceObject', () => {
  const ellipse = (x: number, y: number) => ((x - 60) / 28) ** 2 + ((y - 45) / 18) ** 2 < 1;
  const L = (x: number, y: number) => (x > 35 && x < 50 && y > 20 && y < 70) || (x > 35 && x < 85 && y > 55 && y < 70);
  const box: Box = { left: 28 / W, right: 92 / W, top: 16 / H, bottom: 74 / H };

  it.each([['ellipse', ellipse], ['L shape', L]] as const)('follows the edge of an %s, not the box', (_name, shape) => {
    const loops = traceObject(photo(shape, [40, 70, 160], [170, 120, 70]), box);
    expect(loops).toHaveLength(1);
    expect(match(loops, shape)).toBeGreaterThan(0.9);
    expect(loops[0].length).toBeGreaterThan(8);
  });

  it('still outlines something that looks much like its surroundings', () => {
    const loops = traceObject(photo(ellipse, [150, 150, 150], [138, 138, 138]), box);
    expect(match(loops, ellipse)).toBeGreaterThan(0.5);
  });

  it('gives nothing when nothing in the box stands out, instead of the box', () => {
    expect(traceObject(photo(() => false, [0, 0, 0], [150, 150, 150]), box)).toEqual([]);
    // Two kinds of surface that both go on past the box, like a counter against a wall.
    expect(traceObject(photo((_x, y) => y > 45, [90, 90, 95], [180, 180, 175]), box)).toEqual([]);
  });

  it('keeps a real rectangle that fills its box, also when the photo cuts it off', () => {
    const book = (x: number, y: number) => x > 28 && x < 92 && y > 16 && y < 74;
    expect(match(traceObject(photo(book, [160, 40, 40], [170, 170, 160]), box), book)).toBeGreaterThan(0.9);
    const cut = (x: number, y: number) => x < 60 && y > 40;
    expect(match(traceObject(photo(cut, [160, 40, 40], [170, 170, 160]), { left: 0, top: 38 / H, right: 62 / W, bottom: 1 }), cut)).toBeGreaterThan(0.9);
  });

  it('gives nothing when there are no surroundings to compare with', () => {
    expect(traceObject(photo(ellipse, [0, 0, 0], [255, 255, 255]), { left: 0, top: 0, right: 1, bottom: 1 })).toEqual([]);
  });
});

it('finds separate shapes, keeps corner-touching pixels apart or together without a crash, and ignores holes', () => {
  const rows = ['.......', '.###...', '.#.#.#.', '.###...', '....#..'];
  const mask = Uint8Array.from(rows.join('').split('').map((c) => (c === '#' ? 1 : 0)));
  const areas = outerEdges(mask, 7, 5).map((l) => Math.abs(l.reduce((s, p, i) => {
    const q = l[(i + 1) % l.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2);
  expect(areas.reduce((a, b) => a + b, 0)).toBe(9 + 1 + 1);
});

it('smooths a long edge to a few points', () => {
  const square: Point[] = [];
  for (let i = 0; i < 40; i++) square.push([i, 0]);
  for (let i = 0; i < 40; i++) square.push([40, i]);
  for (let i = 0; i < 40; i++) square.push([40 - i, 40]);
  for (let i = 0; i < 40; i++) square.push([0, 40 - i]);
  expect(smooth(square, 0.7).length).toBeLessThan(17);
});

it('keeps the crop inside the photo', () => {
  expect(cropAround({ left: 0, top: 0.9, right: 0.1, bottom: 1 }, { width: 200, height: 100 })).toEqual({ x: 0, y: 78, width: 32, height: 22 });
});

it('cuts a graph at its weakest edges, like every other way to split it', () => {
  let seed = 3;
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 60; round++) {
    const n = 7;
    const ends = Array.from({ length: n }, () => [next(9), next(9)]);
    const edges = Array.from({ length: 12 }, () => [next(n), next(n), next(6)]).filter(([a, b]) => a !== b);
    const cost = (onSource: (i: number) => boolean) =>
      ends.reduce((s, [source, sink], i) => s + (onSource(i) ? sink : source), 0)
      + edges.reduce((s, [a, b, c]) => s + (onSource(a) !== onSource(b) ? c : 0), 0);
    const cut = new MinCut(n, edges.length);
    ends.forEach(([source, sink], i) => cut.addTerminal(i + 1, source, sink));
    edges.forEach(([a, b, c]) => cut.addEdge(a + 1, b + 1, c));
    cut.solve();
    const least = Math.min(...Array.from({ length: 2 ** n }, (_, bits) => cost((i) => ((bits >> i) & 1) === 1)));
    expect(cost((i) => cut.isSource(i + 1))).toBe(least);
  }
});
