import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { authedFetch } from '@/lib/householdAuth';

/**
 * Admins only. The panel is not rendered for other roles, so the forwarding
 * address never sits in the DOM for a child.
 */
export function HermesInboxPanel() {
  const { currentRole } = useAppContext();
  const isAdmin = currentRole === 'admin' || currentRole === 'superadmin';
  const [address, setAddress] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let mounted = true;
    void authedFetch('/api/hermes-inbox').then(async (res) => {
      if (!mounted || !res.ok) return;
      const data = await res.json() as { address?: string | null; enabled?: boolean };
      setAddress(data.address ?? null);
      setEnabled(!!data.enabled);
    }).catch(() => {
      if (mounted) setError('Could not load the forwarding address.');
    });
    return () => {
      mounted = false;
    };
  }, [isAdmin]);

  if (!isAdmin) return null;

  const run = async (action: 'enable' | 'disable' | 'rotate') => {
    setBusy(true);
    setError('');
    try {
      const res = await authedFetch('/api/hermes-inbox', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({})) as { address?: string | null; enabled?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not update the forwarding address.');
        return;
      }
      setAddress(data.address ?? null);
      setEnabled(!!data.enabled);
    } catch {
      setError('Could not update the forwarding address.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-700 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-slate-900">
        <Mail className="w-4 h-4 text-amber-400" />
        <span className="font-semibold text-white text-sm">Forwarding inbox</span>
        <span className="ml-auto text-xs text-slate-500">owner-only mail</span>
      </div>
      <div className="p-4 space-y-3 text-sm text-slate-300">
        <p>
          Forward bills, school mail, and invites to this address. Hermes reads them overnight
          and puts the useful bits on your morning card. The raw email is not kept.
        </p>
        {address && enabled ? (
          <p className="font-mono text-xs break-all text-white">{address}</p>
        ) : (
          <p className="text-slate-400">Forwarding is off.</p>
        )}
        {error && <p className="text-rose-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(enabled ? 'disable' : 'enable')}
            className="px-3 py-1.5 rounded-md bg-amber-600 text-white text-xs disabled:opacity-50"
          >
            {enabled ? 'Turn off' : 'Turn on'}
          </button>
          {enabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('rotate')}
              className="px-3 py-1.5 rounded-md border border-slate-600 text-xs disabled:opacity-50"
            >
              New address
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
