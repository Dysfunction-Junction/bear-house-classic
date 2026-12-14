import { createPendingSource } from './pendingSource.js';

export const photoSourcePlugin = createPendingSource({
  key: 'photo',
  label: 'Photos and flyers',
  blurb: 'Pictures of flyers, permission slips, and receipts. The picture is read once and not saved.',
  riskCeiling: 'standard',
});
