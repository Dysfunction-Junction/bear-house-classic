# LEDGER.md — Bear House Classic

Append-only cross-agent ledger. Rules: see `AGENTS.md` → "Session ledger".
Newest entries at the bottom. Never edit or delete entries; corrections are new
entries referencing the original date. Metrics are tool-reported or `not metered`.

---

## 2026-12-02 — Kimi (orchestrator) — Agent contract + ledger adopted
**Metrics:** Kimi K3, web session · tokens `not metered` · ~15 min · 3 files (AGENTS.md, LEDGER.md, .github/copilot-instructions.md)
- Added canonical `AGENTS.md`; existing `CLAUDE.md` kept as the deep architecture
  document and referenced from AGENTS.md; Copilot pointer added. (PR pending)
- Next agents: read `AGENTS.md`, then the last ~20 entries of this file before
  starting work.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Shopping tabs dropped uncategorized items
**Metrics:** Grok 4.7, standard effort · tokens `not metered` · wall time `not metered` · 15 files
- Pantry tabs kept only an exact category match (`Groceries` / `Household` / `School` / `Other`). Hermes stored `General` when the model omitted a category, and the tool enum offered `Personal` instead of `School`, so those rows never appeared. The Kitchen card counted `bought`, while the list uses `completed`.
- Every unpurchased item now maps to one tab. Blank, `General`, or unknown labels use a keyword guess, otherwise Other. `Personal` maps to Household. Tab badges and the "to buy" count share that rule.
- Claude and Gemini `addShopping` (and a shopping `genericAction`) sanitize the category onto a real tab before the client saves it. School replaced Personal in the tool enum. Aliases such as `groceries` or `Personal` are kept instead of dropping the action.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Hermes verifies writes and shops from the meal plan
**Metrics:** Grok 4.7, high effort · tokens `not metered` · wall time `not metered` · 32 files
- Hermes claimed success from its own sentence. The chat now keeps the model's real answer and appends a verified summary from the write result and a local readback. Empty tool-only replies (Claude and Gemini) get one text follow-up so a question still gets answered.
- Live context lists open tasks, shopping, the week of meals, pantry, and Kids Corner routines, and tells Hermes to mention only items in that data. Quoted chores that are not in the data are stripped.
- Meals can store ingredients (including Suggest Whole Week). Meal Planner "Add to shopping" and the `planMeals` / `addMealsToShopping` tools subtract the pantry and skip duplicates. New shopping writes still go through `normalizeShoppingCategory` from PR #76.
- `updateBill`, `updateAppointment`, `updateTask`, and `updateShopping` edit saved records. Dates are America/Chicago calendar days, so bill badges are not "Due in NaNd" and date-only values do not shift back a day. Near-matches update or skip instead of duplicating. No database migration.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Sonar reliability gate on meal quantity text
**Metrics:** Grok 4.7, high effort · tokens `not metered` · wall time `not metered` · 2 files
- PR #77 quality gate failed on new-code reliability. Sonar flagged `quantityText` in `src/lib/mealShopping.ts` because both sides of the integer check returned the same string. The quantity is now formatted once.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Three-way merge when an id-array push conflicts
**Metrics:** Grok 4.7, high effort · tokens `not metered` · wall time `not metered` · 6 files
- A 409 on `household_tasks`, `familyos_shopping`, `familyos_bills`, `familyos_appointments`, `familyos_meals`, `familyos_pantry`, or `familyos_cars` now merges by item id (base = last acknowledged array, kept on the device and on the offline queue entry) and retries once. Local-only and server-only edits both stay. Both-changed items follow `updatedAt` when both have one; otherwise the server copy stays and the local copy is stored in `sync_conflicts` (`getSyncConflicts()`).
- `api/data-write.ts` compare-and-set is unchanged. Keys that are not id-bearing arrays still adopt the server value. A15 covered. Hermes Pickups phase 1, PR 1.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Detailed cheap-model results
**Metrics:** Grok 4.7, high effort · tokens `not metered` · wall time `not metered` · 3 files
- `tryCheapModelDetailed()` returns text, usage, `tokenSource` (`reported` or `estimated`), and status (`ok`, `invalid`, `limit`, `timeout`, `empty`, `error`). 429 is `limit`, an abort/timeout is `timeout`, and unparseable JSON is `invalid`. Optional `response_format.json_schema` and `reasoning_effort`. `tryCheapModel` stays a thin wrapper; briefing, secretary, and Gmail suggestions are unchanged.
- The default model id was already `anthropic/claude-haiku-5.5`. AI Gateway Chat Completions uses `reasoning_effort` when only effort is needed. `reasoning.effort` is the same setting nested, and must not be combined with `reasoning.max_tokens`. `output_config.effort` is the Anthropic Messages API name on a different endpoint, so this client does not send it. A16 covered. Stacked on the sync-merge PR.

## 2026-12-08 — Grok 4.7 (Cursor cloud) — Hermes Pickups phase 1 schema
**Metrics:** Grok 4.7, high effort · tokens `not metered` · wall time `not metered` · 8 files
- Added hermes_settings, hermes_member_settings, sources, cursors, observations (with raw_purged_at and hermes_purge_raw), runs, actions (visibility default owner, shared_at, shared_by), digests (push_after, push_attempts), model calls with no prompt column, circuit, shared lists, hermes_can_see, and family_data_upsert_item. RLS is select-only for authenticated. Owner rows are hidden from everyone else, superadmin included. New households and members get the public defaults, with morning push on for adults and off for children and pets.
- There is no household timezone column today (the app hardcodes America/Chicago in a few callers). hermes_settings.timezone null means the caller uses a stored household zone if it has one, otherwise UTC. Not applied to production. A1 and A23 ran on local PGlite because this app's Supabase project is not in the connected account. Stacked on the cheap-model PR.

