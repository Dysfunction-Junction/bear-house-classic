import { useId } from 'react';
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Car, ChevronDown, ChevronUp } from 'lucide-react';
import { loadJSON, saveJSON, uid, canDelete } from '@/lib/familyos';
import { onSyncUpdate } from '@/lib/sync';
import { useAppContext } from '@/contexts/AppContext';
import { logActivity } from '@/lib/householdActivity';
import { CARS_STORAGE_KEY } from './carMaintenanceKeys';

export { CARS_STORAGE_KEY };
const STORAGE_KEY = CARS_STORAGE_KEY;

interface MaintenanceEntry {
  id: string;
  type: string;
  date: string;
  mileage: string;
  notes: string;
  createdAt: number;
  nextDueDate?: string;
}

interface CarRecord {
  id: string;
  name: string;
  year: string;
  make: string;
  model: string;
  entries: MaintenanceEntry[];
  createdAt: number;
  deletedAt?: number;
  deletedBy?: string;
}

const MAINTENANCE_TYPES = ['Oil Change', 'Tire Rotation', 'Registration', 'Brakes', 'Battery', 'Air Filter', 'Inspection', 'Other'];

const CarMaintenance: React.FC = () => {
  const formFieldId = useId();
  const { currentUser, currentRole } = useAppContext();
  const [cars, setCars] = useState<CarRecord[]>(() => loadJSON(STORAGE_KEY, []));
  const [expandedCar, setExpandedCar] = useState<string | null>(null);
  const [showAddCar, setShowAddCar] = useState(false);
  const [addEntryFor, setAddEntryFor] = useState<string | null>(null);

  // Car form
  const [carName, setCarName] = useState('');
  const [carYear, setCarYear] = useState('');
  const [carMake, setCarMake] = useState('');
  const [carModel, setCarModel] = useState('');

  // Entry form
  const [entryType, setEntryType] = useState('Oil Change');
  const [entryDate, setEntryDate] = useState('');
  const [entryMileage, setEntryMileage] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [entryNextDue, setEntryNextDue] = useState('');

  const isAdm = currentRole && canDelete(currentRole);
  const save = (next: CarRecord[]) => { setCars(next); saveJSON(STORAGE_KEY, next); };

  useEffect(() => {
    return onSyncUpdate((key) => {
      if (key !== STORAGE_KEY && key !== '*') return;
      setCars(loadJSON(STORAGE_KEY, []));
    });
  }, []);

  const addCar = () => {
    if (!carName.trim()) return;
    const car: CarRecord = {
      id: uid(),
      name: carName.trim(),
      year: carYear,
      make: carMake,
      model: carModel,
      entries: [],
      createdAt: Date.now(),
    };
    save([...cars, car]);
    setCarName(''); setCarYear(''); setCarMake(''); setCarModel('');
    setShowAddCar(false);
    setExpandedCar(car.id);
  };

  const addEntry = (carId: string) => {
    if (!entryDate) return;
    const entry: MaintenanceEntry = {
      id: uid(),
      type: entryType,
      date: entryDate,
      mileage: entryMileage,
      notes: entryNotes,
      createdAt: Date.now(),
      nextDueDate: entryNextDue || undefined,
    };
    save(cars.map(c => c.id === carId ? { ...c, entries: [entry, ...c.entries] } : c));
    const car = cars.find(c => c.id === carId);
    if (currentUser && car) logActivity(currentUser.name, `logged ${entry.type} for ${car.name}`);
    setEntryType('Oil Change'); setEntryDate(''); setEntryMileage(''); setEntryNotes(''); setEntryNextDue('');
    setAddEntryFor(null);
  };

  const deleteCar = (id: string) => {
    if (!currentUser || !isAdm) return;
    save(cars.map(c => c.id === id ? { ...c, deletedAt: Date.now(), deletedBy: currentUser.id } : c));
  };

  const deleteEntry = (carId: string, entryId: string) => {
    save(cars.map(c => c.id === carId ? { ...c, entries: c.entries.filter(e => e.id !== entryId) } : c));
  };

  const activeCars = cars.filter(c => !c.deletedAt);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-xl font-bold font-display text-ink-primary">Car Maintenance</h2>
        <button onClick={() => setShowAddCar(f => !f)} className="min-h-10 flex items-center gap-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold text-sm px-3 py-1.5 rounded-lg transition-colors focus-ring">
          <Plus className="w-4 h-4" /> Add Car
        </button>
      </div>

      {showAddCar && (
        <div className="bg-surface-card border border-line-subtle rounded-xl p-4 space-y-3 shadow-sm">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label htmlFor={formFieldId + '-nickname-e-g-the-1'} className="text-ink-muted text-xs uppercase tracking-wide mb-1 block">Nickname (e.g. "The Truck")</label>
              <input id={formFieldId + '-nickname-e-g-the-1'} value={carName} onChange={e => setCarName(e.target.value)} placeholder="Car nickname" className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId + '-year-2'} className="text-ink-muted text-xs uppercase tracking-wide mb-1 block">Year</label>
              <input id={formFieldId + '-year-2'} value={carYear} onChange={e => setCarYear(e.target.value)} placeholder="2022" className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId + '-make-3'} className="text-ink-muted text-xs uppercase tracking-wide mb-1 block">Make</label>
              <input id={formFieldId + '-make-3'} value={carMake} onChange={e => setCarMake(e.target.value)} placeholder="Toyota" className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus-ring" />
            </div>
            <div className="col-span-2">
              <label htmlFor={formFieldId + '-model-4'} className="text-ink-muted text-xs uppercase tracking-wide mb-1 block">Model</label>
              <input id={formFieldId + '-model-4'} value={carModel} onChange={e => setCarModel(e.target.value)} placeholder="Tacoma" className="min-h-11 w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-ink-primary text-base sm:text-sm placeholder:text-ink-muted focus:border-amber-500 focus-ring" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowAddCar(false)} className="min-h-10 text-ink-muted hover:text-ink-primary text-sm px-3 py-1.5 rounded transition-colors focus-ring">Cancel</button>
            <button onClick={addCar} className="min-h-10 bg-amber-500 hover:bg-amber-400 text-black font-semibold text-sm px-4 py-1.5 rounded-lg transition-colors focus-ring">Add Car</button>
          </div>
        </div>
      )}

      {activeCars.length === 0 && !showAddCar && (
        <div className="text-center text-ink-muted py-8 text-sm">No cars yet. Add one to start logging maintenance.</div>
      )}

      <div className="space-y-3">
        {activeCars.map(car => {
          const isExpanded = expandedCar === car.id;
          const lastOil = car.entries.find(e => e.type === 'Oil Change');
          return (
            <div key={car.id} className="bg-surface-card border border-line-subtle rounded-xl overflow-hidden shadow-sm">
              <div
                className="relative px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-surface-subtle/60 transition-colors focus-ring"
              >
                <button type="button" aria-label={car.name} aria-expanded={isExpanded} className="absolute inset-0 rounded-[inherit] focus-ring" onClick={() => setExpandedCar(isExpanded ? null : car.id)} />
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center flex-shrink-0">
                  <Car className="w-5 h-5 text-amber-300" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-ink-primary font-medium">{car.name}</div>
                  <div className="text-ink-muted text-xs">{[car.year, car.make, car.model].filter(Boolean).join(' ')} · {car.entries.length} records</div>
                  {lastOil && <div className="text-ink-muted text-xs">Last oil change: {lastOil.date}{lastOil.mileage ? ` @ ${lastOil.mileage} mi` : ''}</div>}
                </div>
                <div className="flex items-center gap-2">
                  {isAdm && (
                    <button onClick={(e) => { e.stopPropagation(); deleteCar(car.id); }} aria-label={`Delete ${car.name}`} className="relative z-10 min-h-9 min-w-9 flex items-center justify-center rounded-lg text-ink-muted hover:text-rose-300 hover:bg-rose-500/10 transition-colors p-1.5 focus-ring">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  {isExpanded ? <ChevronUp className="w-4 h-4 text-ink-muted" /> : <ChevronDown className="w-4 h-4 text-ink-muted" />}
                </div>
              </div>

              {isExpanded && (
                <div className="border-t border-line-subtle px-4 py-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary text-sm font-medium">Maintenance History</span>
                    <button
                      onClick={() => setAddEntryFor(addEntryFor === car.id ? null : car.id)}
                      className="min-h-9 flex items-center gap-1 text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 px-2.5 py-1 rounded-lg font-semibold transition-colors focus-ring"
                    >
                      <Plus className="w-3 h-3" /> Log Service
                    </button>
                  </div>

                  {addEntryFor === car.id && (
                    <div className="bg-surface-subtle/50 border border-line-subtle rounded-lg p-3 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label htmlFor={formFieldId + '-service-type-' + car.id} className="text-ink-muted text-xs mb-1 block">Service type</label>
                          <select id={formFieldId + '-service-type-' + car.id} value={entryType} onChange={e => setEntryType(e.target.value)} className="min-h-10 w-full bg-surface-subtle border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs focus-ring [color-scheme:light] dark:[color-scheme:dark]">
                            {MAINTENANCE_TYPES.map(t => <option key={t}>{t}</option>)}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={formFieldId + '-date-' + car.id} className="text-ink-muted text-xs mb-1 block">Date</label>
                          <input id={formFieldId + '-date-' + car.id} type="date" value={entryDate} onChange={e => setEntryDate(e.target.value)} className="min-h-10 w-full bg-surface-subtle border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
                        </div>
                        <div>
                          <label htmlFor={formFieldId + '-mileage-' + car.id} className="text-ink-muted text-xs mb-1 block">Mileage</label>
                          <input id={formFieldId + '-mileage-' + car.id} value={entryMileage} onChange={e => setEntryMileage(e.target.value)} placeholder="e.g. 45000" className="min-h-10 w-full bg-surface-subtle border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs placeholder:text-ink-muted focus-ring" />
                        </div>
                        <div>
                          <label htmlFor={formFieldId + '-notes-' + car.id} className="text-ink-muted text-xs mb-1 block">Notes</label>
                          <input id={formFieldId + '-notes-' + car.id} value={entryNotes} onChange={e => setEntryNotes(e.target.value)} placeholder="Optional" className="min-h-10 w-full bg-surface-subtle border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs placeholder:text-ink-muted focus-ring" />
                        </div>
                        <div className="col-span-2">
                          <label htmlFor={formFieldId + '-next-due-' + car.id} className="text-ink-muted text-xs mb-1 block">Next due (optional)</label>
                          <input id={formFieldId + '-next-due-' + car.id} type="date" value={entryNextDue} onChange={e => setEntryNextDue(e.target.value)} className="min-h-10 w-full bg-surface-subtle border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
                        </div>
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => setAddEntryFor(null)} className="min-h-9 text-ink-muted text-xs hover:text-ink-primary px-2 transition-colors focus-ring">Cancel</button>
                        <button onClick={() => addEntry(car.id)} className="min-h-9 bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs px-3 py-1 rounded transition-colors focus-ring">Save</button>
                      </div>
                    </div>
                  )}

                  {car.entries.length === 0 && (
                    <div className="text-center text-ink-muted py-3 text-xs">No maintenance logged yet. Log a service to track what's due next.</div>
                  )}

                  <div className="space-y-2">
                    {car.entries.map(entry => (
                      <div key={entry.id} className="flex items-start gap-3 bg-surface-subtle/50 border border-line-subtle rounded-lg px-3 py-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-ink-primary text-sm font-medium">{entry.type}</div>
                          <div className="text-ink-muted text-xs">{entry.date}{entry.mileage ? ` · ${entry.mileage} mi` : ''}</div>
                          {entry.notes && <div className="text-ink-secondary text-xs mt-0.5">{entry.notes}</div>}
                          {entry.nextDueDate && <div className="text-amber-300 text-xs mt-0.5 font-medium">Next due: {entry.nextDueDate}</div>}
                        </div>
                        {isAdm && (
                          <button onClick={() => deleteEntry(car.id, entry.id)} aria-label={`Delete ${entry.type} entry`} className="min-h-9 min-w-9 flex items-center justify-center rounded-lg text-ink-muted hover:text-rose-300 hover:bg-rose-500/10 transition-colors p-1 focus-ring">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CarMaintenance;
