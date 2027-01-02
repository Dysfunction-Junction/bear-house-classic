import React, { useState } from 'react';
import { CalendarDays, Pill, GraduationCap, DoorOpen, Sparkles, HeartHandshake } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { useFeatureFlag } from '@/lib/featureFlags';
import { canDelete } from '@/lib/familyos';
import CustodyCalendar from './CustodyCalendar';
import { MedsTab } from './HealthHub';
import { HomeworkTab } from './KidsHub';
import KidRoom from './KidRoom';
import BiffToneCheckModal from './BiffToneCheckModal';

export type CoParentTab = 'custody' | 'meds' | 'school' | 'rooms';

export interface CoParentDeckProps {
  initialTab?: CoParentTab;
}

export const CoParentDeck: React.FC<CoParentDeckProps> = ({ initialTab = 'custody' }) => {
  const [tab, setTab] = useState<CoParentTab>(initialTab);
  const [showToneCheck, setShowToneCheck] = useState(false);
  const { currentRole, householdMembers } = useAppContext();
  const hermesNeutralEnabled = useFeatureFlag('hermes_neutral');
  const isAdm = currentRole && canDelete(currentRole);

  const people = householdMembers.filter((m) => m.role !== 'pet').map((m) => m.name);
  const fallbackPeople = people.length > 0 ? people : ['Family Member'];
  const childMembers = householdMembers.filter((m) => m.role === 'child').map((m) => m.name);
  const kids = childMembers.length > 0 ? childMembers : fallbackPeople;

  const TABS = [
    { id: 'custody' as const, label: 'Custody & Swaps', icon: CalendarDays },
    { id: 'meds' as const, label: 'Medications', icon: Pill },
    { id: 'school' as const, label: 'School & Homework', icon: GraduationCap },
    { id: 'rooms' as const, label: 'Kid Rooms', icon: DoorOpen },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black font-display text-ink-primary flex items-center gap-2.5 tracking-tight">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shadow-sm">
              <HeartHandshake className="w-5 h-5" />
            </div>
            Co-Parent &amp; Kids Deck
          </h2>
          <p className="text-xs text-ink-muted mt-1">Custody swaps, medication safety, school notes &amp; kid profiles</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {hermesNeutralEnabled && (
            <button
              onClick={() => setShowToneCheck(true)}
              className="min-h-10 px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition shadow-sm active:scale-95"
              title="BIFF Tone Checker"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              <span>BIFF Tone Check</span>
            </button>
          )}
          <div className="flex items-center gap-1 bg-surface-subtle border border-line-subtle rounded-xl p-1 overflow-x-auto scrollbar-none">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`min-h-9 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    active ? 'bg-indigo-500 text-white shadow-sm font-bold' : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {tab === 'custody' && <CustodyCalendar />}
      {tab === 'meds' && <MedsTab isAdm={!!isAdm} people={fallbackPeople} />}
      {tab === 'school' && <HomeworkTab isAdm={!!isAdm} kids={kids} />}
      {tab === 'rooms' && <KidRoom />}

      {hermesNeutralEnabled && (
        <BiffToneCheckModal
          open={showToneCheck}
          onOpenChange={setShowToneCheck}
        />
      )}
    </div>
  );
};

export default CoParentDeck;
