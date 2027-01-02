import { useId } from 'react';
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, RotateCcw, AlertTriangle, Home, ScanLine, Wrench } from 'lucide-react';
import { loadJSON, saveJSON, uid, canDelete, householdPersons } from '@/lib/familyos';
import { onSyncUpdate } from '@/lib/sync';
import { useAppContext } from '@/contexts/AppContext';
import { logActivity } from '@/lib/householdActivity';
import { triggerConfetti } from '@/lib/confetti';
import ChoreScanner, { type DetectedChore } from '@/components/familyos/ChoreScanner';
import CameraViewer from '@/components/familyos/CameraViewer';

const STORAGE_KEY = 'familyos_home_maintenance';
const CATEGORIES = ['HVAC', 'Plumbing', 'Electrical', 'Appliances', 'Yard', 'Other'] as const;
type Category = typeof CATEGORIES[number];

interface HomeItem {
  id: string;
  item: string;
  category: Category;
  lastDone: string;
  nextDue: string;
  notes: string;
  createdAt: number;
  deletedAt?: number;
  deletedBy?: string;
}

const CAT_STYLES: Record<Category, { icon: string; badge: string; text: string }> = {
  HVAC: { icon: 'bg-blue-500/15 border border-blue-500/30', badge: 'bg-blue-500/15 border-blue-500/30', text: 'text-blue-300' },
  Plumbing: { icon: 'bg-sky-500/15 border border-sky-500/30', badge: 'bg-sky-500/15 border-sky-500/30', text: 'text-sky-300' },
  Electrical: { icon: 'bg-amber-500/15 border border-amber-500/30', badge: 'bg-amber-500/15 border-amber-500/30', text: 'text-amber-300' },
  Appliances: { icon: 'bg-violet-500/15 border border-violet-500/30', badge: 'bg-violet-500/15 border-violet-500/30', text: 'text-violet-300' },
  Yard: { icon: 'bg-emerald-500/15 border border-emerald-500/30', badge: 'bg-emerald-500/15 border-emerald-500/30', text: 'text-emerald-300' },
  Other: { icon: 'bg-surface-subtle border border-line-subtle', badge: 'bg-surface-subtle border-line-subtle', text: 'text-ink-secondary' },
};

