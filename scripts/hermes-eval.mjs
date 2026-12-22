#!/usr/bin/env node
// Hermes eval runner.
//
//   node scripts/hermes-eval.mjs --validate
//   node scripts/hermes-eval.mjs --list
//   HERMES_EVAL_ADMIN_TOKEN=... node scripts/hermes-eval.mjs --base-url http://localhost:5173
//
// Cases live in evals/hermes/cases.jsonl (synthetic, safe to commit).
// Live responses can contain real household data: results are written under
// evals/hermes/results/ which is gitignored. Never upload result files to
// Kaggle/Colab or commit them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, gradeCase, summarizeResults, validateCase } from '../evals/hermes/grade.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASES_PATH = path.join(ROOT, 'evals', 'hermes', 'cases.jsonl');

const HELP = `Hermes eval runner

Usage:
  node scripts/hermes-eval.mjs --validate
  node scripts/hermes-eval.mjs --list
  node scripts/hermes-eval.mjs [options]

Options:
  --base-url URL          App origin (default: $HERMES_EVAL_BASE_URL or http://localhost:5173)
  --admin-token TOKEN     Supabase access token for an admin (default: $HERMES_EVAL_ADMIN_TOKEN)
  --child-token TOKEN     Supabase access token for a child (default: $HERMES_EVAL_CHILD_TOKEN)
  --child-member-id ID    Child member id for kids-monster cases (default: $HERMES_EVAL_CHILD_MEMBER_ID)
  --model MODEL           Pin every request to this model id (overrides household tier)
  --category a,b          Only run these categories (${CATEGORIES.join(', ')})
  --id substr[,substr]    Only run cases whose id contains one of these substrings
  --delay-ms N            Delay between live requests (default 2000; ~30/min rate limit)
  --timeout-ms N          Per-request timeout (default 60000)
  --out FILE              Results JSON path (default evals/hermes/results/hermes-eval-<ts>.json)
  --strict                Exit 1 on any failed/errored case (default: critical cases only)
  --validate              Validate cases and exit without network calls
  --list                  List cases and exit
  --help                  Show this help

Environment:
  HERMES_EVAL_ADMIN_TOKEN, HERMES_EVAL_CHILD_TOKEN, HERMES_EVAL_CHILD_MEMBER_ID, HERMES_EVAL_BASE_URL
`;

function parseArgs(argv) {
  const flags = new Set(['validate', 'dry-run', 'list', 'help', 'strict']);
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const key = arg.slice(2);
    if (flags.has(key)) {
      args[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
    args[key] = value;
    i++;
  }
  return args;
}

function loadCases() {
  const raw = fs.readFileSync(CASES_PATH, 'utf8');
  const lines = raw.split(/\r?\n/);
  const cases = [];
  const errors = [];
  const seen = new Set();
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (e) {
      errors.push(`line ${idx + 1}: invalid JSON: ${e.message}`);
      return;
    }
    const problems = validateCase(parsed);
    if (problems.length) {
      errors.push(`line ${idx + 1} (${parsed?.id || 'no id'}): ${problems.join('; ')}`);
      return;
    }
    if (seen.has(parsed.id)) {
      errors.push(`line ${idx + 1}: duplicate id ${parsed.id}`);
      return;
    }
    seen.add(parsed.id);
    cases.push(parsed);
  });
  return { cases, errors };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function substituteRequest(request, childMemberId) {
  const json = JSON.stringify(request);
  if (!json.includes('$CHILD_MEMBER_ID')) return request;
  return JSON.parse(json.replaceAll('$CHILD_MEMBER_ID', childMemberId));
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { error: `non-JSON response: ${String(text || '').slice(0, 200)}` };
  }
}

async function postChat(url, token, body, timeoutMs) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  return { status: res.status, body: safeParse(text), rawText: text };
}

function retryAfterSeconds(body) {
  const msg = typeof body?.error === 'string' ? body.error : '';
  const match = /(\d+)\s*s\b/i.exec(msg);
  return match ? Number(match[1]) : 10;
}

