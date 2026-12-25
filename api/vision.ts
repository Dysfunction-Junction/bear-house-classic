export const config = { runtime: 'edge' };

import { anthropicTarget } from './_anthropicEndpoint.js';
import { resolveHouseholdId } from './_db.js';
import { resolveAiKeys } from './_aiKeys.js';
import { checkRateLimit } from './_rateLimit.js';
import { parseBody, VisionBodySchema } from './_schemas.js';
import { json as j, serverError } from './_responseHelpers.js';
import { handleCorsPreflight } from './_cors.js';
import { GEMINI_MODEL } from './_aiModels.js';
import { geminiThinkingConfig } from './_geminiTools.js';

/** A full room scan uses about 1,200 tokens, plus thinking. */
const MAX_TOKENS = 8192;
/** An edge route must begin its answer within 25 seconds, or the user sees a bare 504. */
const DEADLINE_MS = 23_000;

async function callGeminiVision(
  imageBase64: string,
  mediaType: string,
  prompt: string,
  apiKey: string,
  signal: AbortSignal
): Promise<string> {
  const mimeType = mediaType || 'image/jpeg';
  // Gemini's thinking counts against maxOutputTokens: with too few it could use up the
  // answer and return JSON that stops halfway.
  const thinkingConfig = geminiThinkingConfig(GEMINI_MODEL);
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: imageBase64,
                },
              },
              { text: prompt },
            ],
          },
        ],
        generationConfig: { maxOutputTokens: MAX_TOKENS, ...(thinkingConfig ? { thinkingConfig } : {}) },
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini ${res.status}: ${errText.slice(0, 150)}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

type ImageSize = { width: number; height: number };

/** Each model points most exactly in its own coordinates: Claude in pixels of the photo,
 * Gemini on a 0 to 1000 grid with y first. A Claude request can fall back to Gemini, so
 * the route picks the wording for the model that really answers and names it in the
 * reply as `boxFormat`. */
function withBoxRule(prompt: string, format: 'pixels' | 'grid1000', size?: ImageSize): string {
  if (!size) return prompt;
  return `${prompt}\n\n${format === 'pixels'
    ? `The photo is ${size.width} pixels wide and ${size.height} pixels high. Write each box as [left, top, right, bottom] in absolute pixels of this photo.`
    : 'Write each box as [ymin, xmin, ymax, xmax], normalized to 0-1000.'}`;
}

export default async function handler(req: Request): Promise<Response> {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') return j({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('authorization') || '';
  const accessToken = authHeader.replace(/^Bearer\s+/i, '');
  const householdId = accessToken ? await resolveHouseholdId(accessToken) : null;
  if (!householdId) return j({ error: 'Unauthorized' }, 401);

  const rl = await checkRateLimit(householdId, 'vision', 15);
  if (!rl.allowed) {
    const retry = 'retryAfterSeconds' in rl ? rl.retryAfterSeconds : 15;
    return j({ error: `Rate limit exceeded, try again in ${retry}s` }, 429);
  }

  const { anthropicKey, geminiKey } = await resolveAiKeys(householdId);
  if (!anthropicKey && !geminiKey) return serverError('API key not configured.', 'vision');

  const rawBody = await req.json().catch(() => ({}));
  const parsed = parseBody(VisionBodySchema, rawBody);
  if (!parsed.ok) return j({ error: parsed.error }, 400);
  const { imageBase64, mediaType, prompt, provider, imageSize } = parsed.data;
  if (provider === 'gemini' && !geminiKey) {
    return j({
      error: 'Gemini is selected for this scan, but no Google API key is configured. Add one in Settings → Household AI Keys, or set GEMINI_API_KEY on the server.',
    }, 503);
  }
  const preferGemini = provider === 'gemini' && !!geminiKey;

  const signal = AbortSignal.timeout(DEADLINE_MS); // For both tries together.

  // Primary: Claude Sonnet
  if (anthropicKey && !preferGemini) {
    try {
      const t = anthropicTarget(anthropicKey, 'claude-sonnet-5-5');
      const response = await fetch(t.url, {
        method: 'POST',
        headers: t.headers,
        signal,
        body: JSON.stringify({
          model: t.model,
          // Thinking counts against max_tokens, and this model always may think first.
          max_tokens: MAX_TOKENS,
          output_config: { effort: 'low' },
          messages: [{
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType || 'image/jpeg', data: imageBase64 } },
              { type: 'text', text: withBoxRule(prompt, 'pixels', imageSize) },
            ],
          }],
        }),
      });
      if (response.ok) {
        const data = await response.json() as any;
        // The first block can be a thinking block, which has no text.
        const text = (Array.isArray(data?.content) ? data.content : [])
          .map((b: any) => (typeof b?.text === 'string' ? b.text : '')).join('');
        return j({ text, ...(imageSize ? { boxFormat: 'pixels' } : {}) });
      }
      if (!geminiKey) return j({ error: await response.text() }, response.status);
    } catch (e: any) {
      if (signal.aborted) return j({ error: 'The AI took too long to answer. Try again.' }, 504);
      if (!geminiKey) return serverError(e?.message || 'Network error', 'vision:claude', e);
    }
  }

  // Fallback / Secondary: Gemini Flash
  try {
    const text = await callGeminiVision(imageBase64, mediaType || 'image/jpeg', withBoxRule(prompt, 'grid1000', imageSize), geminiKey!, signal);
    return j({ text, ...(imageSize ? { boxFormat: 'grid1000' } : {}) });
  } catch (e: any) {
    if (signal.aborted) return j({ error: 'The AI took too long to answer. Try again.' }, 504);
    return serverError(e?.message || 'Network error', 'vision:gemini', e);
  }
}
