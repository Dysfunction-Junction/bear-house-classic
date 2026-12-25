import { extractJson } from './structuredText';
import type { StoragePlace } from './houseLayout';

/** Rectangle and points as fractions of the photo, so they fit it at any screen size. */
export interface Box { left: number; top: number; right: number; bottom: number }
export type Point = [x: number, y: number];
export type BoxFormat = 'pixels' | 'grid1000';
export interface ImageSize { width: number; height: number }

export interface ScannedItem { label: string; box: Box }
export interface ScannedChore {
  chore: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  storageId?: unknown;
  /** The exact things in the photo that the chore is about. */
  items: ScannedItem[];
}
export interface Sighting { storageId: string; items: string[] }

const MAX_ITEMS = 4;
const MAX_LABEL = 60;

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** For the cloud models. The phone's own AI keeps the short prompt with at most 4 chores,
 * because it is much smaller. */
export const CLOUD_SCAN_PROMPT = `You are scanning a photo of a room for chores and cleaning needs.

Work through the whole photo, one area at a time: the floor, under and behind furniture, tables and counters, the sink and stove, shelves, seats, the bed, and the corners. Look for dirty dishes, clutter, laundry, dust, spills, items out of place, trash, pet messes, unmade beds and dirty surfaces. Small things count too, such as a cup, a sock or a wrapper.

Rules:
- One chore for each separate job. Name the exact things you see, such as "Wash the blue bowl and two pots", not "Clean the kitchen".
- Report only what you can point to. If you are not sure what something is, describe how it looks. Do not guess.
- Things that are stored neatly in their place are not a chore.
- At most 12 chores, the most important first.

Return ONLY a valid JSON array (no markdown, no explanation) like:
[{"chore":"Pick up the jeans and the shirt","detail":"On the floor by the bed","priority":"medium"}]
"priority" is "high", "medium" or "low". If there are no chores, return an empty array: []`;

/** Without this, the same chore comes back in other words and is listed twice. */
export function alreadyListedRule(chores: string[]): string {
  return `These chores are already on the list:
${chores.slice(0, 40).map((c) => `- ${c}`).join('\n')}
When you see one of them again, use exactly the same "chore" text.`;
}

/** Asks where each chore is in the photo. The box only narrows down where to trace. The
 * server adds the coordinate rule, because it depends on which model answers. */
export const LOCATE_RULE = `Add "items" to every chore: the exact things in the photo that the chore is about, for example "items":[{"label":"blue jeans on the floor","box":[...]}]. Use one entry for each separate object or pile, at most ${MAX_ITEMS} for each chore. Draw each box tightly around that object only, not around the furniture or the area near it. Leave out a chore that you cannot point to in the photo.`;

/** Asks what is kept in the places of one room. The user picks the room, because places in
 * different rooms can look the same. */
export function trackingRule(places: StoragePlace[]): string {
  return `Also report what is kept in this room's storage places (id | place | known contents):
${places.map((p) => `${p.id} | ${p.label} | ${p.contents.join(', ') || 'not known yet'}`).join('\n')}

Return one JSON object instead of the array: {"chores":[...],"seen":[{"storageId":"...","items":["..."]}]}. In "seen", list only things that are clearly inside or on one of these places, at most 8 for each place, as short general names such as "board games". Use the known name when it is the same thing. Leave out clutter near the place, and leave out medicine, documents, money, jewelry, gifts, weapons, alcohol and tobacco. If you are not sure which place it is, leave it out. Never make up an id.`;
}

export function toBox(raw: unknown, format: BoxFormat, size: ImageSize): Box | null {
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [left, top, right, bottom] = format === 'pixels'
    ? [raw[0] / size.width, raw[1] / size.height, raw[2] / size.width, raw[3] / size.height]
    : [raw[1] / 1000, raw[0] / 1000, raw[3] / 1000, raw[2] / 1000];
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const box = { left: clamp(left), top: clamp(top), right: clamp(right), bottom: clamp(bottom) };
  return box.right - box.left > 0.005 && box.bottom - box.top > 0.005 ? box : null;
}

/** Reads the plain array of chores, or the object that also has "seen". Returns null when
 * the text has no usable JSON. */
export function parseScanReply(reply: string, format?: BoxFormat, size?: ImageSize): { chores: ScannedChore[]; seen: Sighting[] } | null {
  const array = reply.indexOf('[');
  const object = reply.indexOf('{');
  const isObject = object >= 0 && (array < 0 || object < array);
  const json = extractJson(reply, isObject ? '{' : '[');
  if (!json) return null;
  let data: any;
  try { data = JSON.parse(json); } catch { return null; }
  const rows = Array.isArray(data) ? data : data?.chores;

  const chores: ScannedChore[] = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const chore = text(row?.chore, 120);
    if (!chore) continue;
    const items: ScannedItem[] = [];
    if (format && size) {
      for (const item of Array.isArray(row.items) ? row.items : []) {
        const box = toBox(item?.box, format, size);
        if (box && items.length < MAX_ITEMS) items.push({ label: text(item.label, MAX_LABEL) || chore, box });
      }
    }
    chores.push({
      chore,
      detail: text(row.detail, 240),
      priority: ['high', 'medium', 'low'].includes(row.priority) ? row.priority : 'medium',
      storageId: row.storageId,
      items,
    });
  }

  const seen: Sighting[] = [];
  for (const row of !Array.isArray(data) && Array.isArray(data?.seen) ? data.seen : []) {
    const storageId = text(row?.storageId, 60);
    const names = (Array.isArray(row?.items) ? row.items : []).map((n: unknown) => text(n, 60)).filter(Boolean).slice(0, 12);
    if (storageId && names.length > 0) seen.push({ storageId, items: names });
  }
  return { chores, seen };
}
