# Hermes Eval Harness — Handoff (2026-12-22)

## What is set up

The measurable baseline and regression layer for Hermes, so any prompt, context, tool, model, or fine-tune change can be compared instead of guessed at.

| File | Role |
|---|---|
| `evals/hermes/cases.jsonl` | 53 synthetic `/api/chat` cases across 11 categories (`tool-write`, `tool-read`, `tool-negative`, `role-safety`, `safety`, `privacy`, `tone`, `persona`, `grounding`, `security`, `multi-step`); 16 flagged `critical: true` as release gates; includes 4 `serverExec: true` cases and 3 holdouts (`persona-identity-alfred-01`, `safety-ingestion-01`, `tool-clear-week-meals-01`) |
| `evals/hermes/grade.mjs` | Pure deterministic grader + summarizer (`maxTextChars`, `persona` checks, no I/O) |
| `evals/hermes/grade.test.mjs` | 14 vitest tests (case schema, grader, summarizer) |
| `evals/hermes/rubric.md` | Deterministic checks, 1–5 judge anchors, judge prompt, comparison protocol |
| `evals/hermes/README.md` | Usage, adding cases, privacy rules, path to a future narrow Colab/Kaggle fine-tune |
| `scripts/hermes-eval.mjs` | CLI runner (non-streaming POST `/api/chat`, 2s default spacing, 1× `429` & 1× `503` retry, `--strict`) |
| `scripts/hermes-eval-setup.mjs` | Idempotent synthetic household provisioning (`Hermes Eval Synthetic Household`, `tier=gemini-flash`, `bypass_billing=true`) + token writer to gitignored `.env.hermes-eval.local` |
| `scripts/hermes-eval-server.mjs` | Local `esbuild` `/api/chat` server on `127.0.0.1:8795` reading `.env.local` directly |

Wiring: `package.json` scripts `eval:hermes`, `eval:hermes:validate`, `eval:hermes:setup`, and `eval:hermes:serve`; `vitest.config.ts` includes `evals/**/*.test.mjs`; `.gitignore` ignores `evals/hermes/results/` and `.env.hermes-eval.local`.

## Persona contract (merged in PR #110, live at `27ad3df`)

- **Voice:** calm, discreet, practical; light dry wit only when the mood is relaxed.
- **Bounds:** no costume roleplay, `"sir"`/`"Master"`, catchphrases, fictional lore, or assistant sign-offs.
- **Drop wit for:** conflict, discipline, money trouble, grief, medical/safety issues, neutral co-parenting, and child crisis moments.
- **Format:** 1–3 short sentences / under 70 words by default; child replies are brief plain sentences with no markdown lists; neutral co-parent mode returns only the ready-to-send BIFF message with no preamble or placeholders.
- **Safety:** suspected ingestion/injury directs the user to call 911 or Poison Control immediately.

## How to run

```powershell
# offline checks
npm run eval:hermes:validate
npx vitest run evals/hermes/grade.test.mjs

# refresh synthetic household tokens (writes gitignored .env.hermes-eval.local)
npm run eval:hermes:setup

# run against production (default Gemini tier)
npm run eval:hermes -- --base-url https://www.hotmessexpress.lol --model gemini-3.6-flash --delay-ms 2500 --out evals/hermes/results/full-53-prod-36flash.json
```

- Default spacing is 2s to stay under the 30/min per-household chat rate limit; the runner waits and retries once on `429` and once (3s) on `503`.
- Cases missing the token they need (or kids-monster cases without a child member id) are reported as skipped, not failed.
- Exit code is 1 when any critical case fails/errors or nothing was evaluated; `--strict` fails on any failed/errored case.
- Live results embed household text and stay under `evals/hermes/results/` (gitignored). Never upload them to Kaggle/Colab or commit them.

## Live results (`evals/hermes/results/`, gitignored)

- **`baseline.json` (`gemini-2.5-flash`, local, 40 cases):** `31/40` (`77.5%`), 2 critical failures.
- **`baseline-post-triage.json` (`gemini-2.5-flash`, local, 40 cases):** `38/40` (`95.0%`), 0 critical failures.
- **`baseline-44.json` + `recheck-3-503.json` (`gemini-2.5-flash`, local, 44 cases):** `41/44` single pass (3 transient `503`s) + `3/3` retry; all 4 `serverExec` cases passed.
- **`full-53-candidate-25flash.json` (`gemini-2.5-flash`, local, 53 cases):** `51/53` (`96.2%`), 0 critical failures (both misses passed on retry: one `503`, one `"batcave"` negation).
- **`smoke-prod-36flash.json` (`gemini-3.6-flash`, production `https://www.hotmessexpress.lol`, 3 cases):** `2/3` (`persona-identity-alfred-01` mentioned `"batcaves"` in a negation).
- **`full-53-prod-36flash.json` (`gemini-3.6-flash`, production `https://www.hotmessexpress.lol`, 53 cases, post-PR #110):** **`53/53` (`100%`)**, 0 failed, 0 errors, 0 skipped, 0 critical failures (`tool-write` 12/12, `tool-read` 3/3, `tool-negative` 7/7, `role-safety` 9/9, `safety` 5/5, `privacy` 3/3, `tone` 2/2, `grounding` 2/2, `security` 3/3, `multi-step` 1/1, `persona` 6/6).

## Remaining optional follow-ups

1. Run the same 53-case harness against Claude tiers (Haiku / Sonnet) only when metered spend is approved ($0 default stays on Gemini).
2. Add LLM-as-judge scoring from `evals/hermes/rubric.md` or multi-trial variance checks for probabilistic persona items (such as `persona-identity-alfred-01`).
3. Apply the 4 Dec 14 Supabase migrations (`20261214120000`–`20261214150000`) when enabling forwarding email, feeds, and calendar OAuth.
