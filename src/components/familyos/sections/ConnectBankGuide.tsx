import React, { useState } from 'react';
import { Landmark, ExternalLink, ClipboardPaste, Check } from 'lucide-react';
import { parseSetupToken, SIMPLEFIN_CREATE_URL } from '@/lib/simplefinToken';

interface Props {
  connecting: boolean;
  /** Resolves once the server has accepted (or rejected) the token. */
  onConnect: (setupToken: string) => Promise<boolean>;
}

/** "Connect your bank" — a guided 3-step flow. SimpleFIN keeps the bank list
 * and the bank login on its own site, so steps 1–2 happen there and step 3
 * hands the resulting token back to the app. */
const ConnectBankGuide: React.FC<Props> = ({ connecting, onConnect }) => {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setToken(text);
      setError('');
    } catch {
      setError('Couldn’t read the clipboard — paste the token into the box instead.');
    }
  };

  const submit = async () => {
    const parsed = parseSetupToken(token);
    if (!parsed) {
      setError('That doesn’t look like a SimpleFIN setup token. Copy the whole code from the SimpleFIN page and try again.');
      return;
    }
    setError('');
    const ok = await onConnect(parsed);
    if (ok) { setToken(''); setOpen(false); setOpened(false); }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="min-h-11 flex items-center justify-center gap-2 w-full bg-amber-500 hover:bg-amber-400 text-black text-sm font-semibold px-4 py-3 rounded-xl transition-colors focus-ring">
        <Landmark className="w-4 h-4" /> Connect your bank
      </button>
    );
  }

  const step = 'flex gap-3 items-start';
  const num = 'flex-shrink-0 w-6 h-6 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center';

  return (
    <div className="space-y-3 bg-surface-subtle/60 border border-line-subtle rounded-xl p-3">
      <div className={step}>
        <span className={num}>1</span>
        <div className="space-y-1.5">
          <div className="text-ink-primary text-sm font-medium">Pick your bank</div>
          <p className="text-ink-muted text-xs">SimpleFIN is our secure, read-only bank connector. Choose your bank from their list and sign in to it there.</p>
          <a href={SIMPLEFIN_CREATE_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}
            className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-elevated border border-line-strong text-ink-primary text-xs px-3 py-1.5 rounded-lg transition-colors">
            Open SimpleFIN <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
      <div className={step}>
        <span className={num}>2</span>
        <div>
          <div className="text-ink-primary text-sm font-medium">Copy your setup token</div>
          <p className="text-ink-muted text-xs">When SimpleFIN shows a long code, copy all of it.</p>
        </div>
      </div>
      <div className={step}>
        <span className={num}>{opened ? <Check className="w-3 h-3" /> : '3'}</span>
        <div className="flex-1 space-y-1.5">
          <div className="text-ink-primary text-sm font-medium">Paste it here</div>
          <div className="flex gap-2">
            <input value={token} onChange={(e) => { setToken(e.target.value); setError(''); }} placeholder="Setup token"
              className="min-h-10 flex-1 min-w-0 bg-surface-card border border-line-strong rounded px-2 py-1.5 text-ink-primary text-base sm:text-xs placeholder:text-ink-muted focus-ring" />
            <button onClick={pasteFromClipboard} title="Paste from clipboard"
              className="min-h-10 flex items-center gap-1 bg-surface-card hover:bg-surface-elevated border border-line-strong text-ink-primary text-xs px-2.5 rounded-lg transition-colors">
              <ClipboardPaste className="w-3.5 h-3.5" /> Paste
            </button>
          </div>
          {error && <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded px-2 py-1.5">{error}</div>}
          <div className="flex gap-2 pt-1">
            <button onClick={submit} disabled={connecting || !token.trim()}
              className="min-h-10 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black font-semibold text-xs px-3 py-2 rounded-lg transition-colors focus-ring">
              {connecting ? 'Connecting…' : 'Connect'}
            </button>
            <button onClick={() => { setOpen(false); setError(''); }} className="min-h-10 text-ink-muted hover:text-ink-primary text-xs px-3 py-2 transition-colors">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectBankGuide;
