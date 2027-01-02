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
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <Mail className="w-4 h-4 text-amber-300" />
        <span className="font-semibold text-ink-primary text-sm">Forwarding inbox</span>
        <span className="ml-auto text-xs text-ink-muted">owner-only mail</span>
      </div>
      <div className="p-4 space-y-3 text-sm text-ink-secondary">
        <p>
          Forward bills, school mail, and invites to this address. Hermes reads them overnight
          and puts the useful bits on your morning card. The raw email is not kept.
        </p>
        {address && enabled ? (
          <p className="bg-surface-subtle border border-line-subtle rounded px-2.5 py-1.5 font-mono text-xs break-all text-ink-primary">{address}</p>
        ) : (
          <p className="text-ink-muted">Forwarding is off.</p>
        )}
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(enabled ? 'disable' : 'enable')}
            className="min-h-9 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs disabled:opacity-50 transition focus-ring"
          >
            {enabled ? 'Turn off' : 'Turn on'}
          </button>
          {enabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('rotate')}
              className="min-h-9 px-3 py-1.5 rounded-lg border border-line-strong bg-surface-subtle hover:bg-surface-elevated text-ink-primary text-xs disabled:opacity-50 transition focus-ring"
            >
              New address
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
