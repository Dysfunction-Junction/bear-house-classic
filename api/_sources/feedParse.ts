export interface IcsEvent {
  uid: string;
  summary: string;
  date: string;
}

export interface RssItem {
  title: string;
  link: string | null;
}

function unfold(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function icsDate(value: string): string | null {
  const match = /(\d{4})(\d{2})(\d{2})/.exec(value);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function parseIcsEvents(text: string): IcsEvent[] {
  const events: IcsEvent[] = [];
  for (const chunk of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const body = chunk.split('END:VEVENT')[0] || '';
    const summary = /SUMMARY:(.*)/.exec(body)?.[1]?.trim() || '';
    const uid = /UID:(.*)/.exec(body)?.[1]?.trim() || summary;
    const startRaw = /DTSTART[^:]*:(.*)/.exec(body)?.[1]?.trim() || '';
    const date = icsDate(startRaw);
    if (!summary || !date) continue;
    events.push({ uid: uid.slice(0, 180), summary: summary.slice(0, 180), date });
  }
  return events;
}

function decodeBasic(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRssItems(xml: string): RssItem[] {
  const items: RssItem[] = [];
  const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const block = match[1];
    const title = decodeBasic(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1] || '');
    const link = decodeBasic(/<link[^>]*>([\s\S]*?)<\/link>/i.exec(block)?.[1] || '');
    if (!title) continue;
    items.push({ title: title.slice(0, 240), link: /^https:\/\//i.test(link) ? link.slice(0, 500) : null });
    if (items.length >= 20) break;
  }
  return items;
}

export interface AlertHeadline {
  id: string;
  headline: string;
}

export function parseNwsAlerts(payload: unknown): AlertHeadline[] {
  const features = (payload as { features?: unknown[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: AlertHeadline[] = [];
  for (const feature of features) {
    const props = (feature as { properties?: Record<string, unknown> })?.properties;
    if (!props) continue;
    const severity = String(props.severity || '');
    const event = String(props.event || '');
    const severe = severity === 'Severe' || severity === 'Extreme' || /warning$/i.test(event);
    if (!severe) continue;
    const headline = String(props.headline || event || '').replace(/\s+/g, ' ').trim();
    if (!headline) continue;
    const id = String(props.id || headline).slice(0, 180);
    out.push({ id, headline: headline.slice(0, 240) });
  }
  return out;
}

export interface RecallNotice {
  id: string;
  product: string;
  reason: string;
}

export function parseRecallPayload(payload: unknown): RecallNotice[] {
  const root = payload as { results?: unknown[]; data?: unknown[] } | null;
  const rows = [payload, root?.results, root?.data].find((value) => Array.isArray(value)) as unknown[] | undefined ?? [];
  const out: RecallNotice[] = [];
  for (const row of rows) {
    const rec = row as Record<string, unknown>;
    const product = String(rec.product_description || rec.field_title || rec.title || '').replace(/\s+/g, ' ').trim();
    const reason = String(rec.reason_for_recall || rec.field_summary || rec.summary || '').replace(/\s+/g, ' ').trim();
    const id = String(rec.recall_number || rec.field_recall_number || product).slice(0, 120);
    if (!product) continue;
    out.push({ id, product: product.slice(0, 240), reason: reason.slice(0, 240) });
    if (out.length >= 40) break;
  }
  return out;
}

export function matchRecalls(notices: readonly RecallNotice[], pantryNames: readonly string[]): RecallNotice[] {
  const names = pantryNames
    .map((name) => name.toLowerCase().replace(/^test\s+/, '').trim())
    .filter((name) => name.length >= 4)
    .map((name) => new RegExp(`(?<![a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?(?![a-z])`));
  return notices.filter((notice) => {
    // The reason names allergens and germs ("undeclared milk"), not the recalled food.
    const product = notice.product.toLowerCase().split(/\bdue to\b/)[0];
    return names.some((name) => name.test(product));
  });
}

export function trashDue(
  localDay: string,
  schedule: { weekday: number; intervalWeeks: number; anchorDate: string },
): boolean {
  const day = new Date(`${localDay}T12:00:00Z`);
  const anchor = new Date(`${schedule.anchorDate}T12:00:00Z`);
  if (Number.isNaN(day.getTime()) || Number.isNaN(anchor.getTime())) return false;
  if (day.getUTCDay() !== schedule.weekday) return false;
  const weeks = Math.round((day.getTime() - anchor.getTime()) / (7 * 24 * 60 * 60 * 1000));
  if (weeks < 0) return false;
  const interval = Math.max(1, schedule.intervalWeeks);
  return weeks % interval === 0;
}
