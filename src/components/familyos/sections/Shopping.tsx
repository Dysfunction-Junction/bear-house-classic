import { useId } from 'react';
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, CheckCircle2, Circle, RotateCcw, ShoppingCart } from 'lucide-react';
import { loadJSON, saveJSON, uid, canDelete, householdPersons } from '@/lib/familyos';
import {
  SHOPPING_CATEGORIES,
  guessShoppingCategory,
  isUnpurchasedShoppingItem,
  shoppingTabFor,
  type ShoppingCategory,
} from '@/lib/shoppingCategories';
import { onSyncUpdate } from '@/lib/sync';
import { useWriteQueued } from '@/lib/useWriteQueued';
import { useAppContext } from '@/contexts/AppContext';
import { openAmazonSearch, createAmazonSendQueue } from '@/lib/amazonCart';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { logActivity } from '@/lib/householdActivity';
import { autoArchiveOld } from '@/lib/autoArchive';
import { useSwipe } from '@/lib/useSwipe';
import { triggerConfetti } from '@/lib/confetti';

const STORAGE_KEY = 'familyos_shopping';
const CATEGORIES = SHOPPING_CATEGORIES;
type Category = ShoppingCategory;

interface ShoppingItem {
  id: string;
  name: string;
  category: string;
  assignedTo: string;
  quantity: string;
  completed: boolean;
  bought?: boolean;
  createdAt: number;
  completedAt?: number;
  deletedAt?: number;
  deletedBy?: string;
}

// One row, its own swipe-gesture state — swipe left to delete (mirrors the
// trash icon), swipe right to complete (mirrors the check button). Desktop/
// mouse users are unaffected; touch-only handlers, no click behavior changed.
interface SwipeableItemRowProps {
  children: React.ReactNode;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}
const SwipeableItemRow: React.FC<SwipeableItemRowProps> = ({ children, onSwipeLeft, onSwipeRight }) => {
  const { offsetX, onTouchStart, onTouchMove, onTouchEnd } = useSwipe({ onSwipeLeft, onSwipeRight });
  const bg = offsetX < -20 ? 'bg-rose-500/15 border border-rose-500/35' : offsetX > 20 ? 'bg-emerald-500/15 border border-emerald-500/35' : 'bg-surface-card border border-line-subtle';
  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      style={{ transform: `translateX(${offsetX}px)`, transition: offsetX === 0 ? 'transform 0.15s, background-color 0.15s' : 'none' }}
      className={`flex items-center gap-3.5 rounded-2xl px-4 py-3.5 transition-colors hover:border-line-strong shadow-sm ${bg}`}
    >
      {children}
    </div>
  );
};

