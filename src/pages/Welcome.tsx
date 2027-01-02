import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Hero } from '@/components/welcome/Hero';
import { AppMockupShowcase } from '@/components/welcome/AppMockupShowcase';
import { FeatureGrid } from '@/components/welcome/FeatureGrid';
import { FamilyRoles } from '@/components/welcome/FamilyRoles';
import { signInWithGoogle } from '@/lib/householdAuth';
import { Flame } from 'lucide-react';

const STEPS = [
  {
    step: '1',
    title: 'Sign in with Google',
    body: 'Create your household or join via invite link. Inviting a kid under 13 asks a guardian to confirm consent first so their privacy stays locked down.',
  },
  {
    step: '2',
    title: 'Get the basics rolling',
    body: 'Chores, the AI room scanner, Kids World monster companion den, pet feeding logs, kid rooms with sealed private journals, morning routines, medication safety logs, and school notes work right away with zero complex setup.',
  },
  {
    step: '3',
    title: 'Toggle & connect only what you want',
    body: 'Optional: Flip on Co-Parenting Mode for two-home schedules & BIFF tone checks, or link read-only bank sync with SimpleFIN, Google Calendar, and Home Assistant scenes. Everything stays off until you turn it on.',
  },
  {
    step: '4',
    title: 'Take 7 days on us',
    body: 'Every new household starts with a full 7-day trial. No credit card required upfront, no sneaky auto-charges, and cancel anytime in two clicks.',
  },
];

