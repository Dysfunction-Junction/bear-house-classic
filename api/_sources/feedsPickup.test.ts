import { describe, expect, it } from 'vitest';
import {
  createClosureSource,
  createIcsSource,
  createNwsSource,
  createRecallsSource,
  createTrashSource,
} from './feedSources.js';
import { runSourceThroughNightly } from './pickupHarness.js';

const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:TEST-soccer
SUMMARY:TEST Soccer practice
DTSTART:20261218T160000Z
END:VEVENT
END:VCALENDAR`;

async function titlesOf(plugin: Parameters<typeof runSourceThroughNightly>[0]): Promise<string[]> {
  const { digests, callModel, result } = await runSourceThroughNightly(plugin);
  expect(result.actionsCreated).toBeGreaterThan(0);
  expect(callModel).not.toHaveBeenCalled();
  const lines = (digests[0]?.lines ?? []) as Array<{ text?: string }>;
  return lines.map((line) => line.text || '');
}

describe('TEST feed fixtures through the nightly pass', () => {
  it('produces a pickup from an ICS calendar', async () => {
    const titles = await titlesOf(createIcsSource({
      listFeeds: async () => [{
        id: 'f1', household_id: 'hh-test', owner_member_id: 'm-parent-a',
        kind: 'ics', label: 'TEST league', url: 'https://feeds.example.test/TEST.ics', enabled: true,
      }],
      fetchText: async () => ICS,
    }));
    expect(titles).toContain('TEST Soccer practice');
  });

  it('produces a pickup from a school closure feed', async () => {
    const titles = await titlesOf(createClosureSource({
      listFeeds: async () => [{
        id: 'f2', household_id: 'hh-test', owner_member_id: 'm-parent-a',
        kind: 'closure', label: 'TEST district', url: 'https://feeds.example.test/TEST.xml', enabled: true,
      }],
      fetchText: async () => '<rss><channel><item><title>TEST Schools closed December 19, 2026</title><link>https://example.test/TEST</link></item></channel></rss>',
    }));
    expect(titles.some((title) => title.includes('TEST Schools closed'))).toBe(true);
  });

  it('produces a pickup from a severe weather alert', async () => {
    const titles = await titlesOf(createNwsSource({
      getPlace: async () => ({ lat: 30.45, lon: -91.15 }),
      alertPayload: async () => ({
        features: [{ properties: { id: 'TEST-alert', severity: 'Severe', headline: 'TEST Winter Storm Warning until December 19, 2026' } }],
      }),
    }));
    expect(titles.some((title) => title.includes('TEST Winter Storm Warning'))).toBe(true);
  });

  it('produces a pickup when a recall matches the pantry', async () => {
    const titles = await titlesOf(createRecallsSource({
      listPantry: async () => ['TEST Peanut Butter'],
      recallPayloads: async () => [{
        results: [{ recall_number: 'TEST-1', product_description: 'TEST Peanut Butter', reason_for_recall: 'TEST undeclared milk' }],
      }],
    }));
    expect(titles.some((title) => title.includes('TEST Peanut Butter'))).toBe(true);
  });

  it('produces a pickup on trash day', async () => {
    const titles = await titlesOf(createTrashSource({
      listSchedules: async () => [{
        id: 's1', household_id: 'hh-test', owner_member_id: 'm-parent-a',
        title: 'TEST Trash pickup', weekday: 1, interval_weeks: 1, anchor_date: '2026-12-14', enabled: true,
      }],
    }));
    expect(titles).toContain('TEST Trash pickup');
  });
});
