import { emailSourcePlugin } from './email.js';
import { houseChecksSourcePlugin } from './houseChecks.js';
import { inboxSourcePlugin } from './inbox.js';
import { photoSourcePlugin } from './photo.js';
import { shareSourcePlugin } from './share.js';
import { calendarSourcePlugin } from './calendarSync.js';
import {
  closureSourcePlugin,
  icsSourcePlugin,
  nwsSourcePlugin,
  recallsSourcePlugin,
  trashSourcePlugin,
} from './feedSources.js';
import { createPendingSource } from './pendingSource.js';
import { routinesSourcePlugin } from './routines.js';
import type { SourceDescriptor, SourcePlugin } from './types.js';

const voiceSourcePlugin = createPendingSource({
  key: 'voice',
  label: 'Voice notes',
  blurb: 'A voice memo is transcribed once. The audio is not kept.',
  riskCeiling: 'standard',
});

const barcodeSourcePlugin = createPendingSource({
  key: 'barcode',
  label: 'Barcode scans',
  blurb: 'Products you scan into the pantry.',
  riskCeiling: 'micro',
});

const haSourcePlugin = createPendingSource({
  key: 'ha',
  label: 'Home Assistant',
  blurb: 'Battery, door, and leak alerts from Home Assistant.',
  riskCeiling: 'micro',
});

/**
 * Source plugin registry. Adding a new source takes one file in api/_sources/
 * plus one entry in SOURCE_PLUGINS below.
 */
export const SOURCE_PLUGINS: SourcePlugin[] = [
  inboxSourcePlugin,
  shareSourcePlugin,
  photoSourcePlugin,
  voiceSourcePlugin,
  barcodeSourcePlugin,
  haSourcePlugin,
  calendarSourcePlugin,
  routinesSourcePlugin,
  icsSourcePlugin,
  closureSourcePlugin,
  nwsSourcePlugin,
  recallsSourcePlugin,
  trashSourcePlugin,
  emailSourcePlugin,
  houseChecksSourcePlugin,
];

export function listSourceDescriptors(plugins: readonly SourcePlugin[] = SOURCE_PLUGINS): SourceDescriptor[] {
  return plugins.map((plugin) => ({
    key: plugin.key,
    label: plugin.label,
    blurb: plugin.blurb,
    riskCeiling: plugin.riskCeiling,
    perMember: plugin.perMember,
  }));
}

export function getSourcePlugin(
  key: string,
  plugins: readonly SourcePlugin[] = SOURCE_PLUGINS,
): SourcePlugin | undefined {
  return plugins.find((plugin) => plugin.key === key);
}

export type {
  DailyBrainSummary,
  ObservationVisibility,
  RawObservationInput,
  SourceDescriptor,
  SourcePlugin,
  SourcePollContext,
  SourcePollMember,
  SourcePollResult,
  SourceRiskCeiling,
} from './types.js';
export { ingestObservation } from './ingest.js';
