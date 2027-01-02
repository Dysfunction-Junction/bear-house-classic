import { useState, useEffect, useCallback } from 'react';
import { CreditCard } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { getAccessToken } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { Capacitor } from '@capacitor/core';

export function BillingPanel() {
  const { currentRole, householdId, bypassBilling } = useAppContext();
  const [seats, setSeats] = useState<number | null>(null);
  const [extraSeats, setExtraSeats] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshSeats = useCallback(async (isActive: () => boolean) => {
    if (!householdId) return;
    const token = await getAccessToken();
    if (!token || !isActive()) return;
    const res = await fetch(apiUrl('/api/billing-seats'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ householdId }),
    });
    if (res.ok) {
      const data = await res.json();
      if (isActive()) {
        setSeats(data.seats);
        setExtraSeats(data.extraSeats);
      }
    }
  }, [householdId]);

  useEffect(() => {
    let active = true;
    void refreshSeats(() => active).catch(() => undefined);
    return () => { active = false; };
  }, [refreshSeats]);

  if (currentRole !== 'superadmin' && currentRole !== 'admin') return null;
  if (bypassBilling) return null;
  if (Capacitor.isNativePlatform()) return null; // no in-app subscription management on Play builds

  const openBillingPortal = async () => {
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch(apiUrl('/api/billing-portal'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ householdId }),
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-surface-card rounded-xl border border-line-subtle p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
        <CreditCard className="w-4 h-4 text-emerald-300" /> Billing
      </div>
      <div className="text-xs text-ink-muted">
        {seats === null
          ? 'Loading…'
          : `${seats} member${seats === 1 ? '' : 's'} (${extraSeats} extra seat${extraSeats === 1 ? '' : 's'} beyond the included 3)`}
      </div>
      <button
        onClick={openBillingPortal}
        disabled={loading}
        className="min-h-9 text-xs bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary font-medium rounded-lg px-3 py-1.5 disabled:opacity-50 transition focus-ring"
      >
        {loading ? 'Opening…' : 'Manage Billing'}
      </button>
    </div>
  );
}
