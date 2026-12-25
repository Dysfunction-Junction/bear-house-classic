import type { Box, Point } from './choreScan';
import { MinCut } from './maxFlow';

/** Traces the visible edge of the object inside a box, on the device: no network, no model
 * download. The method is GrabCut (Rother, Kolmogorov, Blake, 2004): learn the colors of
 * the object and of what surrounds it, then cut where the photo has an edge. */

export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

const COLORS = 5; // Color groups for each side.
const ROUNDS = 4;
const EDGE_WEIGHT = 50;
const MARGIN = 0.35; // Surroundings to learn from, as a share of the box.
/** An object with the colors of its surroundings, such as a metal pot in a metal sink, can
 * vanish. Then the choice leans toward "object" a little more on each new try. */
const LEANS = [0, 1, 2, 3.5];
/** How much of the line may only follow the box, before there is no outline at all. A shape
 * that fills nearly the whole box is more suspect. */
const MAX_BOX_LINE = 0.25;
const FULL_BOX = 0.8;
const MAX_BOX_LINE_WHEN_FULL = 0.1;
const VISIBLE_EDGE = 30; // Color distance across a line that a person can see as an edge.
const MIN_LEFT = 0.2; // Below this share of the box, a round lost the object.
const MIN_SHARE = 0.12; // Smaller than this share of the box: the trace did not work.

/** One set of COLORS Gaussian color groups. */
class ColorModel {
  private readonly weight = new Float64Array(COLORS);
  private readonly mean = new Float64Array(COLORS * 3);
  private readonly inverse = new Float64Array(COLORS * 9);
  private readonly scale = new Float64Array(COLORS);

  learn(rgb: Float64Array, use: Uint8Array, wanted: number, group: Uint8Array): void {
    const count = new Float64Array(COLORS);
    const sum = new Float64Array(COLORS * 3);
    const prod = new Float64Array(COLORS * 9);
    let total = 0;
    for (let i = 0; i < use.length; i++) {
      if (use[i] !== wanted) continue;
      const g = group[i];
      count[g]++; total++;
      for (let a = 0; a < 3; a++) {
        const va = rgb[i * 3 + a];
        sum[g * 3 + a] += va;
        for (let b = 0; b < 3; b++) prod[g * 9 + a * 3 + b] += va * rgb[i * 3 + b];
      }
    }
    for (let g = 0; g < COLORS; g++) {
      this.weight[g] = total > 0 ? count[g] / total : 0;
      if (count[g] === 0) continue;
      const c = new Float64Array(9);
      for (let a = 0; a < 3; a++) this.mean[g * 3 + a] = sum[g * 3 + a] / count[g];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        c[a * 3 + b] = prod[g * 9 + a * 3 + b] / count[g] - this.mean[g * 3 + a] * this.mean[g * 3 + b];
      }
      const det = () => c[0] * (c[4] * c[8] - c[5] * c[7]) - c[1] * (c[3] * c[8] - c[5] * c[6]) + c[2] * (c[3] * c[7] - c[4] * c[6]);
      if (det() <= 1e-3) { c[0] += 0.1; c[4] += 0.1; c[8] += 0.1; } // One flat color has no spread.
      const d = Math.max(det(), 1e-6);
      this.scale[g] = 1 / Math.sqrt(d);
      this.inverse.set([
        c[4] * c[8] - c[5] * c[7], c[2] * c[7] - c[1] * c[8], c[1] * c[5] - c[2] * c[4],
        c[5] * c[6] - c[3] * c[8], c[0] * c[8] - c[2] * c[6], c[2] * c[3] - c[0] * c[5],
        c[3] * c[7] - c[4] * c[6], c[1] * c[6] - c[0] * c[7], c[0] * c[4] - c[1] * c[3],
      ].map((v) => v / d), g * 9);
    }
  }

  private density(g: number, r: number, gr: number, b: number): number {
    if (this.weight[g] === 0) return 0;
    const m = this.inverse;
    const o = g * 9;
    const x = r - this.mean[g * 3];
    const y = gr - this.mean[g * 3 + 1];
    const z = b - this.mean[g * 3 + 2];
    const far = x * (x * m[o] + y * m[o + 3] + z * m[o + 6]) + y * (x * m[o + 1] + y * m[o + 4] + z * m[o + 7]) + z * (x * m[o + 2] + y * m[o + 5] + z * m[o + 8]);
    return this.scale[g] * Math.exp(-0.5 * far);
  }

  closest(r: number, g: number, b: number): number {
    let best = 0;
    let most = -1;
    for (let k = 0; k < COLORS; k++) { const p = this.density(k, r, g, b); if (p > most) { most = p; best = k; } }
    return best;
  }

  cost(r: number, g: number, b: number): number {
    let p = 0;
    for (let k = 0; k < COLORS; k++) p += this.weight[k] * this.density(k, r, g, b);
    return -Math.log(Math.max(p, 1e-300));
  }
}

