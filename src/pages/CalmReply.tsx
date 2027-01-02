import { Link } from 'react-router';
import { Sparkles, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CalmReplyChecker } from '@/components/calm-reply/CalmReplyChecker';
import { signInWithGoogle } from '@/lib/householdAuth';

export default function CalmReply() {
  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary relative overflow-x-hidden selection:bg-emerald-500 selection:text-black">
      <div aria-hidden="true" className="fixed -top-40 -right-40 w-[28rem] h-[28rem] rounded-full bg-emerald-500/[0.08] blur-[140px] pointer-events-none" />
      <div aria-hidden="true" className="fixed -bottom-40 -left-40 w-[28rem] h-[28rem] rounded-full bg-sky-500/[0.07] blur-[140px] pointer-events-none" />

      <header className="relative z-10 max-w-4xl mx-auto px-4 py-5 flex items-center justify-between gap-2 sm:gap-4">
        <Link to="/welcome" className="flex items-center gap-2.5 min-w-0 text-ink-primary hover:opacity-90 transition focus-ring rounded-lg">
          <span className="w-9 h-9 shrink-0 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-violet-500 flex items-center justify-center text-base shadow-md">
            🚂
          </span>
          <span className="font-display font-black text-sm tracking-tight truncate">HotMessExpress</span>
        </Link>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <Link to="/welcome" className="min-h-9 inline-flex items-center text-xs text-ink-secondary hover:text-ink-primary px-2 sm:px-3 py-1.5 whitespace-nowrap rounded-lg focus-ring transition">
            Full app
          </Link>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => signInWithGoogle()}
            className="min-h-9 border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary text-xs font-semibold focus-ring"
          >
            Sign in
          </Button>
        </div>
      </header>

      <main className="relative z-10 max-w-2xl mx-auto px-4 pt-4 pb-16 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300">
            <Sparkles className="w-3.5 h-3.5" /> Free Calm Reply Tool · No account needed
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-ink-primary tracking-tight font-display">
            Calm Reply
          </h1>
          <p className="text-sm sm:text-base text-ink-secondary max-w-xl mx-auto">
            Paste a tense draft for a teacher, landlord, coworker, or ex. Get a calm, clear reply you can copy and send.
          </p>
        </div>

        <section className="rounded-3xl border border-line-subtle bg-surface-card p-5 sm:p-6 shadow-lg">
          <CalmReplyChecker surface="public" variant="general" showPrivacyNotice />
        </section>

        <section className="rounded-3xl border border-sky-500/30 bg-surface-card p-6 text-center space-y-3 shadow-lg">
          <h2 className="text-lg sm:text-xl font-bold font-display text-ink-primary">
            Want less daily chaos across the whole house?
          </h2>
          <p className="text-xs sm:text-sm text-ink-secondary max-w-lg mx-auto">
            HotMessExpress pairs Calm Reply with ADHD-friendly chores, meal planning, kids routines, and Hermes Copilot.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Button
              type="button"
              onClick={() => signInWithGoogle()}
              className="min-h-10 bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs px-5 py-5 rounded-2xl shadow-md focus-ring"
            >
              Try HotMessExpress Free (7-day trial)
            </Button>
            <Link
              to="/welcome"
              className="min-h-9 inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline px-3 py-2 rounded focus-ring"
            >
              Explore the full app <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="relative z-10 text-center py-8 px-4 border-t border-line-subtle text-xs text-ink-muted">
        <div className="flex items-center justify-center gap-4 text-[11px] text-ink-secondary">
          <Link to="/welcome" className="hover:text-sky-300 transition underline underline-offset-2 rounded focus-ring">
            Home
          </Link>
          <span>&bull;</span>
          <Link to="/privacy" className="hover:text-sky-300 transition underline underline-offset-2 rounded focus-ring">
            Privacy Policy
          </Link>
          <span>&bull;</span>
          <Link to="/terms" className="hover:text-sky-300 transition underline underline-offset-2 rounded focus-ring">
            Terms of Service
          </Link>
        </div>
      </footer>
    </div>
  );
}
