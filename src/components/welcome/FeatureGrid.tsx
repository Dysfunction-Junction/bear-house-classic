import { useState } from 'react';
import {
  Camera,
  Zap,
  DoorOpen,
  HeartHandshake,
  CalendarDays,
  Pill,
  GraduationCap,
  Utensils,
  Landmark,
  Home,
  ShieldCheck,
  Sparkles,
  PawPrint,
  Moon,
  Gamepad2,
  LayoutDashboard,
  Pin,
  Lock,
} from 'lucide-react';

const FEATURES = [
  {
    icon: LayoutDashboard,
    title: 'Bento Grid ADHD Dashboard',
    description:
      'Executive-function-first layout. The 6-tile Bento Grid highlights only what matters right now—Brain Battery, Next Up Timeline, One Focus Chore, Hermes Copilot AI, Kitchen Dinner, and Bills—with deep modal expansions for everything else.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: Camera,
    title: 'AI Room Chore Scanner',
    description:
      'Point your camera at any disaster zone—the living room floor, kitchen counter, or kids’ playroom. AI computer vision spots scattered toys, unwashed dishes, laundry piles, and unmade beds in real time, converting the mess into bite-sized actionable chores with time estimates. Nothing is saved until you confirm.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: Zap,
    title: 'One next chore (ADHD focus)',
    description:
      'When executive dysfunction sets in and the household to-do list feels suffocating, Focus Mode wipes away the clutter to show exactly ONE micro-task. Paired with a 5-minute beat-the-clock timer, dopamine-boosting confetti, and instant points to build momentum.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: Sparkles,
    title: 'Kids World Monster Den & Voice Translator',
    description:
      'Turn chores and routines into creature care. Kids hatch and raise virtual monster companions (Grumble, Pip, Barnaby) unlocked with chore points. Includes the Voice Hermes Pocket Translator—a mic-powered companion for homework questions, big feelings, and pet mood decoding.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: DoorOpen,
    title: 'Kid Rooms & Sealed Private Journal',
    description:
      'Give every child their own digital space. Kids spend earned chore points to unlock themed room aesthetics (Glitter Pop, Night Market, Orbit, Moss Fort), pick avatars, and broadcast their mood. Includes a sealed personal journal stored strictly on their device—never synced to the family database, never visible to parents.',
    color: 'text-blue-300',
    bg: 'bg-blue-500/15 border-blue-500/30',
  },
  {
    icon: PawPrint,
    title: '“Who Fed the Dog?” Pet Feeding Station',
    description:
      'Stop morning double-feeding and forgotten dinners. Real-time family pet feeding and walk station with 2-hour duplicate warnings, feeding history, and multi-pet tracking. Pets never count toward your subscription seat limits.',
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/15 border-emerald-500/30',
  },
  {
    icon: Pin,
    title: 'Popup Family Bulletin Board',
    description:
      'A non-intrusive floating corkboard modal for quick notes, sticky memos, bus route updates, and urgent family announcements. Always available from the header without cluttering your core ADHD dashboard.',
    color: 'text-amber-300',
    bg: 'bg-amber-500/15 border-amber-500/30',
  },
  {
    icon: Pill,
    title: 'Medication & dosing safety',
    description:
      'Did they take their morning ADHD med or antibiotic? Real-time dose logging with exact timestamps, dose counts, caregiver handoffs, and allergy warnings ensure nobody double-doses or skips.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: GraduationCap,
    title: 'Backpack & school stuff adder',
    description:
      'Never miss Pajama Day, an early dismissal, or a field trip slip again. Take a photo of crumpled backpack handouts or forward teacher emails. Hermes automatically extracts homework deadlines, required supplies, and sign-offs for your review with School Adder triage.',
    color: 'text-teal-300',
    bg: 'bg-teal-500/15 border-teal-500/30',
  },
  {
    icon: Utensils,
    title: 'Receipts & pantry vision',
    description:
      'Snap a photo of the paper grocery receipt or an open fridge shelf. FamilyOS updates kitchen stock and syncs shopping lists so nobody buys a duplicate carton of milk or a fourth jar of mayo.',
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/15 border-emerald-500/30',
  },
  {
    icon: Landmark,
    title: 'Read-only bank sync',
    description:
      'Connect your accounts with secure, read-only SimpleFIN sync—the app can never move money or pay bills. Uncertain household expenses wait in a 1-tap review inbox, and your categorization decisions train the system permanently.',
    color: 'text-indigo-300',
    bg: 'bg-indigo-500/15 border-indigo-500/30',
  },
  {
    icon: Gamepad2,
    title: 'Routines, streaks & 120Hz retro arcade',
    description:
      'Morning wake-up checklists and bedtime routines keep kids moving without nagging parents. Finished routines build team streaks and earn arcade tokens for built-in 120Hz canvas games—Sock Python, Pantry Chomper, and Cosmic Clutter—with family leaderboards.',
    color: 'text-rose-300',
    bg: 'bg-rose-500/15 border-rose-500/30',
  },
  {
    icon: Moon,
    title: 'Bedtime wind-down & calming soundscapes',
    description:
      'Transform bedtime friction into peaceful sleep. Kids tuck in their monster companion and drift off to ambient generative soundscapes, gentle sleep chimes, and calming frequencies. Zero ads, zero algorithmic video rabbit holes.',
    color: 'text-blue-300',
    bg: 'bg-blue-500/15 border-blue-500/30',
  },
  {
    icon: Home,
    title: 'Smart home & allowlist controls',
    description:
      'Optionally link your Home Assistant instance for allowlisted morning wake-up lights, routine-triggered scenes, or fresh security camera snapshot checks. Keeps sensitive smart home controls behind an admin-approved allowlist.',
    color: 'text-orange-300',
    bg: 'bg-orange-500/15 border-orange-500/30',
  },
  {
    icon: ShieldCheck,
    title: 'Built with child privacy in mind',
    description:
      'Designed for child safety. A parent must confirm consent before an under-13 account is created, and we record that confirmation. No ads, no data brokering.',
    color: 'text-teal-300',
    bg: 'bg-teal-500/15 border-teal-500/30',
  },
  {
    icon: Lock,
    title: 'Privacy-first household isolation',
    description:
      'Role-based boundaries built into the database. Child accounts cannot see financial or admin modules, household data stays strictly isolated, and private journal entries stay on the child device.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
  },
  {
    icon: CalendarDays,
    title: 'Custody & calm swaps',
    description:
      'Off by default — toggle on anytime in Settings. Visual 2-2-3, 2-2-5, alternating schedules, or custom split routines with configurable Right of First Refusal rules, calm day swaps, and 1-tap weekly logistics digests.',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border-sky-500/30',
    optional: true,
  },
  {
    icon: HeartHandshake,
    title: 'Hermes BIFF tone check',
    description:
      'Optional mediation helper you can toggle on anytime. Type what you feel during a stressful exchange; Hermes checks it for snark, sarcasm, or blame and helps rewrite it into Brief, Informative, Friendly, and Firm language.',
    color: 'text-rose-300',
    bg: 'bg-rose-500/15 border-rose-500/30',
    optional: true,
  },
];

