/**
 * The one call to Claude: what does a text the engine did not understand
 * mean? See chat/understand.ts for what Claude may answer and how the answer
 * is used. Nothing here logs a text, a number or an answer: a failure is
 * logged by its status and error type only.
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

/** What came of one request: Claude's reading (null when it was not sure), or why there is none. */
type Outcome = { ok: true; reading: Reading | null } | { ok: false; why: string; detail: string };

/** The API's own error type and message, from an error the SDK raised. */
function apiError(err: InstanceType<typeof Anthropic.APIError>): { type: string; message: string } {
  const body = err.error as { error?: { type?: unknown; message?: unknown } } | undefined;
  return {
    type: typeof body?.error?.type === 'string' ? body.error.type : 'error',
    message: typeof body?.error?.message === 'string' ? body.error.message : err.message,
  };
}

async function request(deps: Deps, apiKey: string, context: ReadingContext): Promise<Outcome> {
  let response;
  try {
    response = await client(deps, apiKey).beta.messages.create({
      model: READING_MODEL,
      max_tokens: 4096,
      // If the model declines, the API runs the same request on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: READING_SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: READING_SCHEMA } },
      messages: [{ role: 'user', content: readingPrompt(context) }],
    });
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, why: 'timeout', detail: `No answer within ${READING_TIMEOUT_MS / 1000} seconds.` };
    if (err instanceof Anthropic.APIConnectionError) return { ok: false, why: 'connection', detail: 'Anthropic could not be reached.' };
    if (err instanceof Anthropic.APIError) {
      const e = apiError(err);
      return { ok: false, why: `status ${err.status ?? 'none'} ${e.type}`, detail: `Anthropic answered ${err.status ?? ''} ${e.type}: ${e.message}`.slice(0, 400) };
    }
    return { ok: false, why: err instanceof Error ? err.name : 'error', detail: 'Unexpected error.' };
  }
  if (response.stop_reason !== 'end_turn') return { ok: false, why: `stop ${response.stop_reason}`, detail: `Claude stopped without an answer (${response.stop_reason}).` };
  const text = response.content.find(b => b.type === 'text');
  if (!text || text.type !== 'text') return { ok: false, why: 'no text', detail: 'Claude gave no answer.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.text);
  } catch {
    return { ok: false, why: 'not json', detail: 'Claude did not answer in the required form.' };
  }
  const reading = validReading(parsed);
  if (!reading) return { ok: false, why: 'invalid', detail: 'Claude did not answer in the required form.' };
  return { ok: true, reading: reading.action === 'unclear' ? null : reading };
}

/**
 * What Claude reads the text as, or null (not sure, declined, or Claude
 * could not be reached). Never throws.
 */
export async function readText(deps: Deps, apiKey: string, context: ReadingContext): Promise<Reading | null> {
  const outcome = await request(deps, apiKey, context);
  if (!outcome.ok) {
    console.error('reading a text failed', outcome.why);
    return null;
  }
  return outcome.reading;
}

/** The test text the console's "Check Claude" sends. */
export const CHECK_TEXT = 'I got my period this morning';

/**
 * The console's "Check Claude": the same request a text makes, with a
 * test text, so that it fails exactly when texts would.
 */
export async function checkClaudeKey(deps: Deps, apiKey: string, now: number): Promise<{ ok: boolean; message: string }> {
  const localNow = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  const outcome = await request(deps, apiKey, { text: CHECK_TEXT, localNow, night: false, lastAsked: null });
  if (!outcome.ok) return { ok: false, message: `Claude is not working. ${outcome.detail}` };
  if (!outcome.reading) return { ok: false, message: `Claude answered, but could not read the test text "${CHECK_TEXT}".` };
  const { action, date, part, time } = outcome.reading;
  const when = [date, part === 'none' ? '' : part, time].filter(Boolean).join(' ');
  return { ok: true, message: `Claude is working. It read the test text "${CHECK_TEXT}" as: ${action}${when ? ` ${when}` : ''}.` };
}