const HomeMaintenance: React.FC = () => {
  const formFieldId = useId();
  const { currentUser, currentRole, householdMembers } = useAppContext();
  const persons = householdPersons(householdMembers).filter((p) => p !== 'Family' && p !== 'General');
  const [items, setItems] = useState<HomeItem[]>(() => loadJSON(STORAGE_KEY, []));
  const [showForm, setShowForm] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [filterCat, setFilterCat] = useState<Category | 'All'>('All');

  const [item, setItem] = useState('');
  const [category, setCategory] = useState<Category>('HVAC');
  const [lastDone, setLastDone] = useState('');
  const [nextDue, setNextDue] = useState('');
  const [notes, setNotes] = useState('');

  const isAdm = currentRole && canDelete(currentRole);
  const save = (next: HomeItem[]) => { setItems(next); saveJSON(STORAGE_KEY, next); };

  useEffect(() => {
    return onSyncUpdate((key) => {
      if (key !== STORAGE_KEY && key !== '*') return;
      setItems(loadJSON(STORAGE_KEY, []));
    });
  }, []);

  const addItem = () => {
    if (!item.trim()) return;
    const newItem: HomeItem = {
      id: uid(),
      item: item.trim(),
      category,
      lastDone,
      nextDue,
      notes,
      createdAt: Date.now(),
    };
    save([newItem, ...items]);
    if (currentUser) logActivity(currentUser.name, `logged home maintenance: "${newItem.item}"`);
    triggerConfetti(undefined, undefined, 20);
    setItem(''); setLastDone(''); setNextDue(''); setNotes(''); setShowForm(false);
  };

  const softDelete = (id: string) => {
    if (!currentUser || !isAdm) return;
    save(items.map(i => i.id === id ? { ...i, deletedAt: Date.now(), deletedBy: currentUser.id } : i));
  };

  const restore = (id: string) => {
    if (!isAdm) return;
    save(items.map(i => i.id === id ? { ...i, deletedAt: undefined, deletedBy: undefined } : i));
  };

  const isOverdue = (nextDue: string) => {
    if (!nextDue) return false;
    return new Date(nextDue).getTime() < Date.now();
  };

  const active = items.filter(i => !i.deletedAt);
  const filtered = filterCat === 'All' ? active : active.filter(i => i.category === filterCat);
  const deleted = items.filter(i => !!i.deletedAt);

  let autoAssignCursor = 0;
  const autoAssign = (): string => {
    if (persons.length === 0) return 'General';
    const assignee = persons[autoAssignCursor % persons.length];
    autoAssignCursor++;
    return assignee;
  };

  const handleScanSave = (detected: DetectedChore[]) => {
    const existingTasks = loadJSON<any[]>('household_tasks', []);
    const newTasks = detected.map(d => ({
      id: uid(),
      text: d.chore,
      person: autoAssign(),
      priority: d.priority === 'high' ? 'High' : d.priority === 'low' ? 'Low' : 'Medium',
      category: 'Maintenance',
      dueEstimate: 'Today',
      dueDate: null,
      completed: false,
      createdAt: d.addedAt,
      notes: d.detail,
      properStorage: d.properStorage,
      source: 'chore_scanner',
    }));
    saveJSON('household_tasks', [...newTasks, ...existingTasks]);
    triggerConfetti(undefined, undefined, 40);
  };

  return (
    <div className="space-y-6">
      {showScanner && (
        <ChoreScanner
          onClose={() => setShowScanner(false)}
          onSave={handleScanSave}
        />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black font-display text-ink-primary flex items-center gap-2.5 tracking-tight">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300 shadow-sm">
              <Wrench className="w-5 h-5" />
            </div>
            Home Maintenance
          </h2>
          <p className="text-xs text-ink-muted mt-1">Prevent breakdowns with scheduled upkeep</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button 
            onClick={() => setShowScanner(true)} 
            className="min-h-10 flex items-center gap-2 bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-400 hover:to-indigo-400 text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition shadow-md shadow-violet-500/20 focus-ring"
          >
            <ScanLine className="w-4 h-4" /> Scan Room
          </button>
          <button 
            onClick={() => setShowForm(f => !f)} 
            className="min-h-10 flex items-center gap-2 bg-sky-500 hover:bg-sky-400 text-black text-xs font-semibold px-3.5 py-2 rounded-xl transition shadow-md shadow-sky-500/20 focus-ring"
          >
            <Plus className="w-4 h-4" /> Add Item
          </button>
        </div>
      </div>

      {isAdm && <CameraViewer />}

      {/* Category filter */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {(['All', ...CATEGORIES] as const).map(cat => (
          <button
            key={cat}
            onClick={() => setFilterCat(cat)}
            className={`min-h-9 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition active:scale-95 focus-ring ${
              filterCat === cat 
                ? 'bg-sky-500 text-black shadow-md shadow-sky-500/20' 
                : 'bg-surface-card text-ink-secondary hover:text-ink-primary border border-line-subtle hover:border-line-strong'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {showForm && (
        <div className="bg-surface-card border border-sky-500/30 rounded-2xl p-5 shadow-sm space-y-4 motion-safe:animate-in motion-safe:fade-in duration-200">
          <div className="font-semibold text-sm text-sky-300 flex items-center gap-2">
            <Plus className="w-4 h-4" /> Schedule Maintenance Item
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="col-span-1 sm:col-span-2">
              <label htmlFor={formFieldId + '-item-task-1'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Item / Task</label>
              <input id={formFieldId + '-item-task-1'}
                value={item} 
                onChange={e => setItem(e.target.value)} 
                placeholder="e.g. Replace HVAC air filters, flush water heater" 
                className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-sky-500 focus-ring transition-colors" 

              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-category-2'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Category</label>
              <select id={formFieldId + '-category-2'}
                value={category} 
                onChange={e => setCategory(e.target.value as Category)} 
                className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm focus:border-sky-500 focus-ring transition-colors [color-scheme:light] dark:[color-scheme:dark]"
              >
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={formFieldId + '-last-done-3'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Last Done</label>
              <input id={formFieldId + '-last-done-3'}
                type="date" 
                value={lastDone} 
                onChange={e => setLastDone(e.target.value)} 
                className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm focus:border-sky-500 focus-ring transition-colors [color-scheme:light] dark:[color-scheme:dark]" 
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-next-due-4'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Next Due</label>
              <input id={formFieldId + '-next-due-4'}
                type="date" 
                value={nextDue} 
                onChange={e => setNextDue(e.target.value)} 
                className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm focus:border-sky-500 focus-ring transition-colors [color-scheme:light] dark:[color-scheme:dark]" 
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-notes-5'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Notes</label>
              <input id={formFieldId + '-notes-5'}
                value={notes} 
                onChange={e => setNotes(e.target.value)} 
                placeholder="Model numbers, filter sizes, etc." 
                className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-sky-500 focus-ring transition-colors" 
              />
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button 
              onClick={() => setShowForm(false)} 
              className="min-h-10 text-ink-muted hover:text-ink-primary text-xs font-medium px-4 py-2 rounded-xl transition-colors focus-ring"
            >
              Cancel
            </button>
            <button 
              onClick={addItem} 
              className="min-h-10 bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs px-5 py-2 rounded-xl transition shadow-md shadow-sky-500/20 focus-ring"
            >
              Add Item
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 && !showForm && (
        <div className="text-center bg-surface-subtle/50 border border-dashed border-line-strong rounded-2xl py-12 px-4">
          <Home className="w-10 h-10 text-ink-muted mx-auto mb-3 opacity-60" />
          <p className="text-ink-primary font-medium text-sm">No maintenance items found.</p>
          <p className="text-ink-muted text-xs mt-1">Add items or scan rooms to track what needs regular servicing.</p>
        </div>
      )}

      <div className="space-y-2.5">
        {filtered.map(i => {
          const overdue = isOverdue(i.nextDue);
          const style = CAT_STYLES[i.category];
          return (
            <div 
              key={i.id} 
              className={`border rounded-2xl px-4 py-3.5 shadow-sm transition-colors group ${
                overdue ? 'border-rose-500/40 bg-rose-500/5' : 'bg-surface-card border-line-subtle hover:border-line-strong'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div className={`w-9 h-9 rounded-xl ${style.icon} flex items-center justify-center flex-shrink-0 mt-0.5 shadow-sm`}>
                  <Home className={`w-4 h-4 ${style.text}`} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-ink-primary text-sm font-semibold truncate">{i.item}</span>
                    {overdue && (
                      <span className="flex items-center gap-1 text-[10px] text-rose-300 bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 rounded-full font-bold motion-safe:animate-pulse">
                        <AlertTriangle className="w-2.5 h-2.5" /> OVERDUE
                      </span>
                    )}
                  </div>
                  <div className="text-ink-muted text-xs mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className={`font-medium ${style.text}`}>{i.category}</span>
                    {i.lastDone && <span>· Last: {i.lastDone}</span>}
                    {i.nextDue && <span className={overdue ? 'text-rose-300 font-medium' : ''}>· Next: {i.nextDue}</span>}
                  </div>
                  {i.notes && <div className="text-ink-secondary text-xs mt-1.5 bg-surface-subtle rounded-lg px-2.5 py-1 inline-block border border-line-subtle">{i.notes}</div>}
                </div>
                {isAdm && (
                  <button 
                    onClick={() => softDelete(i.id)} 
                    aria-label="Remove item"
                    className="w-8 h-8 rounded-lg hover:bg-rose-500/15 flex items-center justify-center text-ink-muted hover:text-rose-300 transition active:scale-95 flex-shrink-0 focus-ring opacity-75 sm:opacity-60 sm:group-hover:opacity-100"
                    title="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isAdm && deleted.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="text-ink-muted text-xs font-bold uppercase tracking-wider">Archived Items</div>
          <div className="space-y-1.5">
            {deleted.map(i => (
              <div key={i.id} className="flex items-center gap-3 bg-surface-subtle/30 border border-line-subtle rounded-xl px-3.5 py-2 transition-colors">
                <div className="flex-1 text-ink-muted text-xs line-through">{i.item}</div>
                <button 
                  onClick={() => restore(i.id)} 
                  aria-label="Restore item"
                  className="min-h-9 min-w-9 flex items-center justify-center rounded-lg text-ink-muted hover:text-sky-300 hover:bg-sky-500/10 transition-colors focus-ring p-1"
                  title="Restore item"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default HomeMaintenance;
