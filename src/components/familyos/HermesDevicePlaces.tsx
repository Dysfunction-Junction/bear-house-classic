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
    <div className="rounded-xl border border-slate-700 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-slate-900">
        <MapPin className="w-4 h-4 text-amber-400" />
        <span className="font-semibold text-white text-sm">On-phone place reminders</span>
      </div>
      <div className="p-4 space-y-2 text-sm text-slate-300">
        <p>These fire on this phone when you are nearby. They are never sent to Hermes or the server.</p>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="TEST School" className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What to remember" className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1" />
        <button type="button" onClick={addHere} className="px-3 py-1 rounded bg-amber-600 text-white text-xs">Save this spot</button>
        <p className="text-xs text-slate-400">{message}</p>
        <ul className="text-xs space-y-1">
          {places.map((place) => (
            <li key={place.id} className="flex justify-between gap-2">
              <span>{place.label}</span>
              <button type="button" className="underline" onClick={() => { removeDevicePlace(place.id); setPlaces(loadDevicePlaces()); }}>Remove</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
