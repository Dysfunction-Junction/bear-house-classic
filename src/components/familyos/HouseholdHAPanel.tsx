import React, { useState, useEffect } from 'react';
import { Home, Eye, EyeOff, Trash2 } from 'lucide-react';
import { authedFetch } from '@/lib/householdAuth';

interface StatusResponse { set: boolean; url: string | null; }

export function HouseholdHAPanel() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/settings-ha', { method: 'GET' });
      if (res.ok) setStatus(await res.json());
    } catch {
      // leave status null — panel shows "unable to load" state below
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const save = async () => {
    if (!url.trim() || !token.trim()) return;
    setError('');
    setBusy(true);
    try {
      const res = await authedFetch('/api/settings-ha', {
        method: 'POST',
        body: JSON.stringify({ action: 'set', url: url.trim(), token: token.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Failed to connect.');
        return;
      }
      setUrl(''); setToken('');
      await refresh();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await authedFetch('/api/settings-ha', {
        method: 'POST',
        body: JSON.stringify({ action: 'clear' }),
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
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <Home className="w-4 h-4 text-rose-300" />
        <span className="font-semibold text-ink-primary text-sm">Your Home Assistant</span>
        <span className="ml-auto text-xs text-ink-muted">device control, cameras, health checks</span>
      </div>
      <div className="px-4 py-3 space-y-3">
        <p className="text-xs text-ink-muted">
          Connect your own Home Assistant instance (self-hosted or a Nabu Casa remote URL) so this
          household's device control, camera view, and health checks talk to your house — not a
          shared instance. Requires a long-lived access token from your HA profile (Settings → your
          profile → Security → Long-Lived Access Tokens). We test the connection before saving; the
          token is stored encrypted and never shown again.
        </p>
        {error && <p role="alert" className="text-rose-300 text-xs">{error}</p>}
        {loading ? (
          <p className="text-xs text-ink-muted">Loading…</p>
        ) : !status ? (
          <p role="alert" className="text-rose-300 text-xs">Unable to load connection status. Try reopening Settings.</p>
        ) : status.set ? (
          <div className="flex items-center gap-2 bg-surface-subtle border border-line-subtle rounded-lg px-4 py-2.5">
            <span className="text-sm text-emerald-300 font-mono flex-1 truncate">{status.url}</span>
            <button
              onClick={clear}
              disabled={busy}
              aria-label="Disconnect Home Assistant"
              title="Disconnect — fall back to the app's shared instance, if any"
              className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/15 disabled:opacity-40 flex-shrink-0 focus-ring"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <input
              aria-label="Home Assistant URL"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://your-instance.ui.nabu.casa"
              className="w-full bg-surface-subtle border border-line-strong rounded-lg px-4 py-2.5 text-ink-primary placeholder:text-ink-muted text-sm outline-none focus:border-rose-500 focus-ring"
            />
            <div className="relative">
              <input
                aria-label="Home Assistant long-lived access token"
                type={show ? 'text' : 'password'}
                value={token}
                onChange={e => setToken(e.target.value)}
                placeholder="Long-lived access token"
                className="w-full bg-surface-subtle border border-line-strong rounded-lg px-4 py-2.5 pr-10 text-ink-primary placeholder:text-ink-muted text-sm outline-none focus:border-rose-500 focus-ring"
              />
              <button
                type="button"
                aria-label={show ? 'Hide token' : 'Show token'}
                onClick={() => setShow(s => !s)}
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary focus-ring"
              >
                {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              onClick={save}
              disabled={busy || !url.trim() || !token.trim()}
              className="min-h-10 w-full bg-rose-500 hover:bg-rose-500/90 disabled:opacity-40 text-black font-semibold text-sm px-4 py-2.5 rounded-lg transition focus-ring"
            >
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
