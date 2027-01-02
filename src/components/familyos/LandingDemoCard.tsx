import { useEffect, useState } from 'react';
import { Paintbrush, Check } from 'lucide-react';
import { triggerConfetti } from '@/lib/confetti';

const STEPS = ['Move small stuff out of the way', 'Take out the recycling', 'Wipe down the counters'];

export default function LandingDemoCard() {
  const [demoStep, setDemoStep] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setDemoStep((s) => {
        const next = (s + 1) % 5;
        if (next === 4) {
          triggerConfetti(undefined, undefined, 30);
        }
        return next;
      });
    }, 1400);
    return () => clearInterval(id);
  }, []);

  const checkedCount = Math.min(demoStep, STEPS.length);
  const pct = Math.round((checkedCount / STEPS.length) * 100);
  const celebrate = demoStep === 4;

  return (
    <div className="bg-surface-card border border-line-subtle rounded-3xl p-6 sm:p-8 relative overflow-hidden shadow-lg text-ink-primary">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0 bg-gradient-to-tr from-violet-500 to-rose-500 shadow-sm">
          <Paintbrush className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-base sm:text-lg text-ink-primary">
            Kitchen reset
          </div>
          <div className="h-1.5 rounded-full bg-surface-subtle overflow-hidden mt-1.5 w-full">
            <div
              className="h-full rounded-full transition-all duration-500 ease-out motion-reduce:transition-none bg-gradient-to-r from-violet-500 to-rose-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <div className="text-xs font-bold px-3 py-1 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
          +45 pts
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        {STEPS.map((label, i) => {
          const done = checkedCount > i;
          const active = checkedCount === i;
          return (
            <div
              key={label}
              className={`flex items-center gap-3 px-4 py-3 rounded-2xl border transition-all duration-300 motion-reduce:transition-none ${
                active
                  ? 'bg-surface-subtle border-2 border-rose-500/60 shadow-sm'
                  : done
                  ? 'bg-surface-subtle/60 border-emerald-500/30'
                  : 'bg-surface-subtle/40 border-line-subtle opacity-75'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-xs font-bold transition-all ${
                  done
                    ? 'bg-emerald-500 text-black shadow-sm'
                    : 'border-2 border-line-strong'
                }`}
              >
                {done ? '✓' : null}
              </div>
              <div
                className={`text-sm font-semibold transition-all ${
                  done ? 'line-through text-ink-muted' : 'text-ink-primary'
                }`}
              >
                {label}
              </div>
            </div>
          );
        })}
      </div>

      {celebrate && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-card/95 backdrop-blur-md">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-black bg-emerald-500 shadow-lg">
            <Check className="w-8 h-8 stroke-[3]" />
          </div>
          <div className="font-display font-black text-xl text-ink-primary">
            Nice work! +45 points
          </div>
          <div className="text-xs text-emerald-300 font-semibold">
            Streak now at 8 days 🔥
          </div>
        </div>
      )}
    </div>
  );
}
