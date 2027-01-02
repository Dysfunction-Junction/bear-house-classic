# UI Redesign Map (Codex Quick Context)

Read this file + `AGENTS.md` + the last 20 lines of `LEDGER.md`. Skip repo-wide discovery scans.
Branch: `feat/smart-stack-home` (Option C Hermes Stack home screen built on top of merged PR #150 `4c6cd8f`).

## 1. Semantic Theme Tokens (`src/index.css` + `tailwind.config.ts`)
Prefer these classes for Light + Dark parity instead of `#090D16`, `bg-slate-900/950`, or `text-white` on neutral surfaces:
- Surfaces: `bg-surface-canvas`, `bg-surface-header`, `bg-surface-card`, `bg-surface-elevated`, `bg-surface-subtle`
- Text: `text-ink-primary`, `text-ink-secondary`, `text-ink-muted`
- Borders: `border-line-subtle`, `border-line-strong`
- Fonts: `font-display` (Sora), `font-sans` (Inter), `font-mono` (JetBrains Mono), `font-serif` (Instrument Serif — used in Option C Hermes Stack)
- Option C Hermes Stack tokens (`:root` Warm Alabaster & Brass / `.dark` Warm Charcoal & Brass): `bg-stack-canvas`, `bg-stack-card`, `bg-stack-card-alt`, `bg-stack-whisper`, `bg-stack-back1`, `bg-stack-back2`, `text-stack-ink`, `text-stack-secondary`, `text-stack-muted`, `text-stack-brass`, `bg-stack-brass-fill`, `text-stack-brass-ink`, `border-stack-line`.
- Theme state: `src/components/theme-provider.tsx` (`light | dark | system`), `src/components/familyos/ThemeToggle.tsx`. `App.tsx` defaults to `system` when authed and `dark` when signed out.
- **Legacy note:** `src/index.css` still overrides Tailwind's `--slate-*`, `--amber-*`, `--cyan-*`, etc. with inverted RGB channels in `:root` so unmigrated inner panels keep working. Do NOT delete those overrides until inner sections are moved off `slate-*`.
- **Keep `text-white`** on saturated buttons/badges (`bg-rose-500`, `bg-gradient-to-r`, etc.).
- **Contrast guardrails:**
  - Pair `surface-*`/`ink-*`/`line-*` for neutral structure with calibrated `amber-300`/`orange-300`/`emerald-300`/`teal-300`/`rose-300`/`sky-300`/`blue-300`/`indigo-300`/`violet-300` (`*-500/15` bg) for status and card accents (avoid uncalibrated `cyan-300`, `pink-200`, `pink-300`).
  - Never use `bg-ink-muted` on badges, never use `bg-ink-primary` as a modal scrim (use `bg-black/60 dark:bg-black/75`), and never use `text-slate-950` on bright amber/colored fills (use `text-black` or `text-white`).
  - Use `bg-emerald-500 text-black` (avoid `bg-emerald-600 text-white`, which washes out on Light mode's bright mint `--emerald-600`).
  - Avoid `text-white` on any inverted `bg-*-600` / `bg-*-700` shade (`orange-600`, `teal-700`, `blue-600`, `indigo-600`, `violet-600`, `purple-600`, `rose-600` all invert to pale pastels in Light mode). Use `bg-*-500` with `text-black` (amber/orange/emerald/sky) or `text-white` (blue/indigo/violet/purple/rose). Note: small white text on `*-500` is borderline WCAG AA (~3.7–4.5:1); future pass can add theme-stable dark-solid button tokens.
  - Avoid uncalibrated/undefined palette tokens (`sage-300`/`400`/`950`, `honey-300`/`950`, `bark-600`, `via-purple-300`).

Already migrated to `surface-*` / `ink-*` / `line-*`:
- `src/components/AppLayout.tsx` (now defaults to Option C `HermesStackShell` with `Stack`/`Grid` toggle persisted in `familyos_home_view`)
- `src/components/smart-stack/HermesStackShell.tsx` (Option C Hermes Stack shell, whisper bubble, layered deck, quick-hub pills, docked composer)
- `src/lib/smartStack.ts` (deterministic $0 anticipatory moment engine + actions/undo + offline Q&A)
- `src/components/bento/BentoModuleModals.tsx` (shared lazy modal/bottom-sheet host with `validateTriadScopeAccess` + `isAdult` gating)
- `src/components/bento/BentoCard.tsx`
- `src/components/bento/BentoExpandedModal.tsx`
- `src/components/bento/BentoGridShell.tsx`
- `src/components/bento/modules/BentoHermesChat.tsx`
- `src/components/bento/modules/BentoCustody.tsx`
- `src/components/bento/modules/BentoLegalPrivacy.tsx`
- `src/components/bento/modules/BentoLegalTerms.tsx`
- `src/components/familyos/AlertModal.tsx`
- `src/components/familyos/HouseholdBrain.tsx`
- `src/components/familyos/QualityTime.tsx`
- `src/components/familyos/sections/RunOfShow.tsx`
- `src/components/familyos/sections/Shopping.tsx`
- `src/components/familyos/sections/Pantry.tsx`
- `src/components/familyos/sections/MealPlanner.tsx`
- `src/components/familyos/sections/BillTracker.tsx`
- `src/components/familyos/sections/FinanceHub.tsx`
- `src/components/familyos/sections/TransactionReviewInbox.tsx`
- `src/components/familyos/sections/ConnectBankGuide.tsx`
- `src/components/familyos/Promises.tsx`
- `src/components/familyos/RewardStore.tsx`
- `src/components/familyos/LeaderboardWidget.tsx`
- `src/components/familyos/sections/FamilyHub.tsx`
- `src/components/familyos/sections/CoParentDeck.tsx`
- `src/components/familyos/sections/KidsHub.tsx`
- `src/components/familyos/sections/HomeMaintenance.tsx`
- `src/components/familyos/sections/CarMaintenance.tsx`
- `src/components/familyos/sections/CustodyCalendar.tsx`
- `src/components/familyos/sections/HealthHub.tsx`
- `src/components/familyos/sections/BiffToneCheckModal.tsx` (wraps `CalmReplyModal`)
- `src/components/familyos/FocusMode.tsx`
- `src/components/familyos/ExportChoresModal.tsx`
- `src/components/familyos/HouseLayoutPanel.tsx`
- `src/components/familyos/HermesChatActivityList.tsx`
- `src/components/familyos/CameraViewer.tsx`
- `src/components/familyos/ChoreScanner.tsx`
- `src/components/familyos/ReceiptScanner.tsx`
- `src/components/familyos/RoomMapView.tsx`
- `src/components/familyos/sections/KidRoom.tsx` (empty state; custom room themes preserved)
- `src/components/familyos/sections/SchoolStuffModal.tsx`
- `src/components/familyos/sections/RoutinesHub.tsx`
- `src/components/familyos/HermesChat.tsx`
- `src/components/familyos/HermesPrivateCard.tsx`
- `src/components/familyos/ThemeToggle.tsx`
- `src/components/familyos/BrainBatteryModal.tsx`
- `src/components/familyos/BulletinBoardModal.tsx`
- `src/components/familyos/HistoryModal.tsx`
- `src/components/familyos/WelcomeBackModal.tsx`
- `src/components/familyos/SettingsModal.tsx`
- `src/components/familyos/BillingPanel.tsx`
- `src/components/familyos/ClassroomPanel.tsx`
- `src/components/familyos/CoParentAddressForm.tsx`
- `src/components/familyos/CoParentingPanel.tsx`
- `src/components/familyos/FeatureSwitchboardPanel.tsx`
- `src/components/familyos/GmailIntegrationPanel.tsx`
- `src/components/familyos/GoogleHomeCard.tsx`
- `src/components/familyos/HermesDevicePlaces.tsx`
- `src/components/familyos/HermesDeviceWatch.tsx`
- `src/components/familyos/HermesFeedsPanel.tsx`
- `src/components/familyos/HermesInboxPanel.tsx`
- `src/components/familyos/HermesModelPanel.tsx`
- `src/components/familyos/HermesShareTarget.tsx`
- `src/components/familyos/HouseholdAiKeysPanel.tsx`
- `src/components/familyos/HouseholdHAPanel.tsx`
- `src/components/familyos/MemoryReviewList.tsx`
- `src/components/familyos/WeatherWidget.tsx`
- `src/components/familyos/WebhookTokenControl.tsx`
- `src/lib/bulletinBoard.ts` (note paper colors)
- `src/components/calm-reply/CalmReplyModal.tsx`, `src/components/calm-reply/CalmReplyChecker.tsx`
- `src/pages/Privacy.tsx`, `src/pages/Terms.tsx`
- `src/App.tsx` (loading screen)
- `src/pages/Setup.tsx`
- `src/pages/BillingLocked.tsx`
- `src/pages/GoogleHomeLink.tsx`
- `src/pages/CalmReply.tsx`
- `src/pages/NotFound.tsx`
- `src/pages/Login.tsx` (unified with `surface-*`/`ink-*`/`line-*`; `landing.css` import removed)
- `src/pages/Welcome.tsx`
- `src/components/welcome/Hero.tsx`
- `src/components/welcome/FeatureGrid.tsx`
- `src/components/welcome/FamilyRoles.tsx`
- `src/components/welcome/AppMockupShowcase.tsx` (always-dark bezels, viewfinder & KidRoom theme cards preserved)
- `src/components/familyos/LandingDemoCard.tsx`
- `src/components/familyos/LandingPhoneMockup.tsx` (always-dark bezel preserved)

## 2. Live UI Map (Read/Edit Only What Is Mounted)
**App Shell & Bento Grid**
- `src/App.tsx` — auth states (`loading`, `signed_out`, `needs_setup`, `ready`), routes, `AuthedApp`.
- `src/components/AppLayout.tsx` — sticky header, search, Brain Battery pill, sync status pill/banners, admin Held Edits banner, Kids World toggle, Bulletin / Calm Reply / `Stack`/`Grid` toggle / History / Settings (admin) / Sign Out, default `<HermesStackShell />` or `<BentoGridShell />`, lazy `<HermesChat hideLauncher={homeView === 'stack'} />` + modals.
- `src/components/smart-stack/HermesStackShell.tsx` — Option C anticipatory Smart Stack home screen (`src/lib/smartStack.ts`, keyed by `currentUser?.id` in `AppLayout`), 1-line Hermes whisper, layered deck (`z-10` front card first in DOM for Tab order, `z-[2]` clickable `Up next:`, `z-[1]` depth layer, `Done ✓` / `Undo` / `Later →`), Handled Today pills, Quick-Hub pills, docked bottom composer (`familyos:open-hermes` + `ChoreScanner`), and shared `<BentoModuleModals />`.
- `src/lib/smartStack.ts` — deterministic $0 offline moment engine (non-seeding pet/bulletin reads, role-gated bills/shared+private expenses/custody/appointments/medications, AM/PM & UTC-midnight date parsing, `isAllDay` appointments, 60-min med double-dose confirm with fresh re-read/timestamp, 2-hr pet guard, idempotent task/promise/activity undo with point reversal & clamping, word-boundary offline queries).
- `src/components/bento/BentoGridShell.tsx` — 12-col grid (6 core cards: `household`, `quality`, `hermes-chat`, `pantry-shopping`, `kids`, `finance` [adults-only] + flag-gated `custody`), Site Map Directory (`src/lib/appMap.ts`), and shared `<BentoModuleModals />`.
- `src/components/bento/BentoCard.tsx`, `BentoExpandedModal.tsx` (mobile bottom sheet, context-neutral `Back`/`Close`), `BentoModuleModals.tsx` (unified `validateTriadScopeAccess` + `isAdult` + `custodyEnabled` DOM omission), `BentoGridContext.tsx`.
- `src/components/bento/modules/` — `BentoHermesChat.tsx`, `BentoCustody.tsx`, `BentoLegalPrivacy.tsx`, `BentoLegalTerms.tsx`.

**Mounted Feature Modules (`src/components/familyos/`)**
- Top-level: `HouseholdBrain.tsx` (+ `FocusMode`, `ChoreScanner`, `RoomMapView`, `HouseLayoutPanel`, `ExportChoresModal`), `HermesChat.tsx` (+ `HermesPrivateCard`, `HermesChatActivityList`), `SettingsModal.tsx` (+ admin panels, `ThemeToggle`, `FeatureSwitchboardPanel`), `RewardStore.tsx`, `Promises.tsx`, `QualityTime.tsx`, `LeaderboardWidget.tsx`, `BulletinBoardModal.tsx`, `BrainBatteryModal.tsx`, `HeldEditsModal.tsx`, `HistoryModal.tsx`, `WelcomeBackModal.tsx`, `HermesShareTarget.tsx`, `HermesDeviceWatch.tsx`.
- Sections (`src/components/familyos/sections/`): `RunOfShow.tsx`, `MealPlanner.tsx`, `Shopping.tsx`, `Pantry.tsx`, `BillTracker.tsx`, `FinanceHub.tsx` (+ `TransactionReviewInbox.tsx`), `FamilyHub.tsx` (+ `CoParentDeck.tsx` -> `HealthHub.tsx`), `KidsHub.tsx` (+ `KidRoom.tsx`, `RoutinesHub.tsx`, `SchoolStuffModal.tsx`), `HomeMaintenance.tsx`, `CarMaintenance.tsx`, `CustodyCalendar.tsx`, `BiffToneCheckModal.tsx`.

**Kids World (Child Standalone Shell — keep playful & distinct)**
- `src/components/familyos/kids-world/` — `KidsWorldShell.tsx`, `DenRoomCanvas.tsx`, `CreatureRenderer.tsx`, `GachaWheelModal.tsx`, `WardrobeModal.tsx`, `ExpeditionStation.tsx`, `MonsterHermesDialog.tsx`, `BedtimeModal.tsx`, `PetFeedingModal.tsx`.
- Arcade: `src/components/familyos/arcade/` (`ArcadeHub.tsx`, `CosmicClutterGame.tsx`, `PantryChomperGame.tsx`, `SockPythonGame.tsx`).

**Public & Auth Pages (`src/pages/`)**
- `Welcome.tsx` + `src/components/welcome/{Hero,AppMockupShowcase,FeatureGrid,FamilyRoles}.tsx` (`/` and `/welcome`, migrated to semantic `surface-*`/`ink-*`/`line-*` tokens).
- `Login.tsx` (`/login`, unified onto semantic `surface-*`/`ink-*`/`line-*` tokens; no longer imports `src/styles/landing.css`).
- `Setup.tsx`, `BillingLocked.tsx`, `CalmReply.tsx` (+ `src/components/calm-reply/*`), `GoogleHomeLink.tsx`, `NotFound.tsx`, `Privacy.tsx`, `Terms.tsx`.

**Kept `src/components/ui/` Primitives (18 files)**
- Actively imported (9): `button`, `dialog`, `input`, `label`, `sonner`, `textarea`, `toast`, `toaster`, `tooltip`.
- Available for reuse (9): `alert-dialog`, `badge`, `card`, `scroll-area`, `separator`, `sheet`, `skeleton`, `switch`, `tabs`.

## 3. Out of Scope / Unmounted Legacy — Do NOT Waste Tokens Here
- **Backend/platform (do not edit):** `api/`, `server/`, `supabase/`, `android/`, `scripts/`, `evals/`, `package.json`, `package-lock.json`, and storage keys in `src/lib/{familyos,childKeys,sync}.ts`.
- **Unmounted legacy UI (kept only because tests/history reference them; do not redesign):** `Dashboard.tsx`, `AdhdFocusHero.tsx`, `MobileDailyDeck.tsx`, `MobileActionWheel.tsx`, `HermesPickupsCard.tsx`, `SystemHealth.tsx`, `UpkeepHub.tsx`, `DeviceWarranty.tsx`, `HouseholdMemory.tsx`, `WeeklyRoundupModal.tsx`, `Emotions.tsx`, `Trends.tsx`, `ActivityFeed.tsx`, `MemberProfileModal.tsx`, `src/styles/mobile-guidance.css`, `src/lib/auth.ts`.

## 4. Hard Security & Test Contracts
1. **Admin/child DOM removal:** Admin-only UI (Settings button, Finance card, Held Edits banner, admin actions) must be omitted from the DOM, never hidden with CSS.
2. **Child read scope (`childKeys.test.ts`):** `KidsWorldShell` must keep `[aria-label="Kids World activities"]` with all 10 buttons (`Prize Wheel`, `Dress Up`, `Adventure`, `My Room`, `Arcade`, `Routines`, `Homework`, `Feed Pets`, `Ask Hermes`, `Bedtime`), never render adult reminders, and never read keys outside `CHILD_READABLE_KEYS`.
3. **Device action safety:** Preserve confirmation dialogs in `HermesChat.tsx` and `BentoHermesChat.tsx` (`hermesDeviceSafety.ts`).
4. **Selectors/copy checked by tests (preserve unless updating matching `.test.ts`):**
   - `AppLayout.test.ts`: `HotMessExpress`, `Kids World`, `Bulletin`, Brain Battery label (`Full`), `button[title="History"]`, `button[title="Sign Out"]`, `svg.lucide-settings`, `input[placeholder="Search chores, promises..."]`, `Offline` / `Syncing…` / `<N> Pending` / `Review them`, events `familyos:open-settings` & `familyos:open-calm-reply`.
   - `BentoCard.test.ts` / `BentoGridShell.test.ts`: `[role="button"]`, `aria-label="Open <Title> module"`, `aria-expanded`, `Escape` collapse, card titles (`Chores & Household Focus`, `Schedule & Run of Show`, `Hermes Copilot AI`, `Kitchen & Groceries`, `Kids Zone & Monster Den`, `Finance & Bill Tracker`, `Custody & Co-Parenting`), `Family OS Directory & Navigation`, `v2.1.0`, empty states (`All chores complete! Enjoy your day.`, `Pantry stocked`, `All paid`, `Open schedule`).
   - `Welcome.test.ts`: branding/pricing/feature/role copy across `Welcome`, `Hero`, `AppMockupShowcase`, `FeatureGrid`, `FamilyRoles`.
   - `KidsWorldShell.test.ts`: `MONSTER DEN`, `Buddy:`, `Bear Bucks`, exit math lock (`input[placeholder="Answer..."]`, answer `12`).

## 5. Verification Commands (PowerShell 5.1)
Local Node is `v26.13.1` (repo pins `22.x`). Use these exact commands:
- Targeted UI tests (fast, Node 26):
  `$env:NODE_OPTIONS='--no-experimental-webstorage'; npx vitest run src/components/AppLayout.test.ts src/components/bento/BentoCard.test.ts src/components/bento/BentoGridShell.test.ts src/components/familyos/kids-world/KidsWorldShell.test.ts src/components/familyos/kids-world/childKeys.test.ts src/pages/Welcome.test.ts`
- Full checks:
  `npm run typecheck; npm run lint; npm run check:api; npm run build`
- Full CI-parity Vitest (Node 22):
  `npx -y -p node@22 -- node node_modules/vitest/vitest.mjs run --testTimeout=60000`
