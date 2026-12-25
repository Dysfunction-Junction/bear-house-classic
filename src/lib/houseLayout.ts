import { loadJSON } from './familyos';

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

/** Flattens a layout to the places a scan may suggest. Places with no known
 * contents are left out: nobody has said what belongs there, so naming one
 * would be a guess. Anything malformed is skipped. */
export function storagePlaces(layout: unknown): StoragePlace[] {
  if (layout === null || typeof layout !== 'object') return [];
  const places = new Map<string, StoragePlace>();
  for (const room of list((layout as Record<string, unknown>).rooms)) {
    const roomName = text(room.name, 40);
    for (const storage of list(room.storageLocations)) {
      const id = text(storage.id, 60);
      const description = text(storage.description, 80);
      const contents = list(storage.contents).map((c) => text(c.name, 60)).filter(Boolean);
      if (!id || !roomName || !description || contents.length === 0 || places.has(id)) continue;
      places.set(id, { id, label: `${roomName}: ${description}`, contents });
    }
  }
  return [...places.values()].slice(0, MAX_PLACES);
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
