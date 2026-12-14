import { utf8ByteLength } from '../_ledger/normalize.js';

/** One line, trimmed to a byte budget that still fits the evidence quote cap. */
export function clipQuote(text: string, maxBytes = 180): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (utf8ByteLength(flat) <= maxBytes) return flat;
  let out = '';
  for (const ch of flat) {
    if (utf8ByteLength(out + ch) > maxBytes) break;
    out += ch;
  }
  return out.trim();
}
