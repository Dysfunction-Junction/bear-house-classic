import React, { useEffect, useState } from 'react';
import { ArrowLeft, Lock, Plus, ScanLine, X } from 'lucide-react';
import { toast } from 'sonner';
import { HOUSE_LAYOUT_KEY, correctPlace, loadLayoutRooms, type LayoutCorrection, type LayoutPlace } from '@/lib/houseLayout';
import { onSyncUpdate } from '@/lib/sync';

const NEW_ROOM = '__new__';
const FIELD = 'w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted outline-none focus:border-teal-500 focus-ring [color-scheme:light] dark:[color-scheme:dark]';

/** Correct one storage place. Only the parts that changed are sent, compared with what the
 * form showed when it opened. A change by the other parent in the meantime then stays. */
const PlaceForm: React.FC<{ place: LayoutPlace; room: string; rooms: string[]; onDone: () => void }> = ({ rooms, onDone, ...now }) => {
  const [{ place, room }] = useState(now);
  const [description, setDescription] = useState(place.description);
  const [roomChoice, setRoomChoice] = useState(room);
  const [newRoom, setNewRoom] = useState('');
  const [contents, setContents] = useState(place.contents.map((c) => c.name));
  const [entry, setEntry] = useState('');
  const [locked, setLocked] = useState(place.locked);
  const [touched, setTouched] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);

  const withEntry = (list: string[]) => {
    const name = entry.replace(/\s+/g, ' ').trim();
    return name && !list.some((c) => c.toLowerCase() === name.toLowerCase()) ? [...list, name] : list;
  };
  const add = () => { setContents(withEntry(contents)); setEntry(''); setTouched(true); setEmpty(false); };
  const guesses = place.contents.some((c) => c.fromScanner);

  const save = async () => {
    const targetRoom = roomChoice === NEW_ROOM ? newRoom.trim() : roomChoice;
    if (!description.trim() || !targetRoom) { toast.error('Give the place a name and a room.'); return; }
    const change: LayoutCorrection = { storageId: place.id };
    if (description.trim() !== place.description) change.description = description.trim();
    if (targetRoom !== room) change.roomName = targetRoom;
    const names = withEntry(contents);
    const shown = place.contents.map((c) => c.name);
    const added = names.filter((n) => !shown.includes(n));
    const removed = shown.filter((n) => !names.includes(n));
    const confirmed = touched ? place.contents.filter((c) => c.fromScanner && names.includes(c.name)).map((c) => c.name) : [];
    if (added.length > 0) change.add = added;
    if (empty && names.length === 0) change.empty = true;
    else if (removed.length > 0) change.remove = removed;
    if (confirmed.length > 0) change.confirm = confirmed;
    if (locked !== place.locked) change.locked = locked;
    if (Object.keys(change).length === 1) { onDone(); return; }
    setBusy(true);
    try {
      await correctPlace(change);
      toast.success('Storage updated');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      <label className="block text-xs text-ink-muted font-medium">Name
        <input className={`${FIELD} mt-1`} value={description} maxLength={80} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="block text-xs text-ink-muted font-medium">Room
        <select className={`${FIELD} mt-1`} value={roomChoice} onChange={(e) => setRoomChoice(e.target.value)}>
          {rooms.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value={NEW_ROOM}>New room…</option>
        </select>
      </label>
      {roomChoice === NEW_ROOM && (
        <input aria-label="New room name" className={FIELD} value={newRoom} maxLength={40} placeholder="Room name" onChange={(e) => setNewRoom(e.target.value)} />
      )}
      <div>
        <div className="text-xs text-ink-muted font-medium mb-1">What is kept here</div>
        <div className="flex flex-wrap gap-2">
          {contents.map((name) => (
            <span key={name} className="flex items-center gap-1 bg-surface-subtle border border-line-subtle rounded-full pl-3 pr-1 py-1 text-sm text-ink-primary">
              {name}
              <button type="button" aria-label={`Remove ${name}`} onClick={() => { setContents(contents.filter((c) => c !== name)); setTouched(true); }} className="min-h-7 min-w-7 inline-flex items-center justify-center rounded-full p-1 text-ink-muted hover:text-ink-primary focus-ring">
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
          {contents.length === 0 && <span className="text-sm text-ink-muted">Nothing</span>}
        </div>
        <div className="flex gap-2 mt-2">
          <input aria-label="Add an item" className={FIELD} value={entry} maxLength={60} placeholder="Add an item" onChange={(e) => setEntry(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <button type="button" aria-label="Add" onClick={add} className="min-h-10 min-w-10 inline-flex items-center justify-center px-3 rounded-lg bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary transition focus-ring"><Plus className="w-4 h-4" /></button>
        </div>
        {guesses && !touched && (
          <button type="button" onClick={() => setTouched(true)} className="mt-2 min-h-8 text-xs text-teal-300 underline focus-ring rounded">The scanner&apos;s items are correct</button>
        )}
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-secondary cursor-pointer">
        <input type="checkbox" className="mt-1 accent-teal-500 focus-ring" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
        <span>Lock this list<span className="block text-xs text-ink-muted">The scanner never adds anything here.</span></span>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => { void save(); }} className="min-h-10 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black text-sm font-semibold transition focus-ring">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => { setContents([]); setEntry(''); setLocked(true); setTouched(true); setEmpty(true); }} className="min-h-10 px-4 py-2 rounded-lg bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary text-sm transition focus-ring">Nothing goes here</button>
      </div>
    </div>
  );
};

/** Parents only. The caller leaves it out of the page for everyone else, and the server
 * refuses the change as well (api/house-layout.ts). */
const HouseLayoutPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [rooms, setRooms] = useState(loadLayoutRooms);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => onSyncUpdate((key) => { if (key === HOUSE_LAYOUT_KEY || key === '*') setRooms(loadLayoutRooms()); }), []);
  const current = rooms.flatMap((room) => room.places.map((place) => ({ room, place }))).find((p) => p.place.id === editing);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-label="Storage places" className="bg-surface-card border border-line-strong rounded-2xl w-full max-w-lg max-h-[85vh] supports-[height:100dvh]:max-h-[85dvh] flex flex-col shadow-2xl">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-line-subtle">
          {current && <button aria-label="Back to all places" onClick={() => setEditing(null)} className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary transition focus-ring"><ArrowLeft className="w-5 h-5" /></button>}
          <h3 className="flex-1 text-ink-primary font-display font-semibold">{current ? 'Correct this place' : 'Storage places'}</h3>
          <button aria-label="Close" onClick={onClose} className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink-primary transition focus-ring"><X className="w-5 h-5" /></button>
        </div>
        {current ? (
          <PlaceForm key={current.place.id} place={current.place} room={current.room.name} rooms={rooms.map((r) => r.name)} onDone={() => { setRooms(loadLayoutRooms()); setEditing(null); }} />
        ) : (
          <div className="overflow-y-auto p-4 space-y-4">
            {rooms.filter((r) => r.places.length > 0).map((room) => (
              <section key={room.name}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-1">{room.name}</h4>
                <div className="space-y-2">
                  {room.places.map((place) => (
                    <button key={place.id} type="button" onClick={() => setEditing(place.id)} className="w-full text-left bg-surface-subtle/70 hover:bg-surface-elevated border border-line-subtle rounded-xl px-3 py-2 transition focus-ring">
                      <span className="flex items-center gap-2 text-sm font-medium text-ink-primary">
                        {place.description}{place.locked && <Lock aria-label="Locked" className="w-3.5 h-3.5 text-ink-muted" />}
                      </span>
                      <span className="block text-xs text-ink-muted mt-0.5">
                        {place.contents.length === 0 ? (place.locked ? 'Nothing goes here' : 'Not known yet') : place.contents.map((c, i) => (
                          <React.Fragment key={c.name}>{i > 0 && ', '}{c.fromScanner ? <span className="text-teal-300"><ScanLine aria-label="Seen by the scanner" className="inline w-3 h-3 mr-0.5" />{c.name}</span> : c.name}</React.Fragment>
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default HouseLayoutPanel;
