/**
 * Rules for changing the household's storage layout (family_data key
 * `familyos_house_layout`). Pure functions: api/house-layout.ts reads and writes the row.
 *
 * A scan only adds or re-confirms items. Not seeing an item is not proof that it is
 * gone. A parent's correction always wins: a scan never brings back an item that a
 * parent removed, and never changes a locked place. A locked place with no contents
 * means "nothing goes here".
 */
export const HOUSE_LAYOUT_KEY = 'familyos_house_layout';

const MAX_ITEMS_PER_PLACE = 40;
const MAX_REMOVED = 80;
/** Live mode scans every few seconds. One visit to a place counts as one sighting. */
const SIGHTING_GAP_MS = 60 * 60 * 1000;

/** The layout reaches every device in the home, a child's too. The scan prompt asks to
 * leave these out; this is the check that does not depend on the model. */
const PRIVATE_ITEM = new RegExp(`\\b(${[
  'medicines?|medications?|meds|pills?|prescriptions?|insulin|syringes?|inhalers?',
  'passports?|documents?|paperwork|bills|certificates?|bank statements?|tax(es)?|credit cards?|debit cards?',
  'cash|money|wallets?|purses?|jewel\\w*|safes?',
  'guns?|handguns?|shotguns?|firearms?|rifles?|pistols?|revolvers?|weapons?|bullets?|ammo|ammunition',
  'gifts?|presents?',
  'alcohol|liquor|(beers?|wines?)(?! (glass|mug|rack|opener))|whisk(e)?ys?|vodka|rum|gin|tequila|bourbon',
  'cigarettes?|cigars?|tobacco|vapes?|cannabis|marijuana|condoms?|lube|sex toys?',
].join('|')})\\b`, 'i');

export type Json = Record<string, any>;
export interface Sighting { storageId: string; items: string[] }
export interface Correction {
  storageId: string;
  description?: string;
  roomName?: string;
  /** Typed by the parent. */
  add?: string[];
  remove?: string[];
  /** Scanner items that the parent looked at and kept. */
  confirm?: string[];
  /** Nothing is kept here: takes out every item, also one that was added a moment ago. */
  empty?: boolean;
  locked?: boolean;
}

const clean = (value: unknown): string => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

/** "Tea Towels" and "tea towel" are the same item, like "batteries" and "battery". The
 * result is only for comparing. Devices show 60 characters of a name, so more do not count. */
export function itemKey(name: unknown): string {
  return clean(name).slice(0, 60).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
      .replace(/ie$/, 'y').replace(/(ch|sh|x|ss|zz|o)e$/, '$1')).join(' ');
}

const objects = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v)) : [];

export function isLayout(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && Array.isArray((value as Json).rooms);
}

function findPlace(layout: Json, storageId: string): { room: Json; place: Json } | null {
  for (const room of objects(layout.rooms)) {
    const place = objects(room.storageLocations).find((p) => p.id === storageId);
    if (place) return { room, place };
  }
  return null;
}

/** Returns the changed copy, or null when the scan adds nothing new. */
export function applySightings(layout: Json, sightings: Sighting[], now: number): { layout: Json; recorded: Sighting[] } | null {
  const next = structuredClone(layout);
  const recorded: Sighting[] = [];
  for (const sighting of sightings) {
    const place = findPlace(next, sighting.storageId)?.place;
    if (!place || place.locked === true) continue;
    const contents = objects(place.contents);
    const removed = new Set((Array.isArray(place.removed) ? place.removed : []).map(itemKey));
    const names: string[] = [];
    for (const raw of sighting.items) {
      const name = clean(raw);
      const key = itemKey(name);
      if (!key || removed.has(key) || PRIVATE_ITEM.test(name)) continue;
      const known = contents.find((c) => itemKey(c.name) === key);
      if (known) {
        if (now - (Number(known.lastSeenAt) || 0) < SIGHTING_GAP_MS) continue;
        known.lastSeenAt = now;
        if (known.source === 'scanner') known.timesSeen = (Number(known.timesSeen) || 0) + 1;
        names.push(clean(known.name));
      } else if (contents.length < MAX_ITEMS_PER_PLACE) {
        contents.push({ name, source: 'scanner', timesSeen: 1, lastSeenAt: now });
        names.push(name);
      }
    }
    if (names.length === 0) continue;
    place.contents = contents;
    recorded.push({ storageId: sighting.storageId, items: names });
  }
  return recorded.length > 0 ? { layout: next, recorded } : null;
}

/** Returns the changed copy, or null when the place is not in the layout. The change names
 * single items, never the whole list: another parent or a scan may have changed the rest. */
export function applyCorrection(layout: Json, change: Correction, now: number): Json | null {
  const next = structuredClone(layout);
  const found = findPlace(next, change.storageId);
  if (!found) return null;
  const { room, place } = found;

  if (change.description !== undefined) place.description = clean(change.description);
  if (change.locked !== undefined) place.locked = change.locked;
  if (change.add || change.remove || change.confirm || change.empty) {
    const byKey = (names: string[] = []) => new Map(names.map((n): [string, string] => [itemKey(n), clean(n)]).filter(([key]) => key));
    const added = byKey(change.add);
    const confirmed = byKey(change.confirm);
    const out = byKey(change.remove);
    const before = objects(place.contents);
    if (change.empty) for (const c of before) out.set(itemKey(c.name), clean(c.name));
    for (const key of added.keys()) out.delete(key);
    const known = new Set(before.map((c) => itemKey(c.name)));
    place.contents = [
      ...before.filter((c) => !out.has(itemKey(c.name))).map((c) => {
        const key = itemKey(c.name);
        if (!added.has(key) && !confirmed.has(key)) return c;
        const { source: _source, timesSeen: _timesSeen, ...kept } = c; // No longer only a guess.
        return { ...kept, name: added.get(key) ?? c.name };
      }),
      ...[...added].filter(([key]) => !known.has(key)).map(([, name]) => ({ name })),
    ];
    const removed = byKey((Array.isArray(place.removed) ? place.removed : []).map(clean));
    for (const [key, name] of out) removed.set(key, name);
    for (const key of added.keys()) removed.delete(key);
    place.removed = [...removed.values()].slice(-MAX_REMOVED);
  }
  place.correctedAt = now;

  const roomName = clean(change.roomName);
  if (roomName && roomName.toLowerCase() !== clean(room.name).toLowerCase()) {
    room.storageLocations = objects(room.storageLocations).filter((p) => p !== place);
    let target = objects(next.rooms).find((r) => clean(r.name).toLowerCase() === roomName.toLowerCase());
    if (!target) {
      target = { id: `room_${now.toString(36)}`, name: roomName, storageLocations: [] };
      next.rooms.push(target);
    }
    target.storageLocations = [...objects(target.storageLocations), place];
  }
  return next;
}
