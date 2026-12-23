import type { HermesExtractHint } from '../_hermesTypes.js';
import { clipQuote } from './quote.js';

export interface ClassifiedEmail {
  kind: string;
  title: string;
  body: string;
  link: string | null;
  hint: HermesExtractHint;
}

export interface ClassifyEmailInput {
  subject: string;
  text: string;
  from?: string;
  pantryNames?: readonly string[];
}

const DROPPED_LINE = /dropped-raw|ignore-raw|do-not-keep/i;

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function money(text: string): number | null {
  const match = /\$\s*(\d{1,6}(?:\.\d{2})?)/.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  return Number.isFinite(amount) ? amount : null;
}

function hint(
  action: HermesExtractHint['action_type'],
  title: string,
  quote: string,
  confidence: number,
  extra: Partial<Pick<HermesExtractHint, 'amount' | 'category' | 'notes'>> = {},
): ClassifiedEmail {
  const clipped = clipQuote(quote);
  const safeTitle = clipQuote(title, 120);
  return {
    kind: action,
    title: safeTitle,
    body: clipped,
    link: null,
    hint: {
      action_type: action,
      title: safeTitle,
      quote: clipped,
      confidence,
      amount: extra.amount ?? null,
      category: extra.category ?? null,
      notes: extra.notes ?? null,
    },
  };
}

function sentence(text: string, re: RegExp): string {
  const one = flat(text);
  const match = re.exec(one);
  if (!match) return clipQuote(one);
  const after = one.slice(match.index);
  const endPunct = after.search(/[.!?](\s|$)/);
  const slice = endPunct === -1 ? after.slice(0, 160) : after.slice(0, endPunct + 1);
  return slice.trim();
}

function pantryHas(name: string, pantryNames: readonly string[]): boolean {
  const n = name.toLowerCase().replace(/^test\s+/, '').trim();
  return pantryNames.some((p) => {
    const have = p.toLowerCase().replace(/^test\s+/, '').trim();
    return have.length > 0 && (have === n || n.includes(have));
  });
}

const BILL = /\b(amount due|payment due|total due|balance due|bill is ready|due date)\b/i;

function itemLines(text: string, limit = 8): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s*\-•]+/, '').trim())
    .filter((line) => line.length >= 3 && line.length <= 60)
    .filter((line) => !DROPPED_LINE.test(line))
    .filter((line) => !/^(subject|from|to|ingredients)\b/i.test(line))
    .slice(0, limit);
}

