import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getAccessToken, signOut } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { Capacitor } from '@capacitor/core';

interface SetupProps {
  onHouseholdCreated: () => void;
}

export default function Setup({ onHouseholdCreated }: SetupProps) {
  const [householdName, setHouseholdName] = useState('');
  const [memberName, setMemberName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(
    () => new URLSearchParams(window.location.search).get('billing') === 'cancelled'
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!householdName.trim() || !memberName.trim()) {
      setError('Please fill in both fields.');
      return;
    }

    setSubmitting(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setError('Your session expired. Please sign in again.');
        setSubmitting(false);
        return;
      }

      const res = await fetch(apiUrl('/api/setup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'createHousehold', householdName, memberName }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Something went wrong. Please try again.');
        setSubmitting(false);
        return;
      }

      // Google Play policy: no in-app digital-subscription checkout in the native app.
      if (Capacitor.isNativePlatform()) {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url: 'https://www.hotmessexpress.lol/' });
        setSubmitting(false);
        setError('Household created. Sign in on the website that just opened and start your 7-day free trial, then come back to the app.');
        return;
      }

      const checkoutRes = await fetch(apiUrl('/api/billing-checkout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ householdId: data.householdId }),
      });
      const checkoutData = await checkoutRes.json();

      if (!checkoutRes.ok || !checkoutData.url) {
        setError(checkoutData.error || 'Household created, but starting checkout failed. Please try again.');
        setSubmitting(false);
        return;
      }

      window.location.href = checkoutData.url;
    } catch {
      setError('Network error. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary flex flex-col items-center justify-center gap-6 px-4">
      <div className="text-3xl font-bold font-display text-ink-primary">🐻 Welcome to Bear House</div>
      <p className="text-ink-muted text-sm text-center max-w-sm">
        Let's set up your household. You'll be the superadmin — you can add the rest of your family afterward.
      </p>

      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 bg-surface-card border border-line-subtle rounded-2xl p-6 shadow-sm">
        <div className="space-y-2">
          <Label htmlFor="householdName" className="text-ink-secondary">Household name</Label>
          <Input
            id="householdName"
            placeholder="The Hebert House"
            value={householdName}
            onChange={(e) => setHouseholdName(e.target.value)}
            disabled={submitting}
            className="bg-surface-subtle border-line-strong text-ink-primary placeholder:text-ink-muted focus-ring"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="memberName" className="text-ink-secondary">Your name</Label>
          <Input
            id="memberName"
            placeholder="Daddy"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            disabled={submitting}
            className="bg-surface-subtle border-line-strong text-ink-primary placeholder:text-ink-muted focus-ring"
          />
        </div>

        {cancelledNotice && (
          <p role="status" className="text-amber-300 text-sm">Checkout was cancelled — you can try again below.</p>
        )}
        {error && <p role="alert" className="text-rose-300 text-sm">{error}</p>}

        <Button type="submit" className="w-full min-h-10 bg-amber-500 hover:bg-amber-400 text-black font-semibold focus-ring" disabled={submitting}>
          {submitting ? 'Creating…' : 'Create household'}
        </Button>

        <button
          type="button"
          onClick={() => signOut()}
          className="min-h-9 w-full text-ink-muted hover:text-ink-primary text-xs text-center rounded-lg focus-ring transition"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
