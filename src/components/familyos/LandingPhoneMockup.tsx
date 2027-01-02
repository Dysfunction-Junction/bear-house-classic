export default function LandingPhoneMockup() {
  return (
    <div className="w-[320px] rounded-[44px] p-3 shadow-2xl bg-neutral-900 border-4 border-neutral-800 ring-1 ring-black/15 dark:ring-white/15">
      <div className="rounded-[32px] overflow-hidden bg-surface-canvas border border-line-subtle text-ink-primary">
        <div className="bg-surface-header px-[18px] pt-[18px] pb-[16px] border-b border-line-subtle">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <div className="font-display font-bold text-xl text-ink-primary">Hey Maya</div>
              <div className="text-xs text-ink-muted mt-0.5">
                The Hebert House
              </div>
            </div>
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-black bg-amber-500 shadow-sm">
              M
            </div>
          </div>
          <div className="rounded-2xl px-3.5 py-3 bg-surface-subtle border border-line-subtle">
            <div className="flex justify-between mb-2 text-xs">
              <span className="text-ink-secondary font-semibold">Today's chaos tamed</span>
              <span className="text-emerald-300 font-bold">2/3 done</span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden bg-surface-card border border-line-subtle">
              <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-500 motion-reduce:transition-none" style={{ width: '67%' }} />
            </div>
          </div>
        </div>
        <div className="p-4 flex flex-col gap-2.5">
          <div className="flex gap-2">
            <div className="flex-1 rounded-2xl p-3 bg-surface-card border border-line-subtle shadow-sm">
              <div className="font-display text-[22px] font-extrabold text-emerald-300 tabular-nums">
                240
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Points
              </div>
            </div>
            <div className="flex-1 rounded-2xl p-3 bg-surface-card border border-line-subtle shadow-sm">
              <div className="font-display text-[22px] font-extrabold text-amber-300 tabular-nums">
                7d
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Streak 🔥
              </div>
            </div>
          </div>
          <div className="font-display font-bold text-xs uppercase tracking-wider text-ink-muted mt-1">
            Focus Spotlight
          </div>
          <div className="bg-surface-subtle rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 border border-emerald-500/30">
            <div className="w-5 h-5 rounded-full flex items-center justify-center text-black font-bold text-[10px] shrink-0 bg-emerald-500">
              ✓
            </div>
            <div className="flex-1 text-[13px] font-medium line-through text-ink-muted">
              Bank synced this morning
            </div>
            <div className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              done
            </div>
          </div>
          <div className="bg-surface-card rounded-2xl px-3.5 py-3 flex items-center gap-2.5 border border-amber-500/40 shadow-sm">
            <div className="w-5 h-5 rounded-full shrink-0 border-2 border-amber-500 bg-amber-500/15" />
            <div className="flex-1 text-[13px] font-bold text-ink-primary">
              Take out recycling
            </div>
            <div className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
              +30 pts
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
