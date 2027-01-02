import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { apiUrl } from '@/lib/api';
import { authedFetch, getAccessToken } from '@/lib/householdAuth';

interface FeedRow { id: string; kind: string; label: string; url: string }
interface ScheduleRow { id: string; title: string; weekday: number }

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Admins only. The weather point is a typed home for alerts, not live location. */
export function HermesFeedsPanel() {
  const { currentRole } = useAppContext();
  const isAdmin = currentRole === 'admin' || currentRole === 'superadmin';
  const [feeds, setFeeds] = useState<FeedRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<'ics' | 'closure' | 'trash_ics'>('ics');
  const [error, setError] = useState('');

  const load = async () => {
    const res = await authedFetch('/api/hermes-feeds');
    if (!res.ok) return;
    const data = await res.json() as { feeds?: FeedRow[]; schedules?: ScheduleRow[] };
    setFeeds(data.feeds ?? []);
    setSchedules(data.schedules ?? []);
  };

  useEffect(() => {
    if (isAdmin) void load().catch(() => setError('Could not load feeds.'));
  }, [isAdmin]);

  if (!isAdmin) return null;

  const connect = async (provider: string) => {
    const token = await getAccessToken();
    if (!token) {
      setError('Sign in again to connect a calendar.');
      return;
    }
    window.location.href = apiUrl(`/api/calendar-oauth-start?provider=${provider}&token=${encodeURIComponent(token)}`);
  };

  const addFeed = async () => {
    setError('');
    const res = await authedFetch('/api/hermes-feeds', {
      method: 'POST',
      body: JSON.stringify({ action: 'addFeed', kind, label: label || 'Calendar', url }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      setError(data.error || 'Could not add that link.');
      return;
    }
    setUrl('');
    setLabel('');
    await load();
  };

  return (
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-subtle border-b border-line-subtle">
        <CalendarDays className="w-4 h-4 text-amber-300" />
        <span className="font-semibold text-ink-primary text-sm">Calendars, closures, and alerts</span>
      </div>
      <div className="p-4 space-y-3 text-sm text-ink-secondary">
        <p>Paste a public https calendar or school-closure link. Hermes checks it overnight. Google and Outlook are read-only.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-9 px-3 py-1.5 rounded-lg border border-line-strong bg-surface-subtle hover:bg-surface-elevated text-ink-primary text-xs transition focus-ring" onClick={() => void connect('google_calendar')}>Connect Google</button>
          <button type="button" className="min-h-9 px-3 py-1.5 rounded-lg border border-line-strong bg-surface-subtle hover:bg-surface-elevated text-ink-primary text-xs transition focus-ring" onClick={() => void connect('outlook_calendar')}>Connect Outlook</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Feed type" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="rounded-lg bg-surface-subtle border border-line-strong px-2.5 py-1.5 text-ink-primary text-xs focus-ring [color-scheme:light] dark:[color-scheme:dark]">
            <option value="ics">Calendar (ICS)</option>
            <option value="trash_ics">Trash calendar (ICS)</option>
            <option value="closure">School closures (RSS)</option>
          </select>
          <input aria-label="Feed label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="TEST league" className="rounded-lg bg-surface-subtle border border-line-strong px-2.5 py-1.5 text-ink-primary placeholder:text-ink-muted text-xs focus-ring" />
          <input aria-label="Feed URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="flex-1 min-w-[12rem] rounded-lg bg-surface-subtle border border-line-strong px-2.5 py-1.5 text-ink-primary placeholder:text-ink-muted text-xs focus-ring" />
          <button type="button" onClick={() => void addFeed()} className="min-h-9 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-xs transition focus-ring">Add</button>
        </div>
        <ul className="space-y-1 text-xs">
          {feeds.map((feed) => (
            <li key={feed.id} className="flex items-center justify-between gap-2">
              <span className="text-ink-primary">{feed.label} · {feed.kind}</span>
              <button type="button" aria-label={`Remove ${feed.label}`} className="min-h-8 underline text-ink-muted hover:text-rose-300 focus-ring rounded" onClick={() => void authedFetch('/api/hermes-feeds', { method: 'POST', body: JSON.stringify({ action: 'removeFeed', id: feed.id }) }).then(load)}>Remove</button>
            </li>
          ))}
        </ul>
        <p>Trash day is a weekday reminder. It is not your phone's location.</p>
        <button
          type="button"
          className="min-h-9 px-3 py-1.5 rounded-lg border border-line-strong bg-surface-subtle hover:bg-surface-elevated text-ink-primary text-xs transition focus-ring"
          onClick={() => void authedFetch('/api/hermes-feeds', {
            method: 'POST',
            body: JSON.stringify({
              action: 'addSchedule',
              title: 'Trash pickup',
              weekday: new Date().getDay(),
              intervalWeeks: 1,
              anchorDate: new Date().toISOString().slice(0, 10),
            }),
          }).then(load)}
        >
          Remind me on today's weekday
        </button>
        <ul className="text-xs text-ink-muted">
          {schedules.map((row) => <li key={row.id}>{row.title} · {WEEKDAYS[row.weekday]}</li>)}
        </ul>
        {error && <p role="alert" className="text-rose-300">{error}</p>}
      </div>
    </div>
  );
}