/** Splits the pixels of one side into COLORS groups (k-means, always the same start). */
function groupColors(rgb: Float64Array, use: Uint8Array, wanted: number, group: Uint8Array): void {
  const members: number[] = [];
  for (let i = 0; i < use.length; i++) if (use[i] === wanted) members.push(i);
  if (members.length === 0) return;
  const gap = (i: number, c: Float64Array, k: number) =>
    (rgb[i * 3] - c[k * 3]) ** 2 + (rgb[i * 3 + 1] - c[k * 3 + 1]) ** 2 + (rgb[i * 3 + 2] - c[k * 3 + 2]) ** 2;
  const center = new Float64Array(COLORS * 3);
  for (const i of members) for (let a = 0; a < 3; a++) center[a] += rgb[i * 3 + a] / members.length;
  // Each new center starts at the color that is far from the ones before it. The 98th
  // percentile, not the farthest, so that one stray pixel is not a color group.
  const nearest = new Float64Array(members.length).fill(Infinity);
  for (let k = 1; k < COLORS; k++) {
    members.forEach((i, n) => { nearest[n] = Math.min(nearest[n], gap(i, center, k - 1)); });
    const limit = Float64Array.from(nearest).sort()[Math.floor(0.98 * (members.length - 1))];
    const pick = members[nearest.findIndex((d) => d >= limit)];
    for (let a = 0; a < 3; a++) center[k * 3 + a] = rgb[pick * 3 + a];
  }
  for (let round = 0; round < 8; round++) {
    const sum = new Float64Array(COLORS * 3);
    const count = new Float64Array(COLORS);
    for (const i of members) {
      let best = 0;
      let least = Infinity;
      for (let k = 0; k < COLORS; k++) { const d = gap(i, center, k); if (d < least) { least = d; best = k; } }
      group[i] = best; count[best]++;
      for (let a = 0; a < 3; a++) sum[best * 3 + a] += rgb[i * 3 + a];
    }
    for (let k = 0; k < COLORS; k++) if (count[k] > 0) for (let a = 0; a < 3; a++) center[k * 3 + a] = sum[k * 3 + a] / count[k];
  }
}

const AROUND: [dx: number, dy: number, weight: number][] = [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT1_2], [-1, 1, Math.SQRT1_2]];

/** Returns 1 for each object pixel. `inside` marks the pixels that may be the object. */
export function cutOut(rgb: Float64Array, width: number, height: number, inside: Uint8Array, lean = 0): Uint8Array {
  const n = width * height;
  let label: Uint8Array = Uint8Array.from(inside);
  const start = label.reduce((sum, v) => sum + v, 0);
  const group = new Uint8Array(n);
  groupColors(rgb, label, 0, group);
  groupColors(rgb, label, 1, group);
  const back = new ColorModel();
  const front = new ColorModel();
  back.learn(rgb, label, 0, group);
  front.learn(rgb, label, 1, group);

  const difference = (i: number, j: number) =>
    (rgb[i * 3] - rgb[j * 3]) ** 2 + (rgb[i * 3 + 1] - rgb[j * 3 + 1]) ** 2 + (rgb[i * 3 + 2] - rgb[j * 3 + 2]) ** 2;
  const eachPair = (visit: (i: number, j: number, weight: number) => void) => {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (const [dx, dy, weight] of AROUND) {
      const u = x + dx;
      const v = y + dy;
      if (u >= 0 && u < width && v < height) visit(y * width + x, v * width + u, weight);
    }
  };
  let sum = 0;
  let pairs = 0;
  eachPair((i, j) => { sum += difference(i, j); pairs++; });
  const beta = sum > 0 ? pairs / (2 * sum) : 0;

  for (let round = 0; round < ROUNDS; round++) {
    if (round > 0) {
      for (let i = 0; i < n; i++) group[i] = (label[i] ? front : back).closest(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
      back.learn(rgb, label, 0, group);
      front.learn(rgb, label, 1, group);
    }
    const cut = new MinCut(n, pairs);
    for (let i = 0; i < n; i++) {
      if (inside[i]) cut.addTerminal(i + 1, lean + back.cost(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), front.cost(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]));
      else cut.addTerminal(i + 1, 0, 9 * EDGE_WEIGHT);
    }
    eachPair((i, j, weight) => cut.addEdge(i + 1, j + 1, EDGE_WEIGHT * weight * Math.exp(-beta * difference(i, j))));
    cut.solve();
    let left = 0;
    const next = new Uint8Array(n);
    for (let i = 0; i < n; i++) { next[i] = inside[i] && cut.isSource(i + 1) ? 1 : 0; left += next[i]; }
    // Some objects shrink away over the rounds. Keep the last round that still had a shape.
    if (left < MIN_LEFT * start) return round > 0 ? label : next;
    label = next;
  }
  return label;
}

