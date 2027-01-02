import React, { useEffect, Suspense, lazy } from 'react';
import {
  ListChecks, CalendarDays, ShoppingCart, Utensils, DollarSign,
  Heart, Trophy, Wrench, ShieldCheck, Scale, Sparkles,
} from 'lucide-react';
import { useFeatureFlag } from '@/lib/featureFlags';
import { validateTriadScopeAccess } from '@/lib/triadFusion';
import { useBentoGrid } from './BentoGridContext';
import { BentoExpandedModal } from './BentoExpandedModal';
import { BentoHermesChatExpanded } from './modules/BentoHermesChat';
import { BentoLegalPrivacyExpanded } from './modules/BentoLegalPrivacy';
import { BentoLegalTermsExpanded } from './modules/BentoLegalTerms';
import { BentoCustodyExpanded } from './modules/BentoCustody';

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

/** Shared inline/bottom-sheet module frame used by both HermesStackShell and BentoGridShell. */
export const BentoModuleModals: React.FC = () => {
  const { expandedModule, collapseModule, scope } = useBentoGrid();
  const custodyEnabled = useFeatureFlag('custody_calendar');
  const isAdult = scope.role === 'admin' || scope.role === 'superadmin';
  const moduleAllowed = Boolean(
    expandedModule &&
      validateTriadScopeAccess(scope, expandedModule).allowed &&
      (expandedModule !== 'finance' || isAdult) &&
      (expandedModule !== 'custody' || (isAdult && custodyEnabled))
  );

  useEffect(() => {
    if (expandedModule && !moduleAllowed) {
      collapseModule();
    }
  }, [expandedModule, moduleAllowed, collapseModule]);

  if (!expandedModule || !moduleAllowed) return null;

  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-sm">
          <div className="p-6 rounded-2xl bg-surface-card border border-line-strong text-ink-primary shadow-xl motion-safe:animate-pulse text-sm">
            Expanding module…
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

      {expandedModule === 'finance' && isAdult && (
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

      {expandedModule === 'custody' && custodyEnabled && isAdult && (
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
  );
};
