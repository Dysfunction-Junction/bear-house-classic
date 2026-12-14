const BLOCKED_HOST = /^(localhost|.*\.local|.*\.internal)$/i;

function blockedAddress(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (BLOCKED_HOST.test(host)) return true;
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export class UnsafeFeedUrlError extends Error {}

export function assertPublicHttpsUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeFeedUrlError('bad url');
  }
  if (parsed.protocol !== 'https:') throw new UnsafeFeedUrlError('https only');
  if (parsed.username || parsed.password) throw new UnsafeFeedUrlError('credentials in url');
  if (blockedAddress(parsed.hostname)) throw new UnsafeFeedUrlError('blocked host');
  return parsed;
}

/** Public https fetches only. Redirects are refused so a feed cannot hop onto a private host. */
export async function safeFetchText(
  url: string,
  opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<string> {
  const parsed = assertPublicHttpsUrl(url);

  const timeoutMs = opts.timeoutMs ?? 2_500;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await (opts.fetchImpl ?? fetch)(parsed.toString(), {
      signal: ctrl.signal,
      redirect: 'manual',
      headers: {
        accept: 'text/calendar, application/rss+xml, application/json, text/xml, */*',
        'user-agent': 'BearHouseHermes/1.0 (household calendar and alert feeds)',
      },
    });
    if (res.status >= 300 && res.status < 400) throw new UnsafeFeedUrlError('redirects are not followed');
    if (!res.ok) throw new Error(`feed status ${res.status}`);
    const text = await res.text();
    if (text.length > 500_000) throw new Error('feed too large');
    return text;
  } finally {
    clearTimeout(timer);
  }
}
