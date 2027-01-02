import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAppContext } from '@/contexts/AppContext';
import { getAccessToken } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { Capacitor } from '@capacitor/core';

export default function BillingLockedPage() {
  const { currentRole, householdId } = useAppContext();
  const isNative = Capacitor.isNativePlatform();
  const isPayer = currentRole === 'superadmin' || currentRole === 'admin';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const resumeBilling = async () => {
    setError('');
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError('Your session expired. Please sign in again.');
        setBusy(false);
        return;
      }
      const res = await fetch(apiUrl('/api/billing-checkout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ householdId }),
      });
      const data = await res.json();

      if (!res.ok || !data.url) {
        setError(data.error || 'Could not start checkout. Please try again.');
        setBusy(false);
        return;
      }

      window.location.href = data.url;
    } catch {
      setError('Network error. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary flex flex-col items-center justify-center px-4 text-center">
      <div className="w-full max-w-sm bg-surface-card border border-line-subtle rounded-2xl p-6 space-y-4 text-center shadow-sm">
        <h1 className="text-2xl font-bold font-display text-ink-primary">Subscription needed</h1>
        {isNative ? (
          <p className="text-ink-secondary text-sm">
            This household's subscription is inactive. Subscriptions can't be managed in this app; sign in on the web with the same account to manage your plan.
          </p>
        ) : isPayer ? (
          <>
            <p className="text-ink-secondary text-sm">
              Your household's subscription is inactive. Update billing to keep using FamilyOS.
            </p>
            <Button
              type="button"
              onClick={resumeBilling}
              disabled={busy}
              className="w-full min-h-10 bg-amber-500 hover:bg-amber-400 text-black font-semibold focus-ring"
            >
              {busy ? 'Opening…' : 'Update Billing'}
            </Button>
            {error && <p role="alert" className="text-rose-300 text-sm">{error}</p>}
          </>
        ) : (
          <p className="text-ink-secondary text-sm">
            Ask a household admin to update the family's billing to keep using FamilyOS.
          </p>
        )}
      </div>
    </div>
  );
}
