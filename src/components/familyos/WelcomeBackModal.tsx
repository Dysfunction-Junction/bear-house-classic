import React, { useState, useEffect, useCallback } from 'react';
import { X, Loader2, Bot, Home, MapPin } from 'lucide-react';
import { KEYS, loadJSON, loadTasks } from '@/lib/familyos';
import { markBriefed } from '@/lib/presenceTracker';
import { getAccessToken } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { sanitizeExternalText } from '@/lib/promptSafety';

interface Props {
  days: number;
  reason: 'offline' | 'location';
  miles?: number;
  onClose: () => void;
}

function buildReturnContext(days: number): string {
  const tasks = loadTasks();
  const open = tasks.filter(t => !t.completed);
  const high = open.filter(t => t.priority === 'High');
  const overdue = open.filter(t => t.dueDate && t.dueDate < Date.now());
  const bills = loadJSON<any[]>('familyos_bills', []).filter((b: any) => !b.paid);
  const appts = loadJSON<any[]>('familyos_appointments', []).slice(0, 4);
  const promises = loadJSON<any[]>(KEYS.promises, []).filter((p: any) => !p.completed).slice(0, 4);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return `You are Hermes, the Bear House family secretary. You are welcoming the user back after being away for ${days} days.

Today: ${today}.

CURRENT HOUSEHOLD STATE:
- Open tasks: ${open.length} (${high.length} high priority, ${overdue.length} overdue)
- High priority: ${high.slice(0, 4).map(t => `"${sanitizeExternalText(t.text)}" → ${sanitizeExternalText(t.person)}`).join(', ') || 'none'}
- Overdue: ${overdue.slice(0, 4).map(t => `"${sanitizeExternalText(t.text)}"`).join(', ') || 'none'}
- Unpaid bills: ${bills.length} — ${bills.slice(0, 4).map((b: any) => `${sanitizeExternalText(b.name)} $${b.amount}`).join(', ') || 'none'}
- Upcoming appointments: ${appts.map((a: any) => `${sanitizeExternalText(a.person)}: ${sanitizeExternalText(a.title || a.type)}`).join(', ') || 'none'}
- Open promises: ${promises.map((p: any) => `${sanitizeExternalText(p.person)}: "${sanitizeExternalText(p.text)}"`).join(', ') || 'none'}

Write a warm, brief welcome-back summary (plain text, no markdown, no bullet points, 3-4 sentences max).
Start with welcoming them back. Call out anything urgent (overdue tasks, bills). End with one actionable focus for today. Keep it human, warm, direct, and prioritize the single most important action item.`;
}

const WelcomeBackModal: React.FC<Props> = ({ days, reason, miles, onClose }) => {
  const [brief, setBrief] = useState('');
  const [loading, setLoading] = useState(true);

  const generateBrief = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const context = buildReturnContext(days);

      const token = await getAccessToken();
      if (signal?.aborted) return;
      const res = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ prompt: context, maxTokens: 200 }),
        signal,
      });
      if (signal?.aborted) return;
      if (res.ok) {
        const data = await res.json();
        if (!signal?.aborted) {
          setBrief(data.text || 'Welcome back. Check your tasks and bills to get caught up.');
        }
      } else {
        setBrief('Welcome back. Check your tasks and bills to get caught up.');
      }
    } catch {
      if (signal?.aborted) return;
      setBrief('Welcome back. Check your tasks and bills to get caught up.');
    }
    if (!signal?.aborted) setLoading(false);
  }, [days]);

  useEffect(() => {
    const controller = new AbortController();
    void generateBrief(controller.signal);
    return () => controller.abort();
  }, [generateBrief]);

  const handleClose = () => {
    markBriefed();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center px-4">
      <div className="bg-surface-card border border-line-strong rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="bg-surface-header/90 px-5 py-4 flex items-center gap-3 border-b border-line-subtle">
          <div className="w-10 h-10 rounded-full bg-violet-500 flex items-center justify-center ring-2 ring-violet-400/30 flex-shrink-0">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-ink-primary font-display font-bold">Welcome back, Michael</div>
            <div className="text-xs text-violet-300 flex items-center gap-1.5 mt-0.5">
              {reason === 'location'
                ? <><MapPin className="w-3 h-3" /> Away {days} day{days !== 1 ? 's' : ''} · {miles} miles from home</>
                : <><Home className="w-3 h-3" /> Away {days} day{days !== 1 ? 's' : ''}</>
              }
            </div>
          </div>
          <button onClick={handleClose} aria-label="Close" className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink-primary hover:bg-surface-subtle/60 p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Brief */}
        <div className="px-5 py-5">
          {loading ? (
            <div className="flex items-center gap-3 text-ink-muted">
              <Loader2 className="w-4 h-4 motion-safe:animate-spin text-violet-300" />
              <span className="text-sm">Hermes is catching you up…</span>
            </div>
          ) : (
            <p className="text-ink-secondary text-sm leading-relaxed">{brief}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 pb-5">
          <button
            onClick={handleClose}
            className="min-h-11 w-full bg-violet-500 hover:bg-violet-400 text-white rounded-xl py-2.5 font-semibold text-sm transition-colors"
          >
            Let's go →
          </button>
        </div>
      </div>
    </div>
  );
};

export default WelcomeBackModal;
