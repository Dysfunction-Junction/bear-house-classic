import { quoteStatesDate } from '../_hermesDates.js';
import type { HermesObservationRow } from '../_hermesTypes.js';
import { containsSecret } from '../_ledger/secrets.js';
import { validateEvidence } from '../_ledger/evidence.js';
import { utf8ByteLength } from '../_ledger/normalize.js';
import { verifyQuoteAgainstOriginal } from '../_privacy/egress.js';

export const HINT_ACTIONS = [
  'addTask',
  'addShopping',
  'addAppointment',
  'addBill',
  'updateBill',
  'addPantry',
] as const;

export type AppliedActionType = (typeof HINT_ACTIONS)[number];

const HINT_ACTION_SET = new Set<string>(HINT_ACTIONS);

export interface HintCandidate {
  observationId: string;
  ownerMemberId: string;
  visibility: HermesObservationRow['visibility'];
  actionType: AppliedActionType;
  decision: 'auto' | 'proposal';
  confidence: number;
  payload: {
    title: string;
    dueDate: string | null;
    noonTs: number | null;
    time: string;
    amount: number | null;
    category: string | null;
    person: string | null;
    notes: string | null;
  };
  evidence: {
    observation_id: string;
    external_id: string;
    quote: string;
    link: string | null;
  };
}

/**
 * Turn a server-built hint into an action candidate.
 * The quote must be a substring of the stored title and body. A hint that
 * fails that check is ignored so the model path can still look at the text.
 */
export function candidateFromHint(
  obs: HermesObservationRow,
  timeZone: string,
  nowMs: number,
  forceProposal = false,
): HintCandidate | null {
  const hint = obs.extract_hint;
  if (!hint || typeof hint !== 'object') return null;
  const actionType = typeof hint.action_type === 'string' ? hint.action_type : '';
  if (!HINT_ACTION_SET.has(actionType)) return null;

  const title = typeof hint.title === 'string' ? hint.title.replace(/\s+/g, ' ').trim() : '';
  const quote = typeof hint.quote === 'string' ? hint.quote : '';
  if (!title || !quote.trim()) return null;
  if (utf8ByteLength(quote) > 200) return null;
  if (containsSecret(title).hasSecret || containsSecret(quote).hasSecret) return null;

  const original = `${obs.title ?? ''}\n${obs.body ?? ''}`;
  if (!verifyQuoteAgainstOriginal(quote, original)) return null;

  const evidenceRes = validateEvidence({
    observation_id: obs.id,
    external_id: obs.external_id,
    quote,
    link: obs.link,
  });
  if (!evidenceRes.ok) return null;

  const quotedDate = quoteStatesDate(quote, timeZone, nowMs);
  const confidence = typeof hint.confidence === 'number' && Number.isFinite(hint.confidence)
    ? Math.max(0, Math.min(1, hint.confidence))
    : 0;
  const proposalOnly = actionType === 'addBill' || actionType === 'updateBill';

  return {
    observationId: obs.id,
    ownerMemberId: obs.owner_member_id,
    visibility: obs.visibility,
    actionType: actionType as AppliedActionType,
    decision: forceProposal || proposalOnly || confidence < 0.85 ? 'proposal' : 'auto',
    confidence,
    payload: {
      title,
      dueDate: quotedDate?.date ?? null,
      noonTs: quotedDate?.noonTs ?? null,
      time: quotedDate?.time ?? '',
      amount: typeof hint.amount === 'number' && Number.isFinite(hint.amount) ? hint.amount : null,
      category: typeof hint.category === 'string' ? hint.category : null,
      person: typeof hint.person === 'string' ? hint.person : null,
      notes: typeof hint.notes === 'string' ? hint.notes : null,
    },
    evidence: evidenceRes.evidence,
  };
}
