import { describe, expect, it } from 'vitest';
import { matchRecalls, parseIcsEvents, parseNwsAlerts, parseRecallPayload, parseRssItems, trashDue } from './feedParse.js';

describe('feed parsers', () => {
  it('reads a TEST calendar event', () => {
    const events = parseIcsEvents(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:TEST-soccer
SUMMARY:TEST Soccer practice
DTSTART:20261218T160000Z
END:VEVENT
END:VCALENDAR`);
    expect(events).toEqual([{ uid: 'TEST-soccer', summary: 'TEST Soccer practice', date: '2026-12-18' }]);
  });

  it('reads a TEST closure title', () => {
    const items = parseRssItems('<rss><channel><item><title>TEST Schools closed December 19, 2026</title><link>https://example.test/TEST</link></item></channel></rss>');
    expect(items[0].title).toContain('TEST Schools closed');
  });

  it('keeps severe NWS alerts and matches pantry recalls', () => {
    const alerts = parseNwsAlerts({
      features: [{ properties: { id: 'TEST-alert', severity: 'Severe', event: 'TEST Winter Storm Warning', headline: 'TEST Winter Storm Warning until December 19, 2026' } }],
    });
    expect(alerts[0].headline).toContain('TEST Winter Storm Warning');
    const notices = parseRecallPayload({
      results: [{ recall_number: 'TEST-1', product_description: 'TEST Peanut Butter', reason_for_recall: 'TEST undeclared milk' }],
    });
    expect(matchRecalls(notices, ['TEST Peanut Butter'])).toHaveLength(1);
    expect(matchRecalls(notices, ['TEST Rice'])).toHaveLength(0);
  });

  it('reads a bare array and matches the product, not the reason', () => {
    const notices = parseRecallPayload([
      { field_recall_number: 'TEST-2', field_title: 'TEST Foods Recalls Licorice Due to Undeclared Milk', field_summary: 'TEST contains milk' },
      { field_recall_number: 'TEST-3', field_title: 'TEST Farm Recalls Apples', field_summary: 'TEST listeria' },
    ]);
    expect(notices).toHaveLength(2);
    expect(matchRecalls(notices, ['Milk', 'Rice'])).toEqual([]);
    expect(matchRecalls(notices, ['Apple']).map((n) => n.id)).toEqual(['TEST-3']);
  });

  it('marks trash due on the anchor weekday', () => {
    expect(trashDue('2026-12-14', { weekday: 1, intervalWeeks: 1, anchorDate: '2026-12-14' })).toBe(true);
    expect(trashDue('2026-12-15', { weekday: 1, intervalWeeks: 1, anchorDate: '2026-12-14' })).toBe(false);
  });
});
