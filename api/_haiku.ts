import { anthropicTarget } from './_anthropicEndpoint.js';

/**
 * One question to Claude Haiku, one plain-text answer.
 *
 * Haiku 5.5 thinks by default. The first content block can be a thinking block, so
 * `content[0].text` can be empty, and the thinking counts toward `max_tokens`.
 * Throws when there is no complete answer, so a caller can try another model or report
 * the failure instead of showing a blank result.
 */
export async function callHaiku(prompt: string, apiKey: string): Promise<string> {
  const t = anthropicTarget(apiKey, 'claude-haiku-5-5');
  const res = await fetch(t.url, {
    method: 'POST',
    headers: t.headers,
    body: JSON.stringify({
      model: t.model,
      max_tokens: 4096,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const data = await res.json().catch(() => null) as any;
  if (!res.ok) throw new Error(data?.error?.message || `Claude API ${res.status}`);
  if (data?.stop_reason === 'max_tokens') throw new Error('Claude answer was cut off');
  const text = (Array.isArray(data?.content) ? data.content : [])
    .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
    .map((b: any) => b.text)
    .join('');
  if (!text.trim()) throw new Error(`Claude gave no answer (${data?.stop_reason || 'unknown reason'})`);
  return text;
}
