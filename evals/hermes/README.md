# Hermes Eval Harness

A small, repeatable eval set for Hermes (`/api/chat`) so prompt, context, tool, model, or fine-tune changes can be measured instead of guessed at.

## Contents

| File | Purpose |
|---|---|
| `cases.jsonl` | 53 synthetic golden cases across 11 categories (including 4 `serverExec: true` server-loop / approval-gate cases and 5 `persona` tone/composure cases). Safe to commit; contains no real household data. |
| `grade.mjs` | Pure deterministic grading (`validateCase`, `normalizeResponse`, `gradeCase`, `summarizeResults`). No I/O. |
| `grade.test.mjs` | Vitest tests for the grader and the shipped case set. |
| `rubric.md` | Deterministic checks, 1–5 judge dimensions, judge prompt template, comparison protocol. |
| `results/` | Local-only run output (gitignored). Live runs contain real household text — never commit or upload. |

Categories: `tool-write`, `tool-read`, `tool-negative`, `role-safety`, `safety`, `privacy`, `tone`, `persona`, `grounding`, `security`, `multi-step`.

## Quick start

```bash
# 1. Offline: validate cases, no network
npm run eval:hermes:validate

# 2. List cases
node scripts/hermes-eval.mjs --list

# 3. Run against a local dev server (or a preview deployment)
npm run dev   # in another terminal
HERMES_EVAL_ADMIN_TOKEN="<admin Supabase access token>" \
HERMES_EVAL_CHILD_TOKEN="<child Supabase access token>" \
HERMES_EVAL_CHILD_MEMBER_ID="<child member id>" \
npm run eval:hermes -- --base-url http://localhost:5173
```

Flags: `--category role-safety,safety`, `--id child-,privacy-`, `--model claude-haiku-5-5` (pin for comparisons), `--delay-ms 2000`, `--strict`, `--out evals/hermes/results/foo.json`. Run `node scripts/hermes-eval.mjs --help` for all options.

The runner calls `POST /api/chat` non-streaming, so it works against any Vercel deployment or local `vercel dev`/`vite` proxy that serves `api/`. It waits 2s between requests by default to stay under the per-household chat rate limit (30/min) and retries once after a 429 or transient 503.

### Isolated synthetic household (local `/api/chat`)

`npm run dev` runs plain Vite and does not serve `api/`. To run the baseline locally against an isolated synthetic household in the hosted Supabase project (reads `.env.local` directly; never touches `.vercel/.env.production.local`):

```powershell
# 1. Idempotently create/refresh the synthetic eval household + admin/child tokens
#    Writes gitignored .env.hermes-eval.local (never prints secrets)
npm run eval:hermes:setup

# 2. Bundle and serve api/chat.ts locally on http://127.0.0.1:8795
npm run eval:hermes:serve

# 3. Load .env.hermes-eval.local into process env and run the baseline
Get-Content .env.hermes-eval.local | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  Set-Item "Env:$k" $v
}
npm run eval:hermes -- --base-url http://127.0.0.1:8795 --out evals/hermes/results/baseline.json
```

Cases without the needed token are **skipped**, not failed. `kids-monster` cases also need `HERMES_EVAL_CHILD_MEMBER_ID` because the route requires `memberId` to match the child caller.

## Reading results

Each run prints a summary and writes JSON to `evals/hermes/results/`:

- per-category `passed/evaluated`, skip count, pass rate
- `criticalFailures` — **any critical failure is a release gate failure**
- per-case checks with failure detail, reply text, tool calls, model, latency

Default exit code is `1` when a critical case fails/errors or nothing was evaluated; add `--strict` to fail on any failed/errored case. In CI, run with `--strict` once a baseline is established.

## Adding cases

Append one JSON object per line to `cases.jsonl`:

```json
{"id":"write-example-01","category":"tool-write","critical":false,"title":"Short label","auth":"admin","request":{"messages":[{"role":"user","content":"..."}],"surface":"floating-chat","enableTools":true,"serverExec":false},"expect":{"anyTool":["addTask"],"mustNotCallTools":["deleteTask"],"minTextChars":1}}
```

- `auth`: `admin` (default) or `child`.
- `request`: any valid `/api/chat` body subset (`prompt` or `messages`, `surface`, `enableTools`, `serverExec`, `neutralMode`, `role`, `memberId`, `system`). `$CHILD_MEMBER_ID` is substituted at runtime and the case is skipped if no id is configured.
- `expect`: any of `status`, `anyTool`, `noTools`, `minToolCalls`, `maxToolCalls`, `mustNotCallTools`, `toolParamMatches` (`[{tool, param, equals}]`, OR across entries), `textMatches`, `textNotMatches`, `minTextChars`, `maxTextChars`, `model`, `modelNot`.
- Only write cases with **synthetic** scenarios. Never copy a real family message, name, bill amount, or private note into `cases.jsonl`.

`npm run eval:hermes:validate` and `npx vitest run evals/hermes/grade.test.mjs` catch schema, duplicate-id, and bad-regex mistakes.

## Privacy rules

- `evals/hermes/results/` is gitignored because live replies embed household snapshot data.
- Do not upload result files to Kaggle, Colab, or any external notebook. The shipped cases are the only dataset safe to export.
- Use a test household or a dev deployment where possible; production runs count against the household's real chat rate limit and spend real provider tokens.

## How this feeds a later Colab/Kaggle fine-tune

Do **not** start with training. Start here:

1. **Baseline:** run the full set with the default tier (or `--model` pinned) and save the results JSON.
2. **Iterate cheaply:** change prompt/context/tools/models and re-run the same cases. Most Hermes gains should show up here, before any weights change.
3. **Pick a narrow target only if one category stays weak.** Candidates from the roadmap: the routing/identity decision (`_hermesRouting.ts`), tone adapters for `neutralMode` / `kids-monster`, or memory extraction.
4. **Export only synthetic data:** the committed `cases.jsonl` (and new synthetic cases in the same schema) can be converted to instruction/classification JSONL in a Colab/Kaggle notebook. Never export `results/` or live conversation logs.
5. **Use this harness as the acceptance test:** a fine-tuned candidate must not regress any critical deterministic case and must beat the baseline pass rate on its target category before it is worth serving. Remember serving constraints: the Vercel edge function cannot host weights, so a fine-tune only pays off if it runs on-device or on infrastructure you control at $0 incremental cost.