const Shopping: React.FC = () => {
  const formFieldId = useId();
  const { currentUser, currentRole, householdMembers } = useAppContext();
  const { toast } = useToast();
  const PERSONS = ['Anyone', ...householdPersons(householdMembers).filter((p) => p !== 'Family' && p !== 'General')];
  const [items, setItems] = useState<ShoppingItem[]>(() => loadJSON(STORAGE_KEY, []));
  const [activeTab, setActiveTab] = useState<Category>('Groceries');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [assignedTo, setAssignedTo] = useState('Anyone');
  const [showForm, setShowForm] = useState(false);
  const [sendQueue, setSendQueue] = useState<{ remaining: string[]; openNext: () => string | null } | null>(null);
  const [lastSent, setLastSent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const save = (next: ShoppingItem[]) => {
    setItems(next);
    saveJSON(STORAGE_KEY, next);
  };

  useEffect(() => {
    return onSyncUpdate((key) => {
      if (key !== STORAGE_KEY && key !== '*') return;
      setItems(loadJSON(STORAGE_KEY, []));
    });
  }, []);

  // Auto-archive items completed 30+ days ago so "Completed" doesn't
  // silently accumulate forever — same soft-delete/restore mechanism as
  // the manual "Clear completed" button, just automatic.
  useEffect(() => {
    if (!currentUser) return;
    const { items: archived, archivedCount } = autoArchiveOld(items, currentUser.id);
    if (archivedCount > 0) save(archived);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  const addItem = () => {
    if (!name.trim()) return;
    const item: ShoppingItem = {
      id: uid(),
      name: name.trim(),
      category: guessShoppingCategory(name.trim(), activeTab),
      assignedTo,
      quantity,
      completed: false,
      createdAt: Date.now(),
    };
    save([item, ...items]);
    if (currentUser) logActivity(currentUser.name, `added "${item.name}" to shopping`);
    setName('');
    setQuantity('1');
    setShowForm(false);
  };

  const toggleComplete = (id: string) => {
    const item = items.find(i => i.id === id);
    const completing = item && !item.completed;
    save(items.map(i => i.id === id ? { ...i, completed: !i.completed, completedAt: i.completed ? undefined : Date.now() } : i));
    if (completing) {
      triggerConfetti(window.innerWidth / 2, window.innerHeight * 0.4, 45);
      if (currentUser && item) logActivity(currentUser.name, `checked off "${item.name}"`);
    }
  };

  const softDelete = (id: string) => {
    if (!currentUser || !canDelete(currentRole!)) return;
    const item = items.find(i => i.id === id);
    save(items.map(i => i.id === id ? { ...i, deletedAt: Date.now(), deletedBy: currentUser.id } : i));
    if (item) {
      toast({
        description: `Removed "${item.name}"`,
        action: <ToastAction altText="Undo" onClick={() => restore(id)}>Undo</ToastAction>,
      });
    }
  };

  const restore = (id: string) => {
    if (!currentUser || !canDelete(currentRole!)) return;
    save(items.map(i => i.id === id ? { ...i, deletedAt: undefined, deletedBy: undefined } : i));
  };

  const startEdit = (item: ShoppingItem) => { setEditingId(item.id); setEditText(item.name); };
  const saveEdit = () => {
    const text = editText.trim();
    if (editingId && text) save(items.map(i => i.id === editingId ? { ...i, name: text } : i));
    setEditingId(null);
  };

  const clearCompleted = () => {
    if (!currentRole || !canDelete(currentRole)) return;
    save(items.filter(i => !i.completed || i.deletedAt));
  };

  const visible = items.filter(i => shoppingTabFor(i) === activeTab);
  const active = visible.filter(i => isUnpurchasedShoppingItem(i));
  const completed = visible.filter(i => (i.completed === true || i.bought === true) && !i.deletedAt);
  const deleted = visible.filter(i => !!i.deletedAt);
  const isAdm = currentRole && canDelete(currentRole);
  const pendingSync = useWriteQueued(STORAGE_KEY);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <ShoppingCart className="w-3 h-3 text-emerald-300" /> Household Supplies
            </span>
            {pendingSync && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full" title="You're offline — this will sync when you reconnect.">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 motion-safe:animate-pulse" /> Offline — will sync
              </span>
            )}
          </div>
          <h2 className="text-2xl sm:text-3xl font-black font-display text-ink-primary tracking-tight">
            Shopping <span className="bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-500 bg-clip-text text-transparent">List</span>
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-0.5">Instant sync, Amazon export, and fast swipe triage.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isAdm && completed.length > 0 && (
            <button
              onClick={clearCompleted}
              className="min-h-10 text-xs text-ink-secondary hover:text-rose-300 border border-line-strong hover:border-rose-500/40 px-3 py-2 rounded-xl transition-colors font-medium"
            >
              Clear completed
            </button>
          )}
          {active.length > 0 && !sendQueue && (
            <button
              onClick={() => setSendQueue(createAmazonSendQueue(active.map(i => i.name)))}
              title="Step through your list, opening one Amazon search tab at a time"
              className="min-h-10 flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold px-3.5 py-2 rounded-xl transition shadow-md shadow-amber-500/20 active:scale-95"
            >
              <ShoppingCart className="w-3.5 h-3.5" /> Send to Amazon
            </button>
          )}
          <button
            onClick={() => setShowForm(f => !f)}
            className="min-h-10 flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-semibold px-3.5 py-2 rounded-xl transition shadow-md shadow-emerald-500/20 active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" /> Add Item
          </button>
        </div>
      </div>

      {/* Amazon send-list step-through */}
      {sendQueue && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
          <div className="text-sm text-ink-primary">
            {lastSent && <span className="block text-xs text-amber-300 mb-0.5 font-medium">Opened tab: {lastSent}</span>}
            <span className="font-semibold">
              {sendQueue.remaining.length > 0
                ? `${sendQueue.remaining.length} item(s) left to send to Amazon`
                : 'All items sent to Amazon!'}
            </span>
          </div>
          <div className="flex gap-2 flex-shrink-0">
            {sendQueue.remaining.length > 0 ? (
              <button
                onClick={() => { const sent = sendQueue.openNext(); if (sent) setLastSent(sent); setSendQueue({ ...sendQueue }); }}
                className="min-h-10 bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold px-3.5 py-2 rounded-xl transition shadow-md shadow-amber-500/20 active:scale-95"
              >
                Open next
              </button>
            ) : (
              <button
                onClick={() => { setSendQueue(null); setLastSent(''); }}
                className="min-h-10 bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary text-xs font-semibold px-3.5 py-2 rounded-xl transition-colors"
              >
                Done
              </button>
            )}
            <button
              onClick={() => { setSendQueue(null); setLastSent(''); }}
              className="min-h-10 text-ink-muted hover:text-ink-primary text-xs px-2.5 py-2 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Category tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 bg-surface-subtle/60 p-1.5 rounded-2xl border border-line-subtle">
        {CATEGORIES.map(cat => {
          const count = items.filter(i => shoppingTabFor(i) === cat && isUnpurchasedShoppingItem(i)).length;
          const isSelected = activeTab === cat;
          return (
            <button
              key={cat}
              onClick={() => setActiveTab(cat)}
              className={`min-h-10 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                isSelected
                  ? 'bg-emerald-500 text-black shadow-sm shadow-emerald-500/20'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
              }`}
            >
              <span>{cat}</span>
              {count > 0 && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  isSelected ? 'bg-black/15 text-black' : 'bg-surface-card border border-line-subtle text-ink-secondary'
                }`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Add form */}
      {showForm && (
        <div className="bg-surface-card border border-line-subtle rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor={formFieldId + '-item-name-1'} className="text-ink-muted text-xs font-semibold uppercase tracking-wider mb-1.5 block">Item name</label>
              <input id={formFieldId + '-item-name-1'}
                value={name}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addItem()}
                placeholder="e.g. Oat Milk, Tide Pods, Fresh Apples..."
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong focus:border-emerald-500 rounded-xl px-4 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted outline-none transition-colors"
              />
              {name.trim() && guessShoppingCategory(name.trim(), activeTab) !== activeTab && (
                <div className="text-amber-300 text-xs mt-1.5 font-medium flex items-center gap-1">
                  ✨ Will be categorized as <span className="underline font-semibold">{guessShoppingCategory(name.trim(), activeTab)}</span>
                </div>
              )}
            </div>
            <div>
              <label htmlFor={formFieldId + '-qty-2'} className="text-ink-muted text-xs font-semibold uppercase tracking-wider mb-1.5 block">Qty</label>
              <input id={formFieldId + '-qty-2'}
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                placeholder="1"
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong focus:border-emerald-500 rounded-xl px-4 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted outline-none transition-colors"
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-assigned-to-3'} className="text-ink-muted text-xs font-semibold uppercase tracking-wider mb-1.5 block">Assigned to</label>
              <select id={formFieldId + '-assigned-to-3'}
                value={assignedTo}
                onChange={e => setAssignedTo(e.target.value)}
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong focus:border-emerald-500 rounded-xl px-4 py-2.5 text-ink-primary text-base sm:text-sm outline-none transition-colors"
              >
                {PERSONS.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button
              onClick={() => setShowForm(false)}
              className="min-h-10 text-ink-muted hover:text-ink-primary text-xs font-medium px-4 py-2 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={addItem}
              className="min-h-10 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-xs px-5 py-2.5 rounded-xl transition shadow-md shadow-emerald-500/20 active:scale-95"
            >
              Add Item
            </button>
          </div>
        </div>
      )}

      {/* Active items */}
      <div className="space-y-2.5">
        {active.length === 0 && completed.length === 0 && deleted.length === 0 && (
          <div className="bg-surface-subtle/50 border border-dashed border-line-strong rounded-2xl p-10 text-center text-ink-muted">
            <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <ShoppingCart className="w-7 h-7 text-emerald-300" />
            </div>
            <p className="font-bold text-ink-primary text-base">Shopping list is clear</p>
            <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
              No pending items in {activeTab}. Add an item or let Hermes auto-populate low pantry stock!
            </p>
          </div>
        )}
        {active.map(item => (
          <SwipeableItemRow
            key={item.id}
            onSwipeLeft={() => { if (isAdm) softDelete(item.id); }}
            onSwipeRight={() => toggleComplete(item.id)}
          >
            <button
              onClick={() => toggleComplete(item.id)}
              title="Check off item"
              className="text-ink-muted hover:text-emerald-300 hover:scale-110 active:scale-90 transition flex-shrink-0"
            >
              <Circle className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0">
              {editingId === item.id ? (
                <input
                  value={editText}
                  onChange={e => setEditText(e.target.value)}
                  onBlur={saveEdit}
                  onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditingId(null); }}
                  className="w-full bg-surface-subtle border border-emerald-500 rounded-lg px-2.5 py-1 text-ink-primary text-base sm:text-sm outline-none"
                />
              ) : (
                <button
                  onClick={() => startEdit(item)}
                  className="text-ink-primary text-sm font-semibold tracking-tight text-left hover:text-emerald-300 transition-colors"
                  title="Click to edit"
                >
                  {item.name}
                </button>
              )}
              <div className="text-ink-muted text-xs flex gap-2 mt-1">
                {item.quantity !== '1' && (
                  <span className="bg-surface-subtle border border-line-subtle px-2 py-0.5 rounded-full text-[11px] font-medium text-ink-secondary">
                    Qty: {item.quantity}
                  </span>
                )}
                {item.assignedTo !== 'Anyone' && (
                  <span className="bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full text-[11px] font-medium text-emerald-300">
                    For: {item.assignedTo}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={() => openAmazonSearch(item.name)}
              title="Search this item on Amazon"
              className="text-ink-muted hover:text-amber-300 hover:scale-110 transition flex-shrink-0 p-1.5 rounded-lg hover:bg-surface-subtle"
            >
              <ShoppingCart className="w-4 h-4" />
            </button>
            {isAdm && (
              <button
                onClick={() => softDelete(item.id)}
                title="Remove item"
                className="text-ink-muted hover:text-rose-300 hover:scale-110 transition flex-shrink-0 p-1.5 rounded-lg hover:bg-surface-subtle"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </SwipeableItemRow>
        ))}
      </div>

      {/* Completed */}
      {completed.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="text-ink-muted text-xs font-semibold uppercase tracking-wider">
            Completed ({completed.length})
          </div>
          {completed.map(item => (
            <div
              key={item.id}
              className="flex items-center gap-3.5 bg-surface-subtle/50 border border-line-subtle rounded-2xl px-4 py-3 opacity-75 hover:opacity-100 transition-opacity"
            >
              <button
                onClick={() => toggleComplete(item.id)}
                title="Mark uncompleted"
                className="text-emerald-300 transition flex-shrink-0 hover:scale-110"
              >
                <CheckCircle2 className="w-5 h-5" />
              </button>
              <div className="flex-1 min-w-0">
                <div className="text-ink-muted text-sm line-through font-medium">{item.name}</div>
              </div>
              {isAdm && (
                <button
                  onClick={() => softDelete(item.id)}
                  title="Remove item"
                  className="text-ink-muted hover:text-rose-300 transition-colors flex-shrink-0 p-1 rounded-lg hover:bg-surface-subtle"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Deleted items (admin only) */}
      {isAdm && deleted.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="text-ink-muted text-xs font-semibold uppercase tracking-wider">
            Recently Removed ({deleted.length})
          </div>
          {deleted.map(item => (
            <div
              key={item.id}
              className="flex items-center gap-3 bg-surface-subtle/30 border border-line-subtle rounded-xl px-4 py-2 opacity-60 hover:opacity-90 transition-opacity"
            >
              <div className="flex-1 min-w-0">
                <div className="text-ink-muted text-sm line-through">{item.name}</div>
              </div>
              <button
                onClick={() => restore(item.id)}
                title="Restore item"
                className="text-ink-muted hover:text-amber-300 transition-colors flex-shrink-0 p-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Shopping;