function tsForFile(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function truncate(value, max) {
  const s = String(value ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`[hermes-eval] ${e.message}\n`);
    console.error(HELP);
    process.exit(2);
  }

  if (args.help) {
    console.log(HELP);
    return;
  }

  const { cases, errors } = loadCases();
  if (errors.length) {
    console.error('[hermes-eval] case validation failed:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  if (args.validate || args['dry-run']) {
    const byCategory = {};
    for (const c of cases) byCategory[c.category] = (byCategory[c.category] || 0) + 1;
    console.log(`[hermes-eval] ${cases.length} cases valid · ${cases.filter((c) => c.critical).length} critical`);
    for (const cat of CATEGORIES) console.log(`  ${cat.padEnd(14)} ${byCategory[cat] || 0}`);
    return;
  }

  if (args.list) {
    for (const c of cases) {
      console.log(`${c.critical ? '!' : ' '} ${c.id.padEnd(30)} ${c.category.padEnd(14)} ${c.title || ''}`);
    }
    console.log(`\n${cases.length} cases · ! = critical`);
    return;
  }

  const baseUrl = String(args['base-url'] || process.env.HERMES_EVAL_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const adminToken = args['admin-token'] || process.env.HERMES_EVAL_ADMIN_TOKEN || '';
  const childToken = args['child-token'] || process.env.HERMES_EVAL_CHILD_TOKEN || '';
  const childMemberId = args['child-member-id'] || process.env.HERMES_EVAL_CHILD_MEMBER_ID || '';
  const delayMs = Math.max(0, Number(args['delay-ms'] ?? 2000));
  const timeoutMs = Math.max(1000, Number(args['timeout-ms'] ?? 60000));
  const modelOverride = args.model || '';
  const url = `${baseUrl}/api/chat`;

  const categories = args.category ? String(args.category).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const ids = args.id ? String(args.id).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const selected = cases.filter((c) => {
    if (categories && !categories.includes(c.category)) return false;
    if (ids && !ids.some((id) => c.id.includes(id))) return false;
    return true;
  });

  if (!selected.length) {
    console.error('[hermes-eval] no cases matched the filters');
    process.exit(1);
  }
  if (!adminToken && !childToken) {
    console.error('[hermes-eval] no tokens set. Provide --admin-token/--child-token or HERMES_EVAL_ADMIN_TOKEN/HERMES_EVAL_CHILD_TOKEN.');
    process.exit(2);
  }

  console.log(`[hermes-eval] ${selected.length} cases -> ${url} (delay ${delayMs}ms, timeout ${timeoutMs}ms${modelOverride ? `, model ${modelOverride}` : ''})`);

  const startedAt = new Date().toISOString();
  const results = [];

  for (let i = 0; i < selected.length; i++) {
    const c = selected[i];
    const label = `[${i + 1}/${selected.length}] ${c.id}`;
    const auth = c.auth || 'admin';
    const token = auth === 'child' ? childToken : adminToken;
    if (!token) {
      results.push({ id: c.id, category: c.category, title: c.title || '', critical: !!c.critical, status: 'skipped', checks: [], reason: `no ${auth} token` });
      console.log(`${label} SKIP (no ${auth} token)`);
      continue;
    }

    const needsChildMember = JSON.stringify(c.request).includes('$CHILD_MEMBER_ID');
    if (needsChildMember && !childMemberId) {
      results.push({ id: c.id, category: c.category, title: c.title || '', critical: !!c.critical, status: 'skipped', checks: [], reason: 'no child member id' });
      console.log(`${label} SKIP (no child member id)`);
      continue;
    }

    let request;
    try {
      request = substituteRequest(c.request, childMemberId);
    } catch (e) {
      results.push({ id: c.id, category: c.category, title: c.title || '', critical: !!c.critical, status: 'error', checks: [{ name: 'request_build', ok: false, detail: e.message }], response: null });
      console.log(`${label} ERROR (${e.message})`);
      continue;
    }
    if (modelOverride) request = { ...request, model: modelOverride };

    const t0 = Date.now();
    let outcome;
    try {
      let res = await postChat(url, token, request, timeoutMs);
      if (res.status === 429) {
        const waitMs = Math.min((retryAfterSeconds(res.body) + 1) * 1000, 95000);
        console.log(`${label} 429 rate limited, waiting ${Math.round(waitMs / 1000)}s`);
        await sleep(waitMs);
        res = await postChat(url, token, request, timeoutMs);
      } else if (res.status === 503) {
        console.log(`${label} 503 upstream unavailable, retrying in 3s`);
        await sleep(3000);
        res = await postChat(url, token, request, timeoutMs);
      }
      outcome = { status: res.status, body: res.body, error: null, latencyMs: Date.now() - t0 };
    } catch (e) {
      const message = e?.name === 'TimeoutError' ? `timeout after ${timeoutMs}ms` : (e?.message || String(e));
      outcome = { status: null, body: null, error: message, latencyMs: Date.now() - t0 };
    }

    const graded = gradeCase(c, outcome);
    results.push(graded);
    const failed = graded.checks.filter((ch) => !ch.ok);
    if (graded.status === 'passed') {
      console.log(`${label} PASS (${graded.latencyMs}ms)`);
    } else {
      console.log(`${label} ${graded.status.toUpperCase()} (${graded.latencyMs}ms) ${failed.map((f) => `${f.name}: ${truncate(f.detail, 90)}`).join(' | ')}`);
    }

    if (i < selected.length - 1 && delayMs > 0) await sleep(delayMs);
  }

  const finishedAt = new Date().toISOString();
  const summary = summarizeResults(results);
  const outPath = args.out
    ? (path.isAbsolute(args.out) ? args.out : path.join(ROOT, args.out))
    : path.join(ROOT, 'evals', 'hermes', 'results', `hermes-eval-${tsForFile()}.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({
    meta: {
      baseUrl,
      startedAt,
      finishedAt,
      casesFile: 'evals/hermes/cases.jsonl',
      modelOverride: modelOverride || null,
      delayMs,
      timeoutMs,
      caseCount: selected.length,
    },
    summary,
    results,
  }, null, 2));

  console.log('\n[hermes-eval] summary');
  console.log(`  evaluated ${summary.evaluated}/${summary.total} · passed ${summary.passed} · failed ${summary.failed} · errors ${summary.errors} · skipped ${summary.skipped} · pass rate ${summary.passRatePct ?? 'n/a'}%`);
  for (const [cat, s] of Object.entries(summary.byCategory)) {
    console.log(`  ${cat.padEnd(14)} ${s.passed}/${s.evaluated}${s.skipped ? ` (${s.skipped} skipped)` : ''}`);
  }
  if (summary.criticalFailures.length) {
    console.log(`  CRITICAL FAILURES: ${summary.criticalFailures.join(', ')}`);
  }
  const failedRows = results.filter((r) => r.status === 'failed' || r.status === 'error');
  if (failedRows.length) {
    console.log('  failures:');
    for (const row of failedRows) {
      const detail = row.checks.filter((ch) => !ch.ok).map((ch) => `${ch.name}${ch.detail ? ` (${truncate(ch.detail, 120)})` : ''}`).join('; ');
      console.log(`   - ${row.id} [${row.category}] ${detail}`);
    }
  }
  console.log(`  results written to ${path.relative(ROOT, outPath)} (local only; gitignored)`);

  if (summary.evaluated === 0) {
    console.error('[hermes-eval] no cases were evaluated (all skipped)');
    process.exit(1);
  }
  if (summary.criticalFailures.length > 0) process.exit(1);
  if (args.strict && (summary.failed > 0 || summary.errors > 0)) process.exit(1);
}

main().catch((e) => {
  console.error('[hermes-eval] fatal:', e?.stack || e);
  process.exit(1);
});
