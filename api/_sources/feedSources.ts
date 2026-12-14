import { dbGet } from '../_db.js';
import type { HermesExtractHint } from '../_hermesTypes.js';
import { clipQuote } from './quote.js';
import { safeFetchText } from './safeFetch.js';
import {
  matchRecalls,
  parseIcsEvents,
  parseNwsAlerts,
  parseRecallPayload,
  parseRssItems,
  trashDue,
  type IcsEvent,
  type RecallNotice,
} from './feedParse.js';
import type { RawObservationInput, SourcePlugin, SourcePollContext } from './types.js';
import {
  dbListHermesFeeds,
  dbListHermesSchedules,
  dbGetHermesPlace,
  type HermesFeedRow,
  type HermesScheduleRow,
} from './feedsDb.js';

const FDA_URL = 'https://api.fda.gov/food/enforcement.json?search=status:%22Ongoing%22&limit=25';
const USDA_URL = 'https://www.fsis.usda.gov/fsis/api/recall/v/1';

function withinDays(date: string, localDay: string, days: number): boolean {
  const event = Date.parse(`${date}T12:00:00Z`);
  const today = Date.parse(`${localDay}T12:00:00Z`);
  if (!Number.isFinite(event) || !Number.isFinite(today)) return false;
  const delta = (event - today) / 86_400_000;
  return delta >= -1 && delta <= days;
}

function hintFor(action: HermesExtractHint['action_type'], title: string, quote: string, category: string): HermesExtractHint {
  const safeTitle = clipQuote(title, 120);
  const safeQuote = clipQuote(quote);
  return {
    action_type: action,
    title: safeTitle,
    quote: safeQuote,
    confidence: 0.9,
    amount: null,
    category,
    notes: null,
  };
}

function observation(
  ctx: SourcePollContext,
  ownerMemberId: string,
  sourceKey: string,
  externalId: string,
  title: string,
  quote: string,
  action: HermesExtractHint['action_type'],
  category: string,
  link: string | null,
): RawObservationInput {
  const hint = hintFor(action, title, quote, category);
  return {
    householdId: ctx.householdId,
    sourceKey,
    ownerMemberId,
    externalId,
    title: hint.title,
    body: hint.quote,
    link,
    visibility: 'household',
    extractHint: hint,
  };
}

function primaryOwner(ctx: SourcePollContext): string | null {
  return ctx.members.find((m) => m.role === 'superadmin' || m.role === 'admin')?.id ?? ctx.members[0]?.id ?? null;
}

export interface FeedSourceDeps {
  listFeeds?: (householdId: string, kinds: string[]) => Promise<HermesFeedRow[]>;
  listSchedules?: (householdId: string) => Promise<HermesScheduleRow[]>;
  getPlace?: (householdId: string) => Promise<{ lat: number; lon: number } | null>;
  listPantry?: (householdId: string) => Promise<string[]>;
  fetchText?: (url: string, timeoutMs: number) => Promise<string>;
  recallPayloads?: () => Promise<unknown[]>;
  alertPayload?: (lat: number, lon: number) => Promise<unknown>;
}

function fetchTextOf(deps: FeedSourceDeps) {
  return deps.fetchText ?? ((url: string, timeoutMs: number) => safeFetchText(url, { timeoutMs }));
}

export function createIcsSource(deps: FeedSourceDeps = {}): SourcePlugin {
  const listFeeds = deps.listFeeds ?? ((householdId, kinds) => dbListHermesFeeds(householdId, kinds));
  const fetchText = fetchTextOf(deps);
  return {
    key: 'ics',
    label: 'Calendars',
    blurb: 'School, league, church, and trash calendars from ICS links you paste in.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 2_500,
    async poll(ctx) {
      const owner = primaryOwner(ctx);
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const feeds = (await listFeeds(ctx.householdId, ['ics', 'trash_ics'])).filter((f) => f.enabled);
      if (!feeds.length) return [{ status: 'ok', ownerMemberId: owner, observations: [] }];
      const observations: RawObservationInput[] = [];
      let failures = 0;
      for (const feed of feeds) {
        try {
          const events = parseIcsEvents(await fetchText(feed.url, ctx.budgetMs ?? 2_000));
          for (const event of events.filter((item) => withinDays(item.date, ctx.localDay, 14))) {
            observations.push(eventObservation(ctx, owner, event));
          }
        } catch {
          failures++;
        }
      }
      if (failures === feeds.length) throw new Error('ics feeds failed');
      return [{ status: 'ok', ownerMemberId: owner, observations }];
    },
  };
}

function eventObservation(ctx: SourcePollContext, owner: string, event: IcsEvent): RawObservationInput {
  const quote = `${event.summary} on ${event.date}`;
  return observation(ctx, owner, 'ics', `ics:${event.uid}:${event.date}`, event.summary, quote, 'addAppointment', 'Calendar', null);
}

