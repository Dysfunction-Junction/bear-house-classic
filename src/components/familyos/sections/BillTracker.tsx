import { useId } from 'react';
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, CheckCircle2, RotateCcw, RefreshCw, Receipt, CreditCard, DollarSign } from 'lucide-react';
import { loadJSON, saveJSON, uid, canDelete, dateInputValue, parseDateInput, nextRecurrence } from '@/lib/familyos';
import { daysUntilChicago, dueSortValue, parseHouseholdDate } from '@/lib/householdDates';
import { onSyncUpdate } from '@/lib/sync';
import { useAppContext } from '@/contexts/AppContext';
import { logActivity } from '@/lib/householdActivity';
import { autoArchiveOld } from '@/lib/autoArchive';
import { triggerConfetti } from '@/lib/confetti';

const STORAGE_KEY = 'familyos_bills';

interface Bill {
  id: string;
  name: string;
  amount: number;
  dueDate: number | string | null;
  paid: boolean;
  recurring: boolean;
  createdAt: number;
  paidAt?: number;
  deletedAt?: number;
  deletedBy?: string;
}

const BillTracker: React.FC = () => {
  const formFieldId = useId();
  const { currentUser, currentRole } = useAppContext();
  const [bills, setBills] = useState<Bill[]>(() => loadJSON(STORAGE_KEY, []));
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [recurring, setRecurring] = useState(false);

  const isAdm = currentRole && canDelete(currentRole);

  const save = (next: Bill[]) => { setBills(next); saveJSON(STORAGE_KEY, next); };

  useEffect(() => {
    return onSyncUpdate((key) => {
      if (key !== STORAGE_KEY && key !== '*') return;
      setBills(loadJSON(STORAGE_KEY, []));
    });
  }, []);

  // Auto-archive bills paid 30+ days ago so "Paid" doesn't silently
  // accumulate forever — same soft-delete/restore mechanism as the manual
  // delete button, just automatic.
  useEffect(() => {
    if (!currentUser) return;
    const { items: archived, archivedCount } = autoArchiveOld(bills, currentUser.id);
    if (archivedCount > 0) save(archived);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  const addBill = () => {
    if (!name.trim() || !amount) return;
    const bill: Bill = {
      id: uid(),
      name: name.trim(),
      amount: Number.parseFloat(amount),
      dueDate: parseDateInput(dueDate),
      paid: false,
      recurring,
      createdAt: Date.now(),
    };
    save([...bills, bill]);
    setName(''); setAmount(''); setDueDate(''); setRecurring(false); setShowForm(false);
  };

  const togglePaid = (id: string, e?: React.MouseEvent) => {
    const bill = bills.find(b => b.id === id);
    const paying = bill && !bill.paid;
    if (paying) {
      if (e) triggerConfetti(e.clientX, e.clientY, 35);
      else triggerConfetti(undefined, undefined, 35);
    }
    const updated = bills.map(b => b.id === id ? { ...b, paid: !b.paid, paidAt: b.paid ? undefined : Date.now() } : b);
    if (paying && currentUser && bill) logActivity(currentUser.name, `marked "${bill.name}" as paid`);

    // Recurring bills default to a monthly cadence
    if (paying && bill?.recurring) {
      const now = Date.now();
      const dueTs = typeof bill.dueDate === 'number' ? bill.dueDate : parseHouseholdDate(bill.dueDate)?.noonTs ?? null;
      const nextDueDate = dueTs ? nextRecurrence(dueTs, { type: 'monthly' }) : null;
      const nextInstance: Bill = {
        id: uid(),
        name: bill.name,
        amount: bill.amount,
        dueDate: nextDueDate,
        paid: false,
        recurring: true,
        createdAt: now,
      };
      save([nextInstance, ...updated]);
    } else {
      save(updated);
    }
  };

  const softDelete = (id: string) => {
    if (!currentUser || !isAdm) return;
    save(bills.map(b => b.id === id ? { ...b, deletedAt: Date.now(), deletedBy: currentUser.id } : b));
  };

  const restore = (id: string) => {
    if (!isAdm) return;
    save(bills.map(b => b.id === id ? { ...b, deletedAt: undefined, deletedBy: undefined } : b));
  };

  const getBadge = (bill: Bill) => {
    if (bill.paid) return { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', label: 'Paid' };
    const days = daysUntilChicago(bill.dueDate);
    if (days == null) return { cls: 'bg-surface-subtle text-ink-muted border-line-subtle', label: 'No due date' };
    if (days < 0) return { cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35 font-semibold motion-safe:animate-pulse', label: `${Math.abs(days)}d overdue` };
    if (days <= 3) return { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35 font-medium', label: `Due in ${days}d` };
    return { cls: 'bg-surface-subtle text-ink-secondary border-line-subtle', label: `Due in ${days}d` };
  };

  const active = bills.filter(b => !b.deletedAt);
  const deleted = bills.filter(b => !!b.deletedAt);

  const unpaid = active
    .filter(b => !b.paid)
    .sort((a, b) => {
      const aDue = dueSortValue(a.dueDate);
      const bDue = dueSortValue(b.dueDate);
      if (aDue === bDue) return 0;
      return aDue < bDue ? -1 : 1;
    });
  const paid = active.filter(b => b.paid);

  const totalUnpaid = unpaid.reduce((s, b) => s + b.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black font-display text-ink-primary flex items-center gap-2.5 tracking-tight">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300 shadow-sm">
              <Receipt className="w-5 h-5" />
            </div>
            Bill Tracker
          </h2>
          <p className="text-xs text-ink-muted mt-1">Upcoming recurring household expenses & deadlines</p>
        </div>
        <button 
          onClick={() => setShowForm(f => !f)} 
          className="min-h-10 flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold px-4 py-2.5 rounded-xl transition shadow-md shadow-amber-500/20 focus-ring self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" /> Add Bill
        </button>
      </div>

      {unpaid.length > 0 && (
        <div className="bg-surface-card border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs uppercase tracking-wider text-ink-muted font-semibold block">Total Outstanding</span>
              <span className="text-xs text-amber-300">{unpaid.length} upcoming {unpaid.length === 1 ? 'bill' : 'bills'}</span>
            </div>
          </div>
          <span className="text-ink-primary font-black text-2xl tracking-tight tabular-nums">${totalUnpaid.toFixed(2)}</span>
        </div>
      )}

      {showForm && (
        <div className="bg-surface-card border border-amber-500/30 rounded-2xl p-5 shadow-sm space-y-4 motion-safe:animate-in motion-safe:fade-in duration-200">
          <div className="font-semibold text-sm text-amber-300 flex items-center gap-2">
            <Plus className="w-4 h-4" /> Add New Bill
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="col-span-1 sm:col-span-2">
              <label htmlFor={formFieldId + '-bill-name-1'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Bill name</label>
              <input id={formFieldId + '-bill-name-1'}
                value={name} 
                onChange={e => setName(e.target.value)} 
                placeholder="e.g. Electric utility, Fiber internet" 
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors" 

              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-amount-2'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Amount ($)</label>
              <input id={formFieldId + '-amount-2'}
                type="number" 
                value={amount} 
                onChange={e => setAmount(e.target.value)} 
                placeholder="0.00" 
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors" 
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-due-date-3'} className="text-ink-muted text-xs uppercase tracking-wider font-semibold mb-1 block">Due date</label>
              <input id={formFieldId + '-due-date-3'}
                type="date" 
                value={dueDate} 
                onChange={e => setDueDate(e.target.value)} 
                className="min-h-11 w-full bg-surface-subtle/60 border border-line-strong rounded-xl px-3.5 py-2.5 text-ink-primary text-base sm:text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-colors [color-scheme:light] dark:[color-scheme:dark]" 
              />
            </div>
          </div>
          <label className="flex items-center gap-2.5 text-ink-secondary text-sm cursor-pointer select-none">
            <input 
              type="checkbox" 
              checked={recurring} 
              onChange={e => setRecurring(e.target.checked)} 
              className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 bg-surface-subtle border-line-strong" 
            />
            <RefreshCw className="w-3.5 h-3.5 text-ink-muted" />
            <span className="font-medium">Auto-recurring monthly</span>
          </label>
          <div className="flex gap-2 justify-end pt-1">
            <button 
              onClick={() => setShowForm(false)} 
              className="min-h-10 text-ink-muted hover:text-ink-primary text-xs font-medium px-4 py-2 rounded-xl transition-colors focus-ring"
            >
              Cancel
            </button>
            <button 
              onClick={addBill} 
              className="min-h-10 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs px-5 py-2 rounded-xl transition shadow-md shadow-amber-500/20 focus-ring"
            >
              Save Bill
            </button>
          </div>
        </div>
      )}

      {active.length === 0 && (
        <div className="text-center bg-surface-subtle/50 border border-dashed border-line-strong rounded-2xl py-12 px-4">
          <Receipt className="w-10 h-10 text-ink-muted mx-auto mb-3 opacity-60" />
          <p className="text-ink-primary font-medium text-sm">No bills tracked yet.</p>
          <p className="text-ink-muted text-xs mt-1">Add regular bills to get advance due-date warnings and avoid ADHD late fees.</p>
        </div>
      )}

      <div className="space-y-2.5">
        {unpaid.map(bill => {
          const badge = getBadge(bill);
          return (
            <div 
              key={bill.id} 
              className="flex items-center gap-3 bg-surface-card border border-line-subtle hover:border-line-strong rounded-2xl px-4 py-3.5 shadow-sm transition-colors group"
            >
              <button 
                onClick={(e) => togglePaid(bill.id, e)} 
                className="w-9 h-9 rounded-xl bg-surface-subtle hover:bg-emerald-500/15 border border-line-strong hover:border-emerald-500/35 flex items-center justify-center text-ink-muted hover:text-emerald-300 transition flex-shrink-0 active:scale-95 focus-ring"
                title="Mark as paid (dopamine hit!)"
              >
                <CheckCircle2 className="w-5 h-5" />
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-ink-primary text-sm font-semibold truncate">{bill.name}</span>
                  {bill.recurring && (
                    <span className="flex items-center gap-1 text-[10px] text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md font-medium">
                      <RefreshCw className="w-2.5 h-2.5" /> monthly
                    </span>
                  )}
                </div>
                <div className="text-ink-muted text-xs mt-0.5 font-medium">${bill.amount.toFixed(2)}</div>
              </div>
              <span className={`text-xs px-2.5 py-1 rounded-full border shrink-0 ${badge.cls}`}>{badge.label}</span>
              {isAdm && (
                <button 
                  onClick={() => softDelete(bill.id)} 
                  className="w-8 h-8 rounded-lg hover:bg-rose-500/15 flex items-center justify-center text-ink-muted hover:text-rose-300 transition active:scale-95 flex-shrink-0 focus-ring opacity-75 group-hover:opacity-100"
                  title="Remove bill"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {paid.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="text-ink-muted text-xs font-bold uppercase tracking-wider flex items-center gap-2">
            <span>Paid This Cycle</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-subtle text-ink-secondary border border-line-subtle">{paid.length}</span>
          </div>
          <div className="space-y-2">
            {paid.map(bill => (
              <div 
                key={bill.id} 
                className="flex items-center gap-3 bg-surface-subtle/50 border border-line-subtle rounded-2xl px-4 py-3 transition-colors"
              >
                <button 
                  onClick={(e) => togglePaid(bill.id, e)} 
                  className="min-h-10 min-w-10 flex items-center justify-center rounded-xl text-emerald-300 hover:bg-emerald-500/10 flex-shrink-0 focus-ring transition-colors"
                  title="Re-open bill"
                >
                  <CheckCircle2 className="w-5 h-5" />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-ink-muted text-sm line-through font-medium">{bill.name}</div>
                  <div className="text-ink-muted text-xs">${bill.amount.toFixed(2)}</div>
                </div>
                <span className="text-[11px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full font-medium">Settled</span>
                {isAdm && (
                  <button 
                    onClick={() => softDelete(bill.id)} 
                    className="text-ink-muted hover:text-rose-300 transition-colors flex-shrink-0 focus-ring p-1"
                    title="Remove bill"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdm && deleted.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="text-ink-muted text-xs font-bold uppercase tracking-wider">Archived / Removed</div>
          <div className="space-y-1.5">
            {deleted.map(bill => (
              <div key={bill.id} className="flex items-center gap-3 bg-surface-subtle/30 border border-line-subtle rounded-xl px-3.5 py-2 transition-colors">
                <div className="flex-1 text-ink-muted text-xs line-through">{bill.name} (${bill.amount.toFixed(2)})</div>
                <button 
                  onClick={() => restore(bill.id)} 
                  className="text-ink-muted hover:text-amber-300 transition-colors focus-ring p-1"
                  title="Restore bill"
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

export default BillTracker;
