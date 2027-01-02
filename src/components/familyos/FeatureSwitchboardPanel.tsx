import React from 'react';
import { ToggleLeft, ToggleRight, RotateCcw, Sliders, Sparkles } from 'lucide-react';
import { useFeatureFlags, FEATURE_FLAG_METAS, type FeatureCategory, type FeatureFlagKey } from '@/lib/featureFlags';

const CATEGORIES: FeatureCategory[] = [
  'Daily Rhythm',
  'Household Engagement',
  'Smart Tools',
  'Co-Parenting',
];

export function FeatureSwitchboardPanel() {
  const { flags, setFlag, resetFlags } = useFeatureFlags();

  const handleToggle = (key: FeatureFlagKey) => {
    setFlag(key, !flags[key]);
  };

  return (
    <div className="space-y-6">
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-indigo-500/15 text-indigo-300">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold font-display text-ink-primary text-base flex items-center gap-2 flex-wrap">
              Feature Switchboard
              <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-normal">
                Live Sync
              </span>
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Safely enable or disable modular household features. Changes sync immediately across all family devices.
            </p>
          </div>
        </div>

        <button
          onClick={resetFlags}
          title="Reset all feature flags to recommended defaults"
          className="min-h-9 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-surface-subtle border border-line-strong text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary transition focus-ring"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      {/* Categories & Toggles */}
      <div className="space-y-6">
        {CATEGORIES.map((cat) => {
          const categoryMetas = FEATURE_FLAG_METAS.filter((m) => m.category === cat);
          if (categoryMetas.length === 0) return null;

          return (
            <div key={cat} className="rounded-xl border border-line-subtle overflow-hidden bg-surface-card">
              <div className="px-4 py-2.5 bg-surface-subtle border-b border-line-subtle flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{cat}</span>
                  {cat === 'Co-Parenting' && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">
                      Optional Add-On
                    </span>
                  )}
                </div>
                <span className="text-xs text-ink-muted">
                  {categoryMetas.filter((m) => flags[m.key]).length}/{categoryMetas.length} active
                </span>
              </div>

              <div className="divide-y divide-line-subtle">
                {categoryMetas.map((meta) => {
                  const isEnabled = !!flags[meta.key];

                  return (
                    <div
                      key={meta.key}
                      role="switch"
                      aria-checked={isEnabled}
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleToggle(meta.key); } }}
                      onClick={() => handleToggle(meta.key)}
                      className="flex items-center justify-between p-4 cursor-pointer transition hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500"
                    >
                      <div className="pr-4 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-ink-primary">{meta.label}</span>
                          {isEnabled ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                              ENABLED
                            </span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-subtle text-ink-muted border border-line-subtle font-mono">
                              OFF
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-muted leading-normal">{meta.description}</p>
                      </div>

                      <div className="flex-shrink-0">
                        {isEnabled ? (
                          <ToggleRight className="w-8 h-8 text-indigo-300 transition" />
                        ) : (
                          <ToggleLeft className="w-8 h-8 text-ink-muted transition" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
