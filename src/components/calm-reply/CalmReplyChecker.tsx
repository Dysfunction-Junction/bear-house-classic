import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  analyzeMessageTone,
  CALM_REPLY_MAX_CHARS,
  RECIPIENT_OPTIONS,
  rewriteCalmReply,
  type CalmReplyRecipient,
  type CalmReplyResult,
  type ToneAnalysis,
} from '@/lib/hermesNeutral';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

export interface CalmReplyCheckerProps {
  surface: 'app' | 'public';
  variant?: 'general' | 'coparent';
  initialText?: string;
  initialRecipient?: CalmReplyRecipient;
  onApplyText?: (text: string) => void;
  showPrivacyNotice?: boolean;
}

export const CalmReplyChecker: React.FC<CalmReplyCheckerProps> = ({
  surface,
  variant = 'general',
  initialText = '',
  initialRecipient,
  onApplyText,
  showPrivacyNotice = false,
}) => {
  const draftId = useId();
  const resolvedDefaultRecipient: CalmReplyRecipient =
    variant === 'coparent' ? 'coparent' : (initialRecipient ?? 'general');

  const [recipient, setRecipient] = useState<CalmReplyRecipient>(resolvedDefaultRecipient);
  const [draft, setDraft] = useState(initialText);
  const [analysis, setAnalysis] = useState<ToneAnalysis>(() =>
    analyzeMessageTone(initialText, { recipient: resolvedDefaultRecipient }),
  );
  const [result, setResult] = useState<CalmReplyResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    requestIdRef.current++;
    const nextRecipient: CalmReplyRecipient =
      variant === 'coparent' ? 'coparent' : (initialRecipient ?? 'general');
    setRecipient(nextRecipient);
    setDraft(initialText);
    setAnalysis(analyzeMessageTone(initialText, { recipient: nextRecipient }));
    setResult(null);
    setErrorMessage(null);
    setCopied(false);
    setLoading(false);
  }, [initialText, initialRecipient, variant]);

  const handleDraftChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    requestIdRef.current++;
    setLoading(false);
    const val = e.target.value;
    setDraft(val);
    setAnalysis(analyzeMessageTone(val, { recipient }));
    setResult(null);
    setErrorMessage(null);
  };

  const handleRecipientChange = (next: CalmReplyRecipient) => {
    requestIdRef.current++;
    setLoading(false);
    setRecipient(next);
    setAnalysis(analyzeMessageTone(draft, { recipient: next }));
    setResult(null);
    setErrorMessage(null);
  };

  const handleClear = () => {
    requestIdRef.current++;
    setLoading(false);
    setDraft('');
    setAnalysis(analyzeMessageTone('', { recipient }));
    setResult(null);
    setErrorMessage(null);
    setCopied(false);
  };

  const handleRewrite = async () => {
    if (!draft.trim() || loading) return;
    const currentId = ++requestIdRef.current;
    setLoading(true);
    setErrorMessage(null);
    setCopied(false);
    try {
      const res = await rewriteCalmReply(draft, { recipient, surface });
      if (currentId !== requestIdRef.current) return;
      if (res.rateLimited) {
        setResult(null);
        setErrorMessage(res.errorMessage || 'Too many checks right now. Please wait a moment and try again.');
        return;
      }
      setResult(res);
    } catch {
      if (currentId !== requestIdRef.current) return;
      setErrorMessage('Could not rewrite that right now. Please try again.');
    } finally {
      if (currentId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const handleCopy = async () => {
    const textToCopy = result?.deescalated || draft;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setErrorMessage('Could not copy to clipboard. You can select and copy the text above.');
    }
  };

  const renderToneBadge = () => {
    if (!draft.trim()) {
      return (
        <span className="text-xs text-ink-muted bg-surface-subtle px-2.5 py-1 rounded-full border border-line-subtle">
          Ready
        </span>
      );
    }
    if (analysis.score === 'calm') {
      return (
        <span className="text-xs font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-full flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" /> Sounds calm
        </span>
      );
    }
    if (analysis.score === 'tense') {
      return (
        <span className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-full flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5" /> A bit tense
        </span>
      );
    }
    return (
      <span className="text-xs font-bold text-rose-300 bg-rose-500/10 border border-rose-500/25 px-2.5 py-1 rounded-full flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5" /> Runs hot
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-0.5 rounded-full flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          {variant === 'coparent' ? 'BIFF Co-Parent Helper' : 'Calm Reply'}
        </span>
        {renderToneBadge()}
      </div>

      {variant !== 'coparent' && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-ink-secondary">Who is this for?</div>
          <div className="flex flex-wrap gap-1.5">
            {RECIPIENT_OPTIONS.map((opt) => {
              const active = recipient === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleRecipientChange(opt.id)}
                  className={`min-h-9 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-surface-subtle/60 border-line-subtle text-ink-secondary hover:text-ink-primary hover:border-line-strong'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label htmlFor={draftId} className="text-xs font-semibold text-ink-secondary">
            Paste or write your draft
          </label>
          <div className="flex items-center gap-2">
            {draft.length > 1500 && (
              <span className="text-[11px] text-ink-muted">
                {draft.length}/{CALM_REPLY_MAX_CHARS}
              </span>
            )}
            {draft.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1"
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
          </div>
        </div>
        <Textarea
          id={draftId}
          placeholder={
            variant === 'coparent'
              ? 'Paste or write your message here (e.g. swap request, schedule note, school question)...'
              : 'Paste a tense message for a teacher, landlord, coworker, or ex...'
          }
          value={draft}
          onChange={handleDraftChange}
          maxLength={CALM_REPLY_MAX_CHARS}
          rows={4}
          className="bg-surface-subtle/60 border-line-strong text-ink-primary placeholder:text-ink-muted text-base sm:text-sm focus:border-emerald-500"
        />
      </div>

      {analysis.detectedFlags.length > 0 && (
        <div className="bg-surface-subtle/60 border border-amber-500/30 rounded-2xl p-3 space-y-1.5">
          <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Things that may escalate this
          </div>
          <ul className="text-xs text-ink-secondary space-y-0.5 list-disc pl-4">
            {analysis.detectedFlags.map((flag, idx) => (
              <li key={idx}>{flag}</li>
            ))}
          </ul>
          {analysis.biffTips.length > 0 && (
            <div className="pt-1.5 border-t border-line-subtle text-[11px] text-ink-muted">
              <strong className="text-ink-secondary">Tip:</strong> {analysis.biffTips[0]}
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          onClick={handleRewrite}
          disabled={!draft.trim() || loading}
          className="min-h-11 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs gap-1.5 shadow-sm"
        >
          {loading ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 motion-safe:animate-spin" /> Calming it down...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" /> Make it calm
            </>
          )}
        </Button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 text-xs text-rose-300"
        >
          {errorMessage}
        </div>
      )}

      {result && !result.rateLimited && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Calm reply
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-md border bg-emerald-500/15 border-emerald-500/25 text-emerald-300">
              {result.toneAfter === 'calm'
                ? 'Ready to send'
                : result.toneAfter === 'tense'
                  ? 'Softer'
                  : 'Review before sending'}
              {result.isFallback ? ' (Quick offline pass)' : ''}
            </span>
          </div>

          <div className="bg-surface-card border border-line-subtle rounded-xl p-3 text-sm text-ink-primary font-medium whitespace-pre-wrap">
            {result.deescalated}
          </div>

          {result.changesMade.length > 0 && (
            <div className="space-y-1 text-xs text-ink-muted">
              <div className="font-semibold text-ink-secondary">What changed</div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                {result.changesMade.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCopy}
              className="min-h-11 text-xs border-line-strong bg-surface-card text-ink-primary hover:bg-surface-subtle gap-1.5"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" /> Copied!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy reply
                </>
              )}
            </Button>

            {onApplyText && (
              <Button
                type="button"
                size="sm"
                onClick={() => onApplyText(result.deescalated)}
                className="min-h-11 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs gap-1.5"
              >
                <Check className="w-3.5 h-3.5" /> Use this reply
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="text-[11px] text-ink-muted space-y-1 pt-1">
        <p>Uses the BIFF method: Brief, Informative, Friendly, Firm.</p>
        {showPrivacyNotice && (
          <p className="text-ink-muted">Private: nothing you paste is stored or logged.</p>
        )}
      </div>
    </div>
  );
};

export default CalmReplyChecker;
