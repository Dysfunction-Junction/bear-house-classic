/**
 * True when a Hermes device action could open a lock, door or garage, so the
 * chat must ask first. For locks and covers only the closing commands skip the
 * question: "toggle" opens a closed garage door.
 */
export function deviceActionNeedsConfirmation(params: Record<string, unknown> | undefined): boolean {
  const service = String(params?.service || '');
  if (service === 'unlock' || service === 'open_cover') return true;
  if (service === 'lock' || service === 'close_cover') return false;
  const domains = [String(params?.domain || ''), String(params?.entityId || '').split('.')[0]];
  return domains.some((domain) => domain === 'lock' || domain === 'cover');
}
