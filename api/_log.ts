/**
 * Structured server-side logging for Edge Function routes.
 *
 * console output on Vercel is captured automatically (no external service
 * needed). Each call writes one parseable JSON line, so it can be filtered by
 * route, op, requestId or runId in the Vercel log viewer.
 *
 * Privacy: this app holds family, child and money data. Every string is
 * redacted before it is written. A response body in an error message is reduced
 * to its error codes, because it can quote the row or the prompt that failed.
 * Redaction is a safety net: do not pass user text to the logger on purpose.
 *
 * Logging never throws and never changes what the caller returns.
 */

type LogContext = Record<string, unknown>;

const REDACTED = '[redacted]';
const MAX_STRING = 500;
/** Redaction runs on this much, so a huge upstream body cannot make the patterns slow. */
const MAX_INPUT = 4000;
const MAX_DEPTH = 4;
const MAX_ITEMS = 20;
const MAX_STACK_FRAMES = 12;

/** Compared after lowercasing and removing "_" and "-". Counts such as maxTokens must stay readable. */
const SECRET_KEY = /(token|secret|password|passphrase|apikey|privatekey|servicekey|authorization|cookie|credential|credentials)$/;
const PRIVATE_KEYS = new Set([
  'pin', 'jwt', 'email', 'phone', 'address',
  'text', 'usertext', 'title', 'body', 'prompt', 'content', 'messages', 'goal', 'payload', 'rawtext',
]);

/** The machine-readable codes of an upstream error body. Never its free text. */
export function errorCodes(body: string): string | undefined {
  const codes = new Set<string>();
  for (const [, value] of body.slice(0, MAX_INPUT).matchAll(/"(?:code|status|type)"\s*:\s*"?([A-Za-z0-9_]{1,40})"?\s*[,}]/g)) {
    if (value !== 'error') codes.add(value);
  }
  return codes.size > 0 ? [...codes].slice(0, 3).join(',') : undefined;
}

function bodySummary(body: string): string {
  const codes = errorCodes(body);
  return codes ? `code=${codes}` : REDACTED;
}

/** Remove quoted user data and secrets from free text such as an error message. */
export function redactText(input: string): string {
  const text = input
    .slice(0, MAX_INPUT)
    // JSON.parse quotes the text that it could not read.
    .replace(/Unexpected [\s\S]*is not valid JSON/g, 'Invalid JSON')
    // "dbX failed: 409 {body}" and "Gemini 400: {body}".
    .replace(/(failed[^:\n]{0,80}:?\s*\(?\d{3}\)?|\b[45]\d{2}(?=:))[\s:]+(\S[\s\S]*)$/i,
      (_all, head: string, body: string) => `${head} ${bodySummary(body)}`)
    // Any other JSON body.
    .replace(/[{[]\s*[{"][\s\S]*$/, bodySummary)
    .replace(/Failing row contains[\s\S]*/i, `Failing row contains ${REDACTED}`)
    .replace(/Key \(([^)]*)\)=\([^)]*\)/g, `Key ($1)=(${REDACTED})`);
  return scrubSecrets(text);
}

/** Secrets only. Safe for stack frames, whose line numbers can look like an HTTP status. */
function scrubSecrets(input: string): string {
  return input
    .slice(0, MAX_INPUT)
    .replace(/-----BEGIN [\s\S]*?(-----END [^-]+-----|$)/g, REDACTED)
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]*)?/g, REDACTED)
    .replace(/\b(sk|pk|rk|vck|ghp|gho|ghs|whsec|sbp|xox[a-z])[-_][\w-]{6,}/g, REDACTED)
    .replace(/\bAIza[\w-]{10,}/g, REDACTED)
    .replace(/\/with\/key\/[^\s/?"']+/g, `/with/key/${REDACTED}`)
    .replace(/([?&][\w-]*(?:key|token|secret|password|code|signature)=)[^&\s"']+/gi, `$1${REDACTED}`)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
}

function safeString(input: string): string {
  const clean = redactText(input);
  return clean.length > MAX_STRING ? `${clean.slice(0, MAX_STRING)}…` : clean;
}

function isPrivateKey(key: string): boolean {
  const flat = key.toLowerCase().replace(/[_-]/g, '');
  return SECRET_KEY.test(flat) || PRIVATE_KEYS.has(flat);
}

function safeValue(value: unknown, depth: number, parents: object[]): unknown {
  if (typeof value === 'string') return safeString(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return errorMessage(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (parents.includes(value)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[truncated]';
  const chain = [...parents, value];
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => safeValue(v, depth + 1, chain));
  return safeFields(value as LogContext, depth + 1, chain);
}

function safeFields(fields: LogContext, depth: number, parents: object[]): LogContext {
  const out: LogContext = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = value != null && isPrivateKey(key) ? REDACTED : safeValue(value, depth, parents);
  }
  return out;
}

function errorMessage(err: unknown): string {
  const raw = (err as { message?: unknown } | null | undefined)?.message;
  return safeString(typeof raw === 'string' ? raw : String(err));
}

/** Frames only: a stack starts with the raw message, which can span several lines. */
function errorStack(err: unknown): string | undefined {
  if (!(err instanceof Error) || !err.stack) return undefined;
  const start = err.stack.indexOf(err.message);
  const frames = (start < 0 ? err.stack : err.stack.slice(start + err.message.length))
    .split('\n')
    .filter((line) => /^\s+at .*(:\d+:\d+|native|<anonymous>)\)?$/.test(line))
    .slice(0, MAX_STACK_FRAMES);
  return frames.length > 0 ? scrubSecrets(frames.join('\n')) : undefined;
}

function write(level: 'error' | 'warn' | 'info', route: string, fields: () => LogContext, context?: LogContext): void {
  try {
    const line = JSON.stringify({
      ...(context ? safeFields(context, 0, [context]) : {}),
      ...fields(),
      level,
      route,
      timestamp: new Date().toISOString(),
    });
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  } catch {
    // A log line must never break the request it describes.
  }
}

/** A failure that the user or a scheduled job will notice. */
export function logError(route: string, err: unknown, context?: LogContext): void {
  write('error', route, () => ({ message: errorMessage(err), stack: errorStack(err) }), context);
}

/** Something unusual that is not an exception. */
export function logWarn(route: string, event: string, context?: LogContext): void {
  write('warn', route, () => ({ event }), context);
}

/**
 * Structured info-level logging for client-reported metrics (e.g. page load
 * timing) that need to land in Vercel's log viewer without being an error.
 */
export function logInfo(route: string, event: string, context?: LogContext): void {
  write('info', route, () => ({ event }), context);
}

/** A failure that the code deliberately survives. `op` names the step that failed. */
export function logSwallowed(route: string, op: string, err: unknown, context?: LogContext): void {
  write('warn', route, () => ({ event: 'swallowed', op, message: errorMessage(err) }), context);
}

/**
 * Replacement for `.catch(() => fallback)` that leaves a trace:
 * `await save().catch(swallow('route', 'save', null, { runId }))`.
 */
export function swallow<T>(route: string, op: string, fallback: T, context?: LogContext): (err: unknown) => T {
  return (err) => {
    logSwallowed(route, op, err, context);
    return fallback;
  };
}

/** Short ID that links the log lines of one request. Pass it along; never keep it in module state. */
export function newRequestId(): string {
  return crypto.randomUUID().slice(0, 8);
}
