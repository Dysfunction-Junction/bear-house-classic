import React, { useState, useEffect } from 'react';
import { Mail, Link2Off } from 'lucide-react';
import { authedFetch, getAccessToken } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { useAppContext } from '@/contexts/AppContext';

interface MemberStatus { memberId: string; name: string; connected: boolean; email: string | null; }

export function GmailIntegrationPanel() {
  const { householdMembers } = useAppContext();
  const [statuses, setStatuses] = useState<MemberStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(true);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/gmail-status', { method: 'GET' });
      if (res.ok) { const d = await res.json(); setStatuses(d.members || []); setAvailable(d.available !== false); }
    } catch {
      // leave statuses as-is
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  // After the OAuth redirect lands back on / with ?gmail_oauth=connected|error,
  // refresh status and clean the URL so a page reload doesn't re-trigger anything.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('gmail_oauth');
    if (result) {
      if (result === 'error') setError(`Connection failed: ${params.get('detail') || 'unknown error'}`);
      void refresh();
      params.delete('gmail_oauth');
      params.delete('detail');
      const next = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (next ? `?${next}` : ''));
    }
  }, []);

  const connect = async (memberId: string) => {
    const token = await getAccessToken();
    if (!token) return;
    window.location.href = apiUrl(`/api/gmail-oauth-start?token=${encodeURIComponent(token)}&memberId=${encodeURIComponent(memberId)}`);
  };

  const disconnect = async (memberId: string) => {
    if (!confirm('Disconnect Gmail? Hermes will no longer be able to read this member\'s email.')) return;
    setError('');
    setBusy(memberId);
    try {
      const res = await authedFetch('/api/gmail-disconnect', {
        method: 'POST',
        body: JSON.stringify({ memberId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Failed to disconnect.');
        return;
      }
      await refresh();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <Mail className="w-4 h-4 text-rose-300" />
        <span className="font-semibold text-ink-primary text-sm">Gmail Integration</span>
        <span className="ml-auto text-xs text-ink-muted">per member, read-only</span>
      </div>
      <div className="px-4 py-3 space-y-3">
        <p className="text-xs text-ink-muted">
          Each household member can optionally connect their own Gmail, read-only, so Hermes can
          track bills, appointments, and order confirmations from their inbox — even when they're
          not actively using the app. <span className="text-ink-secondary font-medium">Inbox contents stay private to that
          member</span> — they're never shared into household-wide memory or visible to anyone else's
          Hermes session. Any member can disconnect their own access anytime.
        </p>
        {error && <p role="alert" className="text-rose-300 text-xs">{error}</p>}
        {loading ? (
          <p className="text-xs text-ink-muted">Loading…</p>
        ) : (
          <div className="space-y-2">
            {householdMembers.map(m => {
              const status = statuses.find(s => s.memberId === m.id);
              return (
                <div key={m.id} className="flex items-center justify-between gap-2 bg-surface-subtle border border-line-subtle rounded-lg px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="text-sm text-ink-primary font-medium">{m.name}</div>
                    {status?.connected && <div className="text-xs text-emerald-300 break-all">{status.email}</div>}
                  </div>
                  {status?.connected ? (
                    <button
                      aria-label={`Disconnect ${m.name}'s Gmail`}
                      onClick={() => disconnect(m.id)}
                      disabled={busy === m.id}
                      className="min-h-9 flex items-center gap-1.5 text-xs bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 px-3 py-1.5 rounded-lg transition disabled:opacity-40 focus-ring"
                    >
                      <Link2Off className="w-3.5 h-3.5" /> Disconnect
                    </button>
                  ) : (
                    available ? (
                    <button
                      aria-label={`Connect ${m.name}'s Gmail`}
                      onClick={() => connect(m.id)}
                      className="min-h-9 text-xs bg-indigo-500 hover:bg-indigo-400 text-black font-semibold px-3 py-1.5 rounded-lg transition focus-ring"
                    >
                      Connect
                    </button>
                    ) : (
                      <span className="text-xs text-ink-muted">Approved testers only</span>
                    )
                  )}
                </div>
              );
            })}
            {householdMembers.length === 0 && (
              <p className="text-xs text-ink-muted">No household members yet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