export default function Welcome() {
  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary relative overflow-x-hidden selection:bg-sky-500 selection:text-black">
      {/* Ambient background glows */}
      <div aria-hidden="true" className="fixed -top-40 -right-40 w-[28rem] h-[28rem] rounded-full bg-amber-500/[0.08] blur-[140px] pointer-events-none" />
      <div aria-hidden="true" className="fixed top-1/2 -left-40 w-[28rem] h-[28rem] rounded-full bg-violet-500/[0.07] blur-[140px] pointer-events-none" />
      <div aria-hidden="true" className="fixed -bottom-40 right-1/4 w-[28rem] h-[28rem] rounded-full bg-sky-500/[0.07] blur-[140px] pointer-events-none" />

      {/* Top Banner: HotMessExpress — A Product of Dysfunction Junction */}
      <aside aria-label="Product attribution" className="w-full bg-surface-header/90 border-b border-line-subtle backdrop-blur-xl px-4 py-2.5 text-center relative z-20">
        <div className="max-w-4xl mx-auto flex items-center justify-center gap-2 flex-wrap text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 font-extrabold text-[10px] tracking-wider uppercase shadow-sm">
            🚂 Junction Dispatch
          </span>
          <span className="text-ink-secondary font-medium">
            <strong className="text-ink-primary font-black">HotMessExpress</strong> — Proudly engineered at{' '}
            <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-indigo-300 bg-clip-text text-transparent font-black tracking-tight">
              Dysfunction Junction
            </span>
            .
          </span>
          <span className="text-ink-muted hidden md:inline font-normal">
            Keeping high-speed chaotic households mostly on the rails.
          </span>
        </div>
      </aside>

      <Hero />

      <section id="how-it-works" className="px-4 py-8 max-w-5xl mx-auto relative z-10">
        <h2 className="text-3xl font-black text-ink-primary text-center font-display mb-8">How your household gets started</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STEPS.map((s) => (
            <div key={s.step} className="rounded-3xl border border-line-subtle bg-surface-card p-5 shadow-sm">
              <div className="text-sky-300 text-xs font-bold mb-2">Step {s.step}</div>
              <h3 className="text-ink-primary font-bold mb-2">{s.title}</h3>
              <p className="text-sm text-ink-secondary leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <AppMockupShowcase />

      {/* Kids Zone Spotlight */}
      <section className="px-4 py-12 max-w-5xl mx-auto relative z-10">
        <div className="rounded-3xl border border-rose-500/30 bg-surface-card p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-rose-500/10 via-violet-500/10 to-sky-500/10 pointer-events-none" />
          <div className="relative z-10 text-center max-w-2xl mx-auto mb-8">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-xs font-extrabold text-rose-300 mb-3">
              <span>👹</span> Built So Kids Actually WANT to Use It
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-ink-primary font-display tracking-tight">
              A full clubhouse, not a boring chore chart
            </h2>
            <p className="text-sm sm:text-base text-ink-secondary mt-2">
              When kids sign in, they land straight in their own colorful Kids World — with monsters to raise, Bear Bucks to spend, and zero adult clutter.
            </p>
          </div>
          <div className="relative z-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-surface-subtle border border-rose-500/30 p-4 space-y-2">
              <div className="text-2xl">👹</div>
              <h3 className="text-ink-primary font-extrabold text-sm">Monster Den Clubhouse</h3>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Hatch creatures, spin the Gacha Prize Wheel, decorate a drag-and-drop room, and go on habit-fueled adventures.
              </p>
            </div>
            <div className="rounded-2xl bg-surface-subtle border border-amber-500/30 p-4 space-y-2">
              <div className="text-2xl">🕹️</div>
              <h3 className="text-ink-primary font-extrabold text-sm">120Hz Retro Arcade</h3>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Finished routines unlock tokens for Sock Python, Pantry Chomper, and Cosmic Clutter with family leaderboards.
              </p>
            </div>
            <div className="rounded-2xl bg-surface-subtle border border-violet-500/30 p-4 space-y-2">
              <div className="text-2xl">🔒</div>
              <h3 className="text-ink-primary font-extrabold text-sm">Kid Rooms &amp; Sealed Journal</h3>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Unlockable room themes, mood tags, and a device-only private journal parents can never peek into.
              </p>
            </div>
            <div className="rounded-2xl bg-surface-subtle border border-emerald-500/30 p-4 space-y-2">
              <div className="text-2xl">🐾</div>
              <h3 className="text-ink-primary font-extrabold text-sm">“Who Fed the Dog?”</h3>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Kids log pet meals for bonus Bear Bucks and adventure fuel — with 2-hour double-feeding protection.
              </p>
            </div>
          </div>
        </div>
      </section>

      <FeatureGrid />
      <FamilyRoles />

      <section id="pricing" className="px-4 py-8 max-w-xl mx-auto relative z-10">
        <div className="rounded-3xl border border-line-subtle bg-surface-card p-8 shadow-xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-xs font-semibold text-sky-300 mb-4">
            <span>✨</span> Honest Family Pricing
          </div>
          <h2 className="text-2xl font-bold text-ink-primary font-display mb-2">One simple plan</h2>
          <p className="text-sm text-ink-secondary mb-6">
            Free covers the basics. Premium keeps the lights on and the kids' space growing without ad trackers or data brokers.
          </p>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-extrabold text-ink-primary">$9.99</span>
            <span className="text-ink-muted font-medium">/month after your 7-day trial</span>
          </div>
          <p className="text-sm text-ink-secondary mt-3 font-semibold">Includes up to 3 household members. Works for one home — or flip on Co-Parenting Mode for two.</p>
          <p className="text-sm text-ink-muted mt-1">Each additional member is $2.99/month. Pets are always 100% free.</p>
          <div className="my-6 border-t border-line-subtle pt-6">
            <ul className="space-y-2.5 text-sm text-ink-secondary">
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Bento Grid ADHD Dashboard: zero-friction priority focus cards with deep expanded views
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> AI Room Chore Scanner: photo any room to convert clutter into quick wins
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Kids World Monster Den & Voice Translator: kid-friendly creature companion & homework helper
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Kid rooms & sealed private journal: spend chore points on room themes + device-only journal
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Family Pet Station: real-time “Who Fed the Dog?” log & walk tracker (pets are always free)
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> ADHD-friendly One Next Chore, 5-minute timer & routines
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> 120Hz Retro Canvas Arcade: Sock Python, Pantry Chomper & Cosmic Clutter
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Bedtime wind-down: calming generative soundscape chimes & creature sleep routines
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Popup Family Bulletin Board for floating notes & urgent announcements
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Medication dosing log & allergy safety alerts
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Backpack & School Stuff Adder for flyers & teacher emails
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Receipts & pantry shelf vision scanner to stop duplicate buys
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Read-only SimpleFIN bank sync with compounding review queue
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Home Assistant allowlist & parent-controlled child accounts
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Optional Co-Parenting Mode (toggle on anytime): custody calendar, calm swaps, ROFR rules & BIFF tone check
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> Household data isolation enforced by database access rules
              </li>
              <li className="flex items-start gap-2">
                <span className="text-sky-300 font-bold">✓</span> No contracts, no card needed for trial, cancel in two clicks
              </li>
            </ul>
          </div>
          <Button
            type="button"
            onClick={() => signInWithGoogle()}
            className="w-full min-h-12 bg-sky-500 hover:bg-sky-400 text-black font-bold py-6 rounded-2xl shadow-lg transition active:scale-[0.98] focus-ring"
          >
            Start 7-Day Free Trial
          </Button>
          <p className="text-xs text-center text-ink-muted mt-3">No credit card required to start your trial.</p>
        </div>
      </section>

      <section className="text-center px-4 py-20 relative z-10">
        <div className="max-w-xl mx-auto p-8 rounded-3xl bg-surface-card border border-line-subtle shadow-xl">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300 mx-auto mb-4">
            <Flame className="w-6 h-6 motion-safe:animate-pulse" />
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-ink-primary font-display mb-2">Ready to bring calm to the chaos?</h2>
          <p className="text-sm text-ink-secondary mb-6 max-w-sm mx-auto">
            Sign in with Google, name your household, and invite your crew. 7-day free trial, no card needed.
          </p>
          <Button
            type="button"
            size="lg"
            onClick={() => signInWithGoogle()}
            className="min-h-12 bg-sky-500 hover:bg-sky-400 text-black font-bold px-8 py-6 rounded-2xl shadow-lg transition active:scale-[0.98] focus-ring"
          >
            Sign in with Google
          </Button>
        </div>
      </section>

      {/* Clever Footer */}
      <footer className="text-center py-12 px-4 border-t border-line-subtle text-xs text-ink-muted relative z-10 space-y-3">
        <p className="flex items-center justify-center gap-2 font-semibold text-ink-secondary">
          <span>🚂</span>
          <span>HotMessExpress is operated by <strong className="text-sky-300">Dysfunction Junction</strong>.</span>
        </p>
        <p className="text-[11px] text-ink-muted max-w-md mx-auto leading-relaxed">
          ADHD-friendly FamilyOS for everyday household calm — with optional Co-Parenting Mode whenever you need it. You confirm all scans, drafts, and device actions before they happen.
        </p>
        <div className="flex items-center justify-center flex-wrap gap-4 text-[11px] text-ink-secondary pt-2">
          <Link to="/calm-reply" className="hover:text-emerald-300 transition underline underline-offset-2 rounded focus-ring">
            Free Calm Reply Tool
          </Link>
          <span>&bull;</span>
          <Link to="/privacy" className="hover:text-sky-300 transition underline underline-offset-2 rounded focus-ring">
            Privacy Policy
          </Link>
          <span>&bull;</span>
          <Link to="/terms" className="hover:text-sky-300 transition underline underline-offset-2 rounded focus-ring">
            Terms of Service
          </Link>
          <span>&bull;</span>
          <a href="mailto:michael@hotmessexpress.lol" className="hover:text-sky-300 transition rounded focus-ring">
            Contact Support
          </a>
        </div>
      </footer>
    </div>
  );
}