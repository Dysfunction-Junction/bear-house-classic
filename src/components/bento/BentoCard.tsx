import React, { useRef } from 'react';
import { Maximize2 } from 'lucide-react';
import { type BentoModuleId, validateTriadScopeAccess } from '@/lib/triadFusion';
import { useBentoGrid } from './BentoGridContext';

export interface BentoCardProps {
  id: BentoModuleId;
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  accentColor?: 'titanium' | 'cyan' | 'amber' | 'emerald' | 'sky' | 'violet' | 'rose' | 'indigo';
  colSpan?: 3 | 4 | 5 | 6 | 7 | 8 | 12;
  rowSpan?: 1 | 2;
  children: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

const ACCENT_STYLES: Record<NonNullable<BentoCardProps['accentColor']>, { hoverBorder: string; iconBg: string; dot: string }> = {
  titanium: {
    hoverBorder: 'hover:border-sky-500/40',
    iconBg: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25',
    dot: 'bg-sky-400',
  },
  cyan: {
    hoverBorder: 'hover:border-sky-500/40',
    iconBg: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25',
    dot: 'bg-sky-400',
  },
  sky: {
    hoverBorder: 'hover:border-sky-500/40',
    iconBg: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25',
    dot: 'bg-sky-400',
  },
  amber: {
    hoverBorder: 'hover:border-amber-500/40',
    iconBg: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/25',
    dot: 'bg-amber-400',
  },
  emerald: {
    hoverBorder: 'hover:border-emerald-500/40',
    iconBg: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25',
    dot: 'bg-emerald-400',
  },
  violet: {
    hoverBorder: 'hover:border-violet-500/40',
    iconBg: 'bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/25',
    dot: 'bg-violet-400',
  },
  rose: {
    hoverBorder: 'hover:border-rose-500/40',
    iconBg: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/25',
    dot: 'bg-rose-400',
  },
  indigo: {
    hoverBorder: 'hover:border-indigo-500/40',
    iconBg: 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/25',
    dot: 'bg-indigo-400',
  },
};

const COL_SPANS: Record<number, string> = {
  3: 'col-span-12 md:col-span-6 lg:col-span-3',
  4: 'col-span-12 md:col-span-6 lg:col-span-4',
  5: 'col-span-12 lg:col-span-5',
  6: 'col-span-12 md:col-span-6 lg:col-span-6',
  7: 'col-span-12 lg:col-span-7',
  8: 'col-span-12 lg:col-span-8',
  12: 'col-span-12',
};

export const BentoCard: React.FC<BentoCardProps> = ({
  id,
  title,
  subtitle,
  icon: Icon,
  accentColor = 'titanium',
  colSpan = 4,
  rowSpan = 1,
  children,
  badge,
  className = '',
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const { expandModule, scope, expandedModule } = useBentoGrid();

  const access = validateTriadScopeAccess(scope, id);
  const isBlocked = !access.allowed;

  const style = ACCENT_STYLES[accentColor] || ACCENT_STYLES.titanium;
  const spanClass = COL_SPANS[colSpan] || 'col-span-12';
  const isCurrentExpanded = expandedModule === id;

  const handleClick = (e: React.MouseEvent) => {
    // Prevent triggering if clicked an interactive child button
    const target = e.target as HTMLElement;
    if (target.closest('button:not([data-bento-card-trigger]), input, a, select')) {
      return;
    }

    if (isBlocked) return;
    expandModule(id, cardRef.current);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!isBlocked) expandModule(id, cardRef.current);
    }
  };

  if (isBlocked) {
    return null; // Strict Triad role separation: do not render unauthorized cards
  }

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      data-bento-card-trigger
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      aria-label={`Open ${title} module`}
      aria-expanded={isCurrentExpanded}
      className={`
        @container bento-card relative group min-w-0 break-words flex flex-col justify-between
        rounded-2xl p-4 sm:p-6
        bg-surface-card hover:bg-surface-header
        border border-line-subtle ${style.hoverBorder}
        shadow-sm hover:shadow-md
        transition-colors duration-200
        cursor-pointer select-none
        outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas
        ${rowSpan === 2 ? 'min-h-[380px]' : 'min-h-[220px]'}
        ${spanClass}
        ${className}
      `}
    >
      {/* Card Header: Icon, Titles, Badges, Expand Affordance */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4 relative z-10">
        <div className="flex basis-full sm:basis-48 flex-1 items-start gap-3 min-w-0">
          <div className={`p-2.5 rounded-2xl ${style.iconBg} flex-shrink-0 group-hover:scale-105 transition-transform`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-ink-primary font-display font-semibold text-base sm:text-lg leading-snug tracking-tight break-words">
              {title}
            </h3>
            {subtitle && (
              <p className="text-ink-secondary text-xs leading-relaxed mt-1">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2">
          {badge}
          <div
            title="Expand inline (ESC to close)"
            className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 rounded-xl bg-surface-subtle/70 text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>

      {/* Card Body: Dynamic High-Level Glanceable Stream */}
      <div className="min-w-0 flex-1 my-2 relative z-10 text-ink-secondary">
        {children}
      </div>

      {/* Card Footer: Glanceable Action Cue */}
      <div className="pt-4 mt-3 border-t border-line-subtle flex flex-wrap gap-2 items-center justify-between text-[11px] text-ink-muted relative z-10">
        <span className="flex items-center gap-1.5 font-medium">
          <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
          Live stream
        </span>
        <span className="group-hover:text-ink-secondary font-semibold transition-colors flex items-center gap-1">
          Click to morph <span className="opacity-60 text-[10px]">(or ESC)</span> &rarr;
        </span>
      </div>
    </div>
  );
};
