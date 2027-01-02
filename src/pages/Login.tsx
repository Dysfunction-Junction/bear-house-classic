import { signInWithGoogle } from '@/lib/householdAuth';
import LandingDemoCard from '@/components/familyos/LandingDemoCard';
import LandingPhoneMockup from '@/components/familyos/LandingPhoneMockup';
import logo from '@/assets/familyos-logo.svg';
import {
  Sparkles, MessageCircleHeart, PiggyBank, Camera, ListChecks,
  HeartHandshake, CloudSun,
} from 'lucide-react';

const HOW_IT_WORKS = [
  {
    icon: Sparkles,
    tile: 'bg-emerald-500/15 border border-emerald-500/30',
    tint: 'text-emerald-300',
    step: 'STEP 1',
    title: 'Sign in with Google',
    body: 'Create a household or accept an invite. Bank, calendar, Gmail, and Home Assistant stay off until an admin connects them.',
  },
  {
    icon: MessageCircleHeart,
    tile: 'bg-sky-500/15 border border-sky-500/30',
    tint: 'text-sky-300',
    step: 'STEP 2',
    title: 'Hermes can suggest',
    body: 'Chat about chores, the calendar, and spending. Hermes does not pay bills, send messages, or give medical or legal advice.',
  },
  {
    icon: ListChecks,
    tile: 'bg-amber-500/15 border border-amber-500/30',
    tint: 'text-amber-300',
    step: 'STEP 3',
    title: 'One next chore',
    body: 'The dashboard can show one next task and a short timer. A daily briefing exists, and it only includes data you have already added.',
  },
  {
    icon: HeartHandshake,
    tile: 'bg-rose-500/15 border border-rose-500/30',
    tint: 'text-rose-300',
    step: 'STEP 4',
    title: 'The household shares one record',
    body: 'Tasks, promises, and notes sync for members of the household. Offline edits wait and replay when you are back online.',
  },
];

const FEATURES = [
  { icon: MessageCircleHeart, title: 'Hermes chat', body: 'Ask about chores, the calendar, and spending. You confirm before a device action runs.' },
  { icon: PiggyBank, title: 'Read-only bank sync', body: 'SimpleFIN lists accounts and transactions. Uncertain categories stay in a review inbox until you confirm them.' },
  { icon: Camera, title: 'Your Home Assistant', body: 'If you connect your own instance, authorized members can open its cameras and run allowlisted devices.' },
  { icon: ListChecks, title: 'Scans you confirm', body: 'A room photo can suggest chores. A receipt can suggest pantry items. Nothing is saved until you confirm it.' },
  { icon: HeartHandshake, title: 'Custody, promises, and routines', body: 'Schedules, swap requests, promises, quality time, and shared routines for the people in the household.' },
  { icon: CloudSun, title: 'Weather and a daily briefing', body: 'A briefing can include the calendar, weather, and bills you already track. It does not pay those bills.' },
];

