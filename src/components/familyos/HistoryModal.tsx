import React, { useState, useMemo } from 'react';
import { X, History, RotateCcw, CheckCircle2, Handshake, ListChecks } from 'lucide-react';
import { KEYS, loadJSON, loadTasks, saveJSON, saveTasks, formatDate, householdPersons } from '@/lib/familyos';
import { useAppContext } from '@/contexts/AppContext';

interface Props {
  open: boolean;
  onClose: () => void;
}

type HistoryItem = {
  id: string;
  type: 'task' | 'promise';
  text: string;
  person: string;
  category?: string;
  completedAt: number;
  createdAt: number;
};

const RANGES = [
  { id: 'all', label: 'All Time', days: Infinity },
  { id: '7', label: 'Last 7d', days: 7 },
  { id: '30', label: 'Last 30d', days: 30 },
  { id: '90', label: 'Last 90d', days: 90 },
];

const HistoryModal: React.FC<Props> = ({ open, onClose }) => {
  const { householdMembers } = useAppContext();
  const PERSONS = useMemo(
    () => ['All', ...householdPersons(householdMembers)],
    [householdMembers],
  );
  const [personFilter, setPersonFilter] = useState('All');
  const [rangeId, setRangeId] = useState('30');
  const [reload, setReload] = useState(0);

  const items = useMemo<HistoryItem[]>(() => {
    if (!open || reload < 0) return [];
    const tasks = loadTasks();
    const promises = loadJSON<any[]>(KEYS.promises, []);
    const taskItems: HistoryItem[] = tasks
      .filter((t) => t.completed)
      .map((t) => ({
        id: t.id,
        type: 'task' as const,
        text: t.text,
        person: t.person || 'General',
        category: t.category,
        completedAt: t.completedAt || t.createdAt,
        createdAt: t.createdAt,
      }));
    const promiseItems: HistoryItem[] = promises
      .filter((p) => p.completed)
      .map((p) => ({
        id: p.id,
        type: 'promise' as const,
        text: p.text,
        person: p.person || PERSONS[1] || PERSONS[0] || '',
        category: p.category,
        completedAt: p.completedAt || p.createdAt,
        createdAt: p.createdAt,
      }));
    return [...taskItems, ...promiseItems].sort((a, b) => b.completedAt - a.completedAt);
  }, [open, reload, PERSONS]);

  const range = RANGES.find((r) => r.id === rangeId)!;
  const cutoff = range.days === Infinity ? 0 : Date.now() - range.days * 86400000;

  const filtered = items.filter((i) => {
    if (i.completedAt < cutoff) return false;
    if (personFilter !== 'All' && i.person !== personFilter) return false;
    return true;
  });

  // Group by date
  const grouped = useMemo(() => {
    const groups: Record<string, HistoryItem[]> = {};
    filtered.forEach((i) => {
      const d = new Date(i.completedAt);
      const key = d.toDateString();
      if (!groups[key]) groups[key] = [];
      groups[key].push(i);
    });
    return Object.entries(groups);
  }, [filtered]);

  const restore = (item: HistoryItem) => {
    if (item.type === 'task') {
      const tasks = loadTasks();
      saveTasks(
        tasks.map((t) => (t.id === item.id ? { ...t, completed: false, completedAt: undefined } : t))
      );
    } else {
      const promises = loadJSON<any[]>(KEYS.promises, []);
      saveJSON(
        KEYS.promises,
        promises.map((p) => (p.id === item.id ? { ...p, completed: false, completedAt: undefined } : p))
      );
    }
    setReload((r) => r + 1);
  };

  const stats = useMemo(() => {
    const taskCount = filtered.filter((i) => i.type === 'task').length;
    const promiseCount = filtered.filter((i) => i.type === 'promise').length;
    return { taskCount, promiseCount, total: filtered.length };
  }, [filtered]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <button type="button" tabIndex={-1} aria-label="Close dialog" className="absolute inset-0" onClick={onClose} />
      <div
        className="relative bg-surface-card border border-line-strong rounded-2xl max-w-3xl w-full mx-auto my-8 shadow-2xl overflow-hidden"
        role="dialog" aria-label="History"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 sm:p-6 border-b border-line-subtle sticky top-0 bg-surface-header/95 backdrop-blur-md z-10">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/25">
              <History className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-xl font-bold font-display text-ink-primary">Completed History</h2>
              <p className="text-xs text-ink-muted">
                {stats.total} items · {stats.taskCount} tasks · {stats.promiseCount} promises
              </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink-primary hover:bg-surface-subtle/60 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="p-4 border-b border-line-subtle space-y-3 bg-surface-elevated/60">
          <div>
            <div className="text-[10px] uppercase text-ink-muted mb-1.5 tracking-wide">Date Range</div>
            <div className="flex gap-2 flex-wrap">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRangeId(r.id)}
                  className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    rangeId === r.id ? 'bg-emerald-500 text-black font-semibold' : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-ink-muted mb-1.5 tracking-wide">Person</div>
            <div className="flex gap-2 flex-wrap">
              {PERSONS.map((p) => (
                <button
                  key={p}
                  onClick={() => setPersonFilter(p)}
                  className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    personFilter === p ? 'bg-indigo-500 text-white font-semibold' : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Timeline */}
        <div className="p-5 sm:p-6 max-h-[60vh] overflow-y-auto overscroll-contain">
          {grouped.length === 0 ? (
            <div className="text-center py-12 text-ink-muted">
              <CheckCircle2 className="w-12 h-12 mx-auto mb-3 text-emerald-300/60" />
              <p className="font-medium text-ink-primary">No completed items yet</p>
              <p className="text-sm mt-1">Finish a task or keep a promise to see it here.</p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-0 bottom-0 w-px bg-line-strong" />
              <div className="space-y-6">
                {grouped.map(([dateKey, dayItems]) => (
                  <div key={dateKey} className="relative pl-12">
                    <div className="absolute left-2 top-1 w-5 h-5 rounded-full bg-surface-card border-2 border-emerald-500 flex items-center justify-center">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    </div>
                    <div className="text-xs uppercase tracking-wide text-emerald-300 font-semibold mb-2">
                      {new Date(dayItems[0].completedAt).toLocaleDateString([], {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                      })}
                      <span className="text-ink-muted font-normal ml-2">{dayItems.length} done</span>
                    </div>
                    <div className="space-y-2">
                      {dayItems.map((item) => {
                        const isTask = item.type === 'task';
                        return (
                          <div
                            key={`${item.type}-${item.id}`}
                            className={`bg-surface-subtle/60 border rounded-xl p-3 flex items-start gap-3 group hover:border-line-strong transition-colors ${
                              isTask ? 'border-amber-500/25' : 'border-sky-500/25'
                            }`}
                          >
                            <div
                              className={`mt-0.5 p-1.5 rounded-md ${
                                isTask ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'
                              }`}
                            >
                              {isTask ? <ListChecks className="w-3.5 h-3.5" /> : <Handshake className="w-3.5 h-3.5" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-ink-primary text-sm font-medium line-through decoration-line-strong decoration-1">
                                {item.text}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                <span className="text-[10px] uppercase tracking-wide bg-surface-card border border-line-subtle text-ink-secondary px-1.5 py-0.5 rounded">
                                  {item.person}
                                </span>
                                {item.category && (
                                  <span
                                    className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${
                                      isTask ? 'bg-amber-500/15 text-amber-300' : 'bg-sky-500/15 text-sky-300'
                                    }`}
                                  >
                                    {item.category}
                                  </span>
                                )}
                                <span className="text-[10px] uppercase tracking-wide bg-emerald-500/15 text-emerald-300 px-1.5 py-0.5 rounded">
                                  {isTask ? 'Task' : 'Promise'}
                                </span>
                                <span className="text-[10px] text-ink-muted ml-auto">
                                  Created {formatDate(item.createdAt)}
                                </span>
                              </div>
                            </div>
                            <button
                              onClick={() => restore(item)}
                              title="Restore to active"
                              aria-label="Restore to active"
                              className="min-h-11 min-w-11 flex items-center justify-center rounded-lg opacity-70 group-hover:opacity-100 text-ink-muted hover:text-emerald-300 hover:bg-surface-card p-1.5 transition-colors"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default HistoryModal;