const RECEIPT_NOISE = /^(cash|credit|debit|visa|mastercard|amex|discover|payment|paid|tender|tips?|ebt|snap|store|order|cashier|register|transaction|points|rewards|balance|items?|qty|kroger|safeway|whole foods|instacart)(\s+(card|tend(er)?|due|total|number|no\.?|id|market))?\s*([#:$\d]|$)|^(welcome|hi|hello|dear|view)\b|\b(sub ?total|total|tax|change due|amount due|you owe|savings|you saved|coupons?|discounts?|receipt|thank(s| you)|unsubscribe|grocery|(service|delivery|bag|bottle) (fee|deposit)|fees?)\b|https?:|www\.|@/i;
const TRAILING_PRICE = /\s*\$?\s*\d{1,4}\.\d{2}(\s*[a-z])?$/i;

/** Item lines of a grocery receipt. A line with a price is an item; without one it is only a guess. */
function receiptItems(text: string): Array<{ name: string; priced: boolean }> {
  return itemLines(text, 40)
    .filter((line) => !RECEIPT_NOISE.test(line))
    .map((line) => ({ name: line.replace(TRAILING_PRICE, '').trim(), priced: TRAILING_PRICE.test(line) }))
    // Dates, phone numbers and street addresses start with or are mostly digits.
    .filter(({ name, priced }) => /[a-z]{3}/i.test(name) && !/\d{1,2}[/:-]\d{2}/.test(name) && (priced || !/^\d{3,}/.test(name)))
    .slice(0, 8);
}

function ingredientList(text: string): string[] {
  const match = /ingredients?\s*:\s*([^\n]+)/i.exec(text);
  if (!match) return [];
  return match[1]
    .split(/,| and /i)
    .map((part) => part.replace(/^test\s+/i, 'TEST ').trim())
    .map((part) => part.replace(/^\d+(\.\d+)?\s*(cup|cups|tbsp|tsp|oz|lb|g|kg)?\s*/i, '').trim())
    .filter((part) => part.length >= 3 && part.length <= 40)
    .slice(0, 8);
}

/**
 * Deterministic mail classifiers. The stored body is only the short quote,
 * so the rest of the raw message is never kept.
 * Returns nothing when no rule matches.
 */
export function classifyInboundEmail(input: ClassifyEmailInput): ClassifiedEmail[] {
  const subject = flat(input.subject || '');
  const text = input.text || '';
  const combined = `${subject}\n${text}`;
  const pantry = input.pantryNames ?? [];
  const lower = combined.toLowerCase();

  if (/\b(kroger|safeway|whole foods|instacart|grocery receipt|your grocery)\b/i.test(combined)) {
    return receiptItems(text)
      .filter(({ name }) => !pantryHas(name, pantry))
      // Below 0.85 the household is asked first.
      .map(({ name, priced }) => hint('addPantry', name, clipQuote(name), priced ? 0.9 : 0.8, { category: 'pantry', notes: 'grocery receipt' }));
  }

  // A power or gas bill also names its usage. The amount due matters more.
  if (!BILL.test(lower) && /\b(kwh|kilowatt|therms|usage (is|was)|higher than last|usage spike)\b/i.test(combined)) {
    const quote = sentence(combined, /kwh|therms|higher than last|usage/i);
    return [hint('addTask', 'Utility usage looks high', quote, 0.9, { category: 'Utilities' })];
  }

  if (/\b(subscription|will renew|auto-renew|renews on)\b/i.test(combined)) {
    const quote = sentence(combined, /renew|subscription/i);
    return [hint('addBill', subject || 'Subscription renewal', quote, 0.9, { amount: money(combined), category: 'Subscriptions' })];
  }

  if (/\b(registration expires|vehicle registration|auto insurance|policy renewal)\b/i.test(combined)) {
    const quote = sentence(combined, /registration|insurance|policy/i);
    return [hint('addTask', subject || 'Vehicle renewal', quote, 0.9, { category: 'Car' })];
  }

  if (/\b(tracking number|out for delivery|has shipped|package delivered)\b/i.test(combined)) {
    const quote = sentence(combined, /tracking|shipped|delivery|package/i);
    return [hint('addTask', subject || 'Package update', quote, 0.9, { category: 'Packages' })];
  }

  if (/\b(signupgenius|sign up genius|evite|you'?re invited|party invitation)\b/i.test(combined)) {
    const quote = sentence(combined, /invited|evite|signupgenius|party/i);
    return [hint('addAppointment', subject || 'Invitation', quote, 0.9, { category: 'Events' })];
  }

  if (/\b(camp registration|registration deadline|register by)\b/i.test(combined)) {
    const quote = sentence(combined, /registration|register by|deadline/i);
    return [hint('addTask', subject || 'Registration deadline', quote, 0.9, { category: 'School' })];
  }

  if (/\b(payday|direct deposit)\b/i.test(combined)) {
    const quote = sentence(combined, /payday|direct deposit/i);
    return [hint('addTask', subject || 'Payday', quote, 0.9, { category: 'Money' })];
  }

  if (/\brecipe\b|ingredients?\s*:|https?:\/\/\S*recipe/i.test(combined)) {
    const linkMatch = /https?:\/\/\S+/i.exec(combined);
    const ingredients = ingredientList(text).filter((name) => !pantryHas(name, pantry));
    if (ingredients.length) {
      return ingredients.map((name) => {
        const row = hint('addShopping', name, clipQuote(name), 0.9, { category: 'Groceries', notes: 'recipe' });
        row.link = linkMatch ? linkMatch[0].replace(/[)>.,]+$/, '') : null;
        return row;
      });
    }
    const quote = sentence(combined, /recipe|http/i);
    const row = hint('addTask', subject || 'Recipe link', quote, 0.86, { category: 'Meals' });
    row.link = linkMatch ? linkMatch[0].replace(/[)>.,]+$/, '') : null;
    return [row];
  }

  if (/\b(return by|warranty|order receipt|e-receipt)\b/i.test(combined)) {
    const quote = sentence(combined, /return by|warranty|receipt/i);
    return [hint('addTask', subject || 'Keep this receipt', quote, 0.9, { category: 'Receipts' })];
  }

  if (BILL.test(lower)) {
    const quote = sentence(combined, /amount due|payment due|total due|balance due|due date|bill is ready/i);
    return [hint('addBill', subject || 'Bill due', quote, 0.9, { amount: money(combined), category: 'Bills' })];
  }

  return [];
}

/** Used when a share or a photo does not match a mail rule. The quote is the only text kept. */
export function unclassifiedCapture(title: string, text: string, link: string | null = null): ClassifiedEmail | null {
  const quote = clipQuote(text || title);
  if (quote.length < 3) return null;
  const safeTitle = clipQuote(title || quote, 120);
  return {
    kind: 'addTask',
    title: safeTitle,
    body: quote,
    link,
    hint: {
      action_type: 'addTask',
      title: safeTitle,
      quote,
      confidence: 0.9,
      amount: null,
      category: 'Captured',
      notes: null,
    },
  };
}
