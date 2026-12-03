/**
 * Texts a person chose to share with the operator when she seemed stuck
 * (src/app/chat/share.ts). Each is one row of `shared_texts`: the words of
 * her last texts and the replies, scrubbed, encrypted with the site's key.
 * Nothing in it names the account or the phone, and only the day is kept.
 */
import { decrypt, encrypt, randomId } from './crypto';
import type { SharedLine } from './chat/share';
import type { Env } from './env';

const DAY = 86_400_000;
const CONTEXT = 'shared-texts';
/** At most this many are kept; the oldest go first. */
export const MAX_SHARED = 200;

export interface SharedTexts {
  id: string;
  /** The day it was shared (midnight UTC, in ms). */
  day: number;
  lines: SharedLine[];
}

/** Saves one set of shared texts. */
export async function saveShared(env: Env, lines: SharedLine[], now: number): Promise<void> {
  const data = await encrypt(env.ENCRYPTION_KEY, JSON.stringify(lines), CONTEXT);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO shared_texts (id, created_at, data) VALUES (?, ?, ?)').bind(randomId(), Math.floor(now / DAY) * DAY, data),
    env.DB.prepare('DELETE FROM shared_texts WHERE id NOT IN (SELECT id FROM shared_texts ORDER BY created_at DESC, id LIMIT ?)').bind(MAX_SHARED),
  ]);
}

/** Every saved set, newest first. One that cannot be read is left out. */
export async function listShared(env: Env): Promise<SharedTexts[]> {
  const { results } = await env.DB.prepare('SELECT id, created_at, data FROM shared_texts ORDER BY created_at DESC, id').all<{ id: string; created_at: number; data: string }>();
  const out: SharedTexts[] = [];
  for (const row of results) {
    try {
      out.push({ id: row.id, day: row.created_at, lines: JSON.parse(await decrypt(env.ENCRYPTION_KEY, row.data, CONTEXT)) as SharedLine[] });
    } catch {
      // unreadable (another key): skipped
    }
  }
  return out;
}

/** Deletes one set. True if it was there. */
export async function deleteShared(env: Env, id: string): Promise<boolean> {
  const r = await env.DB.prepare('DELETE FROM shared_texts WHERE id = ?').bind(id).run();
  return (r.meta.changes ?? 0) > 0;
}
