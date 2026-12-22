import { describe, expect, it } from 'vitest';
import { HERMES_TOOLS } from './_hermesTools.js';
import { coerceGeminiArgs, toGeminiFunctionDeclarations } from './_geminiTools.js';

describe('Gemini function declarations', () => {
  const decls = toGeminiFunctionDeclarations(HERMES_TOOLS);

  it('keeps meal, shopping, and generic actions and drops unsupported schema keywords', () => {
    const names = decls.map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(['setMealPlan', 'addShopping', 'addTask', 'genericAction']));
    const shopping = decls.find((d) => d.name === 'addShopping');
    const category = (shopping?.parameters?.properties as { category?: { enum?: string[] } } | undefined)?.category;
    expect(category?.enum).toEqual(['Groceries', 'Household', 'School', 'Other']);
    const serialized = JSON.stringify(decls);
    expect(serialized).not.toMatch(/maxLength|minLength|minimum|maximum|additionalProperties/);
    const meal = decls.find((d) => d.name === 'setMealPlan');
    const ingredients = (meal?.parameters?.properties as { ingredients?: { type?: string; items?: { type?: string } } }).ingredients;
    expect(ingredients?.type).toBe('array');
    expect(ingredients?.items?.type).toBe('object');
  });

  it('omits parameters for tools that take no fields', () => {
    const clearWeek = decls.find((d) => d.name === 'clearWeekMeals');
    expect(clearWeek?.parameters).toBeUndefined();
  });

  it('exposes genericAction domain fields including homeMaintenance dates', () => {
    const generic = decls.find((d) => d.name === 'genericAction');
    const params = (generic?.parameters?.properties as { params?: { properties?: Record<string, { type?: string }> } } | undefined)?.params;
    expect(params?.properties?.item?.type).toBe('string');
    expect(params?.properties?.lastDone?.type).toBe('string');
    expect(params?.properties?.nextDue?.type).toBe('string');
    expect(params?.properties?.recurring?.type).toBe('boolean');
    expect(params?.properties?.wantsToWatch?.type).toBe('boolean');
    expect(JSON.stringify(decls)).not.toMatch(/maxLength|minLength|minimum|maximum|additionalProperties/);
  });

  it('parses function-call args that arrive as a JSON string', () => {
    expect(coerceGeminiArgs('{"text":"Feed the dog"}')).toEqual({ text: 'Feed the dog' });
    expect(coerceGeminiArgs({ domain: 'pantry', op: 'add', params: '{"name":"milk"}' }).params).toEqual({ name: 'milk' });
  });
});
