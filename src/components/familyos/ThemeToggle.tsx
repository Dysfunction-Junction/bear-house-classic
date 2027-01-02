import React from 'react';
import { Sun, Moon, Laptop } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';

// Personal preference, not household config — every member sees their own
// choice on their own device (theme is stored in localStorage per browser/
// app install, not synced via family_data).
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const options: { id: 'light' | 'dark' | 'system'; label: string; icon: typeof Sun }[] = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
    { id: 'system', label: 'Auto', icon: Laptop },
  ];

  return (
    <div className="rounded-xl border border-line-subtle bg-surface-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-surface-header/80 border-b border-line-subtle">
        <Sun className="w-4 h-4 text-amber-300" />
        <span className="font-semibold text-ink-primary text-sm">Appearance</span>
        <span className="ml-auto text-xs text-ink-muted">this device</span>
      </div>
      <div className="px-4 py-3">
        <div className="grid grid-cols-3 gap-2">
          {options.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTheme(id)}
              className={`flex min-h-11 flex-col items-center justify-center gap-1.5 text-sm rounded-lg py-2.5 transition-colors ${
                theme === id
                  ? 'bg-amber-500 text-black font-semibold'
                  : 'bg-surface-subtle/60 border border-line-subtle text-ink-secondary hover:border-line-strong hover:text-ink-primary'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-muted mt-3">
          "Auto" follows your device's system setting and switches automatically.
        </p>
      </div>
    </div>
  );
}
