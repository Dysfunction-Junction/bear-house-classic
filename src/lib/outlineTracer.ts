import type { Box, Point } from './choreScan';
import { cropAround, traceObject, type Pixels } from './traceOutline';

/** Working size of the longest side. Bigger is slower and not visibly more exact. */
const WORK_SIDE = 200;
/** A full scan can have 20 things to trace. The rest of the phone keeps half of the cores. */
const MAX_WORKERS = 3;

export interface TraceJob { id: number; pixels: Pixels; box: Box }
export interface TraceResult { id: number; outlines: Point[][] }
export interface Tracer {
  /** Closed outlines as fractions of the photo, or none when no shape stands out. */
  trace(photo: HTMLCanvasElement, box: Box): Promise<Point[][]>;
  stop(): void;
}

/** Tracing runs in workers, so the camera and the buttons stay smooth. Without workers it
 * runs in place. */
export function createTracer(): Tracer {
  let workers: Worker[] = [];
  let nextId = 0;
  const waiting = new Map<number, { job: TraceJob; done: (outlines: Point[][]) => void }>();

  const inPlace = () => {
    workers.forEach((w) => w.terminate());
    workers = [];
    for (const { job, done } of waiting.values()) done(traceObject(job.pixels, job.box));
    waiting.clear();
  };
  if (typeof Worker !== 'undefined') {
    const count = Math.min(MAX_WORKERS, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
    workers = Array.from({ length: count }, () => {
      const worker = new Worker(new URL('./trace.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<TraceResult>) => {
        waiting.get(event.data.id)?.done(event.data.outlines);
        waiting.delete(event.data.id);
      };
      worker.onerror = inPlace;
      return worker;
    });
  }

  return {
    async trace(photo, box) {
      const crop = cropAround(box, photo);
      const scale = Math.min(1, WORK_SIDE / Math.max(crop.width, crop.height));
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(crop.width * scale));
      small.height = Math.max(1, Math.round(crop.height * scale));
      const ctx = small.getContext('2d', { willReadFrequently: true });
      if (!ctx) return [];
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo, crop.x, crop.y, crop.width, crop.height, 0, 0, small.width, small.height);
      const { width, height, data } = ctx.getImageData(0, 0, small.width, small.height);
      const inCrop: Box = {
        left: (box.left * photo.width - crop.x) / crop.width,
        right: (box.right * photo.width - crop.x) / crop.width,
        top: (box.top * photo.height - crop.y) / crop.height,
        bottom: (box.bottom * photo.height - crop.y) / crop.height,
      };
      const job: TraceJob = { id: nextId++, pixels: { width, height, data }, box: inCrop };
      const worker = workers[job.id % (workers.length || 1)];
      const outlines = worker
        ? await new Promise<Point[][]>((done) => { waiting.set(job.id, { job, done }); worker.postMessage(job); })
        : traceObject(job.pixels, job.box);
      return outlines.map((loop) => loop.map(([x, y]): Point => [
        (crop.x + x * crop.width) / photo.width, (crop.y + y * crop.height) / photo.height,
      ]));
    },
    stop() {
      workers.forEach((w) => w.terminate());
      workers = [];
      for (const { done } of waiting.values()) done([]);
      waiting.clear();
    },
  };
}
