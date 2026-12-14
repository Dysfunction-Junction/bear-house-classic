import { describe, expect, it } from 'vitest';
import { classifyInboundEmail } from './classifiers.js';
import { createInboxSource } from './inbox.js';
import { runSourceThroughNightly } from './pickupHarness.js';
import type { HermesPendingRow } from '../_hermesTypes.js';

describe('TEST inbox fixture through the nightly pass', () => {
  it('produces a morning pickup from a classified bill without calling the model', async () => {
    const classified = classifyInboundEmail({
      subject: 'TEST Electric bill',
      text: 'TEST Amount due $42.00 due December 20, 2026.',
    });
    expect(classified).toHaveLength(1);
    const pending: HermesPendingRow[] = classified.map((item, index) => ({
      id: `pend-${index}`,
      household_id: 'hh-test',
      owner_member_id: 'm-parent-a',
      source_key: 'inbox',
      external_id: `TEST-msg-${index}`,
      title: item.title,
      body: item.body,
      link: item.link,
      visibility: 'owner',
      extract_hint: item.hint,
      observed_at: '2026-12-14T06:00:00Z',
      consumed_at: null,
    }));
    const consumed: string[] = [];
    const plugin = createInboxSource({
      listPending: async () => pending,
      consume: async (_householdId, externalId) => {
        consumed.push(externalId);
      },
    });

    const { result, digests, callModel } = await runSourceThroughNightly(plugin);

    expect(result.status).toBe('ok');
    expect(result.actionsCreated).toBe(1);
    expect(digests).toHaveLength(1);
    const lines = digests[0].lines as Array<{ text?: string }>;
    expect(lines.map((line) => line.text)).toContain('TEST Electric bill');
    expect(callModel).not.toHaveBeenCalled();
    expect(consumed).toEqual(['TEST-msg-0']);
  });
});