function GetStartedButton({
  variant = 'primary',
  className = '',
  children,
}: {
  variant?: 'primary' | 'ghost';
  className?: string;
  children: React.ReactNode;
}) {
  const base =
    'inline-flex items-center gap-2 rounded-full font-bold text-[15px] min-h-11 px-7 py-3.5 transition hover:-translate-y-0.5 focus-ring';
  const style =
    variant === 'primary'
      ? 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-md'
      : 'bg-surface-card hover:bg-surface-elevated border border-line-strong text-ink-primary';
  return (
    <button type="button" onClick={() => signInWithGoogle()} className={`${base} ${style} ${className}`}>
      {children}
    </button>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-surface-canvas text-ink-primary">
      {/* NAV */}
      <nav className="sticky top-0 z-50 flex items-center justify-between px-4 sm:px-8 py-4 backdrop-blur bg-surface-header/90 border-b border-line-subtle">
        <img src={logo} alt="FamilyOS" className="h-[30px]" />
        <div className="flex items-center gap-5 sm:gap-7">
          <a href="#how-it-works" className="hidden sm:inline text-sm font-semibold text-ink-secondary hover:text-ink-primary focus-ring rounded transition">
            How it works
          </a>
          <a href="#features" className="hidden sm:inline text-sm font-semibold text-ink-secondary hover:text-ink-primary focus-ring rounded transition">
            Features
          </a>
          <a href="#pricing" className="hidden sm:inline text-sm font-semibold text-ink-secondary hover:text-ink-primary focus-ring rounded transition">
            Pricing
          </a>
          <button
            type="button"
            onClick={() => signInWithGoogle()}
            className="inline-flex items-center rounded-full font-bold text-sm min-h-10 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-black shadow-sm transition focus-ring"
          >
            Sign in with Google
          </button>
        </div>
      </nav>

      {/* HERO */}
      <div className="relative px-4 sm:px-8 pt-16 sm:pt-[88px] pb-20 sm:pb-24 bg-surface-subtle border-b border-line-subtle overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -top-[140px] left-1/2 -translate-x-[42%] w-[720px] h-[720px] rounded-full bg-amber-500/15 blur-[140px] pointer-events-none"
        />
        <div className="relative max-w-[1180px] mx-auto flex items-center gap-12 lg:gap-16 flex-wrap justify-center">
          <div className="flex-1 min-w-[280px] basis-[460px]">
            <div className="inline-flex items-center gap-2 rounded-full text-[13px] font-semibold px-3.5 py-1.5 mb-6 bg-amber-500/15 border border-amber-500/30 text-amber-300">
              <Sparkles className="w-[15px] h-[15px]" />
              Built ADHD-first
            </div>
            <h1
              className="font-display font-extrabold text-ink-primary mb-5"
              style={{ fontSize: 'clamp(36px, 4.6vw, 56px)', lineHeight: 1.08, letterSpacing: '-0.02em' }}
            >
              Your household,<br />on one list.
            </h1>
            <p className="text-lg leading-relaxed max-w-[460px] mb-8 text-ink-secondary">
              FamilyOS keeps chores, custody, medications, school notes, and read-only
              bank sync in one household. You confirm scans and device actions before they happen.
            </p>
            <div className="flex gap-3.5 flex-wrap">
              <GetStartedButton variant="primary">Sign in with Google</GetStartedButton>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 rounded-full font-bold text-[15px] min-h-11 px-7 py-3.5 bg-surface-card hover:bg-surface-elevated border border-line-strong text-ink-primary transition focus-ring"
              >
                See how it works
              </a>
            </div>
          </div>
          <div className="flex-none flex justify-center scale-[0.82] origin-top">
            <LandingPhoneMockup />
          </div>
        </div>
      </div>

      {/* STATS STRIP */}
      <div className="px-4 sm:px-8 py-14 bg-surface-canvas border-b border-line-subtle">
        <div className="max-w-[1000px] mx-auto flex justify-between gap-8 flex-wrap text-center">
          <div className="flex-1 basis-[200px]">
            <div className="font-display text-[40px] font-extrabold text-emerald-300">
              7-day
            </div>
            <div className="text-sm font-semibold mt-1.5 text-ink-muted">
              trial for a new household, then $9.99/month
            </div>
          </div>
          <div className="flex-1 basis-[200px]">
            <div className="font-display text-[40px] font-extrabold text-amber-300">
              1 briefing
            </div>
            <div className="text-sm font-semibold mt-1.5 text-ink-muted">
              a day — what matters, not everything that happened
            </div>
          </div>
          <div className="flex-1 basis-[200px]">
            <div className="font-display text-[40px] font-extrabold text-rose-300">
              read-only
            </div>
            <div className="text-sm font-semibold mt-1.5 text-ink-muted">
              bank sync — the app does not move money
            </div>
          </div>
        </div>
      </div>

      {/* HOW IT WORKS */}
      <div id="how-it-works" className="px-4 sm:px-8 py-20 sm:py-24 bg-surface-subtle">
        <div className="max-w-[1180px] mx-auto">
          <div className="text-center mb-14">
            <div className="text-[13px] font-bold uppercase tracking-widest mb-3 text-emerald-300">
              How it works
            </div>
            <h2
              className="font-display font-extrabold max-w-[640px] mx-auto text-ink-primary"
              style={{ fontSize: 'clamp(28px, 3vw, 38px)' }}
            >
              Sign in, name the household, then connect only what you use.
            </h2>
          </div>
          <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            {HOW_IT_WORKS.map((s) => (
              <div
                key={s.step}
                className="bg-surface-card rounded-2xl p-7 border border-line-subtle shadow-sm"
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center mb-4 ${s.tile} ${s.tint}`}
                >
                  <s.icon className="w-[22px] h-[22px]" />
                </div>
                <div className="text-[13px] font-bold mb-1.5 text-ink-muted">
                  {s.step}
                </div>
                <div className="font-display font-bold text-lg mb-2 text-ink-primary">
                  {s.title}
                </div>
                <div className="text-sm leading-relaxed text-ink-secondary">
                  {s.body}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* FEATURES */}
      <div id="features" className="px-4 sm:px-8 py-20 sm:py-24 bg-surface-canvas">
        <div className="max-w-[1180px] mx-auto">
          <div className="text-center mb-14">
            <div className="text-[13px] font-bold uppercase tracking-widest mb-3 text-emerald-300">
              Features
            </div>
            <h2
              className="font-display font-extrabold max-w-[640px] mx-auto text-ink-primary"
              style={{ fontSize: 'clamp(28px, 3vw, 38px)' }}
            >
              What the app actually does.
            </h2>
          </div>
          <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-2xl p-6 border border-line-subtle bg-surface-card shadow-sm"
              >
                <f.icon className="w-[22px] h-[22px] mb-3.5 text-amber-300" />
                <div className="font-display font-bold text-base mb-1.5 text-ink-primary">
                  {f.title}
                </div>
                <div className="text-sm leading-relaxed text-ink-secondary">
                  {f.body}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ANIMATED DEMO */}
      <div id="demo" className="px-4 sm:px-8 py-20 sm:py-24 bg-surface-subtle">
        <div className="max-w-[920px] mx-auto">
          <div className="text-center mb-12">
            <div className="text-[13px] font-bold uppercase tracking-widest mb-3 text-emerald-300">
              See it in action
            </div>
            <h2
              className="font-display font-extrabold text-ink-primary"
              style={{ fontSize: 'clamp(28px, 3vw, 38px)' }}
            >
              Watch a chore go from steps to streak.
            </h2>
          </div>
          <LandingDemoCard />
        </div>
      </div>

      {/* PRICING */}
      <div id="pricing" className="px-4 sm:px-8 py-20 sm:py-24 bg-surface-canvas">
        <div className="max-w-[560px] mx-auto text-center">
          <div className="text-[13px] font-bold uppercase tracking-widest mb-3 text-emerald-300">
            Pricing
          </div>
          <h2 className="font-display font-extrabold mb-2 text-ink-primary" style={{ fontSize: 'clamp(28px, 3vw, 38px)' }}>
            Simple pricing
          </h2>
          <p className="text-ink-muted">One plan. A new household starts a 7-day trial.</p>

          <div className="mt-8 rounded-3xl p-8 text-left bg-surface-card border border-line-subtle shadow-lg">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-4xl font-extrabold text-ink-primary">
                $9.99
              </span>
              <span className="text-ink-muted">/month after the trial</span>
            </div>
            <p className="mt-2 text-sm text-ink-muted">
              Covers up to 3 household members. Pets are not billed as seats.
            </p>
            <div className="mt-4 pt-4 text-sm border-t border-line-subtle text-ink-muted">
              + $2.99/month for each additional member
            </div>
            <ul className="mt-6 space-y-2 text-sm text-ink-secondary">
              <li>&#10003; Chores, routines, custody, health log, school notes, and Hermes chat</li>
              <li>&#10003; Read-only SimpleFIN, and one Home Assistant connection if you add it</li>
              <li>&#10003; Cancel from the billing portal</li>
            </ul>
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="w-full min-h-11 mt-8 rounded-full font-bold text-[15px] py-3.5 bg-emerald-500 hover:bg-emerald-400 text-black shadow-md transition focus-ring"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      </div>

      {/* FINAL CTA */}
      <div id="get-started" className="relative px-4 sm:px-8 py-20 sm:py-24 text-center overflow-hidden bg-surface-subtle border-t border-line-subtle">
        <div
          aria-hidden="true"
          className="absolute -bottom-40 left-1/2 -translate-x-1/2 w-[640px] h-[640px] rounded-full bg-amber-500/15 blur-[140px] pointer-events-none"
        />
        <div className="relative max-w-[560px] mx-auto">
          <h2 className="font-display font-extrabold text-ink-primary mb-4" style={{ fontSize: 'clamp(28px, 3.4vw, 42px)' }}>
            Ready for a calmer house?
          </h2>
          <p className="text-base mb-8 text-ink-secondary">
            Sign in with Google. A new household starts a 7-day trial, and a card is not required to start it.
          </p>
          <div className="flex gap-3.5 justify-center flex-wrap">
            <GetStartedButton variant="primary">Sign in with Google</GetStartedButton>
          </div>
          <div className="text-[13px] mt-4 text-ink-muted">
            $9.99/month after the trial, for up to 3 members.
          </div>
        </div>
      </div>

      {/* FOOTER */}
      <footer className="px-4 sm:px-8 py-10 flex items-center justify-between flex-wrap gap-4 bg-surface-header border-t border-line-subtle">
        <div className="flex items-center gap-2.5 text-[13px] text-ink-muted">
          <span className="font-display font-bold text-ink-primary">
            FamilyOS
          </span>
          <span>&copy; 2026. A calmer home for every household.</span>
        </div>
        <div className="flex gap-5 flex-wrap">
          <a href="#how-it-works" className="text-[13px] text-ink-secondary hover:text-ink-primary focus-ring rounded transition">
            How it works
          </a>
          <a href="#features" className="text-[13px] text-ink-secondary hover:text-ink-primary focus-ring rounded transition">
            Features
          </a>
          <a href="/privacy" className="text-[13px] text-ink-secondary hover:text-ink-primary hover:underline focus-ring rounded transition">
            Privacy Policy
          </a>
          <a href="/terms" className="text-[13px] text-ink-secondary hover:text-ink-primary hover:underline focus-ring rounded transition">
            Terms of Service
          </a>
        </div>
      </footer>
    </div>
  );
}
