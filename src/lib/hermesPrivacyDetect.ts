// Pure, browser-free privacy-request detector shared by chat UI and server executor.
// Kept narrow so "private lesson" or "split chores between me and Sam" save normally.
const PRIVACY_ASK = new RegExp([
  /\bprivately\b/,
  /\bkeep\s+(?:it|this|that|these|those|them)\b[^.?!\n]{0,30}\b(?:private|secret)\b/,
  /\bkeep\b[^.?!\n]{0,40}\b(?:private|secret)(?=\s*(?:[.,;:!?]|$))/,
  /\bmake\s+(?:it|this|that|these|those|them)\s+private\b/,
  /\bprivate\s+(?:task|reminder|note|item|appointment|promise)\b/,
  /\b(?:just|only)\s+for\s+me\b/,
  /\b(?:keep|just)\b[^.?!\n]{0,30}\bbetween\s+(?:us|me\s+and|you\s+and\s+me)\b/,
  /\bonly\s+(?:i|me)\s+(?:can\s+|should\s+)?see\b/,
  /\b(?:don['’]?t|do not)\s+(?:tell|show)\s+(?:anyone|anybody|the family|the kids)\b/,
].map((pattern) => pattern.source).join('|'), 'i');

/** True if the person asked for privacy, or any action in the reply is marked private. */
export function hasPrivateRequest(actions: { params?: Record<string, unknown> }[] | undefined, userText = ''): boolean {
  return PRIVACY_ASK.test(userText) || !!actions?.some((action) => action.params?.private || action.params?.shareWith);
}
