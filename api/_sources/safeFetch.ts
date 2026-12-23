const BLOCKED_HOST = /^(localhost|.*\.(localhost|localdomain|local|internal|lan|home\.arpa))$/i;

function blockedIpv4(parts: readonly number[]): boolean {
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && c === 0)
    || (a === 198 && (b === 18 || b === 19));
}

/** Eight 16-bit groups. The URL parser has already validated and lower-cased the address. */
function ipv6Groups(host: string): number[] {
  const [head, tail] = host.split('::');
  const read = (part: string | undefined) => (part ? part.split(':').map((group) => parseInt(group, 16)) : []);
  const start = read(head);
  if (tail === undefined) return start;
  const end = read(tail);
  return [...start, ...new Array<number>(Math.max(0, 8 - start.length - end.length)).fill(0), ...end];
}

function blockedIpv6(host: string): boolean {
  const g = ipv6Groups(host);
  const embedded = (hi: number, lo: number) => blockedIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
  // Unspecified, loopback, and the old IPv4-compatible form.
  if (g.slice(0, 6).every((group) => group === 0)) return true;
  if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xff80) === 0xfe80 || (g[0] & 0xff00) === 0xff00) return true;
  if (g.slice(0, 5).every((group) => group === 0) && g[5] === 0xffff) return embedded(g[6], g[7]);
  if (g[0] === 0x64 && g[1] === 0xff9b) return embedded(g[6], g[7]);
  if (g[0] === 0x2002) return embedded(g[1], g[2]);
  return false;
}

function blockedAddress(hostname: string): boolean {
  if (hostname.startsWith('[')) return blockedIpv6(hostname.slice(1, -1));
  const host = hostname.replace(/\.$/, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) return blockedIpv4(v4.slice(1).map(Number));
  // A name without a dot can only be a machine on the local network.
  return BLOCKED_HOST.test(host) || !host.includes('.');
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

/**
 * Public https fetches only. Redirects are refused so a feed cannot hop onto a private host.
 * Known limit: the edge runtime cannot resolve names, so a public name that points to a private
 * address is not caught here.
 */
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
