import { createPendingSource } from './pendingSource.js';

export const shareSourcePlugin = createPendingSource({
  key: 'share',
  label: 'Shared notes',
  blurb: 'Texts and links sent from the phone share sheet.',
  riskCeiling: 'standard',
});
