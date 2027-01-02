import { createCameraPreview } from '@/lib/cameraPreview';
import { randomUnit } from '../../lib/random';
import React, { useRef, useState, useEffect, useCallback } from 'react';
import { X, ScanLine, StopCircle, Plus, CheckCircle2, Camera, Sparkles, Archive } from 'lucide-react';
import { callClaudeVision, callGeminiVision, getGeminiDailyUsage, resetGeminiCount, ROOMS } from '@/lib/familyos';
import { tryOnDeviceVision } from '@/lib/onDeviceVision';
import { loadLayoutRooms, loadStoragePlaces, recordSightings, resolveStorage, withStoragePlaces } from '@/lib/houseLayout';
import { alreadyListedRule, CLOUD_SCAN_PROMPT, LOCATE_RULE, parseScanReply, trackingRule, type Box, type ImageSize, type Point, type Sighting } from '@/lib/choreScan';
import { createTracer, type Tracer } from '@/lib/outlineTracer';
import { useAppContext } from '@/contexts/AppContext';
import ScanPhoto, { markColor, type PhotoMark } from './ScanPhoto';

export interface DetectedChore {
  id: string;
  chore: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  addedAt: number;
  /** The same number and color mark this chore in the photo and in the list. */
  number: number;
  /** Readable storage place, only when the household layout has one that fits. */
  properStorage?: string;
}

interface Props {
  onClose: () => void;
  onSave: (chores: DetectedChore[], room: string) => void;
}

interface Photo {
  src: string;
  canvas: HTMLCanvasElement;
  /** For the cloud models. */
  base64: string;
  size: ImageSize;
  /** For the phone's own AI, which is much smaller. */
  phoneBase64: string;
}
interface Shot { id: string; src: string; size: ImageSize; marks: PhotoMark[]; tracing: boolean }

const PHOTO_SIDE = 1920; // Shown and traced on this device.
/** Sent to the vision model. Small things in a wide room are lost below about this size.
 * It stays under Claude's own limit, so the pixel coordinates in its answer fit the photo. */
const SENT_SIDE = 1568;
const PHONE_WIDTH = 768;
/** Set after the user once chose outlines over the phone's own AI, which cannot point. */
const OUTLINE_KEY = 'scanner_cloud_outlines';

const MAX_SHOTS = 30;
/** Keeps the newest photo of every listed chore and lets the others go, because a long live
 * scan would fill the memory. Newest first. */
function neededShots(shots: Shot[], listed: Set<number>): Shot[] {
  const covered = new Set<number>();
  return shots.filter((s) => {
    const needed = s.tracing || s.marks.some((m) => listed.has(m.number) && !covered.has(m.number));
    for (const m of s.marks) covered.add(m.number);
    return needed;
  }).slice(0, MAX_SHOTS);
}

type ScanMode = 'live' | 'capture';
type Provider = 'claude' | 'gemini';

const PRIORITY_COLORS = {
  high: 'border-rose-500/40 bg-rose-500/10',
  medium: 'border-amber-500/40 bg-amber-500/10',
  low: 'border-line-subtle bg-surface-subtle',
};

const PRIORITY_DOT = {
  high: 'bg-rose-500',
  medium: 'bg-amber-500',
  low: 'bg-ink-muted',
};

const SCAN_PROMPT = `You are scanning a room for chores and cleaning needs. Look carefully for: dirty dishes, clutter, laundry, dust, spills, items out of place, trash, pet messes, unmade beds, dirty surfaces, etc.

Return ONLY a valid JSON array (no markdown, no explanation) like:
[{"chore":"Wash dishes","detail":"Dishes piled in sink","priority":"high"},{"chore":"Pick up laundry","detail":"Clothes on floor near dresser","priority":"medium"}]

If the room looks clean or you cannot identify clear chores, return an empty array: []
Maximum 4 items per scan. Focus only on what is clearly visible.`;

