import React, { useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import {
  Settings as SettingsIcon, Search, History, LogOut, Layers, LayoutGrid
} from 'lucide-react';

import { KEYS, loadJSON, loadTasks, isOverdue } from '@/lib/familyos';
import { useAppContext } from '@/contexts/AppContext';
import { recordVisit, recordLocation, checkAutobrief } from '@/lib/presenceTracker';
import BrainBatteryModal from '@/components/familyos/BrainBatteryModal';
import { getBrainBattery, BATTERY_LEVELS, type BatteryLevel } from '@/lib/brainBattery';
import { getOfflineSyncSnapshot, subscribeOfflineSyncStatus, retryOfflineWrites } from '@/lib/sync';
import { OPEN_SETTINGS_EVENT, resolveSettingsOpenRequest, type SettingsIntent } from '@/lib/connectionHealth';
import { OPEN_CALM_REPLY_EVENT } from '@/lib/calmReplyIntent';
import { loadHomeView, saveHomeView, type HomeViewMode } from '@/lib/smartStack';


import { BentoGridProvider } from '@/components/bento/BentoGridContext';
import { BentoGridShell } from '@/components/bento/BentoGridShell';
import { HermesStackShell } from '@/components/smart-stack/HermesStackShell';

const HermesChat = lazy(() => import('@/components/familyos/HermesChat'));
const SettingsModal = lazy(() => import('@/components/familyos/SettingsModal'));
const HistoryModal = lazy(() => import('@/components/familyos/HistoryModal'));
const WelcomeBackModal = lazy(() => import('@/components/familyos/WelcomeBackModal'));
const BulletinBoardModal = lazy(() => import('@/components/familyos/BulletinBoardModal'));
const CalmReplyModal = lazy(() => import('@/components/calm-reply/CalmReplyModal'));
const KidsWorldShell = lazy(() =>
  import('@/components/familyos/kids-world/KidsWorldShell').then((m) => ({ default: m.KidsWorldShell }))
);
import { loadBulletinNotes, type BulletinNote } from '@/lib/bulletinBoard';

const COLOR_DOT: Record<string, string> = {
  indigo: 'bg-indigo-400',
  pink: 'bg-pink-400',
  purple: 'bg-purple-400',
  blue: 'bg-blue-400',
};

const AppLayout: React.FC = () => {
  const { currentUser, currentRole, logout } = useAppContext();
  const isAdm = currentRole === 'superadmin' || currentRole === 'admin';

  const [now, setNow] = useState(new Date());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsIntent, setSettingsIntent] = useState<SettingsIntent | null>(null);
  const [settingsNonce, setSettingsNonce] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [hasApiKey, setHasApiKey] = useState(true);
  const [tick, setTick] = useState(0);
  const [autobrief, setAutobrief] = useState<{ days: number; reason: 'offline' | 'location'; miles?: number } | null>(null);
  const [batteryModalOpen, setBatteryModalOpen] = useState(false);
  const [batteryLevel, setBatteryLevel] = useState<BatteryLevel>(() => getBrainBattery());
  const syncStatus = React.useSyncExternalStore(subscribeOfflineSyncStatus, getOfflineSyncSnapshot, getOfflineSyncSnapshot);
  const [bulletinOpen, setBulletinOpen] = useState(false);
  const [calmReplyOpen, setCalmReplyOpen] = useState(false);
  const [calmReplyInitialText, setCalmReplyInitialText] = useState('');
  const [bulletinNotes, setBulletinNotes] = useState<BulletinNote[]>(() => loadBulletinNotes());
  const [kidsWorldOpen, setKidsWorldOpen] = useState(false);
  const [homeView, setHomeView] = useState<HomeViewMode>(() => loadHomeView());
  const presenceChecked = useRef(false);

  const switchHomeView = (next: HomeViewMode) => {
    setHomeView(next);
    saveHomeView(next);
  };

  useEffect(() => {
    const updateNotes = () => setBulletinNotes(loadBulletinNotes());
    window.addEventListener('familyos:bulletin-updated', updateNotes);
    window.addEventListener('storage', updateNotes);
    return () => {
      window.removeEventListener('familyos:bulletin-updated', updateNotes);
      window.removeEventListener('storage', updateNotes);
    };
  }, []);


  useEffect(() => {
    const onBatteryChange = (e: any) => {
      if (e.detail) setBatteryLevel(e.detail);
    };
    window.addEventListener('familyos:battery-changed', onBatteryChange);
    return () => window.removeEventListener('familyos:battery-changed', onBatteryChange);
  }, []);

  useEffect(() => {
    const handleOpenSettings = (e: Event) => {
      const intent = resolveSettingsOpenRequest(currentRole, (e as CustomEvent).detail);
      if (intent) {
        setSettingsIntent(intent);
        setSettingsNonce((n) => n + 1);
        setSettingsOpen(true);
      }
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, handleOpenSettings);
  }, [currentRole]);

  useEffect(() => {
    const handleOpenCalmReply = (e: Event) => {
      const detail = (e as CustomEvent<{ initialText?: string }>).detail;
      setCalmReplyInitialText(typeof detail?.initialText === 'string' ? detail.initialText : '');
      setCalmReplyOpen(true);
    };
    window.addEventListener(OPEN_CALM_REPLY_EVENT, handleOpenCalmReply);
    return () => window.removeEventListener(OPEN_CALM_REPLY_EVENT, handleOpenCalmReply);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    setHasApiKey(true);
  }, [settingsOpen]);

  // Presence tracking — runs once on mount
  useEffect(() => {
    if (presenceChecked.current) return;
    presenceChecked.current = true;

    const homeLat = Number.parseFloat(localStorage.getItem('home_lat') || '30.45');
    const homeLon = Number.parseFloat(localStorage.getItem('home_lon') || '-91.15');
    const result = checkAutobrief(homeLat, homeLon);
    if (result.should) {
      setAutobrief({ days: result.days, reason: result.reason as 'offline' | 'location', miles: result.miles });
    }

    recordVisit();

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => recordLocation(pos.coords.latitude, pos.coords.longitude),
        () => {}
      );
    }
  }, []);

  const totals = useMemo(() => {
    if (tick < 0) return { overdue: 0 };
    const tasks = loadTasks();
    const promises = loadJSON<any[]>(KEYS.promises, []);
    return {
      overdue:
        tasks.filter((t) => !t.completed && isOverdue(t)).length +
        promises.filter((p) => !p.completed && isOverdue(p)).length,
    };
  }, [tick]);

  const inZone = useMemo(() => {
    const zones = loadJSON<any[]>(KEYS.presenceZones, []);
    const day = now.getDay();
    const hour = now.getHours();
    return zones.some((z) => z.days?.includes(day) && hour >= z.startHour && hour < z.endHour);
  }, [now]);

  const searchResults = useMemo(() => {
    if (!search.trim() || tick < 0) return null;
    const q = search.toLowerCase();
    const tasks = loadTasks().filter((t) => !t.completed && t.text?.toLowerCase().includes(q));
    const promises = loadJSON<any[]>(KEYS.promises, []).filter((p) => !p.completed && p.text?.toLowerCase().includes(q));
    return { tasks, promises };
  }, [search, tick]);

  const dotColor = currentUser ? (COLOR_DOT[currentUser.color] || 'bg-ink-muted') : 'bg-ink-muted';

  // Child accounts launch straight into the playful Monster Den clubhouse;
  // parents can also jump in/out via the Kids World header button.
  if (currentRole === 'child' || kidsWorldOpen) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#130b29] flex items-center justify-center text-amber-300 font-bold text-sm animate-pulse">
            👹 Loading Monster Den...
          </div>
        }
      >
        <KidsWorldShell
          onExitKidMode={currentRole === 'child' ? logout : () => setKidsWorldOpen(false)}
        />
      </Suspense>
    );
  }

  return (
    <BentoGridProvider>
      <div
        className={`min-h-screen min-h-dvh relative selection:bg-amber-400 selection:text-black overflow-x-clip font-sans ${
          homeView === 'stack'
            ? 'bg-stack-canvas text-stack-ink'
            : 'bg-surface-canvas text-ink-primary'
        }`}
      >
        {/* HEADER */}
        <header
          className={`sticky top-0 z-30 backdrop-blur-xl border-b shadow-sm ${
            homeView === 'stack'
              ? 'bg-stack-canvas/90 border-stack-line'
              : 'bg-surface-header/90 border-line-subtle'
          }`}
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap lg:flex-nowrap items-center gap-1.5 sm:gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="w-10 h-10 shrink-0 rounded-2xl bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600 flex items-center justify-center font-display font-extrabold text-base text-black shadow-sm ring-1 ring-line-subtle">
                🚂
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-display font-black text-sm tracking-tight text-ink-primary">HotMessExpress</span>
                  <span className="text-[11px] text-ink-muted font-medium hidden xl:inline tracking-tight">— The Family OS</span>
                </div>
                <div className="text-xs text-ink-muted flex items-center gap-1.5">
                  <span className={`w-2 h-2 shrink-0 rounded-full ${dotColor} ring-1 ring-line-strong`} />
                  <span className="min-w-0 truncate">{currentUser?.name || 'Guest'}</span>
                </div>
              </div>
            </div>

            {/* Brain Battery pill in header */}
            <button
              onClick={() => setBatteryModalOpen(true)}
              className={`hidden sm:flex min-h-11 min-w-11 items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors shadow-sm ${BATTERY_LEVELS[batteryLevel].badgeClass}`}
              title="ADHD Brain Battery — Click to adjust"
            >
              <span>{BATTERY_LEVELS[batteryLevel].emoji}</span>
              <span>{BATTERY_LEVELS[batteryLevel].label}</span>
            </button>

            <div className="flex-1 min-w-[10rem] max-w-[220px] xl:max-w-xs mx-auto hidden md:block relative">
              <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-ink-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search chores and promises"
                placeholder="Search chores, promises..."
                className="min-h-11 w-full bg-surface-subtle/70 border border-line-subtle rounded-full pl-9 pr-4 py-2 text-base sm:text-sm text-ink-primary placeholder:text-ink-muted focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 outline-none transition"
              />
              {searchResults && (searchResults.tasks.length > 0 || searchResults.promises.length > 0) && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-surface-card/95 border border-line-subtle rounded-2xl shadow-2xl backdrop-blur-xl max-h-80 overflow-y-auto z-40 p-2">
                  {searchResults.tasks.length > 0 && (
                    <div className="p-1">
                      <div className="text-[10px] uppercase font-bold text-sky-300 px-2 py-1">Chores</div>
                      {searchResults.tasks.map((t) => (
                        <button type="button"
                          key={t.id}
                          className="block min-h-11 w-full break-words text-left px-3 py-2 text-sm text-ink-secondary hover:bg-surface-subtle/60 rounded-xl cursor-pointer transition"
                          onClick={() => setSearch('')}
                        >
                          {t.text}
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.promises.length > 0 && (
                    <div className="p-1 border-t border-line-subtle">
                      <div className="text-[10px] uppercase font-bold text-sky-300 px-2 py-1">Promises</div>
                      {searchResults.promises.map((p) => (
                        <button type="button"
                          key={p.id}
                          className="block min-h-11 w-full break-words text-left px-3 py-2 text-sm text-ink-secondary hover:bg-surface-subtle/60 rounded-xl cursor-pointer transition"
                          onClick={() => setSearch('')}
                        >
                          <span className="text-sky-300 mr-2 font-semibold">{p.person}</span>{p.text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="ml-auto flex min-w-0 flex-wrap justify-end items-center gap-1 sm:gap-1.5 [&>button]:min-h-10 [&>button]:min-w-10 sm:[&>button]:min-h-11 sm:[&>button]:min-w-11 [&>button]:shrink-0 [&>button]:outline-none [&>button]:focus-visible:ring-2 [&>button]:focus-visible:ring-sky-500">
              {/* Reactive Offline & Sync Status Pill */}
              {(!syncStatus.online || syncStatus.syncing || syncStatus.pendingWrites > 0 || syncStatus.unassignedWrites > 0) && (
                <button
                  onClick={() => { if (syncStatus.online && !syncStatus.syncing) void retryOfflineWrites(); }}
                  className={`flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors shadow-sm active:scale-95 ${
                    !syncStatus.online
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : syncStatus.syncing
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                        : syncStatus.unassignedWrites > 0
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  }`}
                  title={
                    !syncStatus.online
                      ? 'Offline: edits are saved locally'
                      : syncStatus.syncing
                        ? 'Syncing saved edits with cloud...'
                        : 'Click to retry syncing pending edits'
                  }
                >
                  <span className={syncStatus.syncing ? 'motion-safe:animate-spin inline-block' : ''}>
                    {!syncStatus.online ? '⚡' : syncStatus.syncing ? '🔄' : '☁️'}
                  </span>
                  <span className="hidden sm:inline">
                    {!syncStatus.online
                      ? 'Offline'
                      : syncStatus.syncing
                        ? 'Syncing…'
                        : `${syncStatus.pendingWrites} Pending`}
                  </span>
                </button>
              )}
              {/* Quick Jump to Kids World Monster Den */}
              <button
                onClick={() => setKidsWorldOpen(true)}
                aria-label="Kids World"
                className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-extrabold transition shadow-sm active:scale-95"
                title="Open Kids World Monster Den"
              >
                <span aria-hidden="true">👹</span>
                <span className="hidden xl:inline">Kids World</span>
              </button>

              {/* Family Popup Bulletin Board */}
              <button
                onClick={() => setBulletinOpen(true)}
                aria-label={bulletinNotes.length > 0 ? `Bulletin, ${bulletinNotes.length} notes` : 'Bulletin'}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 text-xs font-bold transition shadow-sm active:scale-95"
                title="Family Bulletin Board — Quick sticky notes & announcements"
              >
                <span aria-hidden="true">📌</span>
                <span className="hidden sm:inline">Bulletin</span>
                {bulletinNotes.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      bulletinNotes.some((n) => n.category === 'urgent' || n.pinned)
                        ? 'bg-rose-500 text-white motion-safe:animate-pulse'
                        : 'bg-sky-500 text-black'
                    }`}
                  >
                    {bulletinNotes.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => {
                  setCalmReplyInitialText('');
                  setCalmReplyOpen(true);
                }}
                aria-label="Calm Reply"
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold transition shadow-sm active:scale-95"
                title="Calm Reply — Rewrite a tense draft calmly"
              >
                <span aria-hidden="true">🕊️</span>
                <span className="hidden xl:inline">Calm Reply</span>
              </button>

              <button
                onClick={() => setBatteryModalOpen(true)}
                className="flex sm:hidden items-center justify-center p-2 rounded-xl bg-surface-subtle/60 border border-line-subtle text-sm"
                title="Brain Battery"
              >
                {BATTERY_LEVELS[batteryLevel].emoji}
              </button>

              <div
                className="inline-flex items-center rounded-xl border border-line-subtle bg-surface-subtle/60 p-0.5 gap-0.5"
                role="group"
                aria-label="Home layout"
              >
                <button
                  type="button"
                  onClick={() => switchHomeView('stack')}
                  aria-pressed={homeView === 'stack'}
                  aria-label="Smart Stack view"
                  title="Smart Stack view"
                  className={`min-h-10 min-w-10 px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition focus-ring ${
                    homeView === 'stack'
                      ? 'bg-stack-brass-fill text-stack-brass-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">Stack</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchHomeView('grid')}
                  aria-pressed={homeView === 'grid'}
                  aria-label="Bento Grid view"
                  title="Bento Grid view"
                  className={`min-h-10 min-w-10 px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition focus-ring ${
                    homeView === 'grid'
                      ? 'bg-surface-card text-ink-primary shadow-sm border border-line-subtle'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">Grid</span>
                </button>
              </div>

              <button onClick={() => setHistoryOpen(true)} title="History" className="inline-flex items-center justify-center text-ink-muted hover:text-ink-primary p-2 rounded-xl hover:bg-surface-subtle/60 transition">
                <History className="w-4 h-4" />
              </button>

              {isAdm && (
                <button
                  onClick={() => {
                    setSettingsIntent(null);
                    setSettingsNonce((n) => n + 1);
                    setSettingsOpen(true);
                  }}
                  aria-label={totals.overdue > 0 ? `Settings, ${totals.overdue} overdue` : 'Settings'}
                  className="relative inline-flex items-center justify-center text-ink-muted hover:text-ink-primary p-2 rounded-xl hover:bg-surface-subtle/60 transition"
                >
                  <SettingsIcon className="w-4 h-4" />
                  {totals.overdue > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 bg-rose-500 text-white text-[10px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center motion-safe:animate-pulse">
                      {totals.overdue}
                    </span>
                  )}
                </button>
              )}
              <button onClick={logout} title="Sign Out" className="inline-flex items-center justify-center text-ink-muted hover:text-rose-400 p-2 rounded-xl hover:bg-surface-subtle/60 transition">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* No-API-key banner */}
        {!hasApiKey && isAdm && (
          <div className="bg-amber-500/10 border-b border-amber-500/30 text-amber-300 text-sm px-4 py-2 text-center">
            AI features need an Anthropic API key.{' '}
            <button
              onClick={() => {
                setSettingsIntent(null);
                setSettingsNonce((n) => n + 1);
                setSettingsOpen(true);
              }}
              className="inline-flex min-h-11 items-center underline font-semibold"
            >
              Add one in Settings
            </button>
            .
          </div>
        )}

        {(!syncStatus.online || syncStatus.syncing || syncStatus.pendingWrites > 0 || syncStatus.unassignedWrites > 0) && (
          <div
            role="status"
            aria-live="polite"
            className={`border-b text-xs px-4 py-1.5 text-center ${
              homeView === 'stack'
                ? 'bg-stack-whisper border-stack-line text-stack-secondary'
                : 'bg-surface-elevated/90 border-line-subtle text-ink-secondary'
            }`}
          >
            {!syncStatus.online
              ? 'Offline. Changes are saved on this device and will sync when connected.'
              : syncStatus.syncing
                ? 'Syncing saved changes…'
                : syncStatus.unassignedWrites > 0
                  ? 'Some older offline changes need household review before they can sync.'
                  : `${syncStatus.pendingWrites} saved change${syncStatus.pendingWrites === 1 ? '' : 's'} waiting to sync.`}
          </div>
        )}

        {/* MAIN: Hermes Smart Stack (default) or Classic Bento Grid */}
        <main
          className={`w-full min-w-0 ${
            homeView === 'stack'
              ? 'pt-2 sm:pt-3 pb-[max(6.5rem,calc(5.5rem+env(safe-area-inset-bottom)))]'
              : 'pt-4 sm:pt-6 pb-[max(5rem,env(safe-area-inset-bottom))]'
          }`}
        >
          {homeView === 'stack' ? (
            <HermesStackShell
              key={`${currentUser?.id || 'guest'}:${isAdm ? 'adm' : 'usr'}`}
              batteryLevel={batteryLevel}
              onOpenBattery={() => setBatteryModalOpen(true)}
              onSwitchToGrid={() => switchHomeView('grid')}
            />
          ) : (
            <BentoGridShell />
          )}
        </main>

        <Suspense fallback={null}>
          <HermesChat hideLauncher={homeView === 'stack'} />
        </Suspense>

        <Suspense fallback={null}>
          {bulletinOpen && (
            <BulletinBoardModal
              open={bulletinOpen}
              onClose={() => setBulletinOpen(false)}
            />
          )}
          {calmReplyOpen && (
            <CalmReplyModal
              open={calmReplyOpen}
              onOpenChange={setCalmReplyOpen}
              initialText={calmReplyInitialText}
            />
          )}
          {settingsOpen && (

            <SettingsModal
              key={settingsNonce}
              open={settingsOpen}
              initialTab={settingsIntent?.tab}
              initialIntegration={settingsIntent?.integration}
              onClose={() => { setSettingsOpen(false); setSettingsIntent(null); }}
            />
          )}
          {historyOpen && <HistoryModal open={historyOpen} onClose={() => { setHistoryOpen(false); setTick((t) => t + 1); }} />}
          <BrainBatteryModal open={batteryModalOpen} onClose={() => setBatteryModalOpen(false)} />
        </Suspense>
        <Suspense fallback={null}>
          {autobrief && (
            <WelcomeBackModal
              days={autobrief.days}
              reason={autobrief.reason}
              miles={autobrief.miles}
              onClose={() => setAutobrief(null)}
            />
          )}
        </Suspense>
      </div>
    </BentoGridProvider>
  );
};

export default AppLayout;
