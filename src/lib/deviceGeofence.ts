const STORAGE_KEY = 'hermes_device_places_v1';

export interface DevicePlace {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  note: string;
}

export interface DeviceReminder {
  id: string;
  label: string;
  note: string;
}

function readAll(): DevicePlace[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as DevicePlace[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(places: DevicePlace[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('hermes-device-places'));
}

export function loadDevicePlaces(): DevicePlace[] {
  return readAll();
}

export function saveDevicePlace(input: Omit<DevicePlace, 'id'>): DevicePlace {
  const place: DevicePlace = {
    ...input,
    id: `place-${Date.now().toString(36)}`,
    radiusMeters: Math.min(5000, Math.max(50, input.radiusMeters || 200)),
    label: input.label.slice(0, 80),
    note: input.note.slice(0, 160),
  };
  writeAll([place, ...readAll()].slice(0, 20));
  return place;
}

export function removeDevicePlace(id: string): void {
  writeAll(readAll().filter((place) => place.id !== id));
}

function metersBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = 6_371_000;
  const dLat = (bLat - aLat) * Math.PI / 180;
  const dLon = (bLon - aLon) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Reminders for the current spot. Coordinates are not included in the result. */
export function remindersAt(latitude: number, longitude: number, places = readAll()): DeviceReminder[] {
  return places
    .filter((place) => metersBetween(latitude, longitude, place.latitude, place.longitude) <= place.radiusMeters)
    .map((place) => ({ id: place.id, label: place.label, note: place.note }));
}