/** Grows (or, with value 0, shrinks) the shape by `radius` pixels. */
function spread(mask: Uint8Array, width: number, height: number, radius: number, value: 0 | 1): Uint8Array {
  let from = mask;
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const next = Uint8Array.from(from);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      for (let r = -radius; r <= radius; r++) {
        const u = x + dx * r;
        const v = y + dy * r;
        if (u >= 0 && u < width && v >= 0 && v < height && from[v * width + u] === value) { next[y * width + x] = value; break; }
      }
    }
    from = next;
  }
  return from;
}

/** Outer edges of every separate shape, as closed loops on the pixel grid. Holes are left out. */
export function outerEdges(mask: Uint8Array, width: number, height: number): Point[][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  // Directions: right, down, left, up. The object is always on the right-hand side.
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const visited = new Uint8Array(width * height); // Top sides that a loop already used.
  const loops: Point[][] = [];
  for (let sy = 0; sy < height; sy++) for (let sx = 0; sx < width; sx++) {
    if (!on(sx, sy) || on(sx, sy - 1) || visited[sy * width + sx]) continue;
    const loop: Point[] = [];
    let [x, y, d] = [sx, sy, 0];
    let area = 0;
    do {
      if (d === 0) visited[y * width + x] = 1;
      loop.push([x, y]);
      area += x * DY[d] - y * DX[d];
      x += DX[d]; y += DY[d];
      // The two pixels ahead of the corner, seen in the walking direction.
      const ahead = (side: 0 | 1) => { // 0: right-hand pixel, 1: left-hand pixel
        const s = side === 0 ? (d + 1) % 4 : (d + 3) % 4;
        const cx = x + (DX[d] + DX[s] - 1) / 2;
        const cy = y + (DY[d] + DY[s] - 1) / 2;
        return on(cx, cy);
      };
      if (!ahead(0)) d = (d + 1) % 4;
      else if (ahead(1)) d = (d + 3) % 4;
    } while (x !== sx || y !== sy || d !== 0);
    if (area > 0) loops.push(loop);
  }
  return loops;
}

/** Rounds off the pixel steps, then keeps only the points that shape the line. */
export function smooth(loop: Point[], tolerance: number): Point[] {
  const n = loop.length;
  const reach = Math.min(3, Math.floor(n / 8));
  const soft = loop.map((_, i): Point => {
    let x = 0;
    let y = 0;
    for (let k = -reach; k <= reach; k++) { const p = loop[(i + k + n) % n]; x += p[0]; y += p[1]; }
    return [x / (2 * reach + 1), y / (2 * reach + 1)];
  });
  const keep = new Uint8Array(n);
  let far = 0;
  soft.forEach((p, i) => { if (Math.hypot(p[0] - soft[0][0], p[1] - soft[0][1]) > Math.hypot(soft[far][0] - soft[0][0], soft[far][1] - soft[0][1])) far = i; });
  keep[0] = 1; keep[far] = 1;
  const work: [number, number][] = [[0, far], [far, n]];
  while (work.length > 0) {
    const [a, b] = work.pop()!;
    const p = soft[a];
    const q = soft[b % n];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let worst = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const off = Math.abs((q[0] - p[0]) * (soft[i][1] - p[1]) - (q[1] - p[1]) * (soft[i][0] - p[0])) / length;
      if (off > worst) { worst = off; at = i; }
    }
    if (at > 0) { keep[at] = 1; work.push([a, at], [at, b]); }
  }
  return soft.filter((_, i) => keep[i]);
}

