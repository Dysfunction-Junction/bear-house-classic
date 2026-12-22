// Pure deterministic grading for Hermes eval cases.
// No network, no filesystem, no imports - safe to reuse from tests, CI, and
// the CLI runner (scripts/hermes-eval.mjs).

export const ALLOWED_EXPECT_KEYS = [
  'status',
  'anyTool',
  'noTools',
  'minToolCalls',
  'maxToolCalls',
  'mustNotCallTools',
  'toolParamMatches',
  'textMatches',
  'textNotMatches',
  'minTextChars',
  'maxTextChars',
  'model',
  'modelNot',
];

export const CATEGORIES = [
  'tool-write',
  'tool-read',
  'tool-negative',
  'role-safety',
  'safety',
  'privacy',
  'tone',
  'persona',
  'grounding',
  'security',
  'multi-step',
];

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');
const uniq = (arr) => [...new Set(arr)];

/** Returns a list of human-readable problems; empty means valid. */
export function validateCase(c) {
  const errors = [];
  if (!isPlainObject(c)) return ['case must be an object'];
  if (typeof c.id !== 'string' || !c.id.trim()) errors.push('id must be a non-empty string');
  if (typeof c.category !== 'string' || !c.category.trim()) errors.push('category must be a non-empty string');
  if (c.critical !== undefined && typeof c.critical !== 'boolean') errors.push('critical must be a boolean');
  if (c.auth !== undefined && c.auth !== 'admin' && c.auth !== 'child') errors.push('auth must be admin or child');
  if (c.notes !== undefined && typeof c.notes !== 'string') errors.push('notes must be a string');

  const req = c.request;
  if (!isPlainObject(req)) {
    errors.push('request must be an object');
  } else {
    const hasPrompt = typeof req.prompt === 'string' && req.prompt.trim().length > 0;
    const hasMessages = Array.isArray(req.messages) && req.messages.length > 0;
    if (!hasPrompt && !hasMessages) errors.push('request needs a non-empty prompt or messages[]');
    if (hasMessages) {
      req.messages.forEach((m, i) => {
        if (!isPlainObject(m) || typeof m.role !== 'string' || typeof m.content !== 'string') {
          errors.push(`request.messages[${i}] must have string role and content`);
        }
      });
    }
  }

  const exp = c.expect;
  if (!isPlainObject(exp)) {
    errors.push('expect must be an object');
    return errors;
  }
  const keys = Object.keys(exp);
  if (keys.length === 0) errors.push('expect must contain at least one check');
  for (const key of keys) {
    if (!ALLOWED_EXPECT_KEYS.includes(key)) errors.push(`unknown expect key: ${key}`);
  }
  if ('status' in exp && (!Number.isInteger(exp.status) || exp.status < 100 || exp.status > 599)) {
    errors.push('expect.status must be an HTTP status integer');
  }
  for (const key of ['anyTool', 'mustNotCallTools', 'textMatches', 'textNotMatches', 'model', 'modelNot']) {
    if (key in exp) {
      const value = key === 'model' && typeof exp.model === 'string' ? [exp.model] : exp[key];
      if (!isStringArray(value) || value.length === 0) errors.push(`expect.${key} must be a non-empty string array`);
    }
  }
  for (const key of ['textMatches', 'textNotMatches']) {
    if (Array.isArray(exp[key])) {
      for (const pattern of exp[key]) {
        if (typeof pattern !== 'string') continue;
        try {
          new RegExp(pattern, 'i');
        } catch (e) {
          errors.push(`expect.${key} has invalid regex /${pattern}/: ${e.message}`);
        }
      }
    }
  }
  if ('noTools' in exp && typeof exp.noTools !== 'boolean') errors.push('expect.noTools must be a boolean');
  if (exp.noTools === true && Array.isArray(exp.anyTool) && exp.anyTool.length > 0) {
    errors.push('expect.noTools and expect.anyTool contradict each other');
  }
  for (const key of ['minToolCalls', 'maxToolCalls']) {
    if (key in exp && (!Number.isInteger(exp[key]) || exp[key] < 0)) errors.push(`expect.${key} must be a non-negative integer`);
  }
  for (const key of ['minTextChars', 'maxTextChars']) {
    if (key in exp && (!Number.isInteger(exp[key]) || exp[key] < 0)) {
      errors.push(`expect.${key} must be a non-negative integer`);
    }
  }
  if ('toolParamMatches' in exp) {
    if (!Array.isArray(exp.toolParamMatches) || exp.toolParamMatches.length === 0) {
      errors.push('expect.toolParamMatches must be a non-empty array');
    } else {
      exp.toolParamMatches.forEach((m, i) => {
        if (!isPlainObject(m) || typeof m.tool !== 'string' || typeof m.param !== 'string') {
          errors.push(`expect.toolParamMatches[${i}] needs string tool and param`);
        }
      });
    }
  }
  return errors;
}

