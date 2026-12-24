import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorCodes, logError, logInfo, logSwallowed, logWarn, redactText, swallow } from './_log.js';

const lines: string[] = [];
const last = () => JSON.parse(lines[lines.length - 1]) as Record<string, any>;

beforeEach(() => {
  lines.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => { lines.push(String(line)); });
  }
});
afterEach(() => vi.restoreAllMocks());

describe('redaction', () => {
  it('keeps the operation, status and code of a database error and drops the row, also in the stack', () => {
    const body = JSON.stringify({
      code: '23505',
      details: 'Key (email)=(kid@example.com) already exists. Failing row contains (Therapy at 4pm).',
      message: 'duplicate key value',
    });
    logError('t', new Error(`dbInsertThing failed: 409 ${body}`));
    expect(last().message).toBe('dbInsertThing failed: 409 code=23505');
    expect(last().stack).toContain('_log.test.ts');
    expect(lines[0]).not.toContain('kid@example.com');
    expect(lines[0]).not.toContain('Therapy');
  });

  it('drops an unparseable body', () => {
    expect(redactText('Failed to update household hh-1: 500 Buy insulin')).toBe('Failed to update household hh-1: 500 [redacted]');
  });

  it('removes secrets and quoted user text from messages', () => {
    const jwt = 'eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0dXJl';
    const out = redactText([
      `Bearer abc.def-123 ${jwt} sk-ant-abcdef123 vck_abcdef123 AIzaSyA1234567890`,
      'https://maker.ifttt.com/trigger/x/with/key/IFTTTKEY https://x.test/a?api_key=QQQ&ok=1 mom@example.com',
    ].join(' '));
    for (const secret of ['abc.def', jwt, 'sk-ant', 'vck_', 'AIza', 'IFTTTKEY', 'QQQ', 'mom@']) expect(out).not.toContain(secret);
    expect(out).toContain('ok=1');
    let parseError: unknown;
    try { JSON.parse('Dear diary'); } catch (e) { parseError = e; }
    logError('t', parseError);
    expect(lines[0]).not.toContain('Dear');
  });

  it('reduces every kind of response body to its codes', () => {
    const cases: Array<[string, string]> = [
      ['{"code":"22007","message":"invalid date: \\"Emma birthday\\""}', 'code=22007'],
      ['Failed to create member: {"code":"23505","details":"Emma"}', 'Failed to create member: code=23505'],
      ['Gemini 400: {"error":{"code":400,"message":"Emma has therapy","status":"INVALID_ARGUMENT"}}', 'Gemini 400 code=400,INVALID_ARGUMENT'],
      ['Home Assistant returned 502: <p>Emma</p>', 'Home Assistant returned 502 [redacted]'],
    ];
    for (const [input, output] of cases) expect(redactText(input)).toBe(output);
    expect(errorCodes('{"type":"error","error":{"type":"rate_limit_error","message":"Emma"}}')).toBe('rate_limit_error');
    expect(errorCodes('Emma')).toBeUndefined();
  });

  it('removes quoted rows and private keys that stand outside a body', () => {
    expect(redactText('Failing row contains (Emma, 4pm)')).not.toContain('Emma');
    expect(redactText('Key (email)=(Emma) exists')).toBe('Key (email)=([redacted]) exists');
    expect(redactText('-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----')).not.toContain('MIIabc');
  });

  it('does not take a message line for a stack frame', () => {
    logError('t', new Error('first\n    at Emma (home:1:1)'));
    expect(last().stack).not.toContain('Emma');
    expect(last().stack).toContain('_log.test.ts');
  });

  it('keeps frames whose line number looks like an HTTP status', () => {
    const err = new Error('boom');
    const frames = ['    at x (/var/task/api/chat.js:455:17)', '    at markFailed (/var/task/x.js:123:4)', '    at y (/var/task/y.js:12:3)'];
    err.stack = ['Error: boom', ...frames].join('\n');
    logError('t', err);
    expect(last().stack).toBe(frames.join('\n'));
  });

  it('stays fast on a huge body', () => {
    const start = performance.now();
    for (const unit of ['-eyJ', 'a', 'Bearer ', '{ ', 'failed']) redactText(unit.repeat(200_000 / unit.length));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('masks private fields at any depth and keeps useful ones', () => {
    logWarn('t', 'e', {
      accessToken: 'a1', nested: { refresh_token: 'b2', text: 'c3', userText: 'd4' }, 'x-api-key': 'e5',
      maxTokens: 600, toolCount: 3, targetKey: 'familyos_bills', runId: 'run-1',
    });
    expect(last()).toMatchObject({
      accessToken: '[redacted]', 'x-api-key': '[redacted]',
      nested: { refresh_token: '[redacted]', text: '[redacted]', userText: '[redacted]' },
      maxTokens: 600, toolCount: 3, targetKey: 'familyos_bills', runId: 'run-1',
    });
  });
});

describe('log lines', () => {
  it('does not let context replace the reserved fields', () => {
    logInfo('real', 'loaded', { level: 'error', route: 'fake', event: 'fake', timestamp: 'fake', totalMs: 5 });
    expect(last()).toMatchObject({ level: 'info', route: 'real', event: 'loaded', totalMs: 5 });
    expect(last().timestamp).not.toBe('fake');
  });

  it('never throws', () => {
    const loop: Record<string, unknown> = { big: 10n };
    loop.self = loop;
    const hostile = { get boom() { throw new Error('getter'); } };
    expect(() => logError('t', undefined, loop)).not.toThrow();
    expect(last()).toMatchObject({ message: 'undefined', big: '10', self: '[circular]' });
    expect(() => logError('t', Object.create(null), hostile)).not.toThrow();
  });

  it('records a swallowed failure and returns the fallback', async () => {
    const result = await Promise.reject(new Error('offline')).catch(swallow('r', 'load', [], { runId: 'run-1' }));
    expect(result).toEqual([]);
    expect(last()).toMatchObject({ level: 'warn', event: 'swallowed', route: 'r', op: 'load', message: 'offline', runId: 'run-1' });
    logSwallowed('r', 'x', 'plain');
    expect(last().message).toBe('plain');
  });
});
