import React, { useState, useEffect } from 'react';
import { Sparkles, Eye, EyeOff, Trash2 } from 'lucide-react';
import { authedFetch } from '@/lib/householdAuth';

interface KeyStatus { set: boolean; masked: string | null; }
interface StatusResponse { anthropic: KeyStatus; gemini: KeyStatus; }

const PROVIDERS: { id: 'anthropic' | 'gemini'; label: string; placeholder: string; accent: string }[] = [
  { id: 'anthropic', label: 'Anthropic (Claude)', placeholder: 'sk-ant-...', accent: 'focus:border-amber-500' },
  { id: 'gemini', label: 'Google (Gemini)', placeholder: 'AIza...', accent: 'focus:border-emerald-500' },
];

export function HouseholdAiKeysPanel() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({ anthropic: '', gemini: '' });
  const [show, setShow] = useState<Record<string, boolean>>({ anthropic: false, gemini: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await authedFetch('/api/settings-keys', { method: 'GET' });
      if (res.ok) setStatus(await res.json());
    } catch {
      // leave status null — panel shows "unable to load" state below
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const save = async (provider: 'anthropic' | 'gemini') => {
    const apiKey = drafts[provider].trim();
    if (!apiKey) return;
    setError('');
    setBusy(provider);
    try {
      const res = await authedFetch('/api/settings-keys', {
        method: 'POST',
        body: JSON.stringify({ action: 'set', provider, apiKey }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Failed to save key.');
        return;
      }
      setDrafts(d => ({ ...d, [provider]: '' }));
      await refresh();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const clear = async (provider: 'anthropic' | 'gemini') => {
    setError('');
    setBusy(provider);
    try {
      const res = await authedFetch('/api/settings-keys', {
        method: 'POST',
        body: JSON.stringify({ action: 'clear', provider }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Failed to clear key.');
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
        <Sparkles className="w-4 h-4 text-indigo-300" />
        <span className="font-semibold text-ink-primary text-sm">Household AI Keys</span>
        <span className="ml-auto text-xs text-ink-muted">used by every AI feature, whole family</span>
      </div>
      <div className="px-4 py-3 space-y-4">
        <p className="text-xs text-ink-muted">
          Bring your own Anthropic or Gemini API key to use your own billing instead of the app's shared keys.
          Applies to Hermes chat, briefings, Gmail suggestions, Walmart scanning, and room scanning — for
          every member of this household, not just this device. Stored encrypted; never shown again after saving.
          If both boxes are empty, the server uses ANTHROPIC_API_KEY and GEMINI_API_KEY.
        </p>
        {error && <p role="alert" className="text-rose-300 text-xs">{error}</p>}
        {loading ? (
          <p className="text-xs text-ink-muted">Loading…</p>
        ) : !status ? (
          <p role="alert" className="text-rose-300 text-xs">Unable to load key status. Try reopening Settings.</p>
        ) : (
          PROVIDERS.map(p => {
            const s = status[p.id];
            return (
              <div key={p.id} className="space-y-1.5">
                <label htmlFor={`ai-key-${p.id}`} className="text-xs text-ink-muted block font-medium">{p.label}</label>
                {s.set ? (
                  <div className="flex items-center gap-2 bg-surface-subtle border border-line-subtle rounded-lg px-4 py-2.5">
                    <span className="text-sm text-emerald-300 font-mono flex-1">{s.masked || 'key set'}</span>
                    <button
                      onClick={() => clear(p.id)}
                      disabled={busy === p.id}
                      aria-label={`Remove ${p.label} key`}
                      title="Remove — fall back to shared key"
                      className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/15 disabled:opacity-40 focus-ring"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        id={`ai-key-${p.id}`}
                        type={show[p.id] ? 'text' : 'password'}
                        value={drafts[p.id]}
                        onChange={e => setDrafts(d => ({ ...d, [p.id]: e.target.value }))}
                        placeholder={p.placeholder}
                        className={`w-full bg-surface-subtle border border-line-strong rounded-lg px-4 py-2.5 pr-10 text-ink-primary placeholder:text-ink-muted text-sm outline-none focus-ring ${p.accent}`}
                      />
                      <button
                        type="button"
                        aria-label={show[p.id] ? `Hide ${p.label} key` : `Show ${p.label} key`}
                        onClick={() => setShow(s2 => ({ ...s2, [p.id]: !s2[p.id] }))}
                        className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary focus-ring"
                      >
                        {show[p.id] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <button
                      onClick={() => save(p.id)}
                      disabled={busy === p.id || !drafts[p.id].trim()}
                      className="min-h-10 bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-black font-semibold text-sm px-4 py-2.5 rounded-lg transition flex-shrink-0 focus-ring"
                    >
                      {busy === p.id ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