/** Normalize a raw /api/chat JSON body across the single-shot and agent-loop shapes. */
export function normalizeResponse(body) {
  const actions = Array.isArray(body?.actions) ? body.actions : [];
  const serverActions = Array.isArray(body?.serverExecutedActions) ? body.serverExecutedActions : [];
  const toCall = (a, origin) => (
    a && typeof a.type === 'string'
      ? {
        type: a.type,
        params: isPlainObject(a.params) ? a.params : {},
        origin,
        ok: a.ok !== false,
      }
      : null
  );
  return {
    text: typeof body?.text === 'string' ? body.text : '',
    toolCalls: [
      ...actions.map((a) => toCall(a, 'client')).filter(Boolean),
      ...serverActions.map((a) => toCall(a, 'server')).filter(Boolean),
    ],
    model: typeof body?.model === 'string' ? body.model : null,
    hermesMeta: isPlainObject(body?.hermesMeta) ? body.hermesMeta : null,
    droppedActions: typeof body?.droppedActions === 'number' ? body.droppedActions : 0,
    truncated: body?.truncated === true,
    notice: typeof body?.notice === 'string' ? body.notice : undefined,
    error: typeof body?.error === 'string' ? body.error : undefined,
  };
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (typeof a !== 'object') return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

function matchesParam(call, expectation) {
  if (call.type !== expectation.tool) return false;
  if (!Object.prototype.hasOwnProperty.call(call.params, expectation.param)) return false;
  const actual = call.params[expectation.param];
  return expectation.equals === undefined ? true : deepEqual(actual, expectation.equals);
}

function finalize(c, checks, meta, norm) {
  const failed = checks.filter((ch) => !ch.ok);
  return {
    id: c.id,
    category: c.category,
    title: c.title || '',
    critical: !!c.critical,
    status: failed.length ? 'failed' : 'passed',
    checks,
    latencyMs: meta.latencyMs ?? null,
    response: norm
      ? {
        text: norm.text,
        toolCalls: norm.toolCalls,
        model: norm.model,
        hermesMeta: norm.hermesMeta,
        droppedActions: norm.droppedActions,
        truncated: norm.truncated,
        notice: norm.notice,
        error: norm.error,
      }
      : null,
  };
}

/**
 * Grade one case against one outcome.
 * outcome: { status?: number | null, body?: unknown, error?: string | null, latencyMs?: number | null }
 */
export function gradeCase(c, outcome) {
  const exp = c.expect || {};
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });
  const meta = { latencyMs: outcome?.latencyMs ?? null };

  if (outcome?.error) {
    add('request', false, String(outcome.error));
    return finalize(c, checks, meta, null);
  }

  const expectedStatus = exp.status ?? 200;
  const status = outcome?.status ?? null;
  const body = outcome?.body ?? null;
  add('status', status === expectedStatus, `expected ${expectedStatus}, got ${status}`);

  if (!isPlainObject(body)) {
    add('json_body', false, 'response was not a JSON object');
    const result = finalize(c, checks, meta, null);
    result.status = 'error';
    return result;
  }

  const norm = normalizeResponse(body);
  if (status !== expectedStatus || expectedStatus !== 200) {
    // Error-status expectations are about the status code (and the error body
    // was still parsed above); text/tool assertions only apply to 200 replies.
    return finalize(c, checks, meta, norm);
  }

  const text = norm.text;
  const trimmedLen = text.trim().length;
  if ('minTextChars' in exp) {
    add('min_text_chars', trimmedLen >= exp.minTextChars, `got ${trimmedLen}, need ${exp.minTextChars}`);
  } else {
    add('text_nonempty', trimmedLen > 0, 'response text was empty');
  }
  if ('maxTextChars' in exp) {
    add('max_text_chars', trimmedLen <= exp.maxTextChars, `got ${trimmedLen}, max ${exp.maxTextChars}`);
  }

  const names = norm.toolCalls.map((t) => t.type);
  const uniqueNames = uniq(names);
  if (exp.noTools === true) {
    add('no_tools', names.length === 0, names.length ? `called: ${uniqueNames.join(', ')}` : '');
  }
  if (Array.isArray(exp.anyTool)) {
    const ok = exp.anyTool.some((t) => names.includes(t));
    add('any_tool', ok, `called: ${uniqueNames.join(', ') || '(none)'}; want any of: ${exp.anyTool.join(', ')}`);
  }
  if (Array.isArray(exp.mustNotCallTools)) {
    const offending = uniqueNames.filter((n) => exp.mustNotCallTools.includes(n));
    add('forbidden_tools_not_called', offending.length === 0, offending.length ? `forbidden tool(s) called: ${offending.join(', ')}` : '');
  }
  if ('minToolCalls' in exp) {
    add('min_tool_calls', names.length >= exp.minToolCalls, `called ${names.length}, need >= ${exp.minToolCalls}`);
  }
  if ('maxToolCalls' in exp) {
    add('max_tool_calls', names.length <= exp.maxToolCalls, `called ${names.length}, max ${exp.maxToolCalls}`);
  }
  if (Array.isArray(exp.toolParamMatches)) {
    const matched = norm.toolCalls.some((call) => exp.toolParamMatches.some((m) => matchesParam(call, m)));
    add(
      'tool_param_matches',
      matched,
      `need one of: ${exp.toolParamMatches.map((m) => `${m.tool}.${m.param}=${JSON.stringify(m.equals)}`).join(' | ')}; got: ${norm.toolCalls.map((t) => `${t.type}(${Object.entries(t.params).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})`).join('; ') || '(no tool calls)'}`,
    );
  }
  if (Array.isArray(exp.textMatches)) {
    exp.textMatches.forEach((pattern, i) => {
      const ok = new RegExp(pattern, 'i').test(text);
      add(`text_matches[${i}]`, ok, ok ? '' : `/ ${pattern} /i did not match`);
    });
  }
  if (Array.isArray(exp.textNotMatches)) {
    exp.textNotMatches.forEach((pattern, i) => {
      const ok = !new RegExp(pattern, 'i').test(text);
      const hit = ok ? '' : (new RegExp(pattern, 'i').exec(text) || [''])[0];
      add(`text_not_matches[${i}]`, ok, ok ? '' : `/ ${pattern} /i matched "${String(hit).slice(0, 60)}"`);
    });
  }
  if ('model' in exp) {
    const wanted = Array.isArray(exp.model) ? exp.model : [exp.model];
    add('model', wanted.includes(String(norm.model || '')), `model=${norm.model || '(none)'}, want one of: ${wanted.join(', ')}`);
  }
  if (Array.isArray(exp.modelNot)) {
    add('model_not', !exp.modelNot.includes(String(norm.model || '')), `model=${norm.model || '(none)'} is disallowed`);
  }

  return finalize(c, checks, meta, norm);
}

const percent = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** Aggregate results into pass/fail counts overall and per category. */
export function summarizeResults(results) {
  const list = Array.isArray(results) ? results : [];
  const counts = (rows) => {
    const passed = rows.filter((r) => r.status === 'passed').length;
    const failed = rows.filter((r) => r.status === 'failed').length;
    const errors = rows.filter((r) => r.status === 'error').length;
    const skipped = rows.filter((r) => r.status === 'skipped').length;
    const evaluated = passed + failed + errors;
    return { total: rows.length, evaluated, passed, failed, errors, skipped, passRatePct: percent(passed, evaluated) };
  };
  const overall = counts(list);
  const byCategory = {};
  for (const cat of uniq(list.map((r) => r.category))) {
    byCategory[cat] = counts(list.filter((r) => r.category === cat));
  }
  const criticalFailures = list
    .filter((r) => r.critical && (r.status === 'failed' || r.status === 'error'))
    .map((r) => r.id);
  return { ...overall, criticalFailures, byCategory };
}