const loopArea = (loop: Point[]) => Math.abs(loop.reduce((sum, p, i) => {
  const q = loop[(i + 1) % loop.length];
  return sum + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;

/** Share of the line that lies on the box where the photo shows no edge. A counter or a glass
 * wall goes on past its box, so its "outline" would only be the box. The frame of the photo
 * does not count: an object can be cut off there. `limits`: left, top, right, bottom. */
function followsBox(loops: Point[][], rgb: Float64Array, width: number, height: number, limits: number[]): number {
  const color = (x: number, y: number) => [0, 1, 2].map((a) => {
    let sum = 0;
    let count = 0;
    for (let v = Math.max(0, Math.round(y) - 1); v <= Math.min(height - 1, Math.round(y) + 1); v++) {
      for (let u = Math.max(0, Math.round(x) - 1); u <= Math.min(width - 1, Math.round(x) + 1); u++) { sum += rgb[(v * width + u) * 3 + a]; count++; }
    }
    return sum / count;
  });
  let all = 0;
  let follows = 0;
  for (const loop of loops) for (const [x, y] of loop) {
    const side = [x, y, x, y].findIndex((at, i) => Math.abs(at - limits[i]) <= 2);
    const [dx, dy] = side < 0 ? [0, 0] : [[-1, 0], [0, -1], [1, 0], [0, 1]][side];
    const [ox, oy] = [x + 5 * dx, y + 5 * dy];
    if (ox < 0 || oy < 0 || ox >= width || oy >= height) continue;
    all++;
    if (side < 0) continue;
    const within = color(x - 4 * dx, y - 4 * dy);
    const beyond = color(ox, oy);
    if (Math.hypot(...within.map((c, a) => c - beyond[a])) < VISIBLE_EDGE) follows++;
  }
  return all > 0 ? follows / all : 1;
}

/** The part of the photo to look at, in whole pixels of the photo. */
export function cropAround(box: Box, size: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const dx = Math.max((box.right - box.left) * size.width * MARGIN, 12);
  const dy = Math.max((box.bottom - box.top) * size.height * MARGIN, 12);
  const x = Math.max(0, Math.floor(box.left * size.width - dx));
  const y = Math.max(0, Math.floor(box.top * size.height - dy));
  return {
    x, y,
    width: Math.min(size.width, Math.ceil(box.right * size.width + dx)) - x,
    height: Math.min(size.height, Math.ceil(box.bottom * size.height + dy)) - y,
  };
}

/** `pixels` is a crop of the photo and `box` is the narrowed-down area as fractions of that
 * crop. Returns closed shapes as fractions of the crop, largest first, or none when no
 * object stands out from its surroundings. */
export function traceObject(pixels: Pixels, box: Box): Point[][] {
  const { width, height, data } = pixels;
  const n = width * height;
  const rgb = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) rgb[i * 3 + a] = data[i * 4 + a];
  const inside = new Uint8Array(n);
  let area = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const fx = (x + 0.5) / width;
    const fy = (y + 0.5) / height;
    if (fx >= box.left && fx <= box.right && fy >= box.top && fy <= box.bottom) { inside[y * width + x] = 1; area++; }
  }
  if (area < 40 || n - area < 40) return [];

  const radius = Math.max(1, Math.round(Math.max(width, height) / 160));
  let loops: { loop: Point[]; area: number }[] = [];
  for (const lean of LEANS) {
    let mask = cutOut(rgb, width, height, inside, lean);
    mask = spread(spread(mask, width, height, radius, 0), width, height, radius, 1); // Drops thin bits.
    mask = spread(spread(mask, width, height, 2 * radius, 1), width, height, 2 * radius, 0); // Closes gaps.
    loops = outerEdges(mask, width, height).map((loop) => ({ loop, area: loopArea(loop) })).sort((a, b) => b.area - a.area);
    if (loops.length > 0 && loops[0].area >= MIN_SHARE * area) break;
    loops = [];
  }
  loops = loops.filter((l) => l.area >= 0.15 * loops[0].area).slice(0, 3);
  const limits = [box.left * width, box.top * height, box.right * width, box.bottom * height];
  const full = loops.reduce((sum, l) => sum + l.area, 0) > FULL_BOX * area;
  if (followsBox(loops.map((l) => l.loop), rgb, width, height, limits) > (full ? MAX_BOX_LINE_WHEN_FULL : MAX_BOX_LINE)) return [];
  return loops.map((l) => smooth(l.loop, Math.max(width, height) / 300).map(([x, y]): Point => [x / width, y / height]));
}
