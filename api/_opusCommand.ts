/**
 * Hidden Hermes chat command: a secret phrase that enables the opus tier.
 *
 * The phrase itself NEVER appears in this codebase. Only a SHA-256 digest
 * of it lives in the HERMES_OPUS_PHRASE_SHA256 env var (owner-set, e.g. in
 * Vercel project env; unset = feature disabled, fail closed). Matching
 * normalizes case and collapses whitespace before hashing, so the owner
 * can type the phrase naturally.
 *
 * To set it (owner, locally — never commit the phrase or its source):
 *   python -c "import hashlib,re; print(hashlib.sha256(re.sub(r'\s+',' ',input().strip().lower()).encode()).hexdigest())"
 * then paste the printed digest as HERMES_OPUS_PHRASE_SHA256.
 *
 * Sending the exact phrase as a chat message enables the hidden opus tier
 * for the household (admins/superadmins only). Sending it again is a
 * no-op confirmation. To go back, pick any tier in Settings. The tier is
 * deliberately absent from the picker and from /api/hermes-model.
 *
 * OPUS_MODEL id follows the catalog naming (claude-opus-5-5, sibling to
 * haiku/sonnet 5-5) and lives in src/lib/hermesModels.ts.
 */
import { OPUS_MODEL } from '../src/lib/hermesModels.js';

export { OPUS_MODEL };

export const OPUS_PHRASE_ENV = 'HERMES_OPUS_PHRASE_SHA256';

export function normalizeSecretCommand(raw: string): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function secretCommandHash(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeSecretCommand(raw));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the whole message is the secret enable phrase. */
export async function matchOpusCommand(raw: string): Promise<boolean> {
  const expected = (process.env[OPUS_PHRASE_ENV] || '').trim().toLowerCase();
  if (!expected) return false;
  const actual = await secretCommandHash(raw);
  return hashesEqual(actual, expected);
}

export function isOpusAllowedRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'superadmin';
}

export const OPUS_FORBIDDEN_TEXT = 'Opus mode is only available to household admins.';
export const OPUS_ENABLED_TEXT = `Opus enabled for this household. Hermes will use ${OPUS_MODEL} from your next message until you pick another tier in Settings.`;
