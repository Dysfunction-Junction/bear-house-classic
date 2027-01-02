import React, { useEffect, useState } from 'react';
import { Camera, RefreshCw, ChevronDown } from 'lucide-react';
import { authedFetch } from '@/lib/householdAuth';

interface CameraEntity {
  entityId: string;
  name: string;
  state: string;
}

const CameraViewer: React.FC = () => {
  const [cameras, setCameras] = useState<CameraEntity[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [image, setImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    authedFetch('/api/ha-cameras')
      .then(r => r.json())
      .then(d => {
        if (d.error) { setError(d.error); return; }
        setCameras(d.cameras || []);
        if (d.cameras?.length) setSelected(d.cameras[0].entityId);
      })
      .catch(() => setError('Could not reach Home Assistant'));
  }, []);

  const loadSnapshot = async (entityId: string) => {
    if (!entityId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authedFetch(`/api/ha-cameras?entity=${encodeURIComponent(entityId)}`);
      const d = await res.json();
      if (d.error) { setError(d.error); setImage(null); }
      else setImage(d.image);
    } catch {
      setError('Snapshot failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (selected) void loadSnapshot(selected); }, [selected]);

  if (error && !cameras) {
    return (
      <div className="bg-surface-card border border-line-subtle rounded-xl p-4 text-ink-muted text-xs flex items-center gap-2">
        <Camera className="w-4 h-4" /> {error}
      </div>
    );
  }
  if (!cameras) {
    return <div className="bg-surface-card border border-line-subtle rounded-xl p-4 motion-safe:animate-pulse h-40" />;
  }
  if (cameras.length === 0) {
    return (
      <div className="bg-surface-card border border-line-subtle rounded-xl p-4 text-ink-muted text-xs flex items-center gap-2">
        <Camera className="w-4 h-4" /> No cameras found on Home Assistant.
      </div>
    );
  }

  return (
    <div className="bg-surface-card border border-line-subtle rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-ink-primary text-sm font-medium">
          <Camera className="w-4 h-4 text-orange-300" /> Cameras
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <select
              aria-label="Select camera"
              value={selected}
              onChange={e => setSelected(e.target.value)}
              className="appearance-none bg-surface-subtle border border-line-strong rounded-lg pl-3 pr-7 py-1.5 text-ink-primary text-xs focus:border-orange-500 outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]"
            >
              {cameras.map(c => <option key={c.entityId} value={c.entityId}>{c.name}</option>)}
            </select>
            <ChevronDown className="w-3 h-3 text-ink-muted absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <button
            onClick={() => loadSnapshot(selected)}
            aria-label="Refresh camera snapshot"
            className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary transition focus-ring"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="rounded-lg overflow-hidden bg-black aspect-video flex items-center justify-center">
        {error ? (
          <div className="text-white text-xs p-4 text-center">{error}</div>
        ) : image ? (
          <img src={image} alt="Camera snapshot" className="w-full h-full object-cover" />
        ) : (
          <div className="text-white/70 text-xs">Loading snapshot...</div>
        )}
      </div>
    </div>
  );
};

export default CameraViewer;
