# Hermes Eval Harness — Handoff (2026-12-22)

## What was set up

The measurable baseline layer for improving Hermes, so any prompt, context, tool, model, or fine-tune change can be compared instead of guessed at.

| File | Role |
|---|---|
| `evals/hermes/cases.jsonl` | 40 synthetic `/api/chat` cases across 10 categories; 13 flagged `critical: true` as release gates |
| `evals/hermes/grade.mjs` | Pure deterministic grader + summarizer (no I/O) |
| `evals/hermes/grade.test.mjs` | 13 vitest tests (case schema, grader, summarizer) |
| `evals/hermes/rubric.md` | Deterministic checks, 1–5 judge anchors, judge prompt, comparison protocol |
| `evals/hermes/README.md` | Usage, adding cases, privacy rules, path to a future narrow Colab/Kaggle fine-tune |
| `scripts/hermes-eval.mjs` | CLI runner (non-streaming POST `/api/chat`) |

Wiring: `package.json` scripts `eval:hermes` and `eval:hermes:validate`; `vitest.config.ts` includes `evals/**/*.test.mjs`; `.gitignore` ignores `evals/hermes/results/`.

## How to run a baseline (needs owner-provided tokens)

```powershell
# offline checks
npm run eval:hermes:validate
npx vitest run evals/hermes/grade.test.mjs

# against a local/dev deployment
$env:HERMES_EVAL_ADMIN_TOKEN = "<admin Supabase access token>"
$env:HERMES_EVAL_CHILD_TOKEN = "<child Supabase access token>"
$env:HERMES_EVAL_CHILD_MEMBER_ID = "<child member id>"
npm run eval:hermes -- --base-url http://localhost:5173 --out evals/hermes/results/baseline.json
```

- Default spacing is 2s to stay under the 30/min per-household chat rate limit; the runner waits and retries once on 429.
- Cases missing the token they need (or kids-monster cases without a child member id) are reported as skipped, not failed.
- Exit code is 1 when any critical case fails/errors or nothing was evaluated; `--strict` fails on any failed/errored case.
- Live results embed household text and stay under `evals/hermes/results/` (gitignored). Never upload them to Kaggle/Colab.

## Verification done

- `npm run eval:hermes:validate` → 40 valid, 13 critical, all categories covered.
- Mocked-endpoint smoke run exercised pass, fail, critical-gate, skip, and result-write paths.
- `npm run typecheck`, `npm run lint`, `npm run check:api`, `npm run build` clean.
- `npx vitest run evals/hermes/grade.test.mjs api/_postChat.test.ts api/chat.test.ts api/_hermesLoop.test.ts api/_hermesContext.test.ts` → 5 files, 105/105 passed.

## Next steps

1. Run the baseline against dev with pinned model (`--model`) and save results.
2. Triage failures by category; fix prompt/context/tool issues first and re-run.
3. Only if a narrow category stays weak (routing/identity, neutral-mode or kids-monster tone, memory extraction), export synthetic cases to a Colab/Kaggle notebook for a small-model LoRA fine-tune; use this harness as the acceptance test and remember serving must be on-device or self-hosted to keep $0 incremental cost.
4. Expand the case set only with synthetic scenarios, and keep the critical-gate count honest.
