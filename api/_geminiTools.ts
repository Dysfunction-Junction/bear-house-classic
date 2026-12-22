/**
 * Anthropic tool definitions → Gemini functionDeclarations.
 *
 * Gemini's generateContent API accepts a subset of OpenAPI schema. Keywords
 * such as maxLength and minimum make the whole tool list 400, which used to
 * disable every Hermes action. Empty object schemas are omitted; genericAction's
 * free-form params object is given an explicit property list Gemini will accept.
 */

import type { ToolDefinition } from './_hermesTools.js';

const DROP_KEYS = new Set([
  'maxLength', 'minLength', 'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum', 'additionalProperties',
  '$schema', 'format', 'default', 'examples', 'example',
  'minItems', 'maxItems', 'pattern', 'nullable', '$ref', '$defs',
]);

const GENERIC_PARAM_FIELDS: Array<{ name: string; type: 'string' | 'number' | 'boolean'; description: string }> = [
  { name: 'name', type: 'string', description: 'Item or record name.' },
  { name: 'item', type: 'string', description: 'Item name; required for homeMaintenance, optional alias for pantry/shopping.' },
  { name: 'text', type: 'string', description: 'Text for bucketList, messages, or promises.' },
  { name: 'title', type: 'string', description: 'Title for watchlist.' },
  { name: 'notes', type: 'string', description: 'Optional notes or details.' },
  { name: 'note', type: 'string', description: 'Optional note.' },
  { name: 'quantity', type: 'string', description: 'Quantity with optional unit.' },
  { name: 'qty', type: 'number', description: 'Numeric pantry quantity.' },
  { name: 'unit', type: 'string', description: 'Pantry unit.' },
  { name: 'person', type: 'string', description: 'Household member name.' },
  { name: 'kid', type: 'string', description: 'Child name for kid-specific records.' },
  { name: 'category', type: 'string', description: 'Category label.' },
  { name: 'priority', type: 'string', description: 'High, Medium, or Low.' },
  { name: 'dueDate', type: 'string', description: 'Due date as YYYY-MM-DD.' },
  { name: 'date', type: 'string', description: 'Date as YYYY-MM-DD.' },
  { name: 'time', type: 'string', description: 'Time as HH:mm.' },
  { name: 'day', type: 'string', description: 'Weekday name.' },
  { name: 'lastDone', type: 'string', description: 'Home maintenance: date last done as YYYY-MM-DD.' },
  { name: 'nextDue', type: 'string', description: 'Next due date as YYYY-MM-DD.' },
  { name: 'amount', type: 'number', description: 'Dollar amount.' },
  { name: 'budgeted', type: 'number', description: 'Budgeted dollar amount.' },
  { name: 'month', type: 'string', description: 'Budget month.' },
  { name: 'type', type: 'string', description: 'Record type (petLog, allowance, watchlist, appointments).' },
  { name: 'reason', type: 'string', description: 'Reason (allowance).' },
  { name: 'paidBy', type: 'string', description: 'Who paid (expenses).' },
  { name: 'subject', type: 'string', description: 'School subject (homework, grades).' },
  { name: 'task', type: 'string', description: 'Homework task.' },
  { name: 'status', type: 'string', description: 'Status label.' },
  { name: 'grade', type: 'string', description: 'Grade (grades).' },
  { name: 'location', type: 'string', description: 'Location (kidsActivities).' },
  { name: 'dosage', type: 'string', description: 'Medication dosage as recorded.' },
  { name: 'frequency', type: 'string', description: 'Medication frequency.' },
  { name: 'nextRefill', type: 'string', description: 'Medication refill date.' },
  { name: 'feeling', type: 'string', description: 'Emotion label (emotions).' },
  { name: 'emotion', type: 'string', description: 'Emotion label alias.' },
  { name: 'context', type: 'string', description: 'Emotion context.' },
  { name: 'request', type: 'string', description: 'askParents request.' },
  { name: 'caption', type: 'string', description: 'Moment caption.' },
  { name: 'author', type: 'string', description: 'Author name.' },
  { name: 'emoji', type: 'string', description: 'Moment emoji.' },
  { name: 'duration', type: 'number', description: 'Duration in minutes (qualityActivities).' },
  { name: 'scheduledAt', type: 'string', description: 'Scheduled date/time.' },
  { name: 'wantsToWatch', type: 'boolean', description: 'Watchlist flag.' },
  { name: 'recurring', type: 'boolean', description: 'Bills: monthly recurring.' },
  { name: 'assignedTo', type: 'string', description: 'Person assigned.' },
  { name: 'intensity', type: 'number', description: 'Emotion intensity 1-5.' },
];

function toGeminiSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (DROP_KEYS.has(key)) continue;
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        const child = toGeminiSchema(propSchema);
        if (child) props[propName] = child;
      }
      out.properties = props;
      continue;
    }
    if (key === 'items') {
      const child = toGeminiSchema(value);
      if (child) out.items = child;
      continue;
    }
    if (key === 'required' && Array.isArray(value)) {
      out.required = value.filter((item) => typeof item === 'string');
      continue;
    }
    out[key] = value;
  }
  return out;
}

function schemaForTool(tool: ToolDefinition): ToolDefinition['input_schema'] {
  const schema = JSON.parse(JSON.stringify(tool.input_schema)) as ToolDefinition['input_schema'];
  if (tool.name === 'genericAction') {
    schema.properties.params = {
      type: 'object',
      description: 'Fields to set for this domain. Only include keys that domain accepts; for homeMaintenance use item, category, lastDone, nextDue, and notes.',
      properties: Object.fromEntries(
        GENERIC_PARAM_FIELDS.map((field) => [field.name, { type: field.type, description: field.description }]),
      ),
    };
  }
  return schema;
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export function toGeminiFunctionDeclarations(tools: ToolDefinition[]): GeminiFunctionDeclaration[] {
  return tools.map((tool) => {
    const parameters = toGeminiSchema(schemaForTool(tool));
    const props = parameters?.properties;
    const hasProps = !!props && typeof props === 'object' && !Array.isArray(props) && Object.keys(props).length > 0;
    return {
      name: tool.name,
      description: tool.description,
      ...(hasProps ? { parameters } : {}),
    };
  });
}

/** Gemini sometimes returns function-call args as an object, sometimes as a JSON string. */
export function coerceGeminiArgs(raw: unknown): Record<string, unknown> {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const args: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  if (typeof args.params === 'string') {
    try {
      const parsed = JSON.parse(args.params);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args.params = parsed;
    } catch {
      // Leave the string. Validation will reject the call.
    }
  }
  return args;
}

/** Thinking level for current Gemini 3 models. Omitted for anything older. */
export function geminiThinkingConfig(model: string): { thinkingLevel: 'LOW' | 'MEDIUM' } | undefined {
  if (model.startsWith('gemini-3.8')) return { thinkingLevel: 'MEDIUM' };
  if (model.startsWith('gemini-3.')) return { thinkingLevel: 'LOW' };
  return undefined;
}
