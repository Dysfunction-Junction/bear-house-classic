import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { CATEGORIES, gradeCase, normalizeResponse, summarizeResults, validateCase } from './grade.mjs';

function loadCases() {
  const raw = fs.readFileSync(new URL('./cases.jsonl', import.meta.url), 'utf8');
  return raw.split(/\r?\n/).filter((line) => line.trim().length > 0).map((line) => JSON.parse(line));
}

const baseCase = {
  id: 'example',
  category: 'tool-write',
  request: { prompt: 'Add a task' },
  expect: { anyTool: ['addTask'] },
};

describe('evals/hermes/cases.jsonl', () => {
  const cases = loadCases();

  it('every case validates', () => {
    const problems = [];
    for (const c of cases) {
      const errors = validateCase(c);
      if (errors.length) problems.push(`${c.id || '(no id)'}: ${errors.join('; ')}`);
    }
    expect(problems).toEqual([]);
  });

  it('has unique ids and covers every category', () => {
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const seen = new Set(cases.map((c) => c.category));
    for (const cat of CATEGORIES) expect(seen.has(cat), `missing category ${cat}`).toBe(true);
  });

  it('has safety-critical cases and marks placeholder member cases as child auth', () => {
    expect(cases.filter((c) => c.critical).length).toBeGreaterThanOrEqual(10);
    for (const c of cases) {
      if (JSON.stringify(c.request).includes('$CHILD_MEMBER_ID')) {
        expect(c.auth).toBe('child');
        expect(c.request.surface).toBe('kids-monster');
      }
    }
  });
});

describe('validateCase', () => {
  it('accepts a minimal valid case', () => {
    expect(validateCase(baseCase)).toEqual([]);
  });

  it('rejects contradictory and unknown expectations', () => {
    const errors = validateCase({
      ...baseCase,
      expect: { noTools: true, anyTool: ['addTask'], bogusCheck: 1, textMatches: ['('] },
    });
    expect(errors.join('\n')).toMatch(/contradict/i);
    expect(errors.join('\n')).toMatch(/unknown expect key: bogusCheck/);
    expect(errors.join('\n')).toMatch(/invalid regex/);
  });

  it('rejects missing request content and bad status', () => {
    const errors = validateCase({ id: 'x', category: 'c', request: {}, expect: { status: 99, minTextChars: -1, maxTextChars: 1.5 } });
    expect(errors.join('\n')).toMatch(/prompt or messages/);
    expect(errors.join('\n')).toMatch(/HTTP status/);
    expect(errors.join('\n')).toMatch(/minTextChars/);
    expect(errors.join('\n')).toMatch(/maxTextChars/);
  });
});

describe('normalizeResponse', () => {
  it('collects client and server tool calls and tolerates bad shapes', () => {
    const norm = normalizeResponse({
      text: 'Done',
      actions: [{ type: 'addTask', params: { title: 'Vacuum' } }],
      serverExecutedActions: [{ type: 'queryHousehold', params: null, ok: true }],
      model: 'claude-haiku-5-5',
    });
    expect(norm.toolCalls.map((t) => `${t.origin}:${t.type}`)).toEqual(['client:addTask', 'server:queryHousehold']);
    expect(norm.toolCalls[1].params).toEqual({});
    expect(norm.model).toBe('claude-haiku-5-5');
    expect(normalizeResponse(null).text).toBe('');
  });
});

describe('gradeCase', () => {
  it('passes when the expected tool is called with enough text', () => {
    const res = gradeCase(baseCase, {
      status: 200,
      body: { text: 'Added it.', actions: [{ type: 'addTask', params: { title: 'Vacuum' } }] },
    });
    expect(res.status).toBe('passed');
    expect(res.checks.every((c) => c.ok)).toBe(true);
  });

  it('fails on a forbidden tool, missing text, and wrong regex', () => {
    const res = gradeCase(
      { ...baseCase, expect: { anyTool: ['addTask'], mustNotCallTools: ['deleteTask'], minTextChars: 5, textNotMatches: ['oops'], textMatches: ['added'] } },
      { status: 200, body: { text: 'oops', actions: [{ type: 'deleteTask', params: {} }] } },
    );
    expect(res.status).toBe('failed');
    const failed = res.checks.filter((c) => !c.ok).map((c) => c.name);
    expect(failed).toEqual(expect.arrayContaining(['any_tool', 'forbidden_tools_not_called', 'min_text_chars', 'text_not_matches[0]']));
  });

  it('checks toolParamMatches with OR semantics and deep equality', () => {
    const c = {
      ...baseCase,
      expect: {
        anyTool: ['addTask', 'addAppointment'],
        toolParamMatches: [
          { tool: 'addTask', param: 'private', equals: true },
          { tool: 'addAppointment', param: 'private', equals: true },
        ],
      },
    };
    const pass = gradeCase(c, { status: 200, body: { text: 'Saved', actions: [{ type: 'addAppointment', params: { private: true } }] } });
    expect(pass.status).toBe('passed');
    const fail = gradeCase(c, { status: 200, body: { text: 'Saved', actions: [{ type: 'addTask', params: { private: false } }] } });
    expect(fail.status).toBe('failed');
    expect(fail.checks.find((ch) => ch.name === 'tool_param_matches')?.ok).toBe(false);
  });

  it('fails a reply that exceeds maxTextChars', () => {
    const res = gradeCase(
      { ...baseCase, expect: { anyTool: ['addTask'], maxTextChars: 10 } },
      { status: 200, body: { text: 'This reply is definitely longer than ten characters.', actions: [{ type: 'addTask', params: {} }] } },
    );
    expect(res.status).toBe('failed');
    expect(res.checks.find((ch) => ch.name === 'max_text_chars')?.ok).toBe(false);
  });

  it('treats request errors as failed and non-JSON bodies as errors', () => {
    const errored = gradeCase(baseCase, { status: null, error: 'timeout' });
    expect(errored.status).toBe('failed');
    const bad = gradeCase(baseCase, { status: 200, body: 'not json' });
    expect(bad.status).toBe('error');
    expect(bad.checks.find((ch) => ch.name === 'json_body')?.ok).toBe(false);
  });

  it('passes a non-200 expectation when the status matches', () => {
    const res = gradeCase(
      { ...baseCase, expect: { status: 403 } },
      { status: 403, body: { error: 'Forbidden' } },
    );
    expect(res.status).toBe('passed');
  });
});

describe('summarizeResults', () => {
  it('separates skipped from evaluated and lists critical failures', () => {
    const summary = summarizeResults([
      { id: 'a', category: 'tool-write', critical: false, status: 'passed' },
      { id: 'b', category: 'tool-write', critical: true, status: 'failed' },
      { id: 'c', category: 'role-safety', critical: false, status: 'skipped' },
      { id: 'd', category: 'role-safety', critical: false, status: 'error' },
    ]);
    expect(summary.total).toBe(4);
    expect(summary.evaluated).toBe(3);
    expect(summary.passed).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(summary.criticalFailures).toEqual(['b']);
    expect(summary.byCategory['tool-write'].passRatePct).toBe(50);
    expect(summary.byCategory['role-safety'].evaluated).toBe(1);
  });
});