export function createClosureSource(deps: FeedSourceDeps = {}): SourcePlugin {
  const listFeeds = deps.listFeeds ?? ((householdId, kinds) => dbListHermesFeeds(householdId, kinds));
  const fetchText = fetchTextOf(deps);
  return {
    key: 'closures',
    label: 'School closures',
    blurb: 'Closure and late-start notices from a district feed you paste in.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 2_000,
    async poll(ctx) {
      const owner = primaryOwner(ctx);
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const feeds = (await listFeeds(ctx.householdId, ['closure'])).filter((f) => f.enabled);
      if (!feeds.length) return [{ status: 'ok', ownerMemberId: owner, observations: [] }];
      const observations: RawObservationInput[] = [];
      let failures = 0;
      for (const feed of feeds) {
        try {
          const items = parseRssItems(await fetchText(feed.url, ctx.budgetMs ?? 2_000));
          for (const item of items) {
            if (!/closed|late start|delay|cancel/i.test(item.title)) continue;
            observations.push(observation(ctx, owner, 'closures', `closure:${item.title}`, item.title, item.title, 'addTask', 'School', item.link));
          }
        } catch {
          failures++;
        }
      }
      if (failures === feeds.length) throw new Error('closure feeds failed');
      return [{ status: 'ok', ownerMemberId: owner, observations }];
    },
  };
}

export function createNwsSource(deps: FeedSourceDeps = {}): SourcePlugin {
  const getPlace = deps.getPlace ?? dbGetHermesPlace;
  return {
    key: 'nws',
    label: 'Severe weather',
    blurb: 'Severe alerts from the National Weather Service for the home location you save.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 2_000,
    async poll(ctx) {
      const owner = primaryOwner(ctx);
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const place = await getPlace(ctx.householdId);
      if (!place) return [{ status: 'off', ownerMemberId: owner, observations: [] }];
      const payload = deps.alertPayload
        ? await deps.alertPayload(place.lat, place.lon)
        : JSON.parse(await fetchTextOf(deps)(`https://api.weather.gov/alerts/active?point=${place.lat},${place.lon}`, ctx.budgetMs ?? 2_000));
      const alerts = parseNwsAlerts(payload);
      return [{
        status: 'ok',
        ownerMemberId: owner,
        observations: alerts.map((alert) => observation(
          ctx, owner, 'nws', `nws:${alert.id}`, alert.headline, alert.headline, 'addTask', 'Weather', null,
        )),
      }];
    },
  };
}

async function defaultPantry(householdId: string): Promise<string[]> {
  const value = await dbGet('familyos_pantry', householdId);
  if (!Array.isArray(value)) return [];
  return value.map((item) => String((item as { name?: string })?.name || '')).filter(Boolean);
}

export function createRecallsSource(deps: FeedSourceDeps = {}): SourcePlugin {
  const listPantry = deps.listPantry ?? defaultPantry;
  return {
    key: 'recalls',
    label: 'Food recalls',
    blurb: 'FDA and USDA recall notices that match something in the pantry.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 2_500,
    async poll(ctx) {
      const owner = primaryOwner(ctx);
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const pantry = await listPantry(ctx.householdId);
      if (!pantry.length) return [{ status: 'ok', ownerMemberId: owner, observations: [] }];
      const payloads = deps.recallPayloads
        ? await deps.recallPayloads()
        : await liveRecalls(fetchTextOf(deps), ctx.budgetMs ?? 2_000);
      const notices = payloads.flatMap((payload) => parseRecallPayload(payload));
      const hits = matchRecalls(notices, pantry);
      return [{
        status: 'ok',
        ownerMemberId: owner,
        observations: hits.map((hit) => recallObservation(ctx, owner, hit)),
      }];
    },
  };
}

async function liveRecalls(fetchText: (url: string, timeoutMs: number) => Promise<string>, timeoutMs: number): Promise<unknown[]> {
  const payloads: unknown[] = [];
  const errors: unknown[] = [];
  for (const url of [FDA_URL, USDA_URL]) {
    try {
      payloads.push(JSON.parse(await fetchText(url, timeoutMs)));
    } catch (err) {
      errors.push(err);
    }
  }
  if (!payloads.length) throw errors[0] instanceof Error ? errors[0] : new Error('recall feeds failed');
  return payloads;
}

function recallObservation(ctx: SourcePollContext, owner: string, hit: RecallNotice): RawObservationInput {
  const title = `Recall: ${hit.product}`;
  const quote = clipQuote(`${hit.product}. ${hit.reason}`.trim());
  return observation(ctx, owner, 'recalls', `recall:${hit.id}`, title, quote, 'addTask', 'Food', null);
}

export function createTrashSource(deps: FeedSourceDeps = {}): SourcePlugin {
  const listSchedules = deps.listSchedules ?? dbListHermesSchedules;
  return {
    key: 'trash',
    label: 'Trash and recycling',
    blurb: 'A weekly reminder from the pickup days you enter. An ICS link is handled with calendars.',
    riskCeiling: 'micro',
    perMember: false,
    timeBudgetMs: 500,
    async poll(ctx) {
      const owner = primaryOwner(ctx);
      if (!owner) return [{ status: 'off', ownerMemberId: null, observations: [] }];
      const schedules = (await listSchedules(ctx.householdId)).filter((row) => row.enabled && (!row.source_key || row.source_key === 'trash'));
      const due = schedules.filter((row) => trashDue(ctx.localDay, {
        weekday: row.weekday,
        intervalWeeks: row.interval_weeks,
        anchorDate: row.anchor_date,
      }));
      return [{
        status: 'ok',
        ownerMemberId: owner,
        observations: due.map((row) => {
          const quote = `${row.title} on ${ctx.localDay}`;
          return observation(ctx, owner, 'trash', `trash:${row.id}:${ctx.localDay}`, row.title, quote, 'addTask', 'House', null);
        }),
      }];
    },
  };
}

export const icsSourcePlugin = createIcsSource();
export const closureSourcePlugin = createClosureSource();
export const nwsSourcePlugin = createNwsSource();
export const recallsSourcePlugin = createRecallsSource();
export const trashSourcePlugin = createTrashSource();
