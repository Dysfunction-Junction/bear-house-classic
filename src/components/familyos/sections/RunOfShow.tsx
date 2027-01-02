import React, { useState } from 'react';
import { CalendarDays, Car, Receipt, AlertCircle, Plus } from 'lucide-react';
import { loadJSON, saveJSON, uid } from '@/lib/familyos';
import { dueSortValue, formatHouseholdDate } from '@/lib/householdDates';

export default function RunOfShow() {
  const [appointments, setAppointments] = useState<any[]>(() => loadJSON('familyos_appointments', []));
  const [bills, setBills] = useState<any[]>(() => loadJSON('familyos_bills', []));
  const [logistics, setLogistics] = useState<any[]>(() => loadJSON('familyos_logistics', []));
  const [newLogistic, setNewLogistic] = useState('');

  // Sort and filter logic
  const now = Date.now();
  const upcomingAppointments = appointments
    .filter(a => {
      const when = dueSortValue(a.dateTs ?? a.date);
      return Number.isFinite(when) && when < Number.POSITIVE_INFINITY && when >= now - 36 * 3600000;
    })
    .sort((a, b) => dueSortValue(a.dateTs ?? a.date) - dueSortValue(b.dateTs ?? b.date))
    .slice(0, 10);

  const unpaidBills = bills
    .filter(b => !b.paid)
    .sort((a, b) => {
      const aDue = dueSortValue(a.dueDate);
      const bDue = dueSortValue(b.dueDate);
      if (aDue === bDue) return 0;
      return aDue < bDue ? -1 : 1;
    });

  const addLogistic = () => {
    if (!newLogistic.trim()) return;
    const newItem = {
      id: uid(),
      text: newLogistic,
      createdAt: Date.now(),
      completed: false
    };
    const updated = [...logistics, newItem];
    setLogistics(updated);
    saveJSON('familyos_logistics', updated);
    setNewLogistic('');
  };

  const toggleLogistic = (id: string) => {
    const updated = logistics.map(l => l.id === id ? { ...l, completed: !l.completed } : l);
    setLogistics(updated);
    saveJSON('familyos_logistics', updated);
  };

  const removeLogistic = (id: string) => {
    const updated = logistics.filter(l => l.id !== id);
    setLogistics(updated);
    saveJSON('familyos_logistics', updated);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold font-display text-ink-primary flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-indigo-300" />
          Run of Show
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Today's Logistics & Appointments */}
        <div className="bg-surface-card border border-line-subtle rounded-xl p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-ink-secondary mb-4 flex items-center gap-2">
            <Car className="w-4 h-4 text-emerald-300" />
            Schedule & Driving
          </h3>
          <div className="space-y-3">
            {upcomingAppointments.length === 0 ? (
              <p className="text-sm text-ink-muted">No upcoming events seeded from GCal.</p>
            ) : (
              upcomingAppointments.map((appt, i) => (
                <div key={i} className="flex flex-col p-3 bg-surface-subtle/60 border border-line-subtle rounded-lg">
                  <span className="text-ink-primary font-medium text-sm">{appt.title || appt.type}</span>
                  <div className="flex items-center gap-2 mt-1 text-xs text-ink-muted">
                    <span className="px-1.5 py-0.5 bg-emerald-500/15 border border-emerald-500/30 rounded text-emerald-300 font-medium">{appt.person}</span>
                    <span>{formatHouseholdDate(appt.date) || 'Date not set'}{appt.time ? ` ${appt.time}` : ''}</span>
                  </div>
                  {appt.doctor && <span className="text-xs text-ink-muted mt-1">Location: {appt.doctor}</span>}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Admin & Deadlines */}
        <div className="bg-surface-card border border-line-subtle rounded-xl p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-ink-secondary mb-4 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-orange-300" />
            Admin & Money Deadlines
          </h3>
          <div className="space-y-3">
            {unpaidBills.length === 0 ? (
              <p className="text-sm text-ink-muted">No unpaid bills or active deadlines.</p>
            ) : (
              unpaidBills.map((bill, i) => (
                <div key={i} className="flex justify-between items-center p-3 bg-surface-subtle/60 rounded-lg border border-line-subtle border-l-2 border-l-orange-500">
                  <div className="flex flex-col">
                    <span className="text-ink-primary font-medium text-sm">{bill.name}</span>
                    <span className="text-xs text-ink-muted">
                      Due: {formatHouseholdDate(bill.dueDate) || 'N/A'}
                    </span>
                  </div>
                  <span className="text-orange-300 font-bold text-sm">${bill.amount}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Spoken Logistics Capture */}
      <div className="bg-surface-card border border-line-subtle rounded-xl p-4 shadow-sm">
        <h3 className="text-sm font-semibold text-ink-secondary mb-4 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-blue-300" />
          Tribal Knowledge (Spoken Logistics)
        </h3>
        
        <div className="flex gap-2 mb-4">
          <input
            type="text"
            placeholder="e.g. Michael picks up kids at 3pm today..."
            value={newLogistic}
            onChange={(e) => setNewLogistic(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addLogistic()}
            className="min-h-11 flex-1 bg-surface-subtle/60 border border-line-strong rounded-lg px-3 py-2 text-base sm:text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-blue-500 transition-colors"
          />
          <button
            onClick={addLogistic}
            aria-label="Add logistic note"
            className="min-h-11 min-w-11 flex items-center justify-center bg-blue-500 hover:bg-blue-400 text-white p-2 rounded-lg transition-colors"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2">
          {logistics.filter(l => !l.completed).length === 0 ? (
            <p className="text-sm text-ink-muted">No active tribal knowledge recorded.</p>
          ) : (
             logistics.map(log => {
              if (log.completed) return null;
              return (
              <div key={log.id} className="flex items-center justify-between p-3 bg-surface-subtle/40 rounded-lg border border-line-subtle">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={log.completed}
                    onChange={() => toggleLogistic(log.id)}
                    className="w-4 h-4 rounded border-line-strong text-blue-500 focus:ring-blue-500 bg-surface-subtle"
                  />
                  <span className={log.completed ? 'line-through text-ink-muted text-sm' : 'text-ink-primary text-sm'}>
                    {log.text}
                  </span>
                </div>
                <button
                  onClick={() => removeLogistic(log.id)}
                  aria-label="Remove logistic note"
                  className="text-ink-muted hover:text-rose-300 transition-colors"
                >
                  <AlertCircle className="w-4 h-4" />
                </button>
              </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  );
}
