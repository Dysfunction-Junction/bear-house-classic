import React, { useState } from 'react';
import { Home } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { authedFetch } from '@/lib/householdAuth';
import { clearPendingLink, type GoogleHomeLinkParams } from '@/lib/googleHomeLink';

/** Consent screen for linking Bear House to Google Home. Shown when Google
 * sends a signed-in adult here; tapping Allow/Cancel hands the browser back to
 * Google via /api/google-home-authorize (which validates the redirect). */
const GoogleHomeLinkPage: React.FC<{ params: GoogleHomeLinkParams }> = ({ params }) => {
  const { currentUser, currentRole } = useAppContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isAdult = currentRole === 'admin' || currentRole === 'superadmin';

  const answer = async (deny: boolean) => {
    setBusy(true); setError('');
    try {
      const res = await authedFetch('/api/google-home-authorize', { method: 'POST', body: JSON.stringify({ ...params, deny }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirectTo) { setError(data.error || 'Couldn’t link. Try again from the Google Home app.'); setBusy(false); return; }
      clearPendingLink();
      window.location.href = data.redirectTo;
    } catch (e: any) { setError(e.message || 'Network error'); setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-surface-card border border-line-strong rounded-2xl p-6 space-y-4 text-center shadow-sm">
        <Home className="w-8 h-8 text-amber-300 mx-auto" />
        <h1 className="text-ink-primary font-display text-lg font-semibold">Link FamilyOS to Google Home</h1>
        {isAdult ? (
          <>
            <p className="text-ink-muted text-sm">
              Signed in as <span className="text-ink-primary font-medium">{currentUser?.name}</span>. Google Assistant will be able to see and control this household&rsquo;s smart-home devices.
            </p>
            {error && <div role="alert" className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-lg px-3 py-2">{error}</div>}
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => answer(true)} className="min-h-10 flex-1 bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary text-sm rounded-lg px-3 py-2 disabled:opacity-50 transition focus-ring">Cancel</button>
              <button type="button" disabled={busy} onClick={() => answer(false)} className="min-h-10 flex-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold text-sm rounded-lg px-3 py-2 disabled:opacity-50 transition focus-ring">{busy ? 'Linking…' : 'Allow'}</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-ink-muted text-sm">Only a parent (admin) account can link Google Home. Ask a parent to do this from their own account.</p>
            <button type="button" onClick={() => { clearPendingLink(); window.location.href = '/'; }} className="min-h-10 bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary text-sm rounded-lg px-4 py-2 transition focus-ring">Back to FamilyOS</button>
          </>
        )}
      </div>
    </div>
  );
};

export default GoogleHomeLinkPage;
