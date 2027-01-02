import { Button } from '@/components/ui/button';
import { signInWithGoogle } from '@/lib/householdAuth';
import {
  Zap,
  CalendarDays,
  Sparkles,
  PawPrint,
} from 'lucide-react';

export function Hero() {
  return (
    <section className="relative flex flex-col items-center text-center gap-6 px-4 pt-16 pb-14 max-w-4xl mx-auto">
      {/* Warm playful glow orbs */}
      <div aria-hidden="true" className="absolute top-6 left-1/2 -translate-x-1/2 w-[30rem] h-[30rem] rounded-full bg-gradient-to-tr from-amber-500/15 via-rose-500/10 to-sky-500/15 blur-3xl pointer-events-none" />

      {/* Pill badge */}
      <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-surface-card border border-amber-500/35 text-xs font-semibold text-amber-300 shadow-sm relative z-10 hover:border-amber-500/60 transition">
        <span className="text-base">🚂</span>
        <span>
          HotMessExpress <span className="text-ink-muted font-normal">· A proud product of</span>{' '}
          <span className="text-ink-primary font-bold underline decoration-rose-500/60 decoration-wavy underline-offset-4">
            Dysfunction Junction
          </span>
        </span>
        <span className="w-2 h-2 rounded-full bg-amber-500 motion-safe:animate-ping ml-0.5" />
      </div>

      <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-amber-500 via-rose-500 to-violet-500 flex items-center justify-center text-4xl shadow-xl ring-4 ring-line-subtle relative z-10">
        🚂
      </div>

      <h1 className="text-4xl sm:text-6xl font-extrabold text-ink-primary leading-[1.08] tracking-tight font-display relative z-10">
        Family life is a mess.{' '}
        <span className="bg-gradient-to-r from-amber-300 via-rose-300 to-sky-300 bg-clip-text text-transparent">
          Running the house doesn't have to be.
        </span>
      </h1>

      <p className="text-base sm:text-lg text-ink-secondary max-w-2xl relative z-10 leading-relaxed">
        An ADHD-friendly Family OS built for real households — turning chores into quick wins for parents and a{' '}
        <strong className="text-rose-300">Monster Den + 120Hz Arcade</strong> kids actually want to open.
        Need two-home coordination? Flip on{' '}
        <strong className="text-sky-300">optional Co-Parenting Mode</strong> anytime.
      </p>

      {/* 4 Crisp Value Pillars */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-3xl relative z-10 text-left">
        <div className="p-3 rounded-2xl bg-surface-card border border-amber-500/30 shadow-sm">
          <div className="flex items-center gap-1.5 text-amber-300 text-xs font-extrabold">
            <Zap className="w-3.5 h-3.5 fill-current" /> ADHD Focus
          </div>
          <p className="text-[11px] text-ink-secondary mt-1">Bento dashboard, AI room scanner &amp; 5-min timers</p>
        </div>
        <div className="p-3 rounded-2xl bg-surface-card border border-rose-500/30 shadow-sm">
          <div className="flex items-center gap-1.5 text-rose-300 text-xs font-extrabold">
            <Sparkles className="w-3.5 h-3.5" /> Kids Zone
          </div>
          <p className="text-[11px] text-ink-secondary mt-1">Kids monster den &amp; voice translator + sealed journal</p>
        </div>
        <div className="p-3 rounded-2xl bg-surface-card border border-emerald-500/30 shadow-sm">
          <div className="flex items-center gap-1.5 text-emerald-300 text-xs font-extrabold">
            <PawPrint className="w-3.5 h-3.5" /> Daily Home
          </div>
          <p className="text-[11px] text-ink-secondary mt-1">“Who Fed the Dog?” pet logs, meals, meds &amp; bills</p>
        </div>
        <div className="p-3 rounded-2xl bg-surface-card border border-sky-500/30 shadow-sm">
          <div className="flex items-center gap-1.5 text-sky-300 text-xs font-extrabold">
            <CalendarDays className="w-3.5 h-3.5" /> Optional Co-Parenting toggle
          </div>
          <p className="text-[11px] text-ink-secondary mt-1">Off by default — turn on custody &amp; BIFF anytime</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2 relative z-10">
        <Button
          type="button"
          size="lg"
          onClick={() => signInWithGoogle()}
          className="min-h-12 bg-amber-500 hover:bg-amber-400 text-black font-extrabold px-8 py-6 rounded-2xl shadow-lg transition active:scale-[0.98] focus-ring"
        >
          Sign in with Google
        </Button>
        <Button asChild size="lg" variant="outline" className="min-h-12 border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary font-semibold px-7 py-6 rounded-2xl focus-ring">
          <a href="#demo">🕹️ Try Interactive Demo</a>
        </Button>
        <Button asChild size="lg" variant="outline" className="min-h-12 border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold px-6 py-6 rounded-2xl focus-ring">
          <a href="/calm-reply">🕊️ Try Free Calm Reply</a>
        </Button>
        <Button asChild size="lg" variant="ghost" className="min-h-12 text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle font-semibold px-5 py-6 rounded-2xl focus-ring">
          <a href="#pricing">See pricing</a>
        </Button>
      </div>
      <p className="text-xs text-ink-muted relative z-10">Google sign-in · 7-day free trial (no card needed) · Pets are always free · Zero ad tracking</p>
    </section>
  );
}