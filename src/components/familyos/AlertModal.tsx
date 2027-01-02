import React, { useId } from 'react';
import { X, Sparkles } from 'lucide-react';

const ACCENT_STYLES = {
  indigo: {
    border: 'border-indigo-500/35',
    spinner: 'border-indigo-500',
    iconBg: 'bg-indigo-500/15 border border-indigo-500/30',
    iconText: 'text-indigo-300',
    button: 'bg-indigo-500 hover:bg-indigo-400 text-white',
  },
  rose: {
    border: 'border-rose-500/35',
    spinner: 'border-rose-500',
    iconBg: 'bg-rose-500/15 border border-rose-500/30',
    iconText: 'text-rose-300',
    button: 'bg-rose-500 hover:bg-rose-400 text-white',
  },
  orange: {
    border: 'border-orange-500/35',
    spinner: 'border-orange-500',
    iconBg: 'bg-orange-500/15 border border-orange-500/30',
    iconText: 'text-orange-300',
    button: 'bg-orange-500 hover:bg-orange-400 text-black',
  },
  blue: {
    border: 'border-blue-500/35',
    spinner: 'border-blue-500',
    iconBg: 'bg-blue-500/15 border border-blue-500/30',
    iconText: 'text-blue-300',
    button: 'bg-blue-500 hover:bg-blue-400 text-white',
  },
  amber: {
    border: 'border-amber-500/35',
    spinner: 'border-amber-500',
    iconBg: 'bg-amber-500/15 border border-amber-500/30',
    iconText: 'text-amber-300',
    button: 'bg-amber-500 hover:bg-amber-400 text-black',
  },
  emerald: {
    border: 'border-emerald-500/35',
    spinner: 'border-emerald-500',
    iconBg: 'bg-emerald-500/15 border border-emerald-500/30',
    iconText: 'text-emerald-300',
    button: 'bg-emerald-500 hover:bg-emerald-400 text-black',
  },
  violet: {
    border: 'border-violet-500/35',
    spinner: 'border-violet-500',
    iconBg: 'bg-violet-500/15 border border-violet-500/30',
    iconText: 'text-violet-300',
    button: 'bg-violet-500 hover:bg-violet-400 text-white',
  },
} satisfies Record<string, { border: string; spinner: string; iconBg: string; iconText: string; button: string }>;

type AlertAccent = keyof typeof ACCENT_STYLES;

interface AlertModalProps {
  open: boolean;
  title: string;
  body: string;
  accent?: AlertAccent;
  loading?: boolean;
  onClose: () => void;
}

const AlertModal: React.FC<AlertModalProps> = ({ open, title, body, accent = 'indigo', loading, onClose }) => {
  const titleId = useId();
  if (!open) return null;
  const styles = ACCENT_STYLES[accent];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-sm p-4 animate-in fade-in">
      <button type="button" tabIndex={-1} aria-label="Close dialog" className="absolute inset-0" onClick={onClose} />
      <div
        className={`relative bg-surface-card border ${styles.border} rounded-2xl p-6 max-w-lg w-full shadow-2xl`}
        role="dialog" aria-modal="true" aria-labelledby={titleId}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${styles.iconBg}`}>
              <Sparkles className={`w-5 h-5 ${styles.iconText}`} />
            </div>
            <h3 id={titleId} className="text-xl font-bold text-ink-primary">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alert"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink-primary hover:bg-surface-subtle transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="text-ink-secondary whitespace-pre-wrap leading-relaxed text-sm max-h-[60vh] overflow-y-auto">
          {loading ? (
            <div className="flex items-center gap-3 text-ink-muted">
              <div className={`w-4 h-4 border-2 ${styles.spinner} border-t-transparent rounded-full motion-safe:animate-spin`} />
              Thinking...
            </div>
          ) : (
            body
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`mt-5 min-h-11 w-full py-2.5 ${styles.button} rounded-lg font-semibold transition-colors`}
        >
          Got it
        </button>
      </div>
    </div>
  );
};

export default AlertModal;