const ChoreScanner: React.FC<Props> = ({ onClose, onSave }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraPreview] = useState(createCameraPreview);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [mode, setMode] = useState<ScanMode>('capture');
  const [room, setRoom] = useState<string>(ROOMS[0]);
  const [provider, setProvider] = useState<Provider>('claude');
  const [lastSource, setLastSource] = useState<'on-device' | 'cloud' | null>(null);
  const [scanning, setScanning] = useState(false);
  const [chores, setChores] = useState<DetectedChore[]>([]);
  const [status, setStatus] = useState<string>('Starting camera…');
  const [analyzing, setAnalyzing] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const { currentRole } = useAppContext();
  const isParent = currentRole === 'admin' || currentRole === 'superadmin';
  const [storageRooms] = useState(() => loadLayoutRooms().filter((r) => r.places.some((p) => !p.locked)));
  const [storageRoom, setStorageRoom] = useState('');
  const [recorded, setRecorded] = useState<string[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [openShot, setOpenShot] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cloudOutlines, setCloudOutlines] = useState(() => localStorage.getItem(OUTLINE_KEY) === '1');
  const [unmarked, setUnmarked] = useState<{ photo: Photo; ids: string[]; storage: boolean } | null>(null);
  const tracer = useRef<Tracer | null>(null);
  const nextNumber = useRef(1);
  const [geminiUsage, setGeminiUsage] = useState(() => getGeminiDailyUsage());
  const seenRef = useRef<Map<string, number>>(new Map()); // Chore text -> its number.
  const sentSightings = useRef<Set<string>>(new Set());
  const analyzingFrame = useRef(false);
  const closed = useRef(false);
  const modeNow = useRef(mode); // An answer can come after the user switched modes.
  useEffect(() => { modeNow.current = mode; }, [mode]);

  const startCamera = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        cameraPreview.stop();
        setStatus('Camera not available. Check browser permissions.');
        setCameraFailed(true);
        return;
      }
      if (!(await cameraPreview.start(navigator.mediaDevices, () => videoRef.current))) return;
      setStatus('Ready');
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name ?? '';
      setCameraFailed(true);
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setStatus('Camera permission denied. Allow it in Android Settings → Apps → Bear House → Permissions.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setStatus('No camera found on this device.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setStatus('Camera is in use by another app. Close it and try again.');
      } else {
        setStatus(`Camera error: ${(err as Error)?.message ?? 'unknown'}`);
      }
    }
  }, [cameraPreview]);

  const retryCamera = () => {
    setCameraFailed(false);
    setStatus('Starting camera…');
    void startCamera();
  };

  const stopAll = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    cameraPreview.stop();
  }, [cameraPreview]);

  useEffect(() => {
    closed.current = false;
    void startCamera();
    return () => { closed.current = true; stopAll(); tracer.current?.stop(); tracer.current = null; };
  }, [startCamera, stopAll]);

  const capturePhoto = useCallback((): Photo | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return null;
    const draw = (source: CanvasImageSource, width: number, height: number, scale: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas;
    };
    const canvas = draw(video, video.videoWidth, video.videoHeight, Math.min(1, PHOTO_SIDE / Math.max(video.videoWidth, video.videoHeight)));
    const small = canvas && draw(canvas, canvas.width, canvas.height, Math.min(1, SENT_SIDE / Math.max(canvas.width, canvas.height)));
    const phone = canvas && draw(canvas, canvas.width, canvas.height, Math.min(1, PHONE_WIDTH / canvas.width));
    if (!canvas || !small || !phone) return null;
    return {
      canvas,
      src: canvas.toDataURL('image/jpeg', 0.85),
      base64: small.toDataURL('image/jpeg', 0.8).split(',')[1],
      size: { width: small.width, height: small.height },
      phoneBase64: phone.toDataURL('image/jpeg', 0.6).split(',')[1],
    };
  }, []);

  /** The phone's own AI can list chores, but it cannot point to them. */
  const callVision = useCallback(async (photo: Photo, prompt: string, cloudPrompt: string, outline: boolean) => {
    if (!outline) {
      const onDevice = await tryOnDeviceVision(photo.phoneBase64, prompt);
      if (onDevice.ok) {
        setLastSource('on-device');
        return { ok: true, text: onDevice.text, boxFormat: undefined, onDevice: true };
      }
    }
    setLastSource('cloud');
    const call = provider === 'gemini' ? callGeminiVision : callClaudeVision;
    return { ...(await call(photo.base64, 'image/jpeg', cloudPrompt, photo.size)), onDevice: false };
  }, [provider]);

  const track = useCallback(async (seen: Sighting[]) => {
    const room = storageRooms.find((r) => r.name === storageRoom);
    if (!isParent || !room) return;
    const fresh = seen.map((s) => ({ ...s, items: s.items.filter((item) => !sentSightings.current.has(`${s.storageId}|${item.toLowerCase()}`)) }))
      .filter((s) => s.items.length > 0 && room.places.some((p) => p.id === s.storageId && !p.locked));
    if (fresh.length === 0) return;
    try {
      const saved = await recordSightings(fresh);
      for (const s of fresh) for (const item of s.items) sentSightings.current.add(`${s.storageId}|${item.toLowerCase()}`);
      const lines = saved.map((s) => `${room.places.find((p) => p.id === s.storageId)?.description ?? 'Storage'}: ${s.items.join(', ')}`);
      if (lines.length > 0) setRecorded((prev) => [...lines, ...prev].slice(0, 6));
    } catch (e) {
      setRecorded((prev) => [`Not saved: ${(e as Error).message}`, ...prev].slice(0, 6));
    }
  }, [isParent, storageRoom, storageRooms]);

  const outlineShot = useCallback(async (shotId: string, photo: Photo, items: { number: number; label: string; box: Box }[]) => {
    tracer.current ??= createTracer();
    const active = tracer.current;
    await Promise.all(items.map(async ({ number, label, box }) => {
      let outlines: PhotoMark['outlines'] = [];
      try { outlines = await active.trace(photo.canvas, box); } catch (e) { console.error('[scanner] outline failed', e); }
      const center: Point = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
      setShots((prev) => prev.map((s) => (s.id === shotId ? { ...s, marks: [...s.marks, { number, label, outlines, center }] } : s)));
    }));
    setShots((prev) => prev.map((s) => (s.id === shotId ? { ...s, tracing: false } : s)));
  }, []);

  const analyzePhoto = useCallback(async (photo: Photo, outline: boolean, replaces: string[] = []) => {
    if (analyzingFrame.current) return;
    analyzingFrame.current = true;
    try {
      setAnalyzing(true);
      setStatus('Analyzing…');
      const places = loadStoragePlaces();
      const watched = isParent ? loadLayoutRooms().find((r) => r.name === storageRoom)?.places.filter((p) => !p.locked) ?? [] : [];
      const listed = chores.filter((c) => !replaces.includes(c.id)).map((c) => c.chore);
      const cloudPrompt = [withStoragePlaces(CLOUD_SCAN_PROMPT, places), ...(listed.length > 0 ? [alreadyListedRule(listed)] : []), LOCATE_RULE, ...(watched.length > 0
        ? [trackingRule(watched.map((p) => ({ id: p.id, label: p.description, contents: p.contents.map((c) => c.name) })))] : [])].join('\n\n');
      const result = await callVision(photo, withStoragePlaces(SCAN_PROMPT, places), cloudPrompt, outline);
      if (closed.current) return;
      if (provider === 'gemini') setGeminiUsage(getGeminiDailyUsage());
      if (!result.ok) { setStatus(`Error: ${result.text}`); return; }
      const reply = parseScanReply(result.text, result.boxFormat, photo.size);
      if (!reply) { setStatus(`Bad response — no JSON found. Raw: ${result.text.slice(0, 60)}`); return; }
      // Before the check for chores: a tidy, open cabinet has contents but no chores.
      void track(reply.seen);

      if (reply.chores.length > 0 && replaces.length > 0) {
        for (const c of chores) if (replaces.includes(c.id)) seenRef.current.delete(c.chore.toLowerCase());
        setChores((prev) => prev.filter((c) => !replaces.includes(c.id)));
      }
      const newChores: DetectedChore[] = [];
      const toOutline: { number: number; label: string; box: Box }[] = [];
      for (const item of reply.chores) {
        const key = item.chore.toLowerCase();
        let number = seenRef.current.get(key);
        if (number === undefined) {
          number = nextNumber.current++;
          seenRef.current.set(key, number);
          newChores.push({
            id: `${Date.now()}-${randomUnit()}`,
            chore: item.chore,
            detail: item.detail,
            priority: item.priority,
            addedAt: Date.now(),
            number,
            properStorage: resolveStorage(item.storageId, places),
          });
        }
        for (const { label, box } of item.items) toOutline.push({ number, label, box });
      }
      const storage = watched.length > 0;
      setUnmarked(result.onDevice && (newChores.length > 0 || storage) ? { photo, ids: newChores.map((c) => c.id), storage } : null);
      if (toOutline.length > 0 && (modeNow.current === 'capture' || newChores.length > 0)) {
        const id = `${Date.now()}-${randomUnit()}`;
        setShots((prev) => [{ id, src: photo.src, size: { width: photo.canvas.width, height: photo.canvas.height }, marks: [], tracing: true }, ...neededShots(prev, new Set(seenRef.current.values()))]);
        if (modeNow.current === 'capture') { setSelected(null); setOpenShot(id); }
        void outlineShot(id, photo, toOutline);
      }
      if (result.onDevice && storage) {
        setStatus('Storage not checked: the AI on this phone cannot do that.');
      } else if (reply.chores.length === 0) {
        setStatus(mode === 'live' ? 'Nothing new spotted — keep moving…' : 'Nothing spotted. Try another angle.');
      } else if (newChores.length > 0) {
        setChores(prev => [...newChores, ...prev]);
        setStatus(`Found ${newChores.length} item${newChores.length > 1 ? 's' : ''}${mode === 'live' ? ' — keep scanning…' : ''}`);
      } else {
        setStatus(mode === 'live' ? 'Already tracking those — keep moving…' : 'Already tracking those.');
      }
    } catch {
      setStatus('Scan failed. Try again.');
    } finally {
      analyzingFrame.current = false;
      setAnalyzing(false);
    }
  }, [callVision, chores, isParent, mode, outlineShot, provider, storageRoom, track]);

  const analyzeFrame = useCallback(async () => {
    if (analyzingFrame.current) return;
    const photo = capturePhoto();
    if (!photo) { setStatus('Camera not ready — try again.'); return; }
    await analyzePhoto(photo, cloudOutlines);
  }, [analyzePhoto, capturePhoto, cloudOutlines]);

  // Live mode calls this from a timer, so it must always reach the newest version.
  const latestAnalyze = useRef(analyzeFrame);
  useEffect(() => { latestAnalyze.current = analyzeFrame; }, [analyzeFrame]);

  /** Sends the photo that the phone's own AI read to the chosen service, and does so for
   * later photos too, until the user turns it off. The new answer replaces the unmarked chores. */
  const outlineUnmarked = async () => {
    if (!unmarked || analyzingFrame.current) return;
    const { photo, ids } = unmarked;
    localStorage.setItem(OUTLINE_KEY, '1');
    setCloudOutlines(true);
    await analyzePhoto(photo, true, ids);
  };

  const showChore = (number: number) => {
    const shot = shots.find((s) => s.marks.some((m) => m.number === number));
    if (!shot) return;
    setOpenShot(shot.id);
    setSelected((prev) => (prev === number && openShot === shot.id ? null : number));
  };

  const toggleLiveScan = () => {
    if (scanning) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      setScanning(false);
      setStatus(`Stopped. Found ${chores.length} item${chores.length !== 1 ? 's' : ''}.`);
    } else {
      setScanning(true);
      setStatus('Scanning…');
      setOpenShot(null);
      void latestAnalyze.current();
      intervalRef.current = setInterval(() => { void latestAnalyze.current(); }, 10000);
    }
  };

  const handleModeChange = (m: ScanMode) => {
    if (scanning) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      setScanning(false);
    }
    setMode(m);
    setStatus('Ready');
  };

  const removeChore = (id: string) => {
    const removed = chores.find((c) => c.id === id);
    if (removed) seenRef.current.delete(removed.chore.toLowerCase());
    setChores((prev) => prev.filter((c) => c.id !== id));
    setShots((prev) => neededShots(prev, new Set(seenRef.current.values())));
  };

  const shot = shots.find((s) => s.id === openShot);
  const visibleMarks = (shot?.marks ?? []).filter((m) => chores.some((c) => c.number === m.number));
  const marked = new Set(shots.flatMap((s) => s.marks.map((m) => m.number)));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      {/* Camera feed */}
      <div className="relative flex-shrink-0" style={{ height: shot ? '60vh' : '50vh' }}>
        <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
        {shot && (
          <div className="absolute inset-0 bg-black flex items-center justify-center px-2 pt-12 pb-9">
            <ScanPhoto src={shot.src} size={shot.size} marks={visibleMarks} selected={selected} onSelect={showChore} />
          </div>
        )}

        {/* Top bar */}
        <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/70 to-transparent">
          <button onClick={onClose} aria-label="Close scanner" className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white focus-ring">
            <X className="w-6 h-6" />
          </button>
          <select
            value={room}
            onChange={e => setRoom(e.target.value)}
            className="bg-black/60 border border-white/25 rounded-lg text-white text-xs font-semibold px-2 py-1 outline-none focus-ring [color-scheme:dark]"
          >
            {ROOMS.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          {shot ? (
            <button onClick={() => { setOpenShot(null); setSelected(null); }} className="min-h-8 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white focus-ring">
              Back to camera
            </button>
          ) : <div className="w-6" />}
        </div>

        {/* Scan overlay corners */}
        {scanning && (
          <div className="absolute inset-6 pointer-events-none">
            <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-green-400" />
            <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-green-400" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-green-400" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-green-400" />
          </div>
        )}

        {/* Analyzing pulse */}
        {analyzing && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
            <div className="w-16 h-16 rounded-full border-2 border-green-400 motion-safe:animate-ping opacity-60" />
          </div>
        )}

        {/* Status bar */}
        <div className="absolute bottom-0 left-0 right-0 px-4 py-2 bg-gradient-to-t from-black/80 to-transparent">
          <div className="flex items-center gap-2">
            {scanning && <div className="w-2 h-2 rounded-full bg-green-400 motion-safe:animate-pulse flex-shrink-0" />}
            <span className="text-white/90 text-xs flex-1">{shot?.tracing && !analyzing ? 'Tracing the outlines…' : status}</span>
            {cameraFailed && (
              <button
                onClick={retryCamera}
                className="min-h-8 text-xs px-2.5 py-1 rounded bg-white/20 hover:bg-white/30 text-white flex-shrink-0 focus-ring"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom panel */}
      <div className="flex-1 flex flex-col bg-surface-card border-t border-line-subtle overflow-hidden">

        {/* Mode + Provider toggles */}
        <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-line-subtle">
          {/* Mode */}
          <div className="flex rounded-lg overflow-hidden border border-line-strong bg-surface-subtle p-0.5 flex-1">
            {(['capture', 'live'] as ScanMode[]).map(m => (
              <button
                key={m}
                onClick={() => handleModeChange(m)}
                aria-pressed={mode === m}
                className={`flex-1 min-h-8 text-xs py-1.5 rounded-md font-medium transition capitalize focus-ring ${
                  mode === m ? 'bg-surface-card text-ink-primary font-semibold shadow-sm' : 'text-ink-muted hover:text-ink-primary'
                }`}
              >
                {m === 'capture' ? '📷 Capture' : '🔴 Live'}
              </button>
            ))}
          </div>

          {/* Provider */}
          <div className="flex flex-col items-end gap-1">
            <div className="flex rounded-lg overflow-hidden border border-line-strong bg-surface-subtle p-0.5">
              {(['gemini', 'claude'] as Provider[]).map(p => (
                <button
                  key={p}
                  onClick={() => setProvider(p)}
                  aria-pressed={provider === p}
                  className={`min-h-8 text-xs px-3 py-1.5 rounded-md font-medium transition focus-ring ${
                    provider === p ? 'bg-surface-card text-ink-primary font-semibold shadow-sm' : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {p === 'gemini' ? 'Gemini ✦' : 'Claude'}
                </button>
              ))}
            </div>
            {lastSource && (
              <span className="text-xs text-ink-muted">
                {lastSource === 'on-device' ? '⚡ On-device' : '☁️ Cloud'}
              </span>
            )}
            {provider === 'gemini' && (
              <div className="flex items-center gap-2">
                <span className={`text-xs ${
                  geminiUsage.count >= geminiUsage.limit ? 'text-rose-300 font-semibold' :
                  geminiUsage.count >= geminiUsage.warnAt ? 'text-amber-300 font-semibold' :
                  'text-ink-muted'
                }`}>
                  {geminiUsage.count}/{geminiUsage.limit} today
                </span>
                {geminiUsage.count > 0 && (
                  <button
                    onClick={() => { resetGeminiCount(); setGeminiUsage(getGeminiDailyUsage()); }}
                    className="min-h-8 px-1 text-xs text-ink-muted hover:text-ink-primary underline focus-ring rounded"
                  >
                    reset
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Storage tracking: parents only, and only when the household has a layout */}
        {isParent && storageRooms.length > 0 && (
          <div className="px-4 py-2 flex items-center gap-2 border-b border-line-subtle">
            <Archive className="w-4 h-4 text-teal-300 flex-shrink-0" />
            <select
              aria-label="Track storage in"
              value={storageRoom}
              onChange={(e) => setStorageRoom(e.target.value)}
              className="flex-1 min-w-0 bg-surface-subtle border border-line-strong rounded-lg text-ink-primary text-xs px-2 py-1.5 outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]"
            >
              <option value="">Track storage: off</option>
              {storageRooms.map((r) => <option key={r.name} value={r.name}>Track storage in {r.name}</option>)}
            </select>
          </div>
        )}

        {/* Action buttons */}
        <div className="px-4 py-3 flex items-center gap-3 border-b border-line-subtle">
          {mode === 'capture' ? (
            <button
              onClick={analyzeFrame}
              disabled={analyzing || cameraFailed}
              className="min-h-10 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-black transition flex-1 justify-center focus-ring"
            >
              <Camera className="w-4 h-4" />
              {analyzing ? 'Analyzing…' : 'Capture & Analyze'}
            </button>
          ) : (
            <button
              onClick={toggleLiveScan}
              disabled={cameraFailed}
              className={`min-h-10 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition flex-1 justify-center disabled:opacity-50 focus-ring ${
                scanning ? 'bg-rose-500 hover:bg-rose-500/90 text-black' : 'bg-emerald-500 hover:bg-emerald-400 text-black'
              }`}
            >
              {scanning ? <><StopCircle className="w-4 h-4" /> Stop</> : <><ScanLine className="w-4 h-4" /> Start Live Scan</>}
            </button>
          )}

          {chores.length > 0 && (
            <button
              onClick={() => { onSave(chores, room); onClose(); }}
              className="min-h-10 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-blue-500 hover:bg-blue-400 text-black transition focus-ring"
            >
              <Plus className="w-4 h-4" /> Save All
            </button>
          )}
        </div>

        {/* Chore list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {unmarked && !analyzing && (
            <button onClick={() => { void outlineUnmarked(); }} className="min-h-10 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition focus-ring">
              <Sparkles className="w-4 h-4" /> {unmarked.storage ? 'Check storage and outline items' : 'Outline these items'} (sends this and future photos to {provider === 'gemini' ? 'Gemini' : 'Claude'})
            </button>
          )}
          {cloudOutlines && (
            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span>Photos go to {provider === 'gemini' ? 'Gemini' : 'Claude'}, not to the AI on this phone.</span>
              <button onClick={() => { localStorage.removeItem(OUTLINE_KEY); setCloudOutlines(false); }} className="min-h-8 px-1 underline hover:text-ink-primary flex-shrink-0 focus-ring rounded">Turn off</button>
            </div>
          )}
          {recorded.length > 0 && (
            <div className="border border-teal-500/35 bg-teal-500/10 rounded-xl px-3 py-2 text-xs text-teal-300">
              <div className="font-semibold">Storage updated</div>
              {recorded.map((line, i) => <div key={i} className="mt-0.5">{line}</div>)}
            </div>
          )}
          {chores.length === 0 ? (
            <div className="text-center text-ink-muted text-sm pt-6">
              {mode === 'capture' ? 'Point camera at a room and tap Capture' : 'Detected chores will appear here'}
            </div>
          ) : (
            chores.map(c => (
              <div
                key={c.id}
                className={`flex items-start gap-3 border rounded-xl px-3 py-2.5 ${PRIORITY_COLORS[c.priority]} ${selected === c.number ? 'ring-2 ring-ink-primary' : ''}`}
              >
                <div
                  className="min-w-6 h-6 px-1 rounded-full text-xs leading-6 font-bold text-center text-black flex-shrink-0"
                  style={{ backgroundColor: marked.has(c.number) ? markColor(c.number) : '#94a3b8' }}
                >
                  {c.number}
                </div>
                <button type="button" onClick={() => showChore(c.number)} disabled={!marked.has(c.number)} className="flex-1 min-w-0 text-left focus-ring rounded">
                  <div className="text-ink-primary text-sm font-medium flex items-center gap-2">
                    {c.chore}
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${PRIORITY_DOT[c.priority]}`} />
                  </div>
                  <div className="text-ink-muted text-xs mt-0.5">{c.detail}</div>
                  {c.properStorage && <div className="text-teal-300 text-xs mt-0.5">Goes in {c.properStorage}</div>}
                </button>
                <button onClick={() => removeChore(c.id)} aria-label={`Remove item ${c.number}`} className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-rose-300 flex-shrink-0 focus-ring">
                  <CheckCircle2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default ChoreScanner;
