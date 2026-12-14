import { timingSafeEqual } from '../_secureCompare.js';

const enc = new TextEncoder();

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 of the raw request body. The inbound worker sends this hex digest. */
export async function signInboundBody(secret: string, rawBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  return hex(sig);
}

export async function inboundSignatureMatches(secret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!secret || !header) return false;
  const presented = header.trim().replace(/^sha256=/i, '').toLowerCase();
  const expected = await signInboundBody(secret, rawBody);
  return timingSafeEqual(presented, expected);
}

/** Pull the mailbox token out of a To address. Ignores display names and +tags. */
export function localPartFromAddress(to: string): string | null {
  const match = /<?([a-z0-9._+-]+)@/i.exec(to.trim());
  if (!match) return null;
  const local = match[1].split('+')[0].toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{7,63}$/.test(local)) return null;
  return local;
}
