/**
 * The one call to Claude: what does a text the engine did not understand
 * mean? See chat/understand.ts for what Claude may answer and how the answer
 * is used. Nothing here logs a text, a number or an answer.
 */
import Anthropic from '@anthropic-ai/sdk';
import { READING_SCHEMA, READING_SYSTEM, readingPrompt, validReading, type Reading, type ReadingContext } from './chat/understand';
import type { Deps } from './env';

/** The model used to read texts. */
export const READING_MODEL = 'claude-opus-5-5';

/** A text is answered within seconds; past this, the engine's own answer is sent. */
const READING_TIMEOUT_MS = 12_000;

function client(deps: Deps, apiKey: string): Anthropic {
  return new Anthropic({ apiKey, fetch: deps.fetch, maxRetries: 1, timeout: READING_TIMEOUT_MS });
}

/**
 * What Claude reads the text as, or null (not sure, declined, or Claude
 * could not be reached). Never throws.
 */
export async function readText(deps: Deps, apiKey: string, context: ReadingContext): Promise<Reading | null> {
  try {
    const response = await client(deps, apiKey).beta.messages.create({
      model: READING_MODEL,
      max_tokens: 4096,
      // If the model declines, the API runs the same request on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: READING_SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: READING_SCHEMA } },
      messages: [{ role: 'user', content: readingPrompt(context) }],
    });
    if (response.stop_reason !== 'end_turn') return null;
    const text = response.content.find(b => b.type === 'text');
    if (!text || text.type !== 'text') return null;
    return validReading(JSON.parse(text.text));
  } catch (err) {
    console.error('reading a text failed', err instanceof Anthropic.APIError ? `status ${err.status}` : err instanceof Error ? err.name : 'error');
    return null;
  }
}

/** The console's "Check Claude": one small request with the saved key. */
export async function checkClaudeKey(deps: Deps, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    await client(deps, apiKey).models.retrieve(READING_MODEL);
    return { ok: true, message: 'Claude is working. Texts the site does not understand are read by Claude.' };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, message: 'Anthropic did not accept the API key.' };
    if (err instanceof Anthropic.PermissionDeniedError) return { ok: false, message: 'The API key may not use this model.' };
    if (err instanceof Anthropic.APIError) return { ok: false, message: `Anthropic answered with an error (${err.status ?? 'no status'}).` };
    return { ok: false, message: 'Could not reach Anthropic.' };
  }
}
