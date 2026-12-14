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
