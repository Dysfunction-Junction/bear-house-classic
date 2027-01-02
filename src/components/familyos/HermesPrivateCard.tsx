import { useEffect, useRef, useState } from 'react';
import { Check, Lock, Pencil, Trash2, X } from 'lucide-react';
import { onSyncUpdate } from '@/lib/sync';
import { PRIVATE_CHANGED_EVENT, changePrivate, loadPrivateItems, renamePrivate } from '@/lib/hermesPrivate';

/** Items only this person (and anyone they were shared with) can see. */
export default function HermesPrivateCard({ memberId }: { memberId?: string }) {
  const [, setVersion] = useState(0);
  const [busyId, setBusyId] = useState('');
  const [editingKey, setEditingKey] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const editSessionRef = useRef(0);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    const unsubscribe = onSyncUpdate(refresh);
    window.addEventListener(PRIVATE_CHANGED_EVENT, refresh);
    return () => {
      unsubscribe();
      window.removeEventListener(PRIVATE_CHANGED_EVENT, refresh);
    };
  }, []);

  const rows = memberId ? loadPrivateItems(memberId) : [];
  if (!rows.length) return null;

  const isBusy = busyId.length > 0;

  const change = async (op: 'complete' | 'delete', list: string, itemId: string) => {
    if (isBusy) return;
    setBusyId(itemId);
    setError('');
    const result = await changePrivate(op, list, itemId);
    if (!result.ok) setError(result.error ?? 'Could not change that private item.');
    setBusyId('');
  };

  const startEdit = (key: string, currentName: string) => {
    if (isBusy) return;
    editSessionRef.current += 1;
    setEditingKey(key);
    setDraft(currentName);
    setError('');
  };

  const cancelEdit = () => {
    editSessionRef.current += 1;
    setEditingKey('');
    setDraft('');
    setError('');
  };

  const saveEdit = async (rowKey: string, list: string, itemId: string) => {
    if (isBusy) return;
    const next = draft.trim();
    if (!next) {
      setError('Enter a name before saving.');
      return;
    }
    const session = editSessionRef.current;
    setBusyId(itemId);
    setError('');
    const result = await renamePrivate(list, itemId, next);
    if (editSessionRef.current === session) {
      if (!result.ok) {
        setError(result.error ?? 'Could not rename that private item.');
      } else {
        setEditingKey((prev) => (prev === rowKey ? '' : prev));
        setDraft('');
      }
    }
    setBusyId('');
  };

  return (
    <details className="rounded-xl border border-line-subtle bg-surface-subtle/60 px-3 py-2 text-sm text-ink-primary">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <Lock className="h-4 w-4 text-amber-300" aria-hidden="true" />
        Private to you ({rows.length})
      </summary>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
        {rows.map(({ list, label, canFinish, item }) => {
          const name = item.text || item.title || item.name || item.feeling || label;
          const rowKey = `${list}:${item.id}`;
          const isEditing = editingKey === rowKey;
          // The person it was shared with sees who sent it; the sender sees who got it.
          const sharing = item.sharedByName && item.sharedBy !== memberId
            ? `From ${item.sharedByName}`
            : item.sharedWithName ? `Shared with ${item.sharedWithName}` : '';
          return (
            <li key={rowKey} className="flex items-center gap-2">
              {isEditing ? (
                <>
                  <input
                    type="text"
                    value={draft}
                    disabled={isBusy}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') void saveEdit(rowKey, list, item.id);
                      if (e.key === 'Escape') cancelEdit();
                    }}
                    aria-label={`New name for ${name}`}
                    className="min-w-0 flex-1 rounded-lg border border-line-strong bg-surface-card px-2 py-1 text-sm text-ink-primary outline-none focus:border-amber-400"
                  />
                  <button type="button" disabled={isBusy} onClick={() => void saveEdit(rowKey, list, item.id)}
                    className="rounded-lg p-1.5 hover:bg-surface-subtle disabled:opacity-50" aria-label={`Save: ${name}`}>
                    <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                    <span className="sr-only">Save</span>
                  </button>
                  <button type="button" disabled={isBusy} onClick={cancelEdit}
                    className="rounded-lg p-1.5 hover:bg-surface-subtle disabled:opacity-50" aria-label={`Cancel: ${name}`}>
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Cancel</span>
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1">
                    <span className={item.completed ? 'line-through text-ink-muted' : ''}>{name}</span>
                    <span className="block text-xs text-ink-muted">{[label, item.date, sharing].filter(Boolean).join(' · ')}</span>
                  </span>
                  <button type="button" disabled={isBusy} onClick={() => startEdit(rowKey, name)}
                    className="rounded-lg p-1.5 hover:bg-surface-subtle disabled:opacity-50" aria-label={`Rename: ${name}`}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Rename</span>
                  </button>
                  {canFinish && !item.completed && (
                    <button type="button" disabled={isBusy} onClick={() => void change('complete', list, item.id)}
                      className="rounded-lg p-1.5 hover:bg-surface-subtle disabled:opacity-50" aria-label={`Done: ${name}`}>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">Done</span>
                    </button>
                  )}
                  <button type="button" disabled={isBusy} onClick={() => void change('delete', list, item.id)}
                    className="rounded-lg p-1.5 hover:bg-surface-subtle disabled:opacity-50" aria-label={`Delete: ${name}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Delete</span>
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
    </details>
  );
}
