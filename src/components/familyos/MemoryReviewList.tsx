import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { authedFetch } from '@/lib/householdAuth';

interface PendingMemory {
  id: string;
  text: string;
  kind: string;
  subject_member_id?: string | null;
}

export function MemoryReviewList() {
  const [notes, setNotes] = useState<PendingMemory[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const res = await authedFetch('/api/memory', {
        method: 'POST', body: JSON.stringify({ action: 'listPending' }),
      });
      if (!res.ok) throw new Error('Unable to load memory review items.');
      const data = await res.json();
      setNotes(Array.isArray(data.notes) ? data.notes : []);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load memory review items.');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const setStatus = async (note: PendingMemory, status: 'active' | 'archived') => {
    setBusyId(note.id);
    setError('');
    try {
      const res = await authedFetch('/api/memory', {
        method: 'POST', body: JSON.stringify({ action: 'setStatus', id: note.id, status }),
      });
      if (!res.ok) throw new Error('Unable to update this memory.');
      setNotes((current) => current.filter((item) => item.id !== note.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update this memory.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden" aria-label="Hermes memory review">
      <header className="px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <h3 className="font-semibold text-ink-primary text-sm">Hermes is unsure about these — keep or drop</h3>
        <p className="mt-1 text-xs text-ink-muted">Inferred patterns wait here until an admin reviews them.</p>
      </header>
      <div className="p-4 space-y-3">
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        {!notes.length && !error && <p className="text-xs text-ink-muted">Nothing needs review.</p>}
        {notes.map((note) => (
          <article key={note.id} className="rounded-lg border border-line-subtle bg-surface-subtle p-3">
            <p className="text-sm text-ink-primary">{note.text}</p>
            <p className="mt-1 text-xs text-ink-muted">{note.kind}{note.subject_member_id ? ' · member-specific' : ''}</p>
            <div className="mt-3 flex gap-2">
              <button disabled={busyId === note.id} onClick={() => void setStatus(note, 'active')} className="min-h-9 inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-3 py-1.5 text-xs text-emerald-300 font-medium disabled:opacity-50 transition focus-ring">
                {busyId === note.id ? <Loader2 className="h-3 w-3 motion-safe:animate-spin" /> : <Check className="h-3 w-3" />} Keep
              </button>
              <button disabled={busyId === note.id} onClick={() => void setStatus(note, 'archived')} className="min-h-9 inline-flex items-center gap-1 rounded-lg bg-surface-card hover:bg-surface-elevated border border-line-strong px-3 py-1.5 text-xs text-ink-secondary hover:text-ink-primary disabled:opacity-50 transition focus-ring">
                <X className="h-3 w-3" /> Drop
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
