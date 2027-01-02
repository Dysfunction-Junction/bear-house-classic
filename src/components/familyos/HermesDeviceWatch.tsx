import { useEffect, useState } from 'react';
import { loadDevicePlaces, remindersAt, type DeviceReminder } from '@/lib/deviceGeofence';

/**
 * Checks saved places while the app is open. Coordinates stay on this phone.
 */
export function HermesDeviceWatch() {
  const [hits, setHits] = useState<DeviceReminder[]>([]);

  useEffect(() => {
    if (!navigator.geolocation) return;
    let watchId = 0;
    const start = () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
      watchId = 0;
      if (!loadDevicePlaces().length) {
        setHits([]);
        return;
      }
      watchId = navigator.geolocation.watchPosition(
        (pos) => setHits(remindersAt(pos.coords.latitude, pos.coords.longitude)),
        () => {},
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
      );
    };
    start();
    window.addEventListener('hermes-device-places', start);
    return () => {
      window.removeEventListener('hermes-device-places', start);
      if (watchId) navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  if (!hits.length) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-md rounded-xl border border-amber-500/40 bg-surface-card px-4 py-3 text-sm text-ink-primary shadow-xl">
      {hits.map((hit) => (
        <p key={hit.id}><strong>{hit.label}.</strong> {hit.note}</p>
      ))}
    </div>
  );
}
