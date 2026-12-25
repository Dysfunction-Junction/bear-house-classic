import { traceObject } from './traceOutline';
import type { TraceJob, TraceResult } from './outlineTracer';

self.onmessage = (event: MessageEvent<TraceJob>) => {
  const { id, pixels, box } = event.data;
  let outlines: TraceResult['outlines'] = [];
  try { outlines = traceObject(pixels, box); } catch { /* The caller shows the item without a trace. */ }
  (self as unknown as { postMessage(result: TraceResult): void }).postMessage({ id, outlines });
};
