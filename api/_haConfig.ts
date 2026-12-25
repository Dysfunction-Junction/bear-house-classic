import { dbGetHouseholdHA } from './_db.js';
import { decryptSecret } from './_crypto.js';
import { logInfo } from './_log.js';
import { DisallowedUrlError, canonicalHaBase } from './_urlAllowlist.js';

/**
 * Resolves the effective Home Assistant URL/token for one household: their
 * own connection if they've set one (api/settings-ha.ts), else this app's
 * shared HOME_ASSISTANT_URL/HOME_ASSISTANT_TOKEN env vars. Every HA-calling
 * route should call this right after resolving householdId, instead of
 * reading process.env directly.
 *
 * The shared connection is one real house, with its locks and cameras. Only
 * the household in HOME_ASSISTANT_HOUSEHOLD_ID gets it. Every other household
 * gets no connection, and so does everyone when that variable is missing.
 */
export async function resolveHaConfig(householdId: string): Promise<{
  haUrl: string | undefined;
  haToken: string | undefined;
}> {
  const stored = await dbGetHouseholdHA(householdId);

  if (stored.ha_url && stored.ha_token_encrypted) {
    try {
      const haUrl = canonicalHaBase(stored.ha_url);
      const haToken = await decryptSecret(stored.ha_token_encrypted);
      return { haUrl, haToken };
    } catch (e) {
      if (e instanceof DisallowedUrlError) {
        logInfo('_haConfig', 'stored HA URL rejected by allowlist', { householdId });
        return { haUrl: undefined, haToken: undefined };
      }
      console.error('Failed to decrypt household HA token:', e);
    }
  }

  if (householdId !== process.env.HOME_ASSISTANT_HOUSEHOLD_ID) return { haUrl: undefined, haToken: undefined };
  return { haUrl: process.env.HOME_ASSISTANT_URL, haToken: process.env.HOME_ASSISTANT_TOKEN };
}