type FeatureFilter = 'all' | 'calm' | 'kids' | 'home' | 'coparent';

const FEATURE_TABS: { id: FeatureFilter; label: string }[] = [
  { id: 'all', label: '✨ Everything' },
  { id: 'calm', label: '⚡ Everyday Calm' },
  { id: 'kids', label: '👹 Kids Zone & Fun' },
  { id: 'home', label: '🏠 Home & Money' },
  { id: 'coparent', label: '🤝 Optional Co-Parenting' },
];

const FEATURE_GROUPS: Record<string, FeatureFilter> = {
  'Bento Grid ADHD Dashboard': 'calm',
  'AI Room Chore Scanner': 'calm',
  'One next chore (ADHD focus)': 'calm',
  'Popup Family Bulletin Board': 'calm',
  'Kids World Monster Den & Voice Translator': 'kids',
  'Kid Rooms & Sealed Private Journal': 'kids',
  'Routines, streaks & 120Hz retro arcade': 'kids',
  'Bedtime wind-down & calming soundscapes': 'kids',
  'Built with child privacy in mind': 'kids',
  '“Who Fed the Dog?” Pet Feeding Station': 'home',
  'Medication & dosing safety': 'home',
  'Backpack & school stuff adder': 'home',
  'Receipts & pantry vision': 'home',
  'Read-only bank sync': 'home',
  'Smart home & allowlist controls': 'home',
  'Privacy-first household isolation': 'home',
  'Custody & calm swaps': 'coparent',
  'Hermes BIFF tone check': 'coparent',
};

export function FeatureGrid() {
  const [filter, setFilter] = useState<FeatureFilter>('all');
  const visibleFeatures =
    filter === 'all'
      ? FEATURES
      : FEATURES.filter((f) => (FEATURE_GROUPS[f.title] ?? 'home') === filter);

  return (
    <section id="features" className="px-4 py-16 max-w-5xl mx-auto relative z-10">
      <div className="text-center max-w-2xl mx-auto mb-8">
        <h2 className="text-3xl sm:text-4xl font-black text-ink-primary tracking-tight font-display">
          Everything shipped in FamilyOS
        </h2>
        <p className="text-sm sm:text-base text-ink-secondary mt-3 leading-relaxed">
          Browse by what matters to your family right now. Co-Parenting Mode, bank sync, calendar, Gmail, and Home Assistant stay off until an admin turns them on.
        </p>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center justify-center gap-2 mb-8">
        {FEATURE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={filter === t.id}
            onClick={() => setFilter(t.id)}
            className={`min-h-10 px-4 py-2 rounded-2xl text-xs font-bold transition active:scale-95 focus-ring ${
              filter === t.id
                ? 'bg-amber-500 text-black shadow-md'
                : 'bg-surface-card border border-line-subtle text-ink-secondary hover:text-ink-primary hover:border-line-strong'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {visibleFeatures.map((f) => (
          <div
            key={f.title}
            className="bg-surface-card border border-line-subtle hover:border-rose-500/35 hover:-translate-y-0.5 rounded-3xl p-6 flex flex-col gap-3.5 shadow-sm transition-all duration-300"
          >
            <div className="flex items-start justify-between gap-2">
              <div className={`w-12 h-12 rounded-2xl ${f.bg} border flex items-center justify-center flex-shrink-0`}>
                <f.icon className={`w-6 h-6 ${f.color}`} />
              </div>
              {'optional' in f && f.optional && (
                <span className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                  Optional Toggle
                </span>
              )}
            </div>
            <h3 className="text-ink-primary font-bold text-lg font-display">{f.title}</h3>
            <p className="text-sm text-ink-secondary leading-relaxed">{f.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