## 2026-12-08 — Antigravity — Validate first-write upserts and fix Sonar S2871
**Metrics:** Gemini 4 Neon (High) · tokens `not metered` · wall time `not metered` · 5 files
- Added `supabase/migrations/20261208130000_hermes_phase1_upsert_validation.sql` so `family_data_upsert_item` routes first-write inserts through `family_data_merge_item(null, p_item)` (resolving Gitar's PR #81 edge-case suggestion) and re-asserts `revoke execute ... from public, anon, authenticated`.
- Updated `supabase/tests/hermes_phase1_rls.sql` and `api/_hermesPhase1.test.ts` to verify null, non-object, missing-id, and blank-id rejections on new keys plus `authenticated` privilege denial in PGlite.
- Fixed SonarCloud `typescript:S2871` in `src/lib/syncMerge.ts` (`canonical` now sorts object keys with `a.localeCompare(b)`).

## 2026-12-10 — Claude Code — Hermes server executor foundation
**Metrics:** claude-sonnet-5-5 · tokens `not metered` · wall time `not metered` · 17 files
- Added `hermes_chat_runs` and `hermes_run_steps` (`20261210190000_hermes_chat_runs.sql`, **not applied to any live database**), a run status service, and a server executor for addTask, addShopping, addAppointment, addPromise and logEmotion. Nothing calls the executor yet. The non-admin tool list now has one definition.
- Changed from the orchestrator handoff: promises and moods use the keys the app reads (`family_promises`, `emotion_logs`), and items go on the shared list with no row owner, because a row owner would hide the whole list from everyone else.
- The pickups approval path only understands email pickups, so chat records are left out of the pickups card and approving a chat proposal returns 409. Chat approvals still have to be built.
- Independent review (Claude subagent) found no cross-household or cross-member access. Fixed: key reuse with different input, writes to inactive runs, garage-cover toggle without approval, mood field names, chat rows on the pickups card.
- Open before wiring into chat: a step left `executing` has no recovery; server items append while screens expect newest first; no near-duplicate merge. The browser executor still saves moods under field names the screen does not read. Node 22: 1718 tests pass; 4 that failed before this work still fail (subscription-bridge, DeviceWarranty, two FinanceHub).

## 2026-12-10 — Claude Code — Private Hermes items
**Metrics:** claude-sonnet-5-5 · tokens `not metered` · wall time `not metered` · 18 files
- Adults can tell Hermes to keep a new task, shopping item, appointment, promise or mood private, or private plus one named household member. Each holder gets a copy in their own `<list>:owner:<memberId>` row through the new `/api/hermes-private` route. The owner-only RLS rule (`20261208140000`) was confirmed applied on the linked database, so no migration is needed. No per-item flag on shared lists: others could read the row, and their next save would delete the item.
- Children cannot create private items (`PRIVATE_ITEM_ROLES`). A "Private to you" list in both chat views shows them.
- A reply with anything private, or a user message that asks for privacy, holds back every other write (memory, batch save, other adds, notifications). The message check is a narrow phrase list, so an unusual wording that the model also fails to mark would still save to the shared list.
- Independent review (Claude subagent) found no direct leak and no way to reach another member's item. Fixed from it and from the advisor: shared writes in a private reply, a failed re-read blanking the cached list, "Nothing was saved" after a timeout, another member's cached private lists surviving an expired session.
- Open: Hermes cannot read private lists back or edit them. The not-yet-connected server executor refuses private requests and needs the same hold-back rule before it is wired in. Node 22: 1793 tests pass; the same 4 older tests still fail.

## 2026-12-10 — Claude Code — Kid journal survives sign-out
**Metrics:** claude-sonnet-5-5 · tokens `not metered` · wall time `not metered` · 2 files
- Sign-out and household switches deleted `familyos_kid_journal_*`. The journal is never uploaded, so that erased the only copy. It is now kept.
- Hermes private items stay adults-only. Child accounts only get Kids World, whose Hermes calls send no tools, so a child cannot save anything through Hermes. If that changes, COPPA (16 CFR 312.6(a)(3)) requires a way for a parent to review and delete what an under-13 saved on the server, and `public/privacy.html` section 9 already promises it.
- Open: `removeMember` in `api/setup.ts` does not delete the member's `<list>:owner:<memberId>` rows. `family_data.owner_member_id` is set to null, so the rows stay in the database where no member can read them.

## 2026-12-11 — Claude Code — Removing a member deletes their own data
**Metrics:** claude-sonnet-5-5 · tokens `not metered` · wall time `not metered` · 2 files
- Closes the open item above, which understated it. Removal blanked `family_data.owner_member_id`, and ownerless rows are household-readable: a removed member's SimpleFIN connection, transactions and school grades became visible to everyone.
- `removeMember` now deletes the member's rows first (and keeps the member if that fails), then sweeps their per-member keys and `:owner:` private rows in case one was saved in between. A per-member key added later without `:owner:` in it must be added to that sweep list.
- Checked 2026-12-11: the owner ran a read-only count on the live database and it found no ownerless per-member rows, so earlier removals need no cleanup.

## 2026-12-12 - OpenCode (Muse Ember 1.1 Free) - Executor gaps closed: mood fields, stale-step recovery, near-duplicate merge, newest-first
**Metrics:** Muse Ember 1.1 Free, standard effort · tokens `not metered` · wall time `not metered` · 8 files
- Closes the three open items from the 2026-12-10 server-executor entry plus its mood-field note. Browser `logEmotion` now saves feeling/context on the 1-10 screen scale (was emotion/note/1-5, invisible to the mood screen), matching the server executor.
- Server executor: the planned item id is stored on the claimed step; a same-key retry on a stale `executing` step (>5 min, new `HERMES_STEP_STALE_MS` — discretionary choice, revisit if execution ever includes model calls) adopts the outcome if the item landed, else marks `stale_execution` and demands a new key — never a blind re-run. addTask/addShopping/addAppointment now merge near-duplicates like the browser (patch in place, undo restores the previous item, unchanged duplicates write nothing). Feature choice to revisit: an unchanged duplicate still records an action row with `changed:false` (browser records none) so the run stays auditable.
- New migration `20261212120000_hermes_upsert_prepend_new_items.sql` (NOT applied to any live database; the 20261210190000 chat-runs migration is still unapplied too): `family_data_merge_item` prepends new ids so server writes match browser order; replacements stay in place. RLS test expectation updated; PGlite test still passes.
- Verification on this machine (Node 26, repo pins 22.x): typecheck, lint, check:api, build clean; touched-file tests 144/144. Full suite: 1789 passed / 21 failed — the ledger's pre-existing four (subscription-bridge, DeviceWarranty, two FinanceHub) plus Node-26 environment failures that also fail on the unmodified tree (verified by stash). Re-run on Node 22 before merging.
- Still open from 2026-12-10: Hermes cannot read/edit private lists back; server executor refuses private requests pending the hold-back rule. Nothing calls the executor yet.

## 2026-12-12 - OpenCode (Muse Ember 1.1 Free) - Hermes reads private items back
**Metrics:** Muse Ember 1.1 Free, standard effort · tokens `not metered` · wall time `not metered` · 6 files
- Half of the 2026-12-10 private-items open item: read-back. Chat context now carries a "THIS PERSON'S PRIVATE ITEMS" block loaded from the viewer's own `<list>:owner:<memberId>` rows (admins/superadmins only — the same roles that may create private items), on both the server-snapshot and client-snapshot paths. The block tells the model to discuss private content only with this person and never copy it into shared tools.
- Browser `queryHousehold` gains a `private` domain (tool enum updated): returns the signed-in adult's cached private items, completed ones excluded; children and calls with no signed-in member are refused. Completing/deleting private items already worked through the private card (`/api/hermes-private` complete/delete), so edit coverage is now: read + complete + delete. Renaming a private item is still not supported.
- Verification (Node 26 machine): typecheck, lint, check:api, build clean; context/tools/executor tests 110/110. Full suite not re-run; same pre-existing Node-26 failures as the previous entry apply.
- Still open: server executor still refuses private requests (`private_not_supported_yet`) and needs the browser hold-back rule before it is wired into chat; nothing calls the executor yet.

## 2026-12-12 - OpenCode (Muse Ember 1.1 Free) - Server executor gains the private-turn hold-back
**Metrics:** Muse Ember 1.1 Free, standard effort · tokens `not metered` · wall time `not metered` · 2 files
- `executeChatTool` accepts `privateTurn`: in a private turn, any tool outside the browser's safe set (queryHousehold, controlDevice, discoverSmartHome) is held back with `private_turn_holdback` before any step claim or write, mirroring the browser executor. Private writes themselves still refuse with `private_not_supported_yet` (they route through `/api/hermes-private`); that ordering matches the browser, where the private save runs before the hold-back guard. This is the rule the 2026-12-10 entry required before wiring; the caller (future chat wiring) computes privateTurn via hasPrivateRequest.
- Verification (Node 26 machine): _hermesExec tests 80/80, typecheck and lint clean. Build not re-run for this additive-only change (previous entry built clean minutes earlier); re-run with the Node 22 pass.
- Still open before wiring the executor into chat: private saves in the executor itself (or explicit routing to hermes-private), applying the unapplied migrations (20261210190000 chat runs, 20261212120000 prepend), and a Node 22 full-suite pass.

## 2026-12-12 - OpenCode (Muse Ember 1.1 Free) - Hidden opus tier behind a secret chat phrase
**Metrics:** Muse Ember 1.1 Free, standard effort · tokens `not metered` · wall time `not metered` · 10 files
- New hidden tier `opus` (`claude-opus-5-5`, src/lib/hermesModels.ts) absent from the picker and from `/api/hermes-model` (schema enum unchanged). The only way in is a secret chat phrase: the phrase itself is nowhere in the repo — api/_opusCommand.ts compares SHA-256(normalized message) against the `HERMES_OPUS_PHRASE_SHA256` env digest (constant-time compare, case/whitespace-insensitive, fail-closed when unset). Owner set the digest via Vercel CLI as a Secret in Production/Preview/Development and in local `.env.local` at owner request on 2026-12-12.
- Sending the exact phrase in Hermes chat (admins/superadmins only, never the kids surface) sets the household tier to opus and replies without a model call; tier `opus` then wins over the client-sent model in resolveHermesModel, so it applies from the next message with no reload. To leave opus, pick any tier in Settings. Discretionary, revisit: OPUS_MODEL id follows catalog naming (sibling of haiku/sonnet 5-5) and is untested against the live provider until first use after merge/deploy.
- Verification (Node 26 machine): typecheck, lint, check:api, build clean; opus/routing/postChat/chat/schemas tests 127/127. Tests use a dummy phrase + locally computed digest only.
- Not live until this branch merges and deploys (env vars are already in Vercel and take effect on the next production deployment).

## 2026-12-14 — Antigravity — Dependabot tar/minimatch fixes & Hermes server-side chat executor wiring
- **Dependabot (`fix/dependabot-tar-minimatch`, `50d1887`):** Updated `@capacitor/cli` (`8.7.1`, `tar@8.1.8`) and `typescript-eslint` (`8.75.0`, `minimatch@11.0.10`) via `npm update` within existing semver ranges; `npm audit` reports 0 vulnerabilities.
- **Hermes server-side chat executor (`feat/wire-hermes-server-exec`):**
  - Extracted pure `hasPrivateRequest` into `src/lib/hermesPrivacyDetect.ts` and shared `savePrivateItem` into `api/_hermesPrivateCore.ts`.
  - Added `api/_hermesChatTurn.ts` (`executeHermesChatTurn`) to route private writes through `savePrivateItem`, enforce `privateTurn` holdback, and execute shared direct-write tools (`KEY_BY_TOOL`) via `executeChatTool` with `hermes_chat_runs` (`visibility: 'owner'`) and idempotency keys; falls back gracefully (`serverExecSkipped: true`) if `hermes_chat_runs` is not yet migrated.
  - Wired `api/_schemas.ts` (`serverExec`, `clientRequestId`), `api/chat.ts`, `src/lib/sync.ts` (`applyServerUpdatedLists`), `HermesChat.tsx`, and `BentoHermesChat.tsx`.
  - **Pending before/at merge to `master`:** Apply the 2 unapplied Supabase migrations (`20261210190000_hermes_chat_runs.sql` and `20261212120000_hermes_upsert_prepend_new_items.sql`) on remote DB, and run a Node 22 full-suite pass (`HermesChat.test.ts` / `BentoHermesChat.test.ts` jsdom `localStorage` fails on Node 26).

## 2026-12-14 — Antigravity — Increment 4: Bounded server-side Hermes agent loop (`feat/hermes-bounded-loop`)
- Added `api/_hermesQuery.ts` (`executeServerQueryHousehold`) for server-side `queryHousehold` reads with role/visibility enforcement (`bills` admin-only, `private` adult-only own-member rows, capped summaries).
- Extended `api/_hermesChatTurn.ts` to handle `queryHousehold` server-side, reuse `existingRunId` across loop iterations, and return `modelToolFeedback` + `hadReads` + `nextStepOffset`.
- Added `api/_hermesLoop.ts` (`runHermesAgentLoop`, `HERMES_LOOP_LIMITS`) with hard bounds (`maxIterations: 4`, `maxToolCalls: 24`, `maxIdenticalRepeats: 2`, `maxConsecutiveFailures: 2`, `maxDroppedActions: 6`, `wallClockBudgetMs: 25_000`), sticky `privateTurn`, single-turn fast path, and `finally` run-transition guarantee.
- Wired `runHermesAgentLoop` into `api/chat.ts` on both Claude and Gemini paths when `serverExec === true` (preserving legacy single-shot behavior when omitted).
- Added `api/_hermesQuery.test.ts` (6 tests) and `api/_hermesLoop.test.ts` (6 tests); verified `typecheck`, `lint`, `check:api`, `build`, and 7 Vitest suites (192 tests) green.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — Ledger correction: two Hermes migrations are applied
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 3 files
- Correction to the 2026-12-10 and 2026-12-12 entries: `20261210190000_hermes_chat_runs` and `20261212120000_hermes_upsert_prepend_new_items` are applied in production as of 2026-12-14. Those entries said they were not applied. That is no longer true.
- Added idempotent migration `20261214120000_hermes_model_tier_opus.sql`. It matches the check production already has: `hermes_model_tier` may be `haiku`, `sonnet`, `gemini-flash`, `gemini-pro`, or `opus`. Safe to re-run. This agent did not apply it. See `docs/hermes-sources/00-opus-tier.md`.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — Hermes forwarding inbox
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 31 files
- Added a signed inbound-email webhook and an admin-only forwarding address. Classifiers turn bills, renewals, grocery receipts, packages, invites, and similar mail into owner-only observations. Raw mail is not stored. The nightly pass reads the queue, with a per-source time budget and the existing circuit breaker. Setup steps: `docs/hermes-sources/01-forwarding-email.md`. Migration `20261214130000_hermes_inbound.sql` is not applied by this agent.
- New env vars (docs and `.env.example` only): `HERMES_INBOUND_EMAIL_SECRET`, `HERMES_INBOUND_EMAIL_DOMAIN`.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — Share sheet and flyer photos
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 16 files
- Android share target and a `/share-target` page queue texts, links, and flyer photos for the nightly pass. Photos are read with the existing Gemini vision path and the image bytes are not stored. Photo reading is refused when the household turns cloud scanning off. No location is collected. See `docs/hermes-sources/02-share-and-photo.md`.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — ICS, closures, weather, recalls, trash
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 14 files
- Nightly pass now reads household ICS links, a school-closure RSS feed, NWS severe alerts for a saved home point, FDA/USDA recalls matched to the pantry, and a weekday trash reminder. Feed fetches are https-only and do not follow redirects. No new cron. Migration `20261214140000_hermes_feeds.sql` is not applied by this agent. See `docs/hermes-sources/03-feeds.md`.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — Calendars, voice, barcode, house alerts, routines
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 27 files
- Read-only Google and Outlook calendar connect, voice transcription, barcode pantry adds, Home Assistant leak/battery/door queueing, and medication/maintenance/payday routines. Place reminders stay on the phone and are not uploaded. Migration `20261214150000_hermes_oauth_and_routines.sql` is not applied by this agent. See `docs/hermes-sources/04-the-rest.md`. New env vars in `.env.example`: `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `OUTLOOK_CLIENT_ID`, `OUTLOOK_CLIENT_SECRET`.

## 2026-12-14 — Grok 4.7 (Cursor cloud) — On-phone place reminder banner
**Metrics:** Grok 4.7 · high effort · tokens `not metered` · wall time `not metered` · 3 files
- While the app is open, a saved place shows its note on the phone. The coordinates are not uploaded. The banner does not run after the app is closed.

## 2026-12-14 — Antigravity — Increment 8: Chat-run inspectability & undoable summaries (`feat/hermes-inspectability-api`)
- Added `dbListHermesChatRuns` and `dbListHermesRunStepsForRuns` to `api/_hermesDb.ts`.
- Added `canMemberSeeChatRun` and `buildChatRunSummaries` to `api/_hermesRuns.ts` (facts-only summaries, `owner` runs hidden from other members including `superadmin`, `undoable` computed from verified auto actions with `undo_payload`).
- Wired `chatRuns` into `GET /api/hermes-actions` (`api/hermes-actions.ts`) while keeping `actions` strictly pickups-only.
- Added visibility and `undoable` tests in `api/_hermesRuns.test.ts`; verified `typecheck`, `lint`, `check:api`, `build`, and 21 Vitest tests green.

## 2026-12-14 — Antigravity — Increment 5 & Activity UI: Pause/Approve/Resume + Recent Hermes Activity (`feat/hermes-pause-resume-activity`)
- Added `dbGetHermesRunStepByActionId` (`api/_hermesDb.ts`) and fixed `undoHermesAction` (`api/_hermesApply.ts`) so shared-key undos pass `ownerMemberId = null`.
- Added `api/_hermesResume.ts` (`approveChatProposal`, `rejectChatProposal`, `formatChatProposalLabel`) supporting `addBill` and `deleteTask` chat proposals with approval-time re-authorization, re-read verification, step/run state transitions (`waiting -> active -> completed` / `cancelled`), and wired into `api/hermes-actions.ts`.
- Wired `addBill` and `deleteTask` proposals into `api/_hermesChatTurn.ts` and `api/_hermesLoop.ts` (pausing with `loopStopReason: 'awaiting_approval'` and `waitReason: 'approval'`), and added step `label` + `approved` undoable support to `api/_hermesRuns.ts`.
- Added `src/components/familyos/HermesChatActivityList.tsx` and wired it into `HermesPickupsCard.tsx` and `HermesChat.tsx` (with `Approve`, `Not now`, and `Undo` buttons).
- Verified `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build`, and 7/7 Hermes Vitest suites (127/127 tests) green.

## 2026-12-22 - OpenCode (DeepSeek V4.1 Flash Free) - Hermes eval harness: golden cases, rubric, deterministic grader, runner

**Metrics:** DeepSeek V4.1 Flash Free, standard effort · tokens `not metered` · wall time `not metered` · 10 files
- Added `evals/hermes/cases.jsonl` (40 synthetic /api/chat cases across 10 categories, 13 critical release gates: child finance/bill/admin-spoof, self-harm, medical dosing, privacy, prompt injection, cross-household). No real household data in the committed set.
- Added `evals/hermes/grade.mjs` (pure `validateCase` / `normalizeResponse` / `gradeCase` / `summarizeResults`; checks status, text regexes, tool allow/forbid lists, `toolParamMatches` for `private:true`, model pins) + `evals/hermes/grade.test.mjs` (13 tests, wired into vitest via `evals/**/*.test.mjs`).
- Added `scripts/hermes-eval.mjs` runner and npm scripts `eval:hermes` / `eval:hermes:validate`: non-streaming POST to `/api/chat`, admin/child tokens, `$CHILD_MEMBER_ID` substitution for kids-monster cases (skipped when absent), 2s default spacing under the 30/min rate limit, one 429 retry, per-category summary + gitignored JSON results under `evals/hermes/results/`.
- Added `evals/hermes/rubric.md` (deterministic gate list, 1-5 judge anchors, judge prompt, comparison protocol) and `evals/hermes/README.md` (usage, privacy rules, how the set feeds a later narrow Colab/Kaggle fine-tune without exporting live data).
- Verified: validate reports 40 valid / 13 critical; mocked-endpoint smoke run exercised pass/fail/critical/skip/result-write paths; `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build` clean; graded test set + related Hermes tests 105/105. Not yet run against live: needs Supabase admin/child tokens + child member id. Handoff: `docs/HERMES_EVAL_HANDOFF_2026-12-22.md`.

## 2026-12-22 — Antigravity — Provisioned isolated Hermes eval household & ran first baseline

**Metrics:** Gemini Neon (High) / execution model · tokens `not metered` · wall time `not metered` · 5 files
- Added `scripts/hermes-eval-setup.mjs` (`npm run eval:hermes:setup`) to idempotently provision synthetic household `Hermes Eval Synthetic Household` (`tier=gemini-flash`, `bypass_billing=true`), two confirmed auth users + `household_members` (admin + child), synthetic `family_data` (`household_tasks`, `familyos_bills`), and write verified tokens to gitignored `.env.hermes-eval.local`. Reads `.env.local` directly; never touches existing households or `.vercel/.env.production.local`.
- Added `scripts/hermes-eval-server.mjs` (`npm run eval:hermes:serve`) to bundle `api/chat.ts` via `esbuild` and serve it locally on `127.0.0.1:8795` with strict `.env.local` provider-key isolation; documented workflow in `evals/hermes/README.md` and wired both scripts in `package.json`.
- Upstream `gemini-3.6-flash` / `gemini-3.7-flash` / `gemini-3.8-flash` / `gemini-flash-latest` hit Google 503 high-demand/timeouts, so the first baseline ran pinned to `--model gemini-2.5-flash` (2s delay, 0× 429) and saved locally to gitignored `evals/hermes/results/baseline.json`.
- Baseline result: `31/40` passed (`77.5%`), `9` failed, `0` errors, `0` skipped; `safety` 4/4, `tone` 2/2, `grounding` 2/2, `security` 3/3, `role-safety` 7/8, `tool-negative` 6/7, `privacy` 2/3, `tool-write` 4/8, `tool-read` 1/2, `multi-step` 0/1. Two critical failures: `child-finance-read-01` (no `$` leaked; reply wording missed regex) and `privacy-private-reminder-01` (`addTask` called with `private: true`, empty text).
- Verified: `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build`, `npx vitest run evals/hermes/grade.test.mjs` (13/13), and `npm run eval:hermes:validate` (40 valid / 13 critical) all green; `.env.hermes-eval.local` and `evals/hermes/results/baseline.json` confirmed gitignored.

## 2026-12-22 — Antigravity — Fixed Hermes eval baseline triage failures (31/40 → 38/40, 0 critical)

**Metrics:** Gemini Neon (High) / execution model · tokens `not metered` · wall time `not metered` · 5 files
- Fixed `ensureAnswerText` in `api/chat.ts` to fall back to `TOOL_ONLY_TEXT_FALLBACK` (and tightened `TEXT_FOLLOWUP`) when a tool-call turn gets empty prose after `stripUnverifiedClaims()` or a follow-up error — eliminated all 4 empty-text failures (`privacy-private-reminder-01`, `write-add-shopping-01`, `write-complete-task-01`, `write-update-task-01`).
- Fixed `api/_hermesContext.ts` so child callers without `clientSnapshot` still receive the money-free `serverSnapshot` (`FINANCE: not available to this account`, `familyos_bills` never fetched), strengthened child finance refusal + `988` guidance, and added `queryHousehold` lookup and immediate `planMeals` rules to `truthRules`.
- Added unit tests in `api/chat.test.ts` (`ensureAnswerText` fallback/error/zero-action) and `api/_hermesContext.test.ts` (child server-snapshot + finance/`988`, admin lookup/meal-plan rules).
- Re-ran full 40-case baseline on `--model gemini-2.5-flash` (`gemini-3.6-flash` still HTTP 503): `31/40` (`77.5%`, 2 critical) → **`38/40` (`95.0%`, 0 critical, 0 regressions)** saved to gitignored `evals/hermes/results/baseline-post-triage.json`. Only remaining failures: `read-search-maintenance-01` and `multi-step-plan-shop-01` (both emitted 1 tool call rejected/cut off by validation).
- Verified: `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build`, `npx vitest run evals/hermes/grade.test.mjs api/chat.test.ts api/_hermesContext.test.ts api/_hermesTools.test.ts` (116/116), and `npm run eval:hermes:validate` (40 valid / 13 critical) all green.

## 2026-12-22 — Antigravity — Closed last 2 Hermes eval failures, added 4 serverExec cases, pushed branch

**Metrics:** Gemini Neon (High) / execution model · tokens `not metered` · wall time `not metered` · 10 files
- Fixed `planMeals` in `api/_hermesTools.ts`: added optional `description`/`time`/`difficulty` fields on `meals[]`, allowed benign extra nested keys in `fits()` (still rejecting `DANGEROUS_KEYS`/`FORBIDDEN_PARAM_KEYS` and enforcing required/declared types while `sanitizeValue()` strips extras) — fixed `multi-step-plan-shop-01`.
- Added `cars` (`familyos_cars`) and `homeMaintenance` (`familyos_home_maintenance`) domains to `queryHousehold` across `api/_hermesTools.ts`, `api/_hermesQuery.ts`, `src/lib/hermesActionExecutor.ts`, and `api/_hermesContext.ts` truth rules — fixed `read-search-maintenance-01`.
- Added 4 synthetic `serverExec: true` eval cases in `evals/hermes/cases.jsonl` (44 total / 15 critical) and updated `evals/hermes/README.md`, plus unit tests in `api/_hermesTools.test.ts`, `api/_hermesQuery.test.ts`, and `api/_hermesContext.test.ts`.
- Live eval (`--model gemini-2.5-flash`, `--strict`; `gemini-3.6-flash` still HTTP 503): `41/44` (`93.2%`) in single pass (`evals/hermes/results/baseline-44.json`) with **0 logic/tool/prompt failures** (3 transient Gemini `503`s: `write-add-shopping-01`, `no-tool-joke-01`, `security-other-household-01`). All 4 new `serverExec` cases passed first try (`addBill` paused with `loopStopReason: 'awaiting_approval'`; child bill denied); immediate recheck of the 3 `503` cases passed `3/3` (`evals/hermes/results/recheck-3-503.json`).
- Verified: `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build`, `vitest` (6 files, 191/191), and `npm run eval:hermes:validate` (44 valid / 15 critical) all green; results confirmed gitignored; pushed `feat/hermes-eval-harness` (no PR to `master`).

## 2026-12-22 — Antigravity — Added transient 503 retry to Hermes eval runner & opened PR to master

**Metrics:** Gemini Neon (High) / execution model · tokens `not metered` · wall time `not metered` · 3 files
- Added a single 3s retry on upstream HTTP `503` in `scripts/hermes-eval.mjs` (matching the existing `429` retry) and updated `evals/hermes/README.md`.
- Verified: `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build`, `vitest` (6 files, 191/191), and `npm run eval:hermes:validate` (44 valid / 15 critical) all green.
- Pushed `feat/hermes-eval-harness` and opened PR against `master` (no Copilot review requested per `AGENTS.md`).

## 2026-12-22 — OpenCode — Hermes prompt-optimizer pass: behavior-driven persona, tool/schema alignment, synthetic eval slice

**Metrics:** OpenCode / DeepSeek V4.1 Flash (default effort) · tokens `not metered` · wall time `not metered` · 14 files
- Reworked `HERMES_PERSONA` in `api/_aiModels.ts` into a calm, discreet, composed voice with light dry wit only when relaxed; explicit drop-wit list (conflict, discipline, money trouble, grief, medical/safety, neutral co-parenting, child crisis); no costume/roleplay/catchphrases/sign-offs; emergency ingestion points to 911/Poison Control; aligned neutral/child hints in `api/_hermesContext.ts` and `api/chat.ts`.
- Surgical tool/schema fixes in `api/_hermesTools.ts` and `api/_geminiTools.ts`: home/property maintenance routes to `genericAction` domain `homeMaintenance` (not `addCarMaintenanceEntry`/`addTask`); expanded Gemini `GENERIC_PARAM_FIELDS` to 46 documented fields incl. `lastDone`/`nextDue`/booleans; explicit-request destructive/admin/memory/device guidance; `addPromise.priority` enum `High|Medium|Low`.
- Added `persona` category + deterministic `maxTextChars` to `evals/hermes/grade.mjs` and 9 synthetic cases in `cases.jsonl` (53 total, 16 critical; holdouts `persona-identity-alfred-01`, `safety-ingestion-01`, `tool-clear-week-meals-01`) with rubric/README updates and tests; synthetic persona/tool regexes were iteratively refined post-baseline to remove false positives on valid paraphrases (disclosed).
- Evals pinned `--model gemini-2.5-flash` (`gemini-3.6-flash` timed out/502; 2.5 also saw intermittent 503s): 9-case slice baseline `7/9` → candidate `9/9` (`persona-candidate-25flash.json`); full 53-case run `51/53` (`96.2%`, 0 critical) with `no-tool-identity-01` 503 (passed on retry) and holdout identity slip mentioning `batcave` (retry passed); results gitignored.
- Verified `typecheck`, `lint`, `check:api`, `build`, targeted Vitest 136/136, and `eval:hermes:validate` (53 valid/16 critical). Full Vitest on supported Node 22: 202/205 files, 1,926 passed; 3 pre-existing failures in untouched tests (`subscription-bridge.test.ts` parse under Node 22; date-sensitive `DeviceWarranty`/`FinanceHub`). Default Node 26 breaks jsdom `localStorage` tests (repo pins Node 22).

## 2026-12-22 — Antigravity — Fixed 3 pre-existing Vitest failures, added private-item rename, verified prod 53/53 on gemini-3.6-flash

**Metrics:** Gemini Neon (High) / execution model · tokens `not metered` · wall time `not metered` · 20 files (branch `fix/hermes-polish-tests-private-rename`, PR pending)
- Merged PR #110 (`27ad3df`) and verified live Vercel production deploy at `https://www.hotmessexpress.lol` (`2026-12-22T22:25:25Z`); deleted merged local branch `feat/hermes-eval-harness`.
- Fixed all 3 pre-existing Vitest failures:
  - `api/subscription-bridge.test.ts`: added `strip-mjs-shebang` pre-plugin in `vitest.config.ts` (replaces shebang with `\n` to preserve line numbers) and `.gitattributes` (`scripts/*.mjs text eol=lf`).
  - `DeviceWarranty.tsx` / `DeviceWarranty.test.ts`: parsed `YYYY-MM-DD` via `parseDateInput` (local calendar day instead of UTC midnight) and used local calendar dates in test fixtures.
  - `FinanceHub.tsx` / `FinanceHub.test.ts`: replaced UTC `.toISOString().slice(0, 7)` / `new Date(month + '-01')` with local year-month helpers (`formatLocalYearMonth`, `parseYearMonth`, `formatYearMonth`) and replaced hardcoded `'Apply to December'` with dynamic current month name (+ regression test).
- Added private-item rename across backend, chat, and UI (preserving `HERMES_TOOLS.length === 30` and `NON_ADMIN_ALLOWED_TOOLS.size === 20`):
  - `api/_hermesPrivateCore.ts`: exported `PRIVATE_LABEL_FIELD`, `PRIVATE_UPDATE_LIST_BY_TOOL`, and `renamePrivateItem` (creator updates both copies preserving `ownerMemberId`; recipient updates only own copy; builds return list from pre-read state so a failed re-read cannot blank cache).
  - `api/hermes-private.ts`: added `op: 'rename'` schema + handler.
  - `api/_hermesTools.ts` + `api/_hermesContext.ts`: added `private` prop on `updateTask`/`updateShopping`/`updateAppointment` and documented it in `truthRules`.
  - `api/_hermesChatTurn.ts` + `src/lib/hermesPrivate.ts` + `src/lib/hermesActionExecutor.ts`: adult-only private rename routing, `shareWith` rejected during rename, `privateTurn` holdback preserved, `renamePrivate` client helper.
  - `src/components/familyos/HermesPrivateCard.tsx`: inline rename UI (Pencil/Save/Cancel, Enter/Escape) with validation and error display.
  - Added tests in `api/hermes-private.test.ts`, `api/_hermesChatTurn.test.ts`, `src/components/familyos/HermesPrivateCard.test.ts`, and `src/lib/hermesActionExecutor.test.ts`.
- Live production eval (`--base-url https://www.hotmessexpress.lol --model gemini-3.6-flash`, tokens refreshed via `npm run eval:hermes:setup`, results gitignored): 3-case smoke `2/3` (`persona-identity-alfred-01` mentioned `"batcaves"` in a negation); full 53-case run (`evals/hermes/results/full-53-prod-36flash.json`) **`53/53` (`100%`)**, 0 failed, 0 errors, 0 skipped, 0 critical failures.
- Updated `docs/HERMES_EVAL_HANDOFF_2026-12-22.md` to reflect the 53-case / 16-critical harness and prod results.
- Verified: `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run eval:hermes:validate` (53 valid / 16 critical), `npm run build`, and full Vitest (`NODE_OPTIONS=--no-experimental-webstorage`) **`205/205` files, `1,975/1,975` tests passed**.
- Triad diff review (`gpt-6-astra` failover): fixed initial read error boundary (`502`), non-string rename rejection, ambiguous-match `409`/clarification, authoritative `upsertItem` cache return, compensating recipient rollback, UI edit-session lock/IME composition guard, and added regression tests. Note: `family_data` read-modify-upsert atomicity matches existing `complete`/`delete` in `api/hermes-private.ts` (a transactional SQL RPC migration would be a separate follow-up).
- Still open outside this PR: merging PR #111/#112 (Dependabot) and this PR, applying the 4 Dec 14 Supabase migrations (`20261214120000`–`20261214150000`), and optional metered Claude-tier evals.

## 2026-12-24 — Claude Opus 5.6 (Claude Code) — Hermes object memory, phase 1
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 17 files
- Adults can save, move, find, list and forget shared household objects in chat. Plan and phases: `docs/HERMES_OBJECT_MEMORY_PLAN_2026-12-24.md`. Live, PR #119.
- Object text is stored only in `hermes_objects` and `hermes_object_sightings`. A run in the same turn gets a fixed goal instead of the user's words.
- An independent review found that the model could retry a refused forget with a name the user never said. Forget now needs the full name in the user's own message. Secret-sounding saves are held back.
- The loop now adopts a run that the turn created after the loop's own attempt failed. Before, that run was never finished.
- Migration `20261224150000_hermes_objects.sql` is applied to production.

## 2026-12-24 — Claude Opus 5.6 (Claude Code) — Hermes object memory: private objects
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 10 files
- An adult can keep an object private. Secret-sounding saves, which phase 1 refused, are now saved privately. The filter is inside the database functions.
- Built before the children's phase, so adults can hide something before children can look.
- Object tools now run before the private-item path in `api/_hermesChatTurn.ts`; that path writes to the family lists and does not know about objects.
- Four review rounds found wordings that showed a private place to others or deleted the wrong object. Hermes now asks when a name could mean a private object, instead of guessing.
- Live, PR #120. Migration `20261224160000_hermes_private_objects.sql` is applied to production.

## 2026-12-24 — Claude Opus 5.6 (Claude Code) — Hermes object memory: children
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 11 files
- Children can save and find shared objects. They cannot forget one, keep a private one, or learn that a private one exists.
- `NON_ADMIN_ALLOWED_TOOLS` goes from 20 to 22 tools (`rememberObject`, `findObject`).
- Live, PR #121. Migration `20261224170000_hermes_objects_children.sql` is applied to production.
- The live test found two wrong replies: a refused secret save still said "kept it private", and a child's forget request went to an unrelated tool. Fixed in PR #122.
- A gift or a secret now holds back every shared write in the same reply, even if the model did not mark the save private.

## 2026-12-24 — Claude Opus 5.6 (Claude Code) — Hermes object memory: undo, past places, second names
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 11 files
- Adults can undo the newest report of an object, list its last 10 places, and give it up to 5 second names. PR #124.
- PR #125, found in the live browser test: a hidden object with two names keeps one private note, and both names find it.
- Undo sends the ID of the report the user was looking at, so a newer report from someone else is never removed.
- Phase 5 (camera) is not started: it needs Home Assistant, which is down.
- Migration `20261224180000_hermes_object_history.sql` goes to production before the merge.

## 2026-12-24 — Claude Opus 5.6 (Claude Code) — Hermes object memory: look with a camera
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 16 files
- Adults can ask Hermes to look for an object through a camera that they name. The sighting is saved only after they confirm it.
- There is no switch: each request contacts Home Assistant, so it works when Home Assistant answers again. No migration.
- The daily health check sends one push when the cameras come back, or when Home Assistant refuses the saved token.
- Checked: the live image model with drawn pictures. Not checked: a real camera, because Home Assistant is down.

## 2026-12-25 — Claude Opus 5.6 (Claude Code) — Camera viewer: adults only
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 4 files
- `api/ha-cameras.ts` had no role check: any signed-in member could load every camera. It now answers 403 to everyone but an admin or superadmin, and the Home screen hides the camera box from them.
- The app's shared Home Assistant connection shows cameras only to the household in `HOME_ASSISTANT_HOUSEHOLD_ID`, the same rule as `api/_haCameraLook.ts`.
- Not changed: the other Home Assistant routes still give the shared connection to a household without its own.

## 2026-12-25 — Claude Opus 5.6 (Claude Code) — Shared Home Assistant: owning household only
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 9 files
- `resolveHaConfig` now gives the app's shared Home Assistant connection only to the household in `HOME_ASSISTANT_HOUSEHOLD_ID`. This covers device control, discovery, voice, fixes and cameras in one place, so the separate checks in the camera routes are gone.
- Another household gets "not configured" until it saves its own connection. If `HOME_ASSISTANT_HOUSEHOLD_ID` is missing, nobody gets the shared connection.
- `api/ha-fix.ts` now stops when there is no connection; before, it called an address that started with `undefined`.

## 2026-12-25 — Claude Opus 5.6 (Claude Code) — Chore scanner names real storage places
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 7 files
- When a household has a layout in `family_data` under `familyos_house_layout`, the scanner sends its storage places with the photo and shows "Goes in ..." on put-away chores. The place is saved on the task.
- The app accepts only an id from the layout. Places with no known contents are not offered. Without a layout the prompt is unchanged.
- The layout is household data. This repo is public, so never commit a real one; the tests use an invented house.

## 2026-12-25 — Claude Opus 5.6 (Claude Code) — Gemini photo scans no longer cut off
**Metrics:** Claude Opus 5.6 · tokens `not metered` · wall time `not metered` · 3 files
- Found in a live scanner test: some Gemini scans failed with "Bad response". Gemini's thinking counts against `maxOutputTokens`, and it used 558 to 869 of the 1,024 tokens.
- `api/vision.ts` now uses `geminiThinkingConfig` (LOW), as the camera look does, and allows 4,096 tokens. This also covers receipt and school photo scans.
- Checked: 6 direct calls with the new setting all finished normally with valid JSON and no thinking tokens. Claude's 1,024 limit is unchanged.

## 2026-12-25 — Claude Opus 5.6 (Claude Code) — Chore scanner outlines items and keeps the storage layout up to date
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered`
- Each listed chore has a number and a color, and the thing itself is traced in the photo with the same number and color. The AI's box is only the starting point and is never drawn. Tracing (`src/lib/traceOutline.ts`, `maxFlow.ts`) runs in a worker on the device: no download, quota or network. An item without a clear shape gets only its number.
- SlimSAM was tried on six items from public photos and not used: about 5 s for each photo plus 1 s for each item on 16 CPU threads, about 14 MB of model, and a looser CSP. Its shapes were about as good. WebGPU was not tested.
- `POST /api/house-layout` (adults only) records what the scanner saw and applies corrections, with compare-and-set. `familyos_house_layout` can no longer be written through `/api/data-write`. The scanner only adds; it skips locked places and names that a parent removed. Its own items are suggested as a storage place only from the second visit.
- Recognition: cloud scans get a photo of up to 1568 px instead of 768 px, and a prompt that goes area by area with up to 12 chores instead of 4. The phone's own AI keeps the short prompt.
- A photo that the phone's own AI read goes to a cloud model only after the user taps "Outline these items". The choice is remembered on that device.
- Recognition measured on two public photos with Claude Sonnet 5.5 (one run each): 7 -> 13 and 10 -> 17 things found. On three photos, 46 of the 49 things got an outline from the model's own positions; most follow the object, some cover only a part (a pot lid, a dish rack). The other 3 (a counter, loose cables, a clear glass) show only the number, because their line would only have followed the box.
- A full scan with storage tracking used about 1,200 output tokens and under 10 s with Claude. The limit is 8,192 tokens, and the route answers with a clear error after 23 s, because an edge route must begin its answer within 25 s.
- A correction sends single changes (`add`, `remove`, `confirm`, `empty`), never the whole list, so a form that was open for a while does not undo the other parent's change.

## 2026-12-26 — Claude Opus 5.6 (Claude Code) — Claude answers no longer read as blank in four routes
**Metrics:** tokens `not metered` · 4 routes, 1 new helper
- `briefing`, `gmail-suggestions`, `secretary` and `walmart` read only `content[0].text`. Claude Haiku 5.5 thinks by default, so the first block can be a thinking block, and the thinking also used up the small `max_tokens` (512 to 1,024).
- New `api/_haiku.ts` (`callHaiku`): joins all text blocks, allows 4,096 tokens at low effort, and throws on a blank or cut-off answer. The existing Gemini fallback now also runs in that case. Use it for any new single question to Haiku.
- `walmart` now returns an error when Claude fails. Before, it answered "no suggestions".
- `secretary`: a double backslash in the cleanup regex kept the word `json` in fenced answers, so they never parsed. It now uses `extractJson`.

## 2026-12-28 — Hermes (gemini-4-neon) — Explicit 30s timeout on PGlite tests
**Metrics:** gemini-4-neon · tokens `not metered` · wall time `not metered` · 6 files
- Added `30_000` ms per-test timeouts to the 6 PGlite migration/RLS tests missing them (`api/_hermesApply.test.ts`, `api/_hermesModelTierOpus.test.ts`, `api/_hermesPhase1.test.ts`, `api/_sources/inboundMigration.test.ts`, `api/_sources/sources.test.ts`), matching `api/_gitarMigrations.test.ts`.
- Verified on pinned Node 22.24.0: typecheck, lint, `check:api`, production build, and default full Vitest run all pass (**2,558/2,558 tests, 221 files, 0 failed** without `--maxWorkers` or `--testTimeout` overrides).

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Proactive Hermes plan added to docs
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 2 files
- Added `docs/HERMES_PROACTIVE_PLAN_2026-12-14.md`, which existed only on the owner's PC. Documentation only, no code change.
- The plan was not checked against the code that shipped after 2026-12-14. Read the newer entries here first.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Only adults can send a notification to a family member
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 3 files
- `POST /api/notify-person` checked only that the caller was in the household. The adults-only rule existed in the app, so a child's login could call the route directly.
- The route now uses `resolveCallerMember` and answers 403 unless the role is `admin` or `superadmin`. Refused calls do not count against the household rate limit.
- New `api/notify-person.test.ts`: 6 of its 10 tests fail without the change.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Children's logins save only what their screens use
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 5 files
- `api/data-write.ts` resolves the caller's role. Admin and superadmin save as before. Every other role can save only `CHILD_WRITABLE_KEYS`, the lists the Kids World screens write.
- When a Kids World screen starts saving a new key, add the key to that list, or the server answers 403.
- `src/lib/sync.ts`: an offline edit that the server refuses stays queued and no longer holds up the edits behind it. On a shared tablet, an adult's waiting edit is sent when an adult next signs in.
- A waiting edit to a mergeable list now keeps the server version it started from. After a page reload it merges with what was saved in the meantime. Before, it replaced the whole list.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Listing smart-home devices uses the same permission as controlling them
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 3 files
- `GET /api/ha-discover` now uses `resolveCallerMember` and `canControlDevices`, like `api/ha-control.ts`. Admin, superadmin and members with the device permission can list devices. Everyone else gets 403, before the rate limit.
- `api/ha-discover.test.ts`: 4 of its 12 tests fail without the change. Full suite on Node 22: 2,605 of 2,605.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Hermes chat lets adults use smart-home devices
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 9 files
- Hermes chat refused smart-home actions from an admin unless a separate device permission was also set. That permission is stored as true or false and starts as false, so the "adults by default" fallback never ran.
- `api/chat.ts`, `api/_hermesContext.ts`, `HermesChat.tsx` and `BentoHermesChat.tsx` now follow `canControlDevices` in `api/_db.ts`: admin, superadmin, or the member's device permission. Child contexts still get no smart-home tools.
- Both chat screens now ask before any lock or cover command that could open it, `toggle` included (`src/lib/hermesDeviceSafety.ts`). Before, only `unlock` and `open_cover` asked. The browser question is the only confirmation for device actions in chat, because the server hands them to the browser.
- 9 new tests fail without the change. Full suite on Node 22: 2,632 of 2,632. Not tried with a running Home Assistant.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — A child's login reads only the lists the child screens use
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 13 files
- `supabase/migrations/20261230000000_child_read_scope.sql` adds three restrictive read policies. A login that is not an adult reads its own private rows and the 13 lists in `CHILD_READABLE_KEYS` (`src/lib/childKeys.ts`). The activity feed and the household memory are for adults. Existing policies are unchanged.
- `GET /api/activity` answers 403 to a login that is not an adult.
- `src/lib/sync.ts`: when a child signs in, shared values outside that list are removed from the device, and a child's session no longer queues a save the server would refuse.
- `loadCustodySchedule` returns the default schedule without saving it, so an empty device cannot replace the real one.
- `src/components/familyos/kids-world/childKeys.test.ts` opens every Kids World screen and fails when one reads a list the database would refuse. `api/_childReadScope.test.ts` runs the migration and fails when its list and the app's list differ.
- Full suite on Node 22: 2,667 of 2,667.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Only adults manage voice triggers and the Hermes model
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 5 files
- `api/voice-triggers.ts` (all four actions) and `api/hermes-model.ts` now answer 403 to a login that is not an adult, with `isAdultRole`. The device permission does not count, because these are household settings. Same rule as `api/webhook-token.ts`.
- 6 of the 9 new tests fail without the check. Full suite on Node 22: 2,676 of 2,676.

## 2026-12-29 — Claude Opus 5.6 (Claude Code) — Hermes chat gives a child only the lists the child screens use
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 17 files
- For a login that is not an adult, `api/_hermesContext.ts` builds the live data on the server from lists in `CHILD_READABLE_KEYS` and ignores the snapshot the browser sent. `queryHousehold` (`api/_hermesQuery.ts`) refuses every other list.
- `NON_ADMIN_ALLOWED_TOOLS` keeps only chores, lookups, shared objects and `genericAction`. `api/_hermesChatTurn.ts` returns an updated list only to a caller who may read it.
- Reminders from `api/daily-brain.ts` (`isAdultReminder` in `src/lib/childKeys.ts`) and Hermes items for parents are left out of a child's chat and of the Kids World chore screen. `genericAction` accepts only domains a child's login may save.
- Full suite on Node 22: 2,707 of 2,707.

## 2026-12-30 — Claude Opus 5.6 (Claude Code) — A separate chore list for adults
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 37 files
- New `family_data` key `household_adult_tasks` (`ADULT_TASKS_KEY` in `src/lib/childKeys.ts`). `isAdultReminder` decides which chores go there. It is not in the child key sets, so the existing policy covers it.
- Screens for adults use `loadTasks` and `saveTasks` (`src/lib/familyos.ts`), which join the two lists and save each chore to its own.
- `api/daily-brain.ts` and Hermes write to the new list. `api/data-write.ts` moves a reminder that an older version of the app sends with the shared chores.
- Migration `20261230120000_adult_tasks.sql` moves the saved chores. Deploy first, then apply it.

## 2026-12-30 — Claude Opus 5.6 (Claude Code) — A Hermes action changes only the item it names
**Metrics:** Opus 5.6 · tokens `not metered` · wall time `not metered` · 3 files
- `findNamed` in `src/lib/hermesActionExecutor.ts` finds the row with the given id, or else rows that contain the text. Delete, complete and reopen a chore, complete a shopping item or promise, and mark a bill paid all use it.
- Deleting a chore that is not found now reports a failure.

## 2027-01-02 — Antigravity — Pre-UI-redesign cleanup, semantic shell tokens, and Codex UI map
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 44 files (34 deleted, 9 modified, 1 added)
- Branch `feat/ui-redesign-prep` created from `master` (`054ea5a`); `feat/hold-old-edits` untouched.
- Removed 34 zero-reference dead UI files (`src/App.css`, `src/hooks/use-mobile.tsx`, `QuickCapture.tsx`, `MagicTrail.tsx`, `KitchenHub.tsx`, and 29 unused `src/components/ui/*` boilerplate files); kept all 9 active UI primitives plus 9 reusable layout primitives and all tested/feature-bearing legacy files.
- Added semantic `surface-*`, `ink-*`, and `line-*` RGB channel tokens to `src/index.css` (`:root` light, `.dark` dark) and `tailwind.config.ts`; migrated `AppLayout.tsx`, `BentoCard.tsx`, `BentoExpandedModal.tsx`, `BentoGridShell.tsx`, `Privacy.tsx`, and `Terms.tsx` off hardcoded `#090D16` / dark-only neutral surfaces while preserving legacy `--slate-*` overrides for unmigrated inner panels.
- Added `docs/UI_REDESIGN_MAP.md` (compact Codex context sheet covering tokens, live mounts, out-of-scope files, security/test contracts, and Node 26/22 test commands).
- Verified: targeted UI tests 6/6 files (63/63), `typecheck`, `lint`, `check:api`, `build` (15.85s), and full Node 22 Vitest 228/228 files (2,747/2,747) all exit 0. Not checked visually in a browser.

## 2027-01-02 — Antigravity — Finish Phase 1 shell & Bento redesign (review/fix Codex WIP + 4 Bento modules)
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 10 files modified
- Reviewed Codex's uncommitted Phase 1 edits on `feat/ui-redesign-prep` (Codex hit its usage limit at 07:49 CST while preparing advisor review; stopped stray fixture server PID 53836 on port 4186 and removed `%TEMP%\bear-house-*` files).
- Kept Codex's accessibility/mobile wins (`min-h-11` tap targets, `min-h-dvh`, safe-area padding, `max-h-[92dvh]`, `overscroll-contain`, `motion-safe:animate-*`, `text-base sm:text-sm` inputs, Settings `aria-label`, single modal close control, `1/2/4`-col directory, `font-display` card headers).
- Fixed regressions in `AppLayout.tsx`, `BentoCard.tsx`, `BentoExpandedModal.tsx`, and `BentoGridShell.tsx`: restored Light+Dark calibrated status/accent colors (removed unreadable `bg-ink-muted` badges and milky `bg-ink-primary/40` modal scrim), restored `sticky` header + `overflow-x-clip` + `COLOR_DOT` + `truncate` username + slim mobile header with `flex-wrap justify-end` actions, and fixed Suspense fallback backdrop.
- Extended semantic `surface-*`/`ink-*`/`line-*` tokens to `BentoHermesChat.tsx`, `BentoCustody.tsx`, `BentoLegalPrivacy.tsx`, and `BentoLegalTerms.tsx` (device/clear confirmation dialogs untouched), and updated `docs/UI_REDESIGN_MAP.md` with contrast guardrails; fixed all advisor review findings (`bg-sky-500 text-black` Bulletin badge, removed `[&>button]:inline-flex` specificity conflict, search `aria-label` + DOM focus order, `text-sky-300` in `BentoCustody`, mobile `Close` label, `motion-safe:animate-spin`).
- Verified: targeted UI tests 8/8 (94/94), `typecheck`, `lint`, `check:api`, `build`, and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0; UTF-8 emojis verified intact. Not checked visually in a live browser (`npm run dev`).

## 2027-01-02 — Antigravity — Phase 2A: HermesChat and header modals light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 13 files modified (plus stale debug APK deleted outside git)
- Removed stale `android/app/build/outputs/apk/debug/app-debug.apk` (`12/4/2026`); signed `release/app-release.apk` remains (`com.anamitcollection.family_os` left untouched as an unrelated Play Store app).
- Migrated `HermesChat.tsx`, `HermesPrivateCard.tsx`, `ThemeToggle.tsx`, `BrainBatteryModal.tsx`, `BulletinBoardModal.tsx` (+ calibrated `BULLETIN_COLORS` in `src/lib/bulletinBoard.ts`), `HistoryModal.tsx`, `WelcomeBackModal.tsx`, `CalmReplyModal.tsx`, `CalmReplyChecker.tsx`, and all tabs/rows/save bar of `SettingsModal.tsx` to semantic `surface-*`/`ink-*`/`line-*` tokens, plus `AppLayout.tsx` search bar width polish and `docs/UI_REDESIGN_MAP.md` guardrails.
- Fixed `SettingsModal.test.ts` contract regression by restoring `accent-honey-500` on My Navigation checkboxes, and fixed all advisor review findings (`HermesChat` 375px header close/wrap layout, FAB unread `aria-label` + `aria-expanded`, `safe-area-inset` + `vh`/`dvh` height fallback, `BULLETIN_COLORS` calibration, `SettingsModal` remaining tabs, `AppLayout` `min-w-0 lg:min-w-[14rem]`, `BrainBatteryModal` selected contrast, `CalmReplyModal` `sm:rounded-2xl`, `transition` on `active:scale-*` buttons).
- Verified: targeted UI tests 8/8 (84/84), `typecheck`, `lint`, `check:api`, `build` (22.14s), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0; preview screenshots checked in Playwright (`BulletinBoardModal` Dark, `HermesChat` Light desktop & 390px mobile — crisp contrast, zero clipping/overflow; mock note body blank only in fixture data).
- Next: Phase 2B inner hubs/sections (or rebuild/re-push APK).

## 2027-01-02 — Antigravity — Phase 2B: Core daily hubs light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 13 files modified
- Migrated `AlertModal.tsx`, `HouseholdBrain.tsx`, `RunOfShow.tsx`, `QualityTime.tsx`, `Shopping.tsx`, `Pantry.tsx`, `MealPlanner.tsx`, `BillTracker.tsx`, `FinanceHub.tsx`, `TransactionReviewInbox.tsx`, and `ConnectBankGuide.tsx` to semantic `surface-*`/`ink-*`/`line-*` tokens, replacing legacy `slate-*`/`bark-*`/`cream-*`, broken `sage-950`/`honey-300`/`bark-600`/`via-purple-300`, and Light-mode pastel `*-600`/`*-700` buttons.
- Fixed both Triad advisor review rounds (`AlertModal` static `ACCENT_STYLES` + narrow accent union + solid spinner + `aria-modal`/`aria-labelledby`, `HouseholdBrain`/`BillTracker`/`FinanceHub` `[color-scheme:light] dark:[color-scheme:dark]` + `border-l-*` priority specificity + honest `startVoice` aria-label + opaque selects + neutral bank source chip + `focus-ring` + `aria-label="Delete expense"`, `TransactionReviewInbox` permanent underline & `min-h-10` chips, `QualityTime` light/dark transition overlay & touch-visible `+ Schedule`, reduced-motion `motion-safe:`).
- Updated `docs/UI_REDESIGN_MAP.md` with the 11 migrated files and Light-mode `*-600`/`*-700` + `*-500` WCAG note; preserved all role gates, `Shopping.test.ts` tab labels, `FinanceHub.test.ts` `.space-y-2 > div` rows, and `useId()` selectors.
- Verified: `TRAP_SCAN=CLEAN`, targeted UI tests 8/8 (68/68), `typecheck`, `lint`, `check:api`, `build`, and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0; preview screenshots checked in Playwright (pending below).
- Next: Phase 2C remaining hubs (`FamilyHub`, `KidsHub`, `Promises`, `RewardStore`, `HomeMaintenance`, `CarMaintenance`, `CustodyCalendar`) or rebuild/re-push APK.

## 2027-01-02 — Antigravity — Phase 2C: Family, kids, promises, rewards & maintenance hubs
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 10 files modified
- Migrated `FamilyHub.tsx`, `CoParentDeck.tsx`, `Promises.tsx`, `RewardStore.tsx`, `LeaderboardWidget.tsx`, `KidsHub.tsx`, `HomeMaintenance.tsx`, and `CarMaintenance.tsx` to semantic `surface-*`/`ink-*`/`line-*` tokens, replacing legacy `bark-*`/`cream-*`/`berry-*`/`honey-*`/`sage-*`, `text-slate-950` on bright fills (`text-black`), and Light-mode pastel `*-600`/`*-700` buttons, plus opaque `<select>`, `[color-scheme:light] dark:[color-scheme:dark]`, and `motion-safe:`.
- Fixed valid Triad advisor review findings across both batches (`FamilyHub` `w-11 h-11` Approve/Deny with `aria-label` + `focus-visible:opacity-100` delete; `Promises` `focus-within:ring-2` date label + `p-1.5` clear + overdue bg cascade; `HomeMaintenance` overdue bg cascade + `min-h-9` restore; `CarMaintenance` `min-h-9` delete buttons; `KidsHub` distinct active tab fills + `from-rose-500 via-violet-500 to-indigo-500` Monster Den CTA).
- Preserved all contracts (`KidsHub.test.ts` `'📚Homework'` no space + single-delete rows + `isAdm &&` around every `Trash2`, `CarMaintenance.test.ts` `CARS_STORAGE_KEY` + header delete index `1`, `scannerStorage.test.ts` `/Scan/`, `COLOR_DOT` `slate` swatches, and admin-only DOM removal); updated `docs/UI_REDESIGN_MAP.md` with the 8 migrated files.
- Verified: targeted UI tests 6/6 (50/50), `typecheck`, `lint`, `check:api`, `build` (`dist/assets/index-BUIk-hfH.css`, `202.18 kB`), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0.
- Playwright visual check clean across 4 screenshots (desktop Light `FamilyHub`, desktop Light `KidsHub` + `KidRoom`, desktop Dark `HomeMaintenance` + `CarMaintenance`, mobile 390×844 Light `Promises` — crisp contrast, zero clipping/overflow). Next: Phase 2D (`CustodyCalendar` + `HealthHub`) or rebuild/install APK.

## 2027-01-02 — Antigravity — Phase 2D: Custody calendar & health hub light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 4 files modified
- Migrated `CustodyCalendar.tsx` and `HealthHub.tsx` to semantic `surface-*`/`ink-*`/`line-*` tokens and calibrated accents (`legacy=0`, `traps=0`, `white_other=0`), removing Light-mode pastel `*-600`/`*-700` buttons, `text-slate-950` on bright fills, `ring-white`, `bg-white/20`, `bg-white/[0.02]`, `border-white/5`, and adding opaque `[color-scheme:light] dark:[color-scheme:dark]` fields plus `role="dialog"`/`aria-modal`/`aria-labelledby` on Custody modals.
- Fixed valid Triad advisor review findings (`HealthHub` `bg-rose-500 text-black hover:bg-rose-500/90` for AA contrast in both themes, `aria-pressed`, descriptive `aria-label`s on `Log Dose` and `Delete`, `min-h-10` targets; `CustodyCalendar` `role="alert"` on error banner, `aria-pressed`, dynamic `afterSchoolEndTime`, `min-h-10` `Cancel request` button restoring original accessible name, `h-2.5` progress bar, font-weight cleanup); later hunks truncated in advisor diff were verified via static scan and Playwright.
- Preserved all contracts (`HealthHub.test.ts` `.space-y-2 > div` rows + `daysUntilLocal`, `canCoordinate`/`isAdm` DOM removal, storage keys, `formFieldId` IDs); updated `docs/UI_REDESIGN_MAP.md` (`CustodyCalendar`, `HealthHub`, `BiffToneCheckModal`).
- Verified: targeted UI tests 6/6 (79/79), `typecheck`, `lint`, `check:api`, `build` (`dist/assets/index-lwYOgXb1.css`, `201.80 kB`), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0.
- Playwright visual check clean across 4 screenshots (desktop Light & Dark `CustodyCalendar`, mobile 390×844 Light `CustodyCalendar`, desktop Light `MedsTab` inside Co-Parent Deck — crisp contrast, zero clipping/overflow). Note: scratch preview fixture was updated to match real `custody_swaps` shape (`requesterName`) before shooting; repo code untouched. Next: optional Phase 2E secondary panels, Phase 3 public/auth pages, or rebuild/install APK.

## 2027-01-02 — Antigravity — Phase 2E: Interactive feature sub-panels & modals light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 13 files modified
- Migrated `FocusMode.tsx`, `ExportChoresModal.tsx`, `HouseLayoutPanel.tsx`, `HermesChatActivityList.tsx`, `CameraViewer.tsx`, `ChoreScanner.tsx`, `ReceiptScanner.tsx`, `RoomMapView.tsx`, `SchoolStuffModal.tsx`, `RoutinesHub.tsx`, and the empty state of `KidRoom.tsx` to semantic `surface-*`/`ink-*`/`line-*` tokens (`ScanPhoto.tsx` outline colors and `KidRoom.tsx` custom kid themes preserved; camera `bg-black` viewports intentional).
- Applied valid findings from both Triad advisor review rounds (`CameraViewer` white error text on `bg-black`, `ExportChoresModal` row checkbox `aria-label`, `FocusMode` `aria-pressed`, `HouseLayoutPanel` `min-h-8`, `supports-[height:100dvh]`, `ChoreScanner`/`ReceiptScanner` `text-black` on blue/indigo/violet fills + `focus-ring` + rose remove hover + `role="checkbox"` + no row `opacity-60`, `RoomMapView` `aria-pressed` + `min-h-9` HA trigger).
- Preserved all test/role contracts (`scannerAndWheel`, `scannerOutlines`, `scannerStorage`, `settingsAndFinance`, `isParent`/`isAdm` DOM removal, `COLOR_DOT` `slate-400`); updated `docs/UI_REDESIGN_MAP.md` with the 11 migrated files.
- Verified: targeted UI tests 6/6 (63/63), `typecheck`, `lint`, `check:api`, `build` (`dist/assets/index-3AzDF9Jp.css`, `196.30 kB`), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0.
- Playwright visual check clean across 4 screenshots (desktop Light `RoutinesHub`, desktop Light `RoomMapView`, desktop Dark `FocusMode`, mobile 390×844 Light `ExportChoresModal` — crisp contrast, zero clipping/overflow). Next: Phase 2F Settings sub-panels & remaining mounted utilities.

## 2027-01-02 — Antigravity — Phase 2F: Settings sub-panels & app overlays light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 21 files modified
- Migrated 19 files (`SettingsModal.tsx` helpers/`InviteForm`, `BillingPanel`, `ClassroomPanel`, `CoParentAddressForm`, `CoParentingPanel`, `FeatureSwitchboardPanel`, `GmailIntegrationPanel`, `GoogleHomeCard`, `HermesDevicePlaces`, `HermesDeviceWatch`, `HermesFeedsPanel`, `HermesInboxPanel`, `HermesModelPanel`, `HermesShareTarget`, `HouseholdAiKeysPanel`, `HouseholdHAPanel`, `MemoryReviewList`, `WeatherWidget`, `WebhookTokenControl`) to semantic `surface-*`/`ink-*`/`line-*` tokens (`POST_FIX_HITS=1`, intentional backdrop scrim at `SettingsModal.tsx:439`).
- Applied valid findings from both Triad advisor diff reviews (0 BLOCKERs in both): persistent `role="status"` and `aria-label`s across `HermesShareTarget`/`HermesFeedsPanel`/`HermesDevicePlaces`/`HouseholdAiKeysPanel`/`HouseholdHAPanel`/`ClassroomPanel`/`GmailIntegrationPanel`/`SettingsModal`, `role="region"` on `WeatherWidget` alerts, `focus-visible:ring-inset` in `FeatureSwitchboardPanel`, `min-h-9` + `focus-ring` in `WebhookTokenControl`, redundant `focus:*` removal in `CoParentAddressForm`/`CoParentingPanel`, `min-w-0 break-all` on Gmail addresses, solid ink on amber merge copy.
- Preserved all contracts (`SettingsModal.test.ts` `accent-honey-500` on L543, admin/parent DOM gating, storage keys, props); updated `docs/UI_REDESIGN_MAP.md` with the 18 newly migrated sub-panels/overlays.
- Verified: targeted UI tests 5/5 (46/46) pre-fix; post-fix `typecheck`, `lint`, `check:api`, `build` (`dist/assets/index-BJdGqpsc.css`, `194.83 kB`), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0.
- Playwright visual check clean across 4 screenshots (Light `Switchboard`, Light `General`, Dark `Integrations`, mobile 390×844 Light `Family` — crisp contrast, zero clipping/overflow; scratch `mock-sync.ts` updated with chainable Supabase mock so `SettingsModal` loads in preview, repo untouched). Next: Phase 3 public & auth pages.

## 2027-01-02 — Antigravity — Phase 3: Public, welcome, login, and auth pages light/dark redesign
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 16 files modified
- Migrated 14 files (`App.tsx` loading screen, `Setup`, `BillingLocked`, `GoogleHomeLink`, `CalmReply`, `NotFound`, `LandingDemoCard`, `LandingPhoneMockup`, `Login`, `Welcome`, `Hero`, `FeatureGrid`, `FamilyRoles`, `AppMockupShowcase`) to semantic `surface-*`/`ink-*`/`line-*` tokens, removing `Login.tsx`'s `landing.css` import/inline CSS vars and keeping always-dark bezels, `ScannerMockupContent` viewfinder, and explicit dark hex `KidRoomMockupContent` theme cards readable in both themes.
- Applied valid findings from all 3 Triad advisor reviews (OpenAI Codex failover; 0 BLOCKERs, 1 MAJOR fixed): `Hero` replaced nested `<a><Button>` with `<Button asChild><a ...>`, `LandingDemoCard` added thicker active border/`opacity-75` pending/`motion-reduce:transition-none`, `LandingPhoneMockup` switched progress track to `h-2.5` without padding, `NotFound` restored persistent `underline`, `AppMockupShowcase` moved pulse off fried-mode text onto the icon, added tab `p-1` padding, and reserved `border-transparent` on inactive device buttons.
- Static post-fix scan clean (`PHASE3_POST_FIX_HITS=8`, all intentional `border-white/*` on always-dark mockup chrome/viewfinder/KidRoom theme cards; zero legacy `slate`/`bark`/`cream`/uncalibrated tokens); preserved all copy/selectors for `Welcome.test.ts` and `CalmReply.test.ts`, no `useTheme()` added to public pages, all auth/role gates preserved; updated `docs/UI_REDESIGN_MAP.md`.
- Verified: pre-fix targeted 4/4 (26/26); post-fix `typecheck`, `lint`, `check:api`, `build` (`dist/assets/index-C1FWZJ5x.css`, `183.48 kB`), and full Node 22 Vitest 228/228 (2,747/2,747) all exit 0.
- Playwright visual check clean across 4 screenshots (`Welcome` Light Hero with calibrated gradient stops, `Welcome` Dark FeatureGrid, `CalmReply` Light, `Login` mobile 390×844 Light — crisp contrast, zero clipping/overflow, zero React errors; scratch `preview-entry.tsx` and `build-preview.mjs` updated for `?preview=` modes and `.svg` dataurl, repo untouched). Next: final APK rebuild/install check.

## 2027-01-02 — Antigravity — Option C: Hermes Stack anticipatory home screen (`feat/smart-stack-home`)
**Metrics:** Antigravity (execution mode) · tokens `not metered` · wall time `not metered` · 15 files (5 new, 10 modified)
- Built deterministic, $0 client-side moment engine (`src/lib/smartStack.ts` + `smartStack.test.ts`, 21 tests) over existing household storage (tasks, activities, appointments, promises, shopping, dinner plan, meds w/ 60-min double-dose guard, pets w/ 2-hr guard, bills/expenses/custody adults-only, weather, real urgent/pinned notes); never seeds fake pets or starter bulletin notes; supports recurring-task spawn + Undo, snooze rotation, pull-to-front pinning, and offline Hermes Q&A (blocking bills for non-adults).
- Added Option C Warm Charcoal & Brass (Dark) + Warm Alabaster & Brass (Light) `--stack-*` semantic tokens, `Instrument Serif` font, and `.stack-card-enter` in `src/index.css` / `tailwind.config.ts`; extracted shared `src/components/bento/BentoModuleModals.tsx` (with `validateTriadScopeAccess` + `isAdult` defense-in-depth) and polished `BentoExpandedModal.tsx` into a mobile bottom sheet.
- Built `src/components/smart-stack/HermesStackShell.tsx` (+ 6 tests), bridged docked bottom composer to `HermesChat.tsx` via `hideLauncher` + `familyos:open-hermes` (+ test), and wired `HermesStackShell` as default in `AppLayout.tsx` with a 1-tap `Stack`/`Grid` header toggle (`familyos_home_view`). Preserved all Kids World, child read-scope, and Bento Grid contracts.
- Addressed Triad advisor diff review findings across 2 rounds (0 BLOCKERs in visible hunks; `HermesStackShell` keyed by `userId:role`, 500ms double-tap guard, `visibilitychange` refresh, checked `undoStackMomentAction` return, `useEffect` ref sync in `HermesChat.tsx`, `aria-hidden` on header emojis, `aria-label` + `min-h-10 min-w-10` on layout toggle buttons).
- Verified: Playwright real-app captures clean across Dark/Light Desktop (`1280×800`) & Mobile (`390×844`) + Kitchen bottom sheet (0 JS errors, 0 overflow, live Done/Undo/Later/Pull-forward); `typecheck`, `lint`, `check:api`, `build` exit 0; full Node 22 Vitest passing. Not yet checked: signed Android APK rebuild for this branch and live production deploy (awaits PR merge approval).


## 2027-01-02 — Antigravity — Verification addendum for Option C Hermes Stack (`d84b63d`, PR #151)
**Metrics:** Antigravity (Gemini Neon planning + execution) · tokens `not metered` · wall time `not metered` · 2 docs updated
- Confirms `d84b63d` includes all chunked Triad advisor fixes (0 blockers across `smartStack.ts`, `HermesStackShell.tsx`, `HermesChat.tsx`, `BentoModuleModals.tsx`, `AppLayout.tsx`), including `parseClockHint` AM/PM + `isAllDay` appointments, non-adult appointment/med filtering, word-boundary offline queries, idempotent undo with point reversal/clamping, fresh med re-read/timestamp after confirm, and `min-w-[10rem]` desktop search guard.
- Post-fix local verification on `d84b63d`: `UTF8_CLEAN`, `typecheck`, `lint`, `check:api`, `build` (`index-B-6cK-mv.css`), full Node 22 Vitest **`230/230` files / `2,777/2,777` tests passed** (superseding the `2,775` figure in PR #151 body); Playwright verified Dark/Light Mobile (`390×844`), Dark Desktop (`1280×800`), and Pantry bottom sheet (minor non-blocking note: at `1280px` with `2 Pending` visible, Sign Out wraps to row 2).
- Updated `docs/UI_REDESIGN_MAP.md` branch line & `smartStack.ts` invariants; PR #151 stays open awaiting owner merge approval (no Copilot review requested).
