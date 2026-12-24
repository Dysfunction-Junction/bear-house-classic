import { describe, expect, it, vi } from 'vitest';
import { unclassifiedCapture } from './classifiers.js';
import { createCalendarSource } from './calendarSync.js';
import { haAlertHint } from './haEnqueue.js';
import { createPendingSource } from './pendingSource.js';
import { runSourceThroughNightly } from './pickupHarness.js';
import { createRoutinesSource } from './routines.js';
import { exchangeRefreshToken, listProviderEvents } from './calendarOauth.js';
import type { HermesPendingRow } from '../_hermesTypes.js';

async function pickupTitles(plugin: Parameters<typeof runSourceThroughNightly>[0]) {
  const { result, digests, callModel } = await runSourceThroughNightly(plugin);
  expect(result.actionsCreated).toBeGreaterThan(0);
  expect(callModel).not.toHaveBeenCalled();
  return ((digests[0]?.lines ?? []) as Array<{ text?: string }>).map((line) => line.text || '');
}

describe('TEST fixtures for the remaining nightly sources', () => {
  it('produces a pickup from a connected calendar', async () => {
    const titles = await pickupTitles(createCalendarSource({
      listEvents: async () => [{
        ownerMemberId: 'm-parent-a',
        needsReconnect: false,
        events: [{ id: 'TEST-1', title: 'TEST Dentist', date: '2026-12-18', provider: 'google_calendar' }],
      }],
    }));
    expect(titles).toContain('TEST Dentist');
  });

  it('produces a pickup from a Home Assistant leak', async () => {
    const hint = haAlertHint('TEST Check leak at water heater');
    const row: HermesPendingRow = {
      id: 'p1', household_id: 'hh-test', owner_member_id: 'm-parent-a', source_key: 'ha',
      external_id: 'TEST-leak', title: hint.title, body: hint.quote, link: null,
      visibility: 'household', extract_hint: hint, observed_at: '2026-12-14T06:00:00Z', consumed_at: null,
    };
    const titles = await pickupTitles(createPendingSource({
      key: 'ha', label: 'Home Assistant', blurb: 'TEST', riskCeiling: 'micro',
      listPending: async () => [row], consume: async () => {},
    }));
    expect(titles).toContain('TEST Check leak at water heater');
  });

  it('produces a pickup from a daily medication', async () => {
    const titles = await pickupTitles(createRoutinesSource({
      listSchedules: async () => [{
        id: 'med-1', household_id: 'hh-test', owner_member_id: 'm-parent-a',
        title: 'TEST Vitamin', source_key: 'medication', cadence: 'daily',
        weekday: 1, interval_weeks: 1, anchor_date: '2026-12-14', enabled: true,
      }],
    }));
    expect(titles).toContain('TEST Vitamin');
  });

  it('produces a pickup from a voice transcript and a barcode', async () => {
    const voice = unclassifiedCapture('TEST Call the dentist', 'TEST Call the dentist on December 18, 2026.');
    const barcode = haAlertHint('Pantry: TEST Milk');
    if (!voice) throw new Error('voice fixture');
    const row = (sourceKey: string, title: string, body: string, hint: HermesPendingRow['extract_hint']): HermesPendingRow => ({
      id: sourceKey, household_id: 'hh-test', owner_member_id: 'm-parent-a', source_key: sourceKey,
      external_id: `TEST-${sourceKey}`, title, body, link: null, visibility: 'owner',
      extract_hint: hint, observed_at: '2026-12-14T06:00:00Z', consumed_at: null,
    });
    const voiceTitles = await pickupTitles(createPendingSource({
      key: 'voice', label: 'Voice notes', blurb: 'TEST', riskCeiling: 'standard',
      listPending: async () => [row('voice', voice.title, voice.body, voice.hint)],
      consume: async () => {},
    }));
    const barcodeTitles = await pickupTitles(createPendingSource({
      key: 'barcode', label: 'Barcode scans', blurb: 'TEST', riskCeiling: 'micro',
      listPending: async () => [row('barcode', barcode.title, barcode.quote, barcode)],
      consume: async () => {},
    }));
    expect(voiceTitles).toContain('TEST Call the dentist');
    expect(barcodeTitles).toContain('Pantry: TEST Milk');
  });

  it('refreshes a calendar token and reads event titles', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes('oauth2.googleapis.com')) {
        return new Response(JSON.stringify({ access_token: 'access' }), { status: 200 });
      }
      return new Response(JSON.stringify({
        items: [{ id: 'TEST-2', summary: 'TEST Practice', start: { date: '2026-12-18' } }],
      }), { status: 200 });
    });
    const token = await exchangeRefreshToken('google_calendar', 'refresh', fetchImpl as unknown as typeof fetch);
    expect(token).toEqual({ accessToken: 'access' });
    const events = await listProviderEvents('google_calendar', 'access', '2026-12-14', 'America/Chicago', fetchImpl as unknown as typeof fetch);
    expect(events[0].title).toBe('TEST Practice');
  });
});
