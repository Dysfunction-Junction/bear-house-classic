import React, { useState, useRef, useEffect } from 'react';
import { 
  Zap, 
  Bot, 
  Camera, 
  LayoutDashboard, 
  CheckCircle2, 
  Shuffle, 
  Flame, 
  Sparkles, 
  Clock, 
  BatteryCharging, 
  ChevronRight, 
  Smartphone, 
  Monitor, 
  ScanLine, 
  Utensils, 
  CreditCard, 
  Trophy, 
  Send,
  Volume2,
  Check,
  HeartHandshake,
  DoorOpen,
  Lock,
  Mic,
  PawPrint,
  Moon,
  CalendarDays,
} from 'lucide-react';
import { triggerConfetti } from '@/lib/confetti';

const CHORE_SAMPLES = [
  { title: 'Unload dishwasher & load breakfast mugs', room: 'Kitchen', time: '5m', points: 35 },
  { title: 'Take recycling bin down to curb', room: 'Garage', time: '3m', points: 25 },
  { title: 'Fold basket of living room throw blankets', room: 'Living Room', time: '4m', points: 30 },
  { title: 'Top up dog water bowl & give Bruno dinner', room: 'Mudroom', time: '2m', points: 20 },
];

export function AppMockupShowcase() {
  const [activeTab, setActiveTab] = useState<'focus' | 'dashboard' | 'hermes' | 'scanner' | 'biff' | 'kidroom'>('focus');
  const [deviceMode, setDeviceMode] = useState<'mobile' | 'desktop'>('mobile');
  const [choreIndex, setChoreIndex] = useState(0);
  const [completedCount, setCompletedCount] = useState(8);
  const [batteryMode, setBatteryMode] = useState<'high' | 'fried'>('high');
  const [scannerActionDone, setScannerActionDone] = useState(false);
  const [hermesActionDone, setHermesActionDone] = useState(false);
  const [biffCopied, setBiffCopied] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState<'glitter' | 'night-market' | 'orbit'>('glitter');
  const [monsterFed, setMonsterFed] = useState(false);
  const [voiceTranslated, setVoiceTranslated] = useState(false);
  const fedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fedTimerRef.current) clearTimeout(fedTimerRef.current);
    };
  }, []);

  const currentChore = CHORE_SAMPLES[choreIndex % CHORE_SAMPLES.length];

  const handleThemeSelect = (theme: 'glitter' | 'night-market' | 'orbit', e: React.MouseEvent) => {
    triggerConfetti(e.clientX, e.clientY, 35);
    setSelectedTheme(theme);
  };

  const handleFeedMonster = (e: React.MouseEvent) => {
    if (monsterFed) return;
    triggerConfetti(e.clientX, e.clientY, 35);
    setMonsterFed(true);
    fedTimerRef.current = setTimeout(() => setMonsterFed(false), 3000);
  };

  const handleVoiceTranslate = (e: React.MouseEvent) => {
    if (!voiceTranslated) {
      triggerConfetti(e.clientX, e.clientY, 35);
    }
    setVoiceTranslated(prev => !prev);
  };

  const handleCompleteChore = (e: React.MouseEvent) => {
    triggerConfetti(e.clientX, e.clientY, 40);
    setCompletedCount(prev => prev + 1);
    setChoreIndex(prev => prev + 1);
  };

  const handleShuffle = () => {
    setChoreIndex(prev => prev + 1);
  };

  const handleScannerAdd = (e: React.MouseEvent) => {
    triggerConfetti(e.clientX, e.clientY, 45);
    setScannerActionDone(true);
    setTimeout(() => setScannerActionDone(false), 3000);
  };

  const handleHermesAction = (e: React.MouseEvent) => {
    triggerConfetti(e.clientX, e.clientY, 35);
    setHermesActionDone(true);
    setTimeout(() => setHermesActionDone(false), 3000);
  };

  const handleCopyBiff = (e: React.MouseEvent) => {
    triggerConfetti(e.clientX, e.clientY, 40);
    setBiffCopied(true);
    setTimeout(() => setBiffCopied(false), 3000);
  };

  return (
    <section id="demo" className="relative px-4 py-16 max-w-6xl mx-auto z-10">
      {/* Section Header */}
      <div className="text-center max-w-2xl mx-auto mb-10">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-xs font-semibold text-sky-300 mb-3">
          <Sparkles className="w-3.5 h-3.5" /> Interactive Preview
        </div>
        <h2 className="text-3xl sm:text-5xl font-black text-ink-primary tracking-tight font-display">
          Take FamilyOS for a test drive
        </h2>
        <p className="text-sm sm:text-base text-ink-secondary mt-3 leading-relaxed">
          Tap through the live tabs below: test the <strong className="text-ink-primary">AI Room Chore Scanner</strong> detecting real-world clutter, explore <strong className="text-ink-primary">Kids World & Monster Den</strong> with voice translator, sealed private journals, and pet logs, try the <strong className="text-ink-primary">ADHD Focus Hero</strong> with 5-minute timers, or polish an angry draft with the <strong className="text-ink-primary">Hermes BIFF Tone Check</strong>.
        </p>
      </div>

      {/* Control Bar: Feature Tabs + Device Toggle */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-8 bg-surface-card border border-line-subtle p-2.5 rounded-2xl shadow-sm">
        {/* Tab Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto p-1 scrollbar-none">
          <button
            type="button"
            aria-pressed={activeTab === 'focus'}
            onClick={() => setActiveTab('focus')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'focus'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <Zap className="w-4 h-4 fill-current" /> ADHD Focus Hero
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'kidroom'}
            onClick={() => setActiveTab('kidroom')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'kidroom'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <Sparkles className={`w-4 h-4 ${activeTab === 'kidroom' ? 'text-black' : 'text-sky-300'}`} /> Kids World & Den
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'scanner'}
            onClick={() => setActiveTab('scanner')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'scanner'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <Camera className="w-4 h-4" /> Room Scanner
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'biff'}
            onClick={() => setActiveTab('biff')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'biff'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <HeartHandshake className="w-4 h-4" /> BIFF Tone Check
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'dashboard'}
            onClick={() => setActiveTab('dashboard')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'dashboard'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" /> Bento Dashboard
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'hermes'}
            onClick={() => setActiveTab('hermes')}
            className={`min-h-10 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 focus-ring ${
              activeTab === 'hermes'
                ? 'bg-sky-500 text-black shadow-md'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-subtle'
            }`}
          >
            <Bot className="w-4 h-4" /> Hermes Copilot
          </button>
        </div>

        {/* Device Switcher */}
        <div className="flex items-center gap-1 bg-surface-subtle p-1 rounded-xl border border-line-subtle self-end sm:self-auto">
          <button
            type="button"
            aria-pressed={deviceMode === 'mobile'}
            onClick={() => setDeviceMode('mobile')}
            className={`min-h-9 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition focus-ring ${
              deviceMode === 'mobile'
                ? 'bg-surface-card border-line-strong text-ink-primary shadow-sm'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
            title="Mobile device view"
          >
            <Smartphone className="w-3.5 h-3.5" /> Mobile
          </button>
          <button
            type="button"
            aria-pressed={deviceMode === 'desktop'}
            onClick={() => setDeviceMode('desktop')}
            className={`min-h-9 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition focus-ring ${
              deviceMode === 'desktop'
                ? 'bg-surface-card border-line-strong text-ink-primary shadow-sm'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
            title="Tablet / Desktop view"
          >
            <Monitor className="w-3.5 h-3.5" /> Desktop
          </button>
        </div>
      </div>

      {/* Realistic Device Mockup Frame */}
      <div className="relative mx-auto flex justify-center">
        {deviceMode === 'mobile' ? (
          /* Mobile Phone Mockup */
          <div className="w-[360px] sm:w-[390px] h-[780px] bg-neutral-900 rounded-[48px] p-3 shadow-2xl border-4 border-neutral-800 relative overflow-hidden flex flex-col">
            {/* Dynamic Island / Speaker */}
            <div aria-hidden="true" className="absolute top-4 left-1/2 -translate-x-1/2 w-28 h-5 bg-black rounded-full z-40 flex items-center justify-between px-3">
              <div className="w-2.5 h-2.5 rounded-full bg-neutral-900 border border-neutral-700" />
              <div className="w-2 h-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
            </div>

            {/* Simulated Phone Screen */}
            <div className="w-full h-full rounded-[38px] bg-surface-canvas border border-line-subtle overflow-y-auto overflow-x-hidden flex flex-col relative text-ink-primary selection:bg-amber-500 selection:text-black pt-7 scrollbar-none">
              
              {/* Phone Header */}
              <div className="px-5 py-2.5 flex items-center justify-between gap-2 border-b border-line-subtle bg-surface-header/95 backdrop-blur-md sticky top-0 z-30">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 shrink-0 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-sm">
                    🐻
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-ink-primary block truncate">FamilyOS · HotMessExpress</span>
                    <span className="text-[10px] text-amber-300 font-mono">Dysfunction Junction 🚂</span>
                  </div>
                </div>

                {/* Brain Battery Switcher inside mockup */}
                <button
                  type="button"
                  aria-pressed={batteryMode === 'fried'}
                  onClick={() => setBatteryMode(b => b === 'high' ? 'fried' : 'high')}
                  className={`shrink-0 min-h-8 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition focus-ring ${
                    batteryMode === 'high'
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  }`}
                  title="Click to toggle mental bandwidth mode"
                >
                  <BatteryCharging className={`w-3 h-3 ${batteryMode === 'fried' ? 'motion-safe:animate-pulse' : ''}`} />
                  <span>{batteryMode === 'high' ? 'High ⚡ 85%' : 'Fried 🤯 Hot Mess'}</span>
                </button>
              </div>

              {/* Render Selected Tab inside Phone */}
              <div className="flex-1 p-4 pb-6 space-y-4">
                {activeTab === 'focus' && (
                  <FocusMockupContent
                    currentChore={currentChore}
                    completedCount={completedCount}
                    onComplete={handleCompleteChore}
                    onShuffle={handleShuffle}
                  />
                )}
                {activeTab === 'kidroom' && (
                  <KidRoomMockupContent
                    selectedTheme={selectedTheme}
                    onSelectTheme={handleThemeSelect}
                    monsterFed={monsterFed}
                    voiceTranslated={voiceTranslated}
                    onFeedMonster={handleFeedMonster}
                    onVoiceTranslate={handleVoiceTranslate}
                  />
                )}
                {activeTab === 'dashboard' && (
                  <DashboardMockupContent 
                    completedCount={completedCount}
                  />
                )}
                {activeTab === 'hermes' && (
                  <HermesMockupContent
                    hermesActionDone={hermesActionDone}
                    onHermesAction={handleHermesAction}
                  />
                )}
                {activeTab === 'scanner' && (
                  <ScannerMockupContent
                    scannerActionDone={scannerActionDone}
                    onScannerAdd={handleScannerAdd}
                  />
                )}
                {activeTab === 'biff' && (
                  <BiffMockupContent
                    biffCopied={biffCopied}
                    onCopyBiff={handleCopyBiff}
                  />
                )}
              </div>

              {/* Realistic Floating Island Navigation Dock at Bottom of Phone */}
              <div className="sticky bottom-3 mx-4 mb-3 shrink-0 z-30">
                <div className="bg-surface-card/95 backdrop-blur-xl border border-line-strong rounded-2xl px-3 py-2 flex items-center justify-around shadow-xl">
                  <button type="button" onClick={() => setActiveTab('focus')} aria-label="ADHD Focus Hero" aria-pressed={activeTab === 'focus'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'focus' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <Zap className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setActiveTab('kidroom')} aria-label="Kids World & Den" aria-pressed={activeTab === 'kidroom'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'kidroom' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <DoorOpen className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setActiveTab('scanner')} aria-label="Room Scanner" aria-pressed={activeTab === 'scanner'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'scanner' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <Camera className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setActiveTab('biff')} aria-label="BIFF Tone Check" aria-pressed={activeTab === 'biff'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'biff' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <HeartHandshake className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setActiveTab('dashboard')} aria-label="Bento Dashboard" aria-pressed={activeTab === 'dashboard'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'dashboard' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <LayoutDashboard className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => setActiveTab('hermes')} aria-label="Hermes Copilot" aria-pressed={activeTab === 'hermes'} className={`min-h-8 min-w-8 flex items-center justify-center p-1.5 rounded-xl transition focus-ring ${activeTab === 'hermes' ? 'text-amber-300 bg-amber-500/15' : 'text-ink-muted hover:text-ink-primary'}`}>
                    <Bot className="w-4 h-4" />
                  </button>
                </div>
              </div>

            </div>
          </div>
        ) : (
          /* Tablet / Desktop Browser Mockup */
          <div className="w-full max-w-4xl h-[620px] bg-neutral-900 rounded-3xl p-3 shadow-2xl border border-neutral-800 flex flex-col relative overflow-hidden">
            {/* Window Controls Header */}
            <div className="px-4 py-2.5 flex items-center justify-between border-b border-white/10 bg-neutral-950/90 backdrop-blur-md rounded-t-2xl">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-rose-500" />
                <div className="w-3 h-3 rounded-full bg-amber-500" />
                <div className="w-3 h-3 rounded-full bg-emerald-500" />
                <span className="text-xs font-mono text-neutral-300 ml-2 hidden sm:inline">hotmessexpress.lol · a product of dysfunction junction 🚂</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={batteryMode === 'fried'}
                  onClick={() => setBatteryMode(b => b === 'high' ? 'fried' : 'high')}
                  className={`min-h-8 flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition focus-ring ${
                    batteryMode === 'high'
                      ? 'bg-emerald-500 text-black'
                      : 'bg-rose-500 text-black'
                  }`}
                >
                  <BatteryCharging className={`w-3.5 h-3.5 ${batteryMode === 'fried' ? 'motion-safe:animate-pulse' : ''}`} />
                  <span>{batteryMode === 'high' ? 'High ⚡ 85%' : 'Fried 🤯 Hot Mess'}</span>
                </button>
              </div>
            </div>

            {/* Desktop Screen Interior */}
            <div className="flex-1 bg-surface-canvas text-ink-primary p-6 overflow-y-auto scrollbar-none rounded-b-2xl border-x border-b border-line-subtle">
              {activeTab === 'focus' && (
                <div className="max-w-xl mx-auto">
                  <FocusMockupContent
                    currentChore={currentChore}
                    completedCount={completedCount}
                    onComplete={handleCompleteChore}
                    onShuffle={handleShuffle}
                  />
                </div>
              )}
              {activeTab === 'kidroom' && (
                <div className="max-w-2xl mx-auto">
                  <KidRoomMockupContent
                    selectedTheme={selectedTheme}
                    onSelectTheme={handleThemeSelect}
                    monsterFed={monsterFed}
                    voiceTranslated={voiceTranslated}
                    onFeedMonster={handleFeedMonster}
                    onVoiceTranslate={handleVoiceTranslate}
                  />
                </div>
              )}
              {activeTab === 'dashboard' && (
                <div className="max-w-3xl mx-auto">
                  <DashboardMockupContent 
                    completedCount={completedCount}
                  />
                </div>
              )}
              {activeTab === 'hermes' && (
                <div className="max-w-2xl mx-auto">
                  <HermesMockupContent
                    hermesActionDone={hermesActionDone}
                    onHermesAction={handleHermesAction}
                  />
                </div>
              )}
              {activeTab === 'scanner' && (
                <div className="max-w-2xl mx-auto">
                  <ScannerMockupContent
                    scannerActionDone={scannerActionDone}
                    onScannerAdd={handleScannerAdd}
                  />
                </div>
              )}
              {activeTab === 'biff' && (
                <div className="max-w-2xl mx-auto">
                  <BiffMockupContent
                    biffCopied={biffCopied}
                    onCopyBiff={handleCopyBiff}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* =========================================================================
   MOCKUP VIEW: ADHD Focus Hero ("ONE THING RIGHT NOW")
   ========================================================================= */
function FocusMockupContent({ 
  currentChore, 
  completedCount, 
  onComplete, 
  onShuffle 
}: { 
  currentChore: typeof CHORE_SAMPLES[0]; 
  completedCount: number; 
  onComplete: (e: React.MouseEvent) => void; 
  onShuffle: () => void; 
}) {
  const chaosPct = Math.min(100, Math.round((completedCount / (completedCount + 4)) * 100));

  return (
    <div className="space-y-4">
      {/* Chaos Meter */}
      <div className="bg-surface-card border border-line-subtle rounded-2xl p-3.5 shadow-sm">
        <div className="flex justify-between items-center text-xs mb-2">
          <span className="text-ink-secondary font-semibold flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-300" /> Chaos Tamer
          </span>
          <span className="text-emerald-300 font-bold tabular-nums">
            {chaosPct}% Tamed ({completedCount} done)
          </span>
        </div>
        <div className="h-2 w-full bg-surface-subtle rounded-full overflow-hidden p-0.5">
          <div 
            className="h-full bg-gradient-to-r from-amber-500 via-emerald-500 to-teal-500 rounded-full transition-all duration-500"
            style={{ width: `${chaosPct}%` }}
          />
        </div>
      </div>

      {/* ONE THING RIGHT NOW HERO */}
      <div className="bg-surface-card border border-amber-500/40 rounded-3xl p-5 shadow-md relative overflow-hidden">
        <div className="flex items-center justify-between mb-3 gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] font-bold uppercase tracking-wider border border-amber-500/30">
            <Zap className="w-3 h-3 fill-current" /> One Thing Right Now
          </span>
          <span className="text-xs font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full shrink-0">
            +{currentChore.points} pts
          </span>
        </div>

        <h3 className="text-base sm:text-lg font-extrabold text-ink-primary leading-snug mb-1.5 font-display">
          {currentChore.title}
        </h3>

        <div className="flex items-center gap-3 text-xs text-ink-muted mb-5">
          <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> ~{currentChore.time}</span>
          <span>·</span>
          <span>Room: {currentChore.room}</span>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onComplete}
            className="min-h-10 col-span-2 bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs py-3 rounded-xl transition shadow-sm active:scale-95 flex items-center justify-center gap-2 focus-ring"
          >
            <Check className="w-4 h-4" /> Done! (+{currentChore.points} pts)
          </button>
          <button
            type="button"
            onClick={onShuffle}
            className="min-h-9 bg-surface-subtle hover:bg-surface-elevated text-ink-primary font-semibold text-xs py-2.5 rounded-xl border border-line-strong transition active:scale-95 flex items-center justify-center gap-1.5 focus-ring"
          >
            <Shuffle className="w-3.5 h-3.5" /> Shuffle
          </button>
          <button
            type="button"
            className="min-h-9 bg-surface-subtle hover:bg-surface-elevated text-amber-300 font-semibold text-xs py-2.5 rounded-xl border border-line-strong transition active:scale-95 flex items-center justify-center gap-1.5 focus-ring"
          >
            <Clock className="w-3.5 h-3.5" /> 5m Timer
          </button>
        </div>
      </div>

      {/* Muted Queue Items to show single-task reduction */}
      <div className="space-y-2 pt-1">
        <div className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">Upcoming Queue (Locked)</div>
        <div className="bg-surface-card border border-line-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-ink-secondary">Transfer wash to dryer</span>
          <span className="text-[10px] text-ink-muted">Wait for turn</span>
        </div>
        <div className="bg-surface-card border border-line-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-ink-muted">Clear dining table mail</span>
          <span className="text-[10px] text-ink-muted">Wait for turn</span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   MOCKUP VIEW: Bento Grid Dashboard
   ========================================================================= */
function DashboardMockupContent({ completedCount: _completedCount }: { completedCount: number }) {
  return (
    <div className="space-y-3.5">
      {/* User Welcome Row */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-ink-muted">Welcome back</div>
          <div className="text-base font-bold text-ink-primary flex items-center gap-1.5">
            Maya <span className="text-xs text-sky-300 font-semibold">👑 Primary Admin</span>
          </div>
        </div>
        <div className="w-9 h-9 rounded-full bg-sky-500 flex items-center justify-center text-sm font-bold text-black shadow-sm">
          M
        </div>
      </div>

      {/* Bento Grid Tiles */}
      <div className="grid grid-cols-2 gap-2.5">
        {/* Brain Battery & Timeline Tile */}
        <div className="bg-surface-card border border-line-subtle rounded-2xl p-3.5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-sky-300 text-xs font-semibold gap-1">
            <Clock className="w-4 h-4 shrink-0" />
            <span className="text-[10px] bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded text-sky-300">4:30 PM Next</span>
          </div>
          <div className="mt-2">
            <div className="text-xs font-bold text-ink-primary truncate">Swim Practice Pick-Up</div>
            <div className="text-[10px] text-ink-muted">Battery: 75% Focused</div>
          </div>
        </div>

        {/* Today's Dinner Tile */}
        <div className="bg-surface-card border border-line-subtle rounded-2xl p-3.5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-sky-300 text-xs font-semibold gap-1">
            <Utensils className="w-4 h-4 shrink-0" />
            <span className="text-[10px] bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded text-sky-300">Tonight</span>
          </div>
          <div className="mt-2">
            <div className="text-xs font-bold text-ink-primary truncate">Crispy Salmon Rice</div>
            <div className="text-[10px] text-ink-muted">25m prep · Pantry synced</div>
          </div>
        </div>

        {/* Pet Feeding Station Tile */}
        <div className="bg-surface-card border border-line-subtle rounded-2xl p-3.5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-emerald-300 text-xs font-semibold gap-1">
            <PawPrint className="w-4 h-4 shrink-0" />
            <span className="text-[10px] text-emerald-300">Fed 8:15 AM</span>
          </div>
          <div className="mt-2">
            <div className="text-xs font-bold text-ink-primary truncate">Who Fed Bruno?</div>
            <div className="text-[10px] text-ink-muted">Leo fed breakfast · Dinner 5:30</div>
          </div>
        </div>

        {/* Popup Bulletin Board Note Tile */}
        <div className="bg-surface-card border border-line-subtle rounded-2xl p-3.5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-amber-300 text-xs font-semibold gap-1">
            <span>📌 Bulletin</span>
            <span className="text-[10px] text-amber-300 font-bold">Pinned</span>
          </div>
          <div className="mt-2">
            <div className="text-xs font-bold text-ink-primary truncate">Permission Slip Due</div>
            <div className="text-[10px] text-ink-muted">Friday field trip signed</div>
          </div>
        </div>
      </div>

      {/* Household Roster Status */}
      <div className="bg-surface-card border border-line-subtle rounded-2xl p-3 space-y-2 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">Live Household Status</div>
          <span className="text-[10px] font-mono text-sky-300 bg-sky-500/15 px-2 py-0.5 rounded-full border border-sky-500/30">Triad Fusion</span>
        </div>
        <div className="flex items-center justify-between text-xs py-1">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-sky-500/15 flex items-center justify-center text-xs">🧘</div>
            <span className="text-ink-primary font-medium">Maya</span>
          </div>
          <span className="text-sky-300 text-[11px] bg-sky-500/15 px-2 py-0.5 rounded-full">Focused (Dishwasher)</span>
        </div>
        <div className="flex items-center justify-between text-xs py-1">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-blue-500/15 flex items-center justify-center text-xs">🛠️</div>
            <span className="text-ink-primary font-medium">David</span>
          </div>
          <span className="text-ink-secondary text-[11px] bg-surface-subtle border border-line-subtle px-2 py-0.5 rounded-full">Grocery Run (4 items)</span>
        </div>
        <div className="flex items-center justify-between text-xs py-1">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-indigo-500/15 flex items-center justify-center text-xs">🚀</div>
            <span className="text-ink-primary font-medium">Leo</span>
          </div>
          <span className="text-sky-300 text-[11px] bg-sky-500/15 px-2 py-0.5 rounded-full">Math Done (+40 pts)</span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   MOCKUP VIEW: Hermes AI Copilot
   ========================================================================= */
function HermesMockupContent({ 
  hermesActionDone, 
  onHermesAction 
}: { 
  hermesActionDone: boolean; 
  onHermesAction: (e: React.MouseEvent) => void; 
}) {
  return (
    <div className="space-y-3">
      {/* Hermes Status Bar */}
      <div className="flex items-center justify-between bg-surface-card border border-amber-500/30 rounded-2xl px-3.5 py-2 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-ink-primary">Hermes</div>
            <div className="text-[10px] text-ink-muted font-mono">Sample reply · nothing is sent</div>
          </div>
        </div>
        <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-500 motion-safe:animate-ping" />
      </div>

      {/* Chat Messages */}
      <div className="space-y-2.5 text-xs">
        {/* User Message */}
        <div className="flex justify-end">
          <div className="bg-amber-500 text-black font-semibold px-3.5 py-2.5 rounded-2xl rounded-tr-sm max-w-[82%] shadow-sm">
            Hey Hermes, dinner is cooked! What's left before our 8:00 family movie night?
          </div>
        </div>

        {/* Hermes Response */}
        <div className="flex justify-start">
          <div className="bg-surface-card border border-line-strong text-ink-secondary px-3.5 py-3 rounded-2xl rounded-tl-sm max-w-[90%] shadow-sm space-y-2">
            <p className="text-ink-primary">Two things are still open before 8:00. I have not changed the pantry or the lights.</p>
            <p className="font-semibold text-amber-300">Still on the list:</p>
            <div className="bg-surface-subtle p-2 rounded-xl border border-line-subtle space-y-1 text-ink-primary">
              <div>1. Wipe the counter</div>
              <div>2. Start the dishwasher, if you want</div>
            </div>
            <p className="text-ink-muted">I can ask Home Assistant to turn on the living room lights. You would confirm that in the app.</p>
          </div>
        </div>
      </div>

      {/* Action Pills */}
      <div className="space-y-1.5 pt-1">
        <div className="text-[10px] font-bold text-ink-muted uppercase tracking-wider">Suggested Actions</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onHermesAction}
            className="min-h-9 flex items-center gap-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-medium px-3 py-1.5 rounded-xl transition active:scale-95 focus-ring"
          >
            {hermesActionDone ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Sparkles className="w-3.5 h-3.5" />}
            {hermesActionDone ? 'Sample only — lights unchanged' : 'Turn on living room lights'}
          </button>
          <button
            type="button"
            className="min-h-9 bg-surface-card border border-line-strong text-ink-primary text-xs px-3 py-1.5 rounded-xl transition hover:bg-surface-subtle focus-ring"
          >
            🛒 Add Microwave Popcorn
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   MOCKUP VIEW: sample chore scan. The app asks you to save suggestions.
   ========================================================================= */
function ScannerMockupContent({ 
  scannerActionDone, 
  onScannerAdd 
}: { 
  scannerActionDone: boolean; 
  onScannerAdd: (e: React.MouseEvent) => void; 
}) {
  return (
    <div className="space-y-3">
      {/* Simulated Camera Viewfinder (always-dark) */}
      <div className="w-full h-56 rounded-2xl bg-neutral-950 border border-line-strong relative overflow-hidden flex flex-col justify-between p-3 shadow-inner">
        {/* AR Scan Line */}
        <div aria-hidden="true" className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-sky-400 to-transparent motion-safe:animate-pulse top-1/2 -translate-y-1/2 opacity-80" />

        {/* Viewfinder Reticles */}
        <div className="flex justify-between items-center z-10 gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-black bg-sky-500 px-2 py-0.5 rounded-full">
            <ScanLine className="w-3 h-3 motion-safe:animate-spin" /> SAMPLE SCAN
          </span>
          <span className="text-[10px] text-neutral-200 font-mono">LIVING ROOM · 3 DETECTED</span>
        </div>

        {/* AR Bounding Box Overlays */}
        <div className="absolute top-12 left-6 border border-sky-400 bg-black/60 rounded-lg p-1.5 text-[10px] text-white shadow-md">
          ☕ Mugs on the table
        </div>
        <div className="absolute bottom-14 right-6 border border-amber-400 bg-black/60 rounded-lg p-1.5 text-[10px] text-white shadow-md">
          🛋️ Pillows out of place
        </div>

        {/* Viewfinder Bottom Status */}
        <div className="z-10 flex justify-between items-center text-[10px] text-neutral-200 bg-black/75 backdrop-blur-md px-2.5 py-1 rounded-lg border border-white/15">
          <span>Est. tidy time: 4 mins</span>
          <span className="text-white font-medium">Not saved yet</span>
        </div>
      </div>

      {/* Detected Results Card */}
      <div className="bg-surface-card border border-sky-500/30 rounded-2xl p-3.5 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-sky-300" /> 2 Quick Wins Identified
          </span>
          <span className="text-[10px] text-ink-muted">You choose what to save</span>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between items-center bg-surface-subtle p-2 rounded-xl border border-line-subtle">
            <span className="text-ink-primary">Move mugs to kitchen sink</span>
            <span className="text-sky-300 font-bold">Suggestion</span>
          </div>
          <div className="flex justify-between items-center bg-surface-subtle p-2 rounded-xl border border-line-subtle">
            <span className="text-ink-primary">Straighten couch pillows</span>
            <span className="text-sky-300 font-bold">Suggestion</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onScannerAdd}
          className="min-h-10 w-full bg-sky-500 hover:bg-sky-400 text-black font-black text-xs py-2.5 rounded-xl transition shadow-sm active:scale-95 flex items-center justify-center gap-1.5 focus-ring"
        >
          {scannerActionDone ? <Check className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
          {scannerActionDone ? 'Sample only — nothing saved' : 'Save both to the chore list'}
        </button>
      </div>
    </div>
  );
}

/* =========================================================================
   MOCKUP VIEW: Hermes BIFF Tone Check & Conflict Shield
   ========================================================================= */
function BiffMockupContent({
  biffCopied,
  onCopyBiff,
}: {
  biffCopied: boolean;
  onCopyBiff: (e: React.MouseEvent) => void;
}) {
  return (
    <div className="space-y-3">
      {/* Hermes BIFF Badge */}
      <div className="flex items-center justify-between bg-surface-card border border-rose-500/30 rounded-2xl px-3.5 py-2 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-300">
            <HeartHandshake className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-ink-primary">Hermes BIFF Tone Check</div>
            <div className="text-[10px] text-ink-muted font-mono">Brief · Informative · Friendly · Firm</div>
          </div>
        </div>
        <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-full shrink-0">
          Conflict Shield
        </span>
      </div>

      {/* Raw Draft Card */}
      <div className="bg-surface-card border border-rose-500/30 rounded-2xl p-3 space-y-1.5 shadow-sm">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-rose-300 flex items-center gap-1">
            <span>⚠️</span> Emotionally charged draft:
          </span>
          <span className="text-ink-muted text-[10px]">Unsent draft</span>
        </div>
        <p className="text-xs text-ink-secondary italic bg-surface-subtle p-2.5 rounded-xl border border-line-subtle">
          "You're late picking him up again. Don't bother showing up unless you can actually stick to the custody agreement."
        </p>
        <div className="flex items-center gap-1.5 text-[10px] text-amber-300 pt-0.5">
          <span>💡</span> Hermes flagged: accusatory tone, ultimatum, escalates tension.
        </div>
      </div>

      {/* BIFF De-escalated Polish */}
      <div className="bg-surface-card border border-emerald-500/35 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> BIFF Polish (Calm & Clear)
          </span>
          <span className="text-[10px] text-emerald-300 font-mono">0 drama</span>
        </div>
        <p className="text-xs text-ink-primary font-medium bg-surface-subtle p-3 rounded-xl border border-emerald-500/25 leading-relaxed">
          "Hi Mark. Checking in on today's 4:00 PM transition. Please let me know your ETA when you have a moment so Leo knows when to expect you. Thanks!"
        </p>
        <button
          type="button"
          onClick={onCopyBiff}
          className="min-h-10 w-full bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs py-2.5 rounded-xl transition shadow-sm active:scale-95 flex items-center justify-center gap-1.5 focus-ring"
        >
          {biffCopied ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
          {biffCopied ? 'Copied to clipboard!' : 'Use BIFF Polish'}
        </button>
      </div>

      <div className="text-[10px] text-ink-muted text-center">
        HotMessExpress never sends messages directly. You copy or edit, keeping full control.
      </div>
    </div>
  );
}

/* =========================================================================
   MOCKUP VIEW: Kid Room & Sealed Private Journal
   ========================================================================= */
function KidRoomMockupContent({
  selectedTheme,
  onSelectTheme,
  monsterFed,
  voiceTranslated,
  onFeedMonster,
  onVoiceTranslate,
}: {
  selectedTheme: 'glitter' | 'night-market' | 'orbit';
  onSelectTheme: (theme: 'glitter' | 'night-market' | 'orbit', e: React.MouseEvent) => void;
  monsterFed: boolean;
  voiceTranslated: boolean;
  onFeedMonster: (e: React.MouseEvent) => void;
  onVoiceTranslate: (e: React.MouseEvent) => void;
}) {
  const themeStyles = {
    glitter: {
      bg: 'from-[#3b0764] via-[#500724] to-[#0f172a] border-white/20',
      name: 'Glitter Pop',
    },
    'night-market': {
      bg: 'from-[#083344] via-[#0f172a] to-[#022c22] border-white/20',
      name: 'Night Market',
    },
    orbit: {
      bg: 'from-[#1e1b4b] via-[#172554] to-[#0f172a] border-white/20',
      name: 'Orbit Space',
    },
  }[selectedTheme];

  return (
    <div className="space-y-3">
      {/* Kid Profile Header (explicit dark custom room theme) */}
      <div className={`p-4 rounded-2xl bg-gradient-to-br ${themeStyles.bg} border shadow-lg space-y-3 transition-colors duration-500 text-white`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-black/35 backdrop-blur-md border border-white/25 flex items-center justify-center text-2xl shadow-inner">
              🎧
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
                Leo's Room <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-black/40 border border-white/25 text-white">{themeStyles.name}</span>
              </div>
              <div className="text-[11px] text-white/80 flex items-center gap-2 mt-0.5">
                <span>⚡ Mood: Hyped</span>
                <span>·</span>
                <span className="truncate max-w-[120px]">🎵 Daft Punk</span>
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs font-bold text-white">120 pts</div>
            <div className="text-[10px] text-white/75">chores balance</div>
          </div>
        </div>

        {/* Theme Picker Pills */}
        <div className="pt-1">
          <div className="text-[10px] uppercase font-bold text-white/80 tracking-wider mb-1.5 flex items-center justify-between">
            <span>Unlock Theme with Points</span>
            <span className="text-white font-normal">Tap to switch</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['glitter', 'night-market', 'orbit'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={selectedTheme === t}
                onClick={(e) => onSelectTheme(t, e)}
                className={`min-h-8 px-2 py-1.5 rounded-xl text-[11px] border transition active:scale-95 text-center focus-ring ${
                  selectedTheme === t
                    ? 'bg-white border-white text-black font-bold shadow-md'
                    : 'bg-black/40 border-white/25 text-white/85 font-semibold hover:bg-black/60'
                }`}
              >
                {t === 'glitter' ? '✨ Glitter' : t === 'night-market' ? '🏮 Neon' : '🪐 Orbit'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Kids World Monster Den Companion Card */}
      <div className="bg-surface-card border border-violet-500/30 rounded-2xl p-3.5 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-lg">
              👾
            </div>
            <div>
              <span className="text-xs font-bold text-ink-primary block">Grumble · Moss Monster</span>
              <span className="text-[10px] text-violet-300 font-mono">Level 4 · Mood: Cozy 💖</span>
            </div>
          </div>
          <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full shrink-0">
            Active Companion
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-[11px] text-center">
          <div className="bg-surface-subtle p-2 rounded-xl border border-line-subtle">
            <div className="text-ink-muted text-[9px] uppercase font-bold">Affection</div>
            <div className="text-rose-300 font-bold mt-0.5">💖 96%</div>
          </div>
          <div className="bg-surface-subtle p-2 rounded-xl border border-line-subtle">
            <div className="text-ink-muted text-[9px] uppercase font-bold">Hunger</div>
            <div className={`font-bold mt-0.5 ${monsterFed ? 'text-emerald-300' : 'text-amber-300'}`}>
              {monsterFed ? '🍗 Full' : '🥪 Snack Ready'}
            </div>
          </div>
          <div className="bg-surface-subtle p-2 rounded-xl border border-line-subtle">
            <div className="text-ink-muted text-[9px] uppercase font-bold">Bedtime</div>
            <div className="text-indigo-300 font-bold mt-0.5 flex items-center justify-center gap-1">
              <Moon className="w-3 h-3" /> Ready
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onFeedMonster}
          disabled={monsterFed}
          className={`min-h-9 w-full bg-violet-500 text-black font-black text-xs py-2 rounded-xl transition shadow-sm flex items-center justify-center gap-1.5 focus-ring ${
            monsterFed ? 'opacity-80 cursor-default' : 'hover:bg-violet-400 active:scale-95'
          }`}
        >
          {monsterFed ? <Check className="w-3.5 h-3.5 text-black" /> : <Sparkles className="w-3.5 h-3.5" />}
          {monsterFed ? 'Sample preview — Grumble is happy! 🥪' : 'Feed Grumble a snack (+15 chore pts)'}
        </button>
      </div>

      {/* Voice Hermes Pocket Translator Card */}
      <div className="bg-surface-card border border-sky-500/30 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
              <Mic className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-ink-primary">Voice Hermes Pocket Translator</div>
              <div className="text-[10px] text-ink-muted font-mono">Parental Controls · Private Audio Helper</div>
            </div>
          </div>
          <span className="text-[10px] text-sky-300 bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 rounded-full font-bold shrink-0">
            Mic Ready
          </span>
        </div>

        <button
          type="button"
          onClick={onVoiceTranslate}
          aria-expanded={voiceTranslated}
          className="w-full text-left bg-surface-subtle hover:bg-surface-elevated border border-line-strong rounded-xl p-2.5 transition active:scale-[0.99] space-y-1.5 block focus-ring"
        >
          <span className="flex items-center justify-between text-[11px] text-ink-secondary">
            <span className="flex items-center gap-1.5 font-semibold text-sky-300">
              <Volume2 className="w-3.5 h-3.5" /> Leo asked:
            </span>
            <span className="text-[10px] text-ink-muted">{voiceTranslated ? 'Tap to close' : 'Tap to preview sample'}</span>
          </span>
          <span className="text-xs text-ink-primary italic block">
            “How do I tell Dad I want to practice soccer today without him getting stressed?”
          </span>
        </button>

        {voiceTranslated && (
          <div aria-live="polite" className="bg-sky-500/15 border border-sky-500/30 rounded-xl p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10px] text-sky-300 font-bold uppercase tracking-wider">
              <span>Hermes Voice Response</span>
              <span className="flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="w-3 h-3" /> Sample audio preview
              </span>
            </div>
            <p className="text-xs text-ink-primary">
              “Try saying: ‘Hey Dad, can we kick the soccer ball at the park for 15 minutes before dinner?’ Giving an exact time keeps it calm and doable!”
            </p>
          </div>
        )}
      </div>

      {/* Real-Time Pet Feeding Station Card */}
      <div className="bg-surface-card border border-emerald-500/30 rounded-2xl p-3.5 space-y-2 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300">
              <PawPrint className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-ink-primary">“Who Fed the Dog?” Pet Station</div>
              <div className="text-[10px] text-ink-muted font-mono">Cross-Home Meal Sync</div>
            </div>
          </div>
          <span className="text-[10px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold shrink-0">
            All Pets Free
          </span>
        </div>

        <div className="bg-surface-subtle border border-line-subtle rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-base shrink-0">🐕</span>
            <div className="min-w-0">
              <span className="font-bold text-ink-primary block truncate">Bruno (Golden Retriever)</span>
              <span className="text-[11px] text-ink-muted">Breakfast fed by Leo at 8:15 AM</span>
            </div>
          </div>
          <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full shrink-0">
            Dinner due 5:30 PM
          </span>
        </div>
      </div>

      {/* Sealed Private Journal Preview Card */}
      <div className="bg-surface-card border border-violet-500/30 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-violet-300" /> Sealed Private Journal
          </span>
          <span className="text-[10px] font-mono text-violet-300 bg-violet-500/15 border border-violet-500/30 px-2 py-0.5 rounded-full shrink-0">
            Device-Only Lock
          </span>
        </div>
        <p className="text-xs text-ink-secondary leading-relaxed bg-surface-subtle p-2.5 rounded-xl border border-line-subtle italic">
          "Scored a goal at recess today! Finished my math homework early so I can unlock the Orbit room theme tonight..."
        </p>
        <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted pt-0.5 flex-wrap">
          <span className="text-emerald-300 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Stored on Leo's phone only
          </span>
          <span className="text-rose-300">Parents cannot see entries</span>
        </div>
      </div>
    </div>
  );
}
