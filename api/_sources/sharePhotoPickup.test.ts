import { describe, expect, it } from 'vitest';
import { unclassifiedCapture } from './classifiers.js';
import { createPendingSource } from './pendingSource.js';
import { runSourceThroughNightly } from './pickupHarness.js';
import type { HermesPendingRow } from '../_hermesTypes.js';

function pendingFrom(sourceKey: string, title: string, text: string): HermesPendingRow {
  const item = unclassifiedCapture(title, text);
  if (!item) throw new Error('fixture produced nothing');
  return {
    id: 'pend-1',
    household_id: 'hh-test',
    owner_member_id: 'm-parent-a',
    source_key: sourceKey,
    external_id: `TEST-${sourceKey}`,
    title: item.title,
    body: item.body,
    link: item.link,
    visibility: 'owner',
    extract_hint: item.hint,
    observed_at: '2026-12-14T06:00:00Z',
    consumed_at: null,
  };
}

describe('TEST share and photo fixtures through the nightly pass', () => {
  it('produces a pickup from a shared practice note', async () => {
    const row = pendingFrom('share', 'TEST Soccer', 'TEST Soccer practice is on December 18, 2026 at 4:00 PM.');
    const plugin = createPendingSource({
      key: 'share',
      label: 'Shared notes',
      blurb: 'TEST',
      riskCeiling: 'standard',
      listPending: async () => [row],
      consume: async () => {},
    });
    const { result, digests, callModel } = await runSourceThroughNightly(plugin);
    expect(result.actionsCreated).toBe(1);
    const lines = digests[0].lines as Array<{ text?: string }>;
    expect(lines.map((line) => line.text)).toContain('TEST Soccer');
    expect(callModel).not.toHaveBeenCalled();
  });

  it('produces a pickup from a photographed permission slip', async () => {
    const row = pendingFrom('photo', 'TEST Permission slip', 'TEST Permission slip is due January 9, 2027.');
    const plugin = createPendingSource({
      key: 'photo',
      label: 'Photos and flyers',
      blurb: 'TEST',
      riskCeiling: 'standard',
      listPending: async () => [row],
      consume: async () => {},
    });
    const { digests, callModel } = await runSourceThroughNightly(plugin);
    const lines = digests[0].lines as Array<{ text?: string }>;
    expect(lines.map((line) => line.text)).toContain('TEST Permission slip');
    expect(callModel).not.toHaveBeenCalled();
  });
});
