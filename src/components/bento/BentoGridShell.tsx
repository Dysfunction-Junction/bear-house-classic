import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import {
  ListChecks, CalendarDays, ShoppingCart, Utensils, DollarSign,
  Heart, Trophy, Wrench, ShieldCheck, Scale, Zap, Sparkles, CheckCircle2,
  Clock, AlertTriangle, AlertCircle, Package, Home, Users
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';


import { KEYS, loadJSON, loadTasks, saveJSON, isOverdue, daysUntilDue, relativeDate } from '@/lib/familyos';
import { unpurchasedShoppingItems } from '@/lib/shoppingCategories';
import { useFeatureFlag } from '@/lib/featureFlags';
import { useAppContext } from '@/contexts/AppContext';
import { useBentoGrid } from './BentoGridContext';
import { APP_MAP, type DirectoryActionId, type AppGroup } from '@/lib/appMap';
import { BentoCard } from './BentoCard';
import { BentoExpandedModal } from './BentoExpandedModal';

import { BentoHermesChatPreview, BentoHermesChatExpanded } from './modules/BentoHermesChat';
import { BentoLegalPrivacyPreview, BentoLegalPrivacyExpanded } from './modules/BentoLegalPrivacy';
import { BentoLegalTermsPreview, BentoLegalTermsExpanded } from './modules/BentoLegalTerms';
import { BentoCustodyPreview, BentoCustodyExpanded } from './modules/BentoCustody';

// Lazy load full heavy interactive submodules for inline expansion
const HouseholdBrain = lazy(() => import('@/components/familyos/HouseholdBrain'));
const RunOfShow = lazy(() => import('@/components/familyos/sections/RunOfShow'));
const Shopping = lazy(() => import('@/components/familyos/sections/Shopping'));
const MealPlanner = lazy(() => import('@/components/familyos/sections/MealPlanner'));
const Pantry = lazy(() => import('@/components/familyos/sections/Pantry'));
const BillTracker = lazy(() => import('@/components/familyos/sections/BillTracker'));
const FinanceHub = lazy(() => import('@/components/familyos/sections/FinanceHub'));
const FamilyHub = lazy(() => import('@/components/familyos/sections/FamilyHub'));
const KidsHub = lazy(() => import('@/components/familyos/sections/KidsHub'));
const RewardStore = lazy(() => import('@/components/familyos/RewardStore'));
const HomeMaintenance = lazy(() => import('@/components/familyos/sections/HomeMaintenance'));
const CarMaintenance = lazy(() => import('@/components/familyos/sections/CarMaintenance'));
const QualityTime = lazy(() => import('@/components/familyos/QualityTime'));
const Promises = lazy(() => import('@/components/familyos/Promises'));

const DIRECTORY_ICONS: Record<DirectoryActionId, LucideIcon> = {
  household: ListChecks,
  'meal-planner': Utensils,
  'pantry-shopping': ShoppingCart,
  maintenance: Wrench,
  emotions: Heart,
  kids: Trophy,
  rewards: Trophy,
  promises: CheckCircle2,
  custody: CalendarDays,
  quality: Clock,
  'hermes-chat': Sparkles,
  finance: DollarSign,
  'legal-privacy': ShieldCheck,
  'legal-terms': Scale,
};

const DIRECTORY_GROUPS: { name: AppGroup; HeaderIcon: LucideIcon }[] = [
  { name: 'Home & Tasks', HeaderIcon: Home },
  { name: 'Family & Kids', HeaderIcon: Users },
  { name: 'Logistics & AI', HeaderIcon: CalendarDays },
  { name: 'Legal & Policies', HeaderIcon: Scale },
];

export const BentoGridShell: React.FC = () => {
  const { currentUser, currentRole, householdMembers } = useAppContext();
  const { expandedModule, expandModule, collapseModule, scope } = useBentoGrid();
  const custodyEnabled = useFeatureFlag('custody_calendar');

  useEffect(() => {
    if (expandedModule === 'custody' && !custodyEnabled) {
      collapseModule();
    }
  }, [expandedModule, custodyEnabled, collapseModule]);

  // Live state tracking for glanceable card previews
  const [tasks, setTasks] = useState<any[]>(() => loadTasks());
  const [promises, setPromises] = useState<any[]>(() => loadJSON(KEYS.promises, []));
  const [shoppingItems, setShoppingItems] = useState<any[]>(() => loadJSON('familyos_shopping', []));
  const [bills, setBills] = useState<any[]>(() => loadJSON('familyos_bills', []));
  const [activities, setActivities] = useState<any[]>(() => loadJSON(KEYS.activities, []));
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const handleStorage = () => {
      setTasks(loadTasks());
      setPromises(loadJSON(KEYS.promises, []));
      setShoppingItems(loadJSON('familyos_shopping', []));
      setBills(loadJSON('familyos_bills', []));
      setActivities(loadJSON(KEYS.activities, []));
      setTick((t) => t + 1);
    };


    window.addEventListener('storage', handleStorage);
    window.addEventListener('familyos:sync-updated', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('familyos:sync-updated', handleStorage);
    };
  }, []);

  // Summary Metrics
  const taskStats = useMemo(() => {
    const uncompleted = tasks.filter((t) => !t.completed);
    const overdue = uncompleted.filter((t) => isOverdue(t));
    const today = uncompleted.filter((t) => t.priority === 'High' || (t.dueDate && daysUntilDue(t.dueDate) <= 0));
    return {
      uncompletedCount: uncompleted.length,
      overdueCount: overdue.length,
      todayCount: today.length,
      topTasks: uncompleted.slice(0, 3),
    };
  }, [tasks]);

  const scheduleStats = useMemo(() => {
    const now = Date.now();
    const upcoming = activities
      .filter((a) => !a.completed && a.scheduledAt && a.scheduledAt > now)
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    return {
      nextItem: upcoming[0] || null,
      count: upcoming.length,
    };
  }, [activities]);

  const shoppingStats = useMemo(() => {
    const needed = unpurchasedShoppingItems(shoppingItems);
    return {
      neededCount: needed.length,
      previewList: needed.slice(0, 3).map((i) => i.name || i.text),
    };
  }, [shoppingItems]);

  const billStats = useMemo(() => {
    const unpaid = bills.filter((b) => !b.paid);
    const totalAmount = unpaid.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
    return {
      unpaidCount: unpaid.length,
      totalAmount,
      nextDue: unpaid[0]?.dueDate || null,
    };
  }, [bills]);


  const visibleDirectoryModules = useMemo(
    () =>
      APP_MAP.filter(
        (module) =>
          module.directoryActionId &&
          (!module.adultsOnly || scope.role !== 'child') &&
          (module.id !== 'custody' || custodyEnabled)
      ),
    [scope.role, custodyEnabled]
  );

  return (
    <div className="w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 py-2 space-y-8">
      {/* 12-Column Responsive Bento Grid Container */}
      <div className="@container/bento-grid grid min-w-0 grid-cols-12 gap-4 sm:gap-6">

        {/* 1. Chores & Household Focus (7 Cols) - Top Anchor */}
        <BentoCard
          id="household"
          title="Chores & Household Focus"
          subtitle="Priority chores & recurring home routines"
          icon={ListChecks}
          accentColor="amber"
          colSpan={7}
          badge={
            taskStats.overdueCount > 0 ? (
              <span className="px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35 text-[11px] font-bold flex items-center gap-1 motion-safe:animate-pulse">
                <AlertTriangle className="w-3 h-3" /> {taskStats.overdueCount} Overdue
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-bold">
                {taskStats.uncompletedCount} Active
              </span>
            )
          }
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>{taskStats.todayCount} due today</span>
              <span className="text-amber-300 font-semibold">⚡ Quick Wins</span>
            </div>
            <div className="space-y-1.5">
              {taskStats.topTasks.length > 0 ? (
                taskStats.topTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between p-2 rounded-xl bg-surface-subtle/60 border border-line-subtle text-xs text-ink-secondary"
                  >
                    <div className="flex min-w-0 items-center gap-2 truncate">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                      <span className="truncate font-medium">{t.text}</span>
                    </div>
                    <span className="max-w-[40%] truncate text-[10px] text-ink-secondary px-2 py-0.5 rounded-md bg-surface-card border border-line-subtle flex-shrink-0">
                      {t.person || 'Anyone'}
                    </span>
                  </div>
                ))
              ) : (
                <div className="p-3 text-center rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 font-medium">
                  🎉 All chores complete! Enjoy your day.
                </div>
              )}
            </div>
          </div>
        </BentoCard>

        {/* 2. Schedule & Run of Show Bento Card (5 Cols) */}
        <BentoCard
          id="quality"
          title="Schedule & Run of Show"
          subtitle="Family timeline & logistics"
          icon={CalendarDays}
          accentColor="sky"
          colSpan={5}
          badge={
            <span className="px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[11px] font-bold">
              {scheduleStats.count} upcoming
            </span>
          }
        >
          <div className="space-y-2.5">
            <div className="text-xs text-ink-secondary">Next Scheduled Milestone:</div>
            {scheduleStats.nextItem ? (
              <div className="p-3 rounded-2xl bg-surface-subtle/60 border border-line-subtle space-y-1">
                <div className="text-sm font-bold text-ink-primary flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-300" />
                  <span>{scheduleStats.nextItem.name}</span>
                </div>
                <div className="text-xs text-sky-300">
                  {new Date(scheduleStats.nextItem.scheduledAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} &bull; {scheduleStats.nextItem.person || 'Family'}
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-surface-subtle/60 border border-line-subtle text-xs text-ink-secondary text-center">
                Open schedule &bull; No conflicts right now
              </div>
            )}
          </div>
        </BentoCard>

        {/* 3. Hermes Copilot AI Stream Card (5 Cols) */}
        <BentoCard
          id="hermes-chat"
          title="Hermes Copilot AI"
          subtitle="Intelligent household assistant"
          icon={Sparkles}
          accentColor="violet"
          colSpan={5}
          badge={
            <span className="px-2.5 py-1 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[11px] font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-violet-400 motion-safe:animate-ping" />
              Live Assistant
            </span>
          }
        >
          <BentoHermesChatPreview />
        </BentoCard>

        {/* 4. Kitchen, Meals & Groceries (7 Cols) */}
        <BentoCard
          id="pantry-shopping"
          title="Kitchen & Groceries"
          subtitle="Dinner menu, pantry & shopping list"
          icon={Utensils}
          accentColor="emerald"
          colSpan={7}
          badge={
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
              {shoppingStats.neededCount} to buy
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-surface-subtle/60 border border-line-subtle space-y-1">
              <div className="text-[10px] uppercase font-bold text-emerald-300">Tonight&apos;s Dinner</div>
              <div className="text-xs font-bold text-ink-primary truncate">Home Cooked Dinner</div>
              <div className="text-[10px] text-ink-muted">Recipes synced</div>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-subtle/60 border border-line-subtle space-y-1">
              <div className="text-[10px] uppercase font-bold text-emerald-300">Shopping List</div>
              {shoppingStats.previewList.length > 0 ? (
                <div className="text-ink-secondary truncate">{shoppingStats.previewList.join(', ')}</div>
              ) : (
                <div className="text-ink-muted italic">Pantry stocked</div>
              )}
            </div>
          </div>
        </BentoCard>

        {/* 5. Kids Zone, Monster Den & Routines (6 or 12 Cols) */}
        <BentoCard
          id="kids"
          title="Kids Zone & Monster Den"
          subtitle="Clubhouse, 120Hz arcade, daily routines & rewards"
          icon={Trophy}
          accentColor="rose"
          colSpan={scope.role === 'child' ? 12 : 6}
          badge={
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-extrabold">
              👹 Monster Den + 🕹️ Arcade
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-surface-subtle/60 border border-line-subtle space-y-1">
              <div className="text-[10px] uppercase font-bold text-rose-300">🏰 Clubhouse &amp; Arcade</div>
              <div className="text-xs font-bold text-ink-primary truncate">Monster Den &amp; Kid Rooms</div>
              <div className="text-[10px] text-ink-muted">Gacha wheel, streaks &amp; Bear Bucks</div>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-subtle/60 border border-line-subtle space-y-1">
              <div className="text-[10px] uppercase font-bold text-amber-300">⭐ Routines &amp; Promises</div>
              <div className="text-xs font-bold text-ink-primary truncate">
                {householdMembers.length} {householdMembers.length === 1 ? 'member' : 'members'} in squad
              </div>
              <div className="text-[10px] text-ink-secondary truncate">
                {promises.filter((p) => !p.completed).length} active commitments
              </div>
            </div>
          </div>
        </BentoCard>

        {/* 6. Finance & Bills Stream (6 Cols, Role-gated) */}
        {scope.role !== 'child' && (
          <BentoCard
            id="finance"
            title="Finance & Bill Tracker"
            subtitle="Household bills & upcoming expenses"
            icon={DollarSign}
            accentColor="indigo"
            colSpan={6}
            badge={
              billStats.unpaidCount > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">
                  {billStats.unpaidCount} due
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                  All paid
                </span>
              )
            }
          >
            <div className="min-w-0 p-3 rounded-2xl bg-surface-subtle/60 border border-line-subtle flex flex-wrap gap-3 items-center justify-between break-words">
              <div>
                <div className="text-[10px] text-indigo-300 font-semibold uppercase">Unpaid Total:</div>
                <div className="text-xl font-extrabold text-ink-primary font-mono">${billStats.totalAmount.toFixed(2)}</div>
              </div>
              <div className="text-right text-[11px] text-ink-muted">
                {billStats.nextDue ? `Next due: ${billStats.nextDue}` : 'No bills due'}
              </div>
            </div>
          </BentoCard>
        )}

        {/* Optional: Custody & Co-Parenting Bento Card (Only shown when toggled ON in Feature Switchboard) */}
        {custodyEnabled && scope.role !== 'child' && (
          <BentoCard
            id="custody"
            title="Custody & Co-Parenting"
            subtitle="Predictable schedules, handoffs & calm swaps"
            icon={CalendarDays}
            accentColor="cyan"
            colSpan={12}
            badge={
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-bold">
                Co-Parent Mode
              </span>
            }
          >
            <BentoCustodyPreview />
          </BentoCard>
        )}

      </div>

      {/* Comprehensive Site Map Directory */}
      <section className="mt-12 pt-8 pb-4 border-t border-line-subtle" aria-label="Site Map Directory">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <h3 className="text-sm font-bold tracking-wide uppercase text-ink-primary flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              Family OS Directory &amp; Navigation
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Instant access to all modules, routines, tools and household documentation
            </p>
          </div>
          <span className="text-[11px] font-mono text-sky-300 bg-sky-500/10 px-2.5 py-1 rounded-full border border-sky-500/25 self-start sm:self-auto">
            {visibleDirectoryModules.length} Modules &bull; FamilyOS
          </span>
        </div>

        <div className="grid min-w-0 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 lg:gap-8 p-4 sm:p-6 rounded-2xl bg-surface-card border border-line-subtle backdrop-blur-md">
          {DIRECTORY_GROUPS.map(({ name, HeaderIcon }) => (
            <div key={name} className="min-w-0 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-300 uppercase tracking-wider pb-1.5 border-b border-line-subtle">
                <HeaderIcon className="w-3.5 h-3.5" />
                <span>{name}</span>
              </div>
              <ul className="space-y-1.5 text-xs">
                {visibleDirectoryModules.filter((module) => module.group === name).map((module) => {
                  const Icon = DIRECTORY_ICONS[module.directoryActionId!];
                  return (
                    <li key={module.id}>
                      <button
                        type="button"
                        onClick={() => expandModule(module.directoryActionId!)}
                        className="min-h-11 w-full min-w-0 text-left py-2 px-2 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle/70 transition-colors flex items-center justify-between gap-2 group outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon className="w-3.5 h-3.5 text-ink-muted group-hover:text-sky-300 transition" />
                          <span className="font-medium break-words">{module.title}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-ink-muted group-hover:text-ink-secondary">{module.directoryTag}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {/* Quiet Clean Footer */}
        <footer className="mt-6 pt-4 border-t border-line-subtle flex flex-wrap items-center justify-between gap-4 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink-secondary">HotMessExpress</span>
            <span>&bull;</span>
            <span>Zero-Friction Family OS</span>
            <span>&bull;</span>
            <span className="text-[11px] text-ink-muted">v2.1.0</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-ink-muted text-[11px]">
            <span>Triad Fusion Architecture</span>
            <span>&bull;</span>
            <span>Local State</span>
          </div>
        </footer>
      </section>

      {/* Inline Spatial Expansion Viewport: Zero Context Shift */}
      {expandedModule && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-sm">
              <div className="p-6 rounded-2xl bg-surface-card border border-line-strong text-ink-primary shadow-xl motion-safe:animate-pulse text-sm">
                Expanding Bento Module...
              </div>
            </div>
          }
        >
          {expandedModule === 'hermes-chat' && (
            <BentoExpandedModal
              title="Hermes Copilot"
              subtitle="Triad Fusion Intelligent Household Assistant"
              icon={Sparkles}
            >
              <BentoHermesChatExpanded />
            </BentoExpandedModal>
          )}

          {expandedModule === 'household' && (
            <BentoExpandedModal
              title="Household Brain"
              subtitle="Task Management, Chores, Pantry & Logistics"
              icon={ListChecks}
            >
              <HouseholdBrain />
            </BentoExpandedModal>
          )}

          {expandedModule === 'meal-planner' && (
            <BentoExpandedModal
              title="Meal Planner"
              subtitle="Weekly recipes, prep schedules & family dinners"
              icon={Utensils}
            >
              <MealPlanner />
            </BentoExpandedModal>
          )}

          {expandedModule === 'pantry-shopping' && (
            <BentoExpandedModal
              title="Pantry & Groceries"
              subtitle="Smart grocery list, inventory & household staples"
              icon={ShoppingCart}
            >
              <div className="space-y-6">
                <Shopping />
                <Pantry />
              </div>
            </BentoExpandedModal>
          )}

          {expandedModule === 'maintenance' && (
            <BentoExpandedModal
              title="Home & Vehicle Maintenance"
              subtitle="Appliance checklists, car service logs & recurring upkeep"
              icon={Wrench}
            >
              <div className="space-y-6">
                <HomeMaintenance />
                <CarMaintenance />
              </div>
            </BentoExpandedModal>
          )}

          {(expandedModule === 'quality' || expandedModule === 'run-of-show') && (
            <BentoExpandedModal
              title="Run of Show & Logistics"
              subtitle="Daily timelines, commitments & quality time"
              icon={CalendarDays}
            >
              <div className="space-y-6">
                <RunOfShow />
                <QualityTime />
              </div>
            </BentoExpandedModal>
          )}

          {expandedModule === 'emotions' && (
            <BentoExpandedModal
              title="Family Hub & Roster"
              subtitle="Household roster, connections & family messages"
              icon={Heart}
            >
              <FamilyHub />
            </BentoExpandedModal>
          )}


          {expandedModule === 'finance' && (
            <BentoExpandedModal
              title="Finance Hub & Bills"
              subtitle="Admin financial tracking & upcoming due dates"
              icon={DollarSign}
            >
              <div className="space-y-6">
                <BillTracker />
                <FinanceHub />
              </div>
            </BentoExpandedModal>
          )}

          {expandedModule === 'rewards' && (
            <BentoExpandedModal
              title="Reward Store & Kids Hub"
              subtitle="Allowance, streaks and redeemable rewards"
              icon={Trophy}
            >
              <div className="space-y-6">
                <RewardStore />
                <KidsHub />
              </div>
            </BentoExpandedModal>
          )}

          {expandedModule === 'kids' && (
            <BentoExpandedModal
              title="Kids Corner"
              subtitle="Kid-friendly chores and activities"
              icon={Trophy}
            >
              <KidsHub />
            </BentoExpandedModal>
          )}

          {expandedModule === 'promises' && (
            <BentoExpandedModal
              title="Promises & Commitments"
              subtitle="Track agreements and accountability"
              icon={Heart}
            >
              <Promises />
            </BentoExpandedModal>
          )}

          {expandedModule === 'custody' && custodyEnabled && (
            <BentoExpandedModal
              title="Custody Calendar & Co-Parent Deck"
              subtitle="Predictable schedules, handoffs & calm swap agreements"
              icon={CalendarDays}
            >
              <BentoCustodyExpanded />
            </BentoExpandedModal>
          )}

          {expandedModule === 'legal-privacy' && (
            <BentoExpandedModal
              title="Privacy Policy"
              subtitle="Official HotMessExpress Data Protection Documentation"
              icon={ShieldCheck}
            >
              <BentoLegalPrivacyExpanded />
            </BentoExpandedModal>
          )}

          {expandedModule === 'legal-terms' && (
            <BentoExpandedModal
              title="Terms of Service"
              subtitle="Official HotMessExpress Terms and Licensing"
              icon={Scale}
            >
              <BentoLegalTermsExpanded />
            </BentoExpandedModal>
          )}
        </Suspense>
      )}
    </div>
  );
};
