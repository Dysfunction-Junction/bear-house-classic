import { useId } from 'react';
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Pill, Calendar, Heart, CheckCircle2, Clock, Check, X } from 'lucide-react';
import { loadJSON, saveJSON, uid, canDelete, KEYS } from '@/lib/familyos';
import { onSyncUpdate } from '@/lib/sync';
import { useAppContext } from '@/contexts/AppContext';
import { useFeatureFlag } from '@/lib/featureFlags';

const FREQUENCIES = ['Daily', 'Twice daily', 'Weekly', 'As needed', 'Other'];

interface Medication {
  id: string;
  person: string;
  name: string;
  dosage: string;
  frequency: string;
  nextRefill: string;
  notes: string;
  createdAt: number;
  deletedAt?: number;
}

interface Appointment {
  id: string;
  person: string;
  type: string;
  doctor: string;
  date: string;
  time?: string;
  notes: string;
  createdAt: number;
  deletedAt?: number;
}

interface LucyEntry {
  id: string;
  type: 'vet' | 'flea' | 'heartworm' | 'walk' | 'other';
  date: string;
  notes: string;
  nextDue?: string;
  createdAt: number;
  deletedAt?: number;
}

const HealthHub: React.FC = () => {
  const { currentRole, householdMembers } = useAppContext();
  const people = householdMembers.filter((m) => m.role !== 'pet').map((m) => m.name);
  const pet = householdMembers.find((m) => m.role === 'pet');
  const medsEnabled = useFeatureFlag('med_tracker');
  const [tab, setTab] = useState<'medications' | 'appointments' | 'pet'>(() => (medsEnabled ? 'medications' : 'appointments'));
  const isAdm = currentRole && canDelete(currentRole);

  useEffect(() => {
    if (!medsEnabled && tab === 'medications') {
      setTab('appointments');
    }
  }, [medsEnabled, tab]);

  const TABS = [
    ...(medsEnabled ? [{ id: 'medications' as const, label: 'Medications', icon: Pill }] : []),
    { id: 'appointments' as const, label: 'Appointments', icon: Calendar },
    ...(pet ? [{ id: 'pet' as const, label: pet.name, icon: Heart }] : []),
  ];

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold font-display text-ink-primary">Health Hub</h2>
      <div className="flex gap-1 overflow-x-auto pb-1">
        {TABS.map(t => {
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className={`min-h-9 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm whitespace-nowrap transition focus-ring ${tab === t.id ? 'bg-rose-500 text-black font-semibold shadow-sm' : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary border border-line-subtle'}`}>
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>
      {medsEnabled && tab === 'medications' && <MedsTab isAdm={!!isAdm} people={people} />}
      {tab === 'appointments' && <ApptTab isAdm={!!isAdm} people={people} />}
      {tab === 'pet' && pet && <LucyTab isAdm={!!isAdm} />}
    </div>
  );
};

/**
 * Whole calendar days from today to an appointment date, in the user's local
 * time zone (0 = today, 1 = tomorrow, negative = past).
 *
 * `new Date('YYYY-MM-DD')` parses as UTC midnight, which is the wrong day for
 * anyone outside UTC (an evening in US Central is already tomorrow in UTC).
 * So a date-only string is parsed as local midnight and compared with local
 * midnight today. Math.round absorbs the 23/25-hour days around DST changes.
 */
export function daysUntilLocal(dateStr: string, now: number = Date.now()): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const target = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export interface DoseLogEntry {
  id: string;
  medicationId: string;
  medicationName: string;
  person: string;
  dosage: string;
  givenBy: string;
  notes?: string;
  timestamp: number;
  deletedAt?: number;
}

export const MedsTab: React.FC<{ isAdm: boolean; people: string[] }> = ({ isAdm, people: FAMILY_MEMBERS }) => {
  const formFieldId = useId();
  const { currentUser } = useAppContext();
  const [meds, setMeds] = useState<Medication[]>(() => loadJSON('familyos_medications', []));
  const [doses, setDoses] = useState<DoseLogEntry[]>(() => loadJSON(KEYS.medDoses, []));
  const [showForm, setShowForm] = useState(false);
  const [loggingMed, setLoggingMed] = useState<Medication | null>(null);

  // New med form state
  const [person, setPerson] = useState(FAMILY_MEMBERS[0] || '');
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState(FREQUENCIES[0]);
  const [nextRefill, setNextRefill] = useState('');
  const [notes, setNotes] = useState('');
  const [filterPerson, setFilterPerson] = useState('All');

  // Dose logging form state
  const [doseGivenBy, setDoseGivenBy] = useState(currentUser?.name || FAMILY_MEMBERS[0] || 'Parent');
  const [doseAmount, setDoseAmount] = useState('');
  const [doseNote, setDoseNote] = useState('');
  const [submittingDose, setSubmittingDose] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const saveMeds = (next: Medication[]) => { setMeds(next); saveJSON('familyos_medications', next); };
  const saveDoses = (next: DoseLogEntry[]) => { setDoses(next); saveJSON(KEYS.medDoses, next); };

  useEffect(() => onSyncUpdate((key) => {
    if (key === 'familyos_medications' || key === '*') {
      setMeds(loadJSON('familyos_medications', []));
    }
    if (key === KEYS.medDoses || key === '*') {
      setDoses(loadJSON(KEYS.medDoses, []));
    }
  }), []);

  const add = () => {
    if (!name.trim()) return;
    const current = loadJSON<Medication[]>('familyos_medications', []);
    saveMeds([...current, { id: uid(), person, name: name.trim(), dosage, frequency, nextRefill, notes, createdAt: Date.now() }]);
    setName(''); setDosage(''); setNextRefill(''); setNotes(''); setShowForm(false);
  };

  const del = (id: string) => {
    if (!isAdm) return;
    const current = loadJSON<Medication[]>('familyos_medications', []);
    saveMeds(current.map(m => m.id === id ? { ...m, deletedAt: Date.now() } : m));
  };

  const startLoggingDose = (med: Medication) => {
    setLoggingMed(med);
    setDoseGivenBy(currentUser?.name || FAMILY_MEMBERS[0] || 'Parent');
    setDoseAmount(med.dosage || '');
    setDoseNote('');
  };

  const recordDose = () => {
    if (!loggingMed || submittingDose) return;

    // Double-dosing check: warn if dose was logged within past 60 minutes
    const current = loadJSON<DoseLogEntry[]>(KEYS.medDoses, []);
    const recentDose = current.find(
      d => !d.deletedAt && d.medicationId === loggingMed.id && Date.now() - d.timestamp < 60 * 60 * 1000
    );
    if (recentDose) {
      const minutesAgo = Math.max(1, Math.round((Date.now() - recentDose.timestamp) / 60000));
      const confirmed = window.confirm(
        `Safety Check: ${recentDose.givenBy} already recorded a dose of ${loggingMed.name} for ${loggingMed.person} ${minutesAgo} minute(s) ago. Are you sure you want to log another dose?`
      );
      if (!confirmed) return;
    }

    setSubmittingDose(true);
    try {
      const newEntry: DoseLogEntry = {
        id: uid(),
        medicationId: loggingMed.id,
        medicationName: loggingMed.name,
        person: loggingMed.person,
        dosage: doseAmount.trim() || loggingMed.dosage,
        givenBy: doseGivenBy.trim() || 'Parent',
        notes: doseNote.trim() || undefined,
        timestamp: Date.now(),
      };
      saveDoses([newEntry, ...current]);
      setLoggingMed(null);
    } finally {
      setSubmittingDose(false);
    }
  };

  const delDose = (id: string) => {
    if (!isAdm) return;
    const current = loadJSON<DoseLogEntry[]>(KEYS.medDoses, []);
    saveDoses(current.map(d => d.id === id ? { ...d, deletedAt: Date.now() } : d));
  };

  const active = meds.filter(m => !m.deletedAt && (filterPerson === 'All' || m.person === filterPerson));
  const activeDoses = doses.filter(d => !d.deletedAt);
  const recentDoses = activeDoses
    .filter(d => nowTick - d.timestamp < 36 * 3600 * 1000 && (filterPerson === 'All' || d.person === filterPerson))
    .sort((a, b) => b.timestamp - a.timestamp);

  const formatDoseTime = (ts: number) => {
    const d = new Date(ts);
    const isToday = new Date().toDateString() === d.toDateString();
    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return isToday ? `Today at ${timeStr}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 overflow-x-auto">
          {['All', ...FAMILY_MEMBERS].map(p => (
            <button key={p} onClick={() => setFilterPerson(p)} aria-pressed={filterPerson === p} className={`min-h-8 px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition focus-ring ${filterPerson === p ? 'bg-rose-500 text-black font-bold' : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary border border-line-subtle'}`}>{p}</button>
          ))}
        </div>
        <button onClick={() => setShowForm(f => !f)} className="min-h-9 flex items-center gap-1 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3 py-1.5 rounded-lg transition ml-2 focus-ring active:scale-95 flex-shrink-0"><Plus className="w-3.5 h-3.5" /> Add Med</button>
      </div>

      {showForm && (
        <div className="bg-surface-card border border-line-subtle rounded-xl p-3.5 space-y-2.5 shadow-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={formFieldId + '-person-1'} className="text-ink-muted text-xs mb-1 block font-medium">Person</label>
              <select id={formFieldId + '-person-1'} value={person} onChange={e => setPerson(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]">
                {FAMILY_MEMBERS.map(p => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={formFieldId + '-medication-name-2'} className="text-ink-muted text-xs mb-1 block font-medium">Medication name</label>
              <input id={formFieldId + '-medication-name-2'} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Metformin" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId + '-dosage-3'} className="text-ink-muted text-xs mb-1 block font-medium">Dosage</label>
              <input id={formFieldId + '-dosage-3'} value={dosage} onChange={e => setDosage(e.target.value)} placeholder="e.g. 500mg" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId + '-frequency-4'} className="text-ink-muted text-xs mb-1 block font-medium">Frequency</label>
              <select id={formFieldId + '-frequency-4'} value={frequency} onChange={e => setFrequency(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]">
                {FREQUENCIES.map(f => <option key={f}>{f}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={formFieldId + '-next-refill-5'} className="text-ink-muted text-xs mb-1 block font-medium">Next refill</label>
              <input id={formFieldId + '-next-refill-5'} type="date" value={nextRefill} onChange={e => setNextRefill(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
            </div>
            <div>
              <label htmlFor={formFieldId + '-notes-6'} className="text-ink-muted text-xs mb-1 block font-medium">Notes</label>
              <input id={formFieldId + '-notes-6'} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="min-h-9 px-3 py-1 text-ink-muted text-xs hover:text-ink-primary rounded-lg transition focus-ring">Cancel</button>
            <button onClick={add} className="min-h-9 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3.5 py-1 rounded-lg transition focus-ring active:scale-95">Save</button>
          </div>
        </div>
      )}

      {/* Log Dose Modal / Action Sheet */}
      {loggingMed && (
        <div className="bg-surface-card border border-rose-500/35 rounded-xl p-3.5 space-y-3 shadow-md">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 flex-shrink-0" />
              <span>
                Log Dose Given: <span className="text-rose-300 font-extrabold">{loggingMed.name}</span> for {loggingMed.person}
              </span>
            </div>
            <button
              onClick={() => setLoggingMed(null)}
              aria-label="Close log dose form"
              className="min-h-8 min-w-8 inline-flex items-center justify-center text-ink-muted hover:text-ink-primary rounded-lg transition focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label htmlFor={formFieldId + '-administered-by-7'} className="text-[11px] text-ink-muted block mb-0.5 font-medium">Administered By</label>
              <input id={formFieldId + '-administered-by-7'}
                value={doseGivenBy}
                onChange={e => setDoseGivenBy(e.target.value)}
                placeholder="Parent name"
                className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring"
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-dose-amount-8'} className="text-[11px] text-ink-muted block mb-0.5 font-medium">Dose Amount</label>
              <input id={formFieldId + '-dose-amount-8'}
                value={doseAmount}
                onChange={e => setDoseAmount(e.target.value)}
                placeholder={loggingMed.dosage}
                className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring"
              />
            </div>
            <div>
              <label htmlFor={formFieldId + '-handoff-note-optional-9'} className="text-[11px] text-ink-muted block mb-0.5 font-medium">Handoff Note (Optional)</label>
              <input id={formFieldId + '-handoff-note-optional-9'}
                value={doseNote}
                onChange={e => setDoseNote(e.target.value)}
                placeholder="e.g. Given with breakfast"
                className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring"
              />
            </div>
          </div>

          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setLoggingMed(null)}
              className="min-h-9 text-ink-muted hover:text-ink-primary text-xs px-3 py-1 rounded-lg transition focus-ring"
            >
              Cancel
            </button>
            <button
              onClick={recordDose}
              className="min-h-9 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs px-4 py-1.5 rounded-lg shadow-sm transition active:scale-95 flex items-center gap-1.5 focus-ring"
            >
              <Check className="w-3.5 h-3.5" /> Confirm Dose Given
            </button>
          </div>
        </div>
      )}

      {active.length === 0 && <div className="text-center text-ink-muted py-6 text-sm bg-surface-subtle/50 border border-dashed border-line-subtle rounded-xl">No medications tracked. Add one to get refill and dosage reminders.</div>}

      {/* Medication Cards */}
      <div className="space-y-2">
        {active.map(med => {
          const refillSoon = med.nextRefill && new Date(med.nextRefill).getTime() - Date.now() < 7 * 86400000;
          const medDoses = activeDoses.filter(d => d.medicationId === med.id).sort((a, b) => b.timestamp - a.timestamp);
          const lastDose = medDoses[0];

          return (
            <div key={med.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface-card border border-line-subtle rounded-xl p-3 shadow-sm">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Pill className="w-4 h-4 text-rose-300" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-ink-primary text-sm font-bold">{med.name}</span>
                    <span className="text-[11px] bg-surface-subtle text-ink-secondary px-2 py-0.5 rounded-md border border-line-subtle font-medium">
                      {med.person}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      {med.dosage} · {med.frequency}
                    </span>
                  </div>

                  {/* Last dose indicator */}
                  <div className="mt-1 flex items-center gap-1 text-xs">
                    {lastDose ? (
                      <span className="text-emerald-300 font-medium flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Last dose: {formatDoseTime(lastDose.timestamp)} by {lastDose.givenBy} ({lastDose.dosage})
                      </span>
                    ) : (
                      <span className="text-ink-muted italic">No doses recorded yet</span>
                    )}
                  </div>

                  {med.nextRefill && (
                    <div className={`text-xs mt-0.5 ${refillSoon ? 'text-amber-300 font-medium' : 'text-ink-muted'}`}>
                      Refill due: {med.nextRefill}{refillSoon ? ' (soon!)' : ''}
                    </div>
                  )}
                  {med.notes && <div className="text-ink-muted text-xs mt-0.5">{med.notes}</div>}
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-center">
                <button
                  onClick={() => startLoggingDose(med)}
                  aria-label={`Log dose of ${med.name} for ${med.person}`}
                  className="min-h-10 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold px-3 py-1.5 rounded-lg transition active:scale-95 flex items-center gap-1.5 focus-ring"
                >
                  <Plus className="w-3.5 h-3.5" /> Log Dose
                </button>
                {isAdm && (
                  <button
                    onClick={() => del(med.id)}
                    aria-label={`Delete ${med.name} for ${med.person}`}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center text-ink-muted hover:text-rose-300 transition p-1.5 rounded-lg focus-ring"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Dosing History Timeline */}
      {recentDoses.length > 0 && (
        <div className="bg-surface-subtle border border-line-subtle rounded-xl p-3.5 space-y-2 mt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs uppercase font-bold text-ink-secondary tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-rose-300" />
              Recent Dosing History (Both Co-Parents)
            </span>
            <span className="text-[11px] text-ink-muted">Past 36 hours</span>
          </div>

          <div className="space-y-1.5 pt-1">
            {recentDoses.map(d => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 bg-surface-card border border-line-subtle rounded-lg px-3 py-2 text-xs text-ink-secondary"
              >
                <div>
                  <span className="font-bold text-ink-primary">{d.person}:</span>{' '}
                  <span className="text-rose-300 font-semibold">{d.medicationName}</span> ({d.dosage}) given by{' '}
                  <span className="text-emerald-300 font-semibold">{d.givenBy}</span>
                  {d.notes && <span className="text-ink-muted italic ml-1">"{d.notes}"</span>}
                </div>
                <div className="flex items-center gap-2 text-ink-muted flex-shrink-0">
                  <span>{formatDoseTime(d.timestamp)}</span>
                  {isAdm && (
                    <button
                      onClick={() => delDose(d.id)}
                      className="min-h-8 min-w-8 inline-flex items-center justify-center text-ink-muted hover:text-rose-300 transition rounded-lg focus-ring"
                      title="Delete log entry"
                      aria-label="Delete log entry"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const ApptTab: React.FC<{ isAdm: boolean; people: string[] }> = ({ isAdm, people: FAMILY_MEMBERS }) => {
  const formFieldId1 = useId();
  const [appts, setAppts] = useState<Appointment[]>(() => loadJSON('familyos_appointments', []));
  const [showForm, setShowForm] = useState(false);
  const [person, setPerson] = useState(FAMILY_MEMBERS[0] || '');
  const [type, setType] = useState('Doctor');
  const [doctor, setDoctor] = useState('');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');

  const save = (next: Appointment[]) => { setAppts(next); saveJSON('familyos_appointments', next); };
  useEffect(() => onSyncUpdate((key) => {
    if (key !== 'familyos_appointments' && key !== '*') return;
    setAppts(loadJSON('familyos_appointments', []));
  }), []);
  const add = () => {
    if (!date) return;
    save([...appts, { id: uid(), person, type, doctor, date, notes, createdAt: Date.now() }].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
    setDoctor(''); setDate(''); setNotes(''); setShowForm(false);
  };
  const del = (id: string) => {
    if (isAdm) save(appts.map(a => a.id === id ? { ...a, deletedAt: Date.now() } : a));
  };

  const active = appts.filter(a => !a.deletedAt);
  const now = Date.now();
  const upcoming = active.filter(a => daysUntilLocal(a.date, now) >= 0).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const past = active.filter(a => daysUntilLocal(a.date, now) < 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-ink-muted text-sm">{upcoming.length} upcoming</span>
        <button onClick={() => setShowForm(f => !f)} className="min-h-9 flex items-center gap-1 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3 py-1.5 rounded-lg transition focus-ring active:scale-95"><Plus className="w-3.5 h-3.5" /> Add Appt</button>
      </div>

      {showForm && (
        <div className="bg-surface-card border border-line-subtle rounded-xl p-3.5 space-y-2.5 shadow-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={formFieldId1 + '-who-10'} className="text-ink-muted text-xs mb-1 block font-medium">Who</label>
              <select id={formFieldId1 + '-who-10'} value={person} onChange={e => setPerson(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]">
                {FAMILY_MEMBERS.map(p => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={formFieldId1 + '-type-11'} className="text-ink-muted text-xs mb-1 block font-medium">Type</label>
              <input id={formFieldId1 + '-type-11'} value={type} onChange={e => setType(e.target.value)} placeholder="Doctor, Dentist..." className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId1 + '-doctor-provider-12'} className="text-ink-muted text-xs mb-1 block font-medium">Doctor / Provider</label>
              <input id={formFieldId1 + '-doctor-provider-12'} value={doctor} onChange={e => setDoctor(e.target.value)} placeholder="Dr. Smith" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
            <div>
              <label htmlFor={formFieldId1 + '-date-13'} className="text-ink-muted text-xs mb-1 block font-medium">Date</label>
              <input id={formFieldId1 + '-date-13'} type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
            </div>
            <div className="col-span-2">
              <label htmlFor={formFieldId1 + '-notes-14'} className="text-ink-muted text-xs mb-1 block font-medium">Notes</label>
              <input id={formFieldId1 + '-notes-14'} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="min-h-9 px-3 py-1 text-ink-muted text-xs hover:text-ink-primary rounded-lg transition focus-ring">Cancel</button>
            <button onClick={add} className="min-h-9 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3.5 py-1 rounded-lg transition focus-ring active:scale-95">Save</button>
          </div>
        </div>
      )}

      {active.length === 0 && <div className="text-center text-ink-muted py-6 text-sm bg-surface-subtle/50 border border-dashed border-line-subtle rounded-xl">No appointments yet. Add one so the household knows what's coming up.</div>}

      <div className="space-y-2">
        {upcoming.map(a => {
          const daysUntil = daysUntilLocal(a.date, now);
          return (
            <div key={a.id} className="flex items-start gap-3 bg-surface-card border border-line-subtle rounded-xl px-3 py-2.5 shadow-sm">
              <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Calendar className="w-4 h-4 text-violet-300" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-ink-primary text-sm font-medium">{a.type}</div>
                <div className="text-ink-muted text-xs">{a.person}{a.doctor ? ` · ${a.doctor}` : ''}</div>
                <div className="text-ink-muted text-xs">{a.date}{a.time ? ` ${a.time}` : ''}{daysUntil === 0 ? ' · Today!' : daysUntil === 1 ? ' · Tomorrow' : daysUntil > 0 ? ` · ${daysUntil}d away` : ''}</div>
                {a.notes && <div className="text-ink-muted text-xs">{a.notes}</div>}
              </div>
              {isAdm && <button onClick={() => del(a.id)} aria-label={`Delete ${a.type} appointment`} className="min-h-9 min-w-9 inline-flex items-center justify-center text-ink-muted hover:text-rose-300 transition rounded-lg focus-ring"><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
          );
        })}
      </div>

      {past.length > 0 && (
        <div className="space-y-2">
          <div className="text-ink-muted text-xs uppercase tracking-wide font-semibold">Past</div>
          {past.slice(-5).reverse().map(a => (
            <div key={a.id} className="flex items-center gap-3 bg-surface-subtle/60 border border-line-subtle rounded-xl px-3 py-2 opacity-75">
              <div className="flex-1 min-w-0">
                <div className="text-ink-secondary text-sm">{a.person} · {a.type}</div>
                <div className="text-ink-muted text-xs">{a.date}</div>
              </div>
              {isAdm && <button onClick={() => del(a.id)} aria-label={`Delete ${a.type} appointment`} className="min-h-9 min-w-9 inline-flex items-center justify-center text-ink-muted hover:text-rose-300 transition rounded-lg focus-ring"><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const LUCY_TYPES: { id: LucyEntry['type']; label: string }[] = [
  { id: 'vet', label: 'Vet Visit' },
  { id: 'flea', label: 'Flea Med' },
  { id: 'heartworm', label: 'Heartworm Med' },
  { id: 'walk', label: 'Walk Log' },
  { id: 'other', label: 'Other' },
];

const LucyTab: React.FC<{ isAdm: boolean }> = ({ isAdm }) => {
  const formFieldId2 = useId();
  const [entries, setEntries] = useState<LucyEntry[]>(() => loadJSON('familyos_lucy', []));
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<LucyEntry['type']>('vet');
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [nextDue, setNextDue] = useState('');

  const save = (next: LucyEntry[]) => { setEntries(next); saveJSON('familyos_lucy', next); };
  useEffect(() => onSyncUpdate((key) => {
    if (key !== 'familyos_lucy' && key !== '*') return;
    setEntries(loadJSON('familyos_lucy', []));
  }), []);
  const add = () => {
    if (!date) return;
    save([{ id: uid(), type, date, notes, nextDue, createdAt: Date.now() }, ...entries]);
    setDate(''); setNotes(''); setNextDue(''); setShowForm(false);
  };
  const del = (id: string) => {
    if (isAdm) save(entries.map(e => e.id === id ? { ...e, deletedAt: Date.now() } : e));
  };

  const active = entries.filter(e => !e.deletedAt);

  const lastFlea = active.find(e => e.type === 'flea');
  const lastHeartworm = active.find(e => e.type === 'heartworm');

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex gap-3 text-xs">
          <span className="text-ink-muted">Last flea: <span className="text-amber-300 font-semibold">{lastFlea?.date || 'Unknown'}</span>{lastFlea?.nextDue ? ` · Next: ${lastFlea.nextDue}` : ''}</span>
        </div>
        <button onClick={() => setShowForm(f => !f)} className="min-h-9 flex items-center gap-1 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3 py-1.5 rounded-lg transition focus-ring active:scale-95"><Plus className="w-3.5 h-3.5" /> Log</button>
      </div>

      <div className="text-xs text-ink-muted">
        Last heartworm: <span className="text-amber-300 font-semibold">{lastHeartworm?.date || 'Unknown'}</span>{lastHeartworm?.nextDue ? ` · Next: ${lastHeartworm.nextDue}` : ''}
      </div>

      {showForm && (
        <div className="bg-surface-card border border-line-subtle rounded-xl p-3.5 space-y-2.5 shadow-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={formFieldId2 + '-type-15'} className="text-ink-muted text-xs mb-1 block font-medium">Type</label>
              <select id={formFieldId2 + '-type-15'} value={type} onChange={e => setType(e.target.value as LucyEntry['type'])} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]">
                {LUCY_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={formFieldId2 + '-date-16'} className="text-ink-muted text-xs mb-1 block font-medium">Date</label>
              <input id={formFieldId2 + '-date-16'} type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
            </div>
            <div>
              <label htmlFor={formFieldId2 + '-next-due-optional-17'} className="text-ink-muted text-xs mb-1 block font-medium">Next due (optional)</label>
              <input id={formFieldId2 + '-next-due-optional-17'} type="date" value={nextDue} onChange={e => setNextDue(e.target.value)} className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs outline-none focus-ring [color-scheme:light] dark:[color-scheme:dark]" />
            </div>
            <div>
              <label htmlFor={formFieldId2 + '-notes-18'} className="text-ink-muted text-xs mb-1 block font-medium">Notes</label>
              <input id={formFieldId2 + '-notes-18'} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" className="w-full bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary text-xs placeholder:text-ink-muted outline-none focus-ring" />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="min-h-9 px-3 py-1 text-ink-muted text-xs hover:text-ink-primary rounded-lg transition focus-ring">Cancel</button>
            <button onClick={add} className="min-h-9 bg-rose-500 hover:bg-rose-500/90 text-black font-semibold text-xs px-3.5 py-1 rounded-lg transition focus-ring active:scale-95">Save</button>
          </div>
        </div>
      )}

      {active.length === 0 && <div className="text-center text-ink-muted py-6 text-sm bg-surface-subtle/50 border border-dashed border-line-subtle rounded-xl">No records yet. Add one to keep a history you can look back on.</div>}

      <div className="space-y-2">
        {active.map(e => {
          const typeLabel = LUCY_TYPES.find(t => t.id === e.type)?.label || e.type;
          return (
            <div key={e.id} className="flex items-start gap-3 bg-surface-card border border-line-subtle rounded-xl px-3 py-2.5 shadow-sm">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Heart className="w-4 h-4 text-amber-300" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-ink-primary text-sm font-medium">{typeLabel}</div>
                <div className="text-ink-muted text-xs">{e.date}{e.nextDue ? ` · Next: ${e.nextDue}` : ''}</div>
                {e.notes && <div className="text-ink-muted text-xs">{e.notes}</div>}
              </div>
              {isAdm && <button onClick={() => del(e.id)} aria-label={`Delete ${typeLabel} entry`} className="min-h-9 min-w-9 inline-flex items-center justify-center text-ink-muted hover:text-rose-300 transition rounded-lg focus-ring"><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default HealthHub;
