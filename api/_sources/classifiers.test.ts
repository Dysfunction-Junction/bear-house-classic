import { describe, expect, it } from 'vitest';
import { classifyInboundEmail } from './classifiers.js';

const MARKER = 'DROPPED-RAW-MARKER';

describe('inbound email classifiers', () => {
  it('keeps a bill quote and drops the rest of the raw message', () => {
    const rows = classifyInboundEmail({
      subject: 'TEST Electric bill',
      text: `TEST Amount due $42.00 due December 20, 2026.\n${MARKER}`,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].hint.action_type).toBe('addBill');
    expect(rows[0].hint.amount).toBe(42);
    expect(rows[0].body).toContain('December 20, 2026');
    expect(rows[0].body).not.toContain(MARKER);
    expect(rows[0].title).not.toContain(MARKER);
  });

  it('turns a grocery receipt into pantry lines and skips what is already stocked', () => {
    const rows = classifyInboundEmail({
      subject: 'TEST Kroger grocery receipt',
      text: 'TEST Milk\nTEST Eggs\n' + MARKER,
      pantryNames: ['TEST Eggs'],
    });
    expect(rows.map((row) => row.title)).toEqual(['TEST Milk']);
    expect(rows[0].hint.action_type).toBe('addPantry');
    expect(rows[0].body).not.toContain(MARKER);
  });

  it('reads a power bill as a bill even when it names the usage', () => {
    const [row] = classifyInboundEmail({ subject: 'TEST Power', text: 'You used 900 kWh. Amount due $120.50 by January 5, 2027.' });
    expect(row.hint).toMatchObject({ action_type: 'addBill', amount: 120.5 });
    const [dated] = classifyInboundEmail({ subject: 'TEST Power', text: 'Amount: $120.50. Due date: January 5, 2027. You used 900 kWh.' });
    expect(dated.hint.action_type).toBe('addBill');
    const [usage] = classifyInboundEmail({ subject: 'TEST Power', text: 'Your usage is higher than last month: 900 kWh.' });
    expect(usage.hint.title).toBe('Utility usage looks high');
  });

  it('keeps receipt headers, totals and addresses out of the pantry', () => {
    const text = [
      'Thank you for shopping', 'Kroger #123', '123 Main Street', '12/14/2026 5:15 PM', 'TEST Milk 2% $3.99',
      'TEST Bread 2.50 F', 'TEST Oats', 'Subtotal $6.49', 'Sales Tax 0.40', 'TOTAL 6.89', 'VISA 6.89',
    ].join('\n');
    const rows = classifyInboundEmail({ subject: 'TEST Kroger receipt', text });
    expect(rows.map((row) => [row.title, row.hint.confidence])).toEqual([
      ['TEST Milk 2%', 0.9], ['TEST Bread', 0.9], ['TEST Oats', 0.8],
    ]);
    const names = (lines: string[]) => classifyInboundEmail({ subject: 'TEST Kroger receipt', text: lines.join('\n') }).map((row) => row.title);
    expect(names(['TOTAL 6.89', 'Service fee $3.99', 'Tip $5.00', 'EBT 6.89', 'You owe $12.00', 'Cash 20.00'])).toEqual([]);
    const real = ['Organic Whole Store Brand Eggs', 'Cash-Back Ground Beef', '100 Calorie Snack Packs', 'Snap Peas', 'Balance Bar', 'Store Brand Eggs'];
    expect(names(real.map((name) => `${name} 4.00`))).toEqual(real);
  });

  it('turns recipe ingredients into shopping lines', () => {
    const rows = classifyInboundEmail({
      subject: 'TEST banana bread',
      text: 'Ingredients: TEST flour, TEST milk',
    });
    expect(rows.map((row) => row.hint.action_type)).toEqual(['addShopping', 'addShopping']);
    expect(rows.map((row) => row.title)).toEqual(['TEST flour', 'TEST milk']);
  });

  it('ignores mail that matches no rule', () => {
    expect(classifyInboundEmail({ subject: 'hello', text: 'no action here' })).toEqual([]);
  });
});
