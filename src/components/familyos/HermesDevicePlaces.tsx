import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { loadDevicePlaces, removeDevicePlace, saveDevicePlace, type DevicePlace } from '@/lib/deviceGeofence';

/**
 * Place reminders stay in this browser. Nothing in this component is sent to the server.
 */
export function HermesDevicePlaces() {
  const [places, setPlaces] = useState<DevicePlace[]>(() => loadDevicePlaces());
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('Saved on this phone only.');

  const addHere = () => {
    if (!label.trim()) return;
    if (!navigator.geolocation) {
      setMessage('This phone cannot read location.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const saved = saveDevicePlace({
          label: label.trim(),
          note: note.trim(),
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          radiusMeters: 200,
        });
        setPlaces(loadDevicePlaces());
        setLabel('');
        setNote('');
        setMessage(`Saved “${saved.label}” on this phone. It is not uploaded.`);
      },
      () => setMessage('Location permission was denied. Nothing was saved.'),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  };

  return (
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <MapPin className="w-4 h-4 text-amber-300" />
        <span className="font-semibold text-ink-primary text-sm">On-phone place reminders</span>
      </div>
      <div className="p-4 space-y-2 text-sm text-ink-secondary">
        <p>These fire on this phone when you are nearby. They are never sent to Hermes or the server.</p>
        <input aria-label="Place name" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="TEST School" className="w-full rounded-lg bg-surface-subtle border border-line-strong px-2.5 py-1.5 text-ink-primary placeholder:text-ink-muted focus-ring" />
        <input aria-label="What to remember" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What to remember" className="w-full rounded-lg bg-surface-subtle border border-line-strong px-2.5 py-1.5 text-ink-primary placeholder:text-ink-muted focus-ring" />
        <button type="button" onClick={addHere} className="min-h-9 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs transition focus-ring">Save this spot</button>
        <p role="status" aria-live="polite" className="text-xs text-ink-muted">{message}</p>
        <ul className="text-xs space-y-1">
          {places.map((place) => (
            <li key={place.id} className="flex items-center justify-between gap-2">
              <span className="text-ink-primary">{place.label}</span>
              <button type="button" aria-label={`Remove ${place.label}`} className="min-h-8 underline text-ink-muted hover:text-rose-300 focus-ring rounded" onClick={() => { removeDevicePlace(place.id); setPlaces(loadDevicePlaces()); }}>Remove</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
