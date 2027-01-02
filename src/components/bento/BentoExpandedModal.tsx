import React, { useEffect, useRef } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { useBentoGrid } from './BentoGridContext';

export interface BentoExpandedModalProps {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  accentColor?: string;
  children: React.ReactNode;
}

export const BentoExpandedModal: React.FC<BentoExpandedModalProps> = ({
  title,
  subtitle,
  icon: Icon,
  children,
}) => {
  const { collapseModule, isExpanding } = useBentoGrid();
  const modalRef = useRef<HTMLDivElement>(null);

  // Focus trap / initial focus on escape button
  const escapeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    escapeButtonRef.current?.focus();
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} expanded module`}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-0 pt-6 sm:px-4 sm:pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8 pb-0 sm:pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:pb-[max(2rem,env(safe-area-inset-bottom))]"
    >
      {/* Background Overlay Backdrop: Click anywhere to collapse */}
      <button type="button" tabIndex={-1} aria-label="Close expanded module"
        onClick={collapseModule}
        className="fixed inset-0 bg-black/60 dark:bg-black/75 backdrop-blur-md transition-opacity duration-300 ease-out animate-in fade-in"
      />

      {/* Expanded Bento Container with Stiff Spring Spatial Transform */}
      <div
        ref={modalRef}
        className={`
          relative z-10 w-full min-w-0 max-w-6xl max-h-[88vh] supports-[height:100dvh]:max-h-[88dvh] sm:max-h-[92vh] sm:supports-[height:100dvh]:max-h-[92dvh] flex flex-col
          rounded-t-3xl sm:rounded-2xl bg-surface-card border border-line-strong border-b-0 sm:border-b
          pb-[env(safe-area-inset-bottom)] sm:pb-0
          shadow-2xl
          backdrop-blur-2xl overflow-hidden
          transition-all duration-300 bento-spring
          ${isExpanding ? 'animate-in zoom-in-95 fade-in duration-200' : ''}
        `}
      >
        {/* Mobile bottom-sheet drag indicator */}
        <div className="sm:hidden mx-auto mt-2.5 mb-0.5 h-1 w-10 rounded-full bg-line-strong/80 flex-shrink-0" aria-hidden="true" />
        {/* Modal Navigation Header */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 border-b border-line-subtle bg-surface-header/90 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {Icon && (
              <div className="p-2.5 rounded-2xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25 flex-shrink-0">
                <Icon className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-ink-primary font-extrabold font-display text-base sm:text-xl leading-snug tracking-tight break-words">
                  {title}
                </h2>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 text-[11px] font-bold border border-sky-500/25">
                  Active Inline Frame
                </span>
              </div>
              {subtitle && (
                <p className="text-ink-muted text-xs sm:text-sm break-words mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {/* High-Contrast Escape Button */}
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              ref={escapeButtonRef}
              onClick={collapseModule}
              title="Close module (ESC)"
              className="flex min-h-11 min-w-11 items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-surface-subtle/70 hover:bg-rose-500/15 text-ink-primary hover:text-rose-300 border border-line-strong hover:border-rose-500/35 text-xs font-bold transition-colors shadow-sm active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas"
            >
              <CornerUpLeft className="w-3.5 h-3.5" />
              <span className="sm:hidden">Close</span>
              <span className="hidden sm:inline">Back</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded-md bg-surface-elevated border border-line-subtle text-[10px] font-mono text-ink-secondary">
                ESC
              </kbd>
            </button>
          </div>
        </div>

        {/* Modal Scrollable Interactive Viewport */}
        <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain break-words p-4 sm:p-6 md:p-8">
          {children}
        </div>
      </div>
    </div>
  );
};
