import React, { useState } from 'react';
import { X, Sparkles, BatteryCharging } from 'lucide-react';
import { getBrainBattery, setBrainBattery, BATTERY_LEVELS, type BatteryLevel } from '@/lib/brainBattery';
import { triggerConfetti } from '@/lib/confetti';

interface BrainBatteryModalProps {
  open: boolean;
  onClose: () => void;
}

export const BrainBatteryModal: React.FC<BrainBatteryModalProps> = ({ open, onClose }) => {
  const [current, setCurrent] = useState<BatteryLevel>(() => getBrainBattery());

  if (!open) return null;

  const handleSelect = (lvl: BatteryLevel) => {
    setCurrent(lvl);
    setBrainBattery(lvl);
    if (lvl === 'high') {
      triggerConfetti(window.innerWidth / 2, window.innerHeight * 0.45, 40);
    }
  };

  const activeCfg = BATTERY_LEVELS[current];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-surface-card border border-line-strong rounded-2xl shadow-2xl p-6 relative overflow-hidden">
        {/* Subtle glow orb behind modal */}
        <div className={`absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-gradient-to-b ${activeCfg.bgGlow} blur-3xl pointer-events-none transition-all duration-500`} />

        <div className="flex items-center justify-between relative z-10 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <BatteryCharging className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink-primary flex items-center gap-1.5 font-display">
                Brain Battery <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              </h3>
              <p className="text-xs text-ink-muted">What's your executive bandwidth right now?</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="min-h-11 min-w-11 rounded-full bg-surface-subtle/60 hover:bg-surface-subtle flex items-center justify-center text-ink-muted hover:text-ink-primary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Battery selector cards */}
        <div className="grid grid-cols-2 gap-3 relative z-10 mb-5">
          {(Object.keys(BATTERY_LEVELS) as BatteryLevel[]).map((key) => {
            const item = BATTERY_LEVELS[key];
            const isSelected = current === key;
            return (
              <button
                key={key}
                onClick={() => handleSelect(key)}
                className={`p-3.5 rounded-2xl border text-left transition-colors duration-200 relative group ${
                  isSelected
                    ? `${item.badgeClass} ring-2 ring-amber-400/50 shadow-sm`
                    : 'bg-surface-subtle/60 border-line-subtle hover:bg-surface-subtle hover:border-line-strong text-ink-secondary'
                }`}
              >
                <div className="text-2xl mb-1.5">{item.emoji}</div>
                <div className="font-bold text-sm text-ink-primary">{item.label}</div>
                <div className="text-[11px] text-ink-secondary line-clamp-1">{item.tagline}</div>
              </button>
            );
          })}
        </div>

        {/* ADHD Coaching Tip */}
        <div className="relative z-10 p-4 rounded-2xl bg-surface-subtle/60 border border-line-subtle text-xs text-ink-secondary space-y-1 mb-5">
          <div className="font-semibold text-amber-300 flex items-center gap-1">
            <span>{activeCfg.emoji}</span> Coach Hermes says:
          </div>
          <p className="leading-relaxed text-ink-secondary">{activeCfg.tip}</p>
        </div>

        <button
          onClick={onClose}
          className="min-h-11 w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm shadow-sm transition active:scale-[0.98]"
        >
          Got it, let's roll
        </button>
      </div>
    </div>
  );
};

export default BrainBatteryModal;
