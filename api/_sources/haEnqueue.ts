import { dbGetHouseholdMembersByHouseholdId } from '../_db.js';
import { dbInsertHermesPending } from '../_hermesDb.js';
import type { HermesExtractHint } from '../_hermesTypes.js';
import { clipQuote } from './quote.js';

export function haAlertHint(title: string): HermesExtractHint {
  const quote = clipQuote(title);
  return {
    action_type: 'addTask',
    title: clipQuote(title, 120),
    quote,
    confidence: 0.9,
    amount: null,
    category: 'House',
    notes: null,
  };
}

/** Queue a Home Assistant alert for the nightly pass. No-ops until the service key exists. */
export async function enqueueHaAlert(householdId: string, externalId: string, title: string): Promise<void> {
  if (!process.env.SUPABASE_SERVICE_KEY) return;
  try {
    const members = await dbGetHouseholdMembersByHouseholdId(householdId);
    const owner = members.find((m) => m.role === 'superadmin' || m.role === 'admin');
    if (!owner) return;
    const hint = haAlertHint(title);
    await dbInsertHermesPending({
      household_id: householdId,
      owner_member_id: owner.id,
      source_key: 'ha',
      external_id: externalId,
      title: hint.title,
      body: hint.quote,
      link: null,
      visibility: 'household',
      extract_hint: hint,
    });
  } catch {
    // The webhook's immediate task still stands if the queue is not migrated yet.
  }
}
