import { loadJSON } from './familyos';
import { authedFetch } from './householdAuth';
import type { Sighting } from './choreScan';

/** Household-private list of storage places. The data lives in family_data only:
 * this repo is public, so a real layout must never be committed. */
export const HOUSE_LAYOUT_KEY = 'familyos_house_layout';

const MAX_PLACES = 60;

export interface StoragePlace {
  id: string;
  /** Readable place, e.g. "Kitchen: Tall pantry cabinet". */
  label: string;
  contents: string[];
}

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v) => v !== null && typeof v === 'object') : [];

export interface LayoutItem {
  name: string;
  /** Only the scanner's word for it, so far. */
  fromScanner: boolean;
  timesSeen: number;
}
export interface LayoutPlace { id: string; description: string; contents: LayoutItem[]; locked: boolean }
export interface LayoutRoom { name: string; places: LayoutPlace[] }

/** Every room and place, also the empty ones. Anything malformed is skipped. */
export function layoutRooms(layout: unknown): LayoutRoom[] {
  if (layout === null || typeof layout !== 'object') return [];
  const ids = new Set<string>();
  return list((layout as Record<string, unknown>).rooms).map((room) => ({
    name: text(room.name, 40),
    places: list(room.storageLocations).flatMap((storage): LayoutPlace[] => {
      const id = text(storage.id, 60);
      const description = text(storage.description, 80);
      if (!id || !description || ids.has(id)) return [];
      ids.add(id);
      return [{
        id, description, locked: storage.locked === true,
        contents: list(storage.contents).flatMap((c): LayoutItem[] => {
          const name = text(c.name, 60);
          return name ? [{ name, fromScanner: c.source === 'scanner', timesSeen: Number(c.timesSeen) || 0 }] : [];
        }),
      }];
    }),
  })).filter((room) => room.name);
}

export const loadLayoutRooms = (): LayoutRoom[] => layoutRooms(loadJSON<unknown>(HOUSE_LAYOUT_KEY, null));

/** One sighting can be clutter that happened to lie there. The scanner's own items count
 * as "kept there" from the second visit, or as soon as a parent confirms them. */
const SIGHTINGS_TO_TRUST = 2;

/** Flattens a layout to the places a scan may suggest. Places with no known
 * contents are left out: nobody has said what belongs there, so naming one
 * would be a guess. */
export function storagePlaces(layout: unknown): StoragePlace[] {
  return layoutRooms(layout).flatMap((room) => room.places.map((place) => ({
    id: place.id,
    label: `${room.name}: ${place.description}`,
    contents: place.contents.filter((c) => !c.fromScanner || c.timesSeen >= SIGHTINGS_TO_TRUST).map((c) => c.name),
  }))).filter((place) => place.contents.length > 0).slice(0, MAX_PLACES);
}

export function loadStoragePlaces(): StoragePlace[] {
  return storagePlaces(loadJSON<unknown>(HOUSE_LAYOUT_KEY, null));
}

/** Without places the prompt is returned unchanged. */
export function withStoragePlaces(prompt: string, places: StoragePlace[]): string {
  if (places.length === 0) return prompt;
  return `${prompt}

This home has these storage places (id | place | what is kept there):
${places.map((p) => `${p.id} | ${p.label} | ${p.contents.join(', ')}`).join('\n')}

Add "storageId" to every chore. When the chore is putting things away and one place above already keeps that kind of thing, use its id. Otherwise use null: for cleaning, trash, dirty dishes or dirty laundry, or when you are not sure. Never make up an id.`;
}

/** The model's answer is not trusted: an id that is not on the list gives no place. */
export function resolveStorage(storageId: unknown, places: StoragePlace[]): string | undefined {
  return places.find((p) => p.id === storageId)?.label;
}

export interface LayoutCorrection {
  storageId: string;
  description?: string;
  roomName?: string;
  add?: string[];
  remove?: string[];
  /** Scanner items that the parent looked at and kept. */
  confirm?: string[];
  empty?: boolean;
  locked?: boolean;
}

/** The server checks the role, applies the change to the newest layout and returns it. The
 * copy on this device is replaced directly: saveJSON would try to write the whole row. */
async function changeLayout(body: { op: 'observe'; sightings: Sighting[] } | { op: 'correct'; change: LayoutCorrection }): Promise<Sighting[]> {
  const res = await authedFetch('/api/house-layout', { method: 'POST', body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Could not save (${res.status})`);
  if (data.layout) localStorage.setItem(HOUSE_LAYOUT_KEY, JSON.stringify(data.layout));
  return Array.isArray(data.recorded) ? data.recorded : [];
}

/** Returns what the server really recorded. */
export const recordSightings = (sightings: Sighting[]): Promise<Sighting[]> => changeLayout({ op: 'observe', sightings });
export const correctPlace = async (change: LayoutCorrection): Promise<void> => { await changeLayout({ op: 'correct', change }); };
