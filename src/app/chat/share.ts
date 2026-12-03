/**
 * Asking a person who seems stuck whether she will share her last few texts
 * with the site's operator, so that the wording or the reading can be
 * fixed. A temporary aid while the texting is new.
 *
 * It is offered rarely: only to a phone that joined in the last
 * SHARE_NEW_DAYS, at most once in SHARE_COOLDOWN_MS, and only when she
 * seems stuck: two texts in a row that were not understood within
 * STUCK_WINDOW_MS, or the same text sent three times in a row within it.
 * Nothing is sent unless she answers YES.
 *
 * What is shared is the words of the texts alone, newest last, with links,
 * long numbers and email addresses taken out. Never her number, her name,
 * her account, or the times of the texts.
 */
import type { HouseholdData } from '../model';
import { lastFour } from '../model';
import type { PhoneRecord } from '../settings';

export const SHARE_NEW_DAYS = 90;
export const SHARE_COOLDOWN_MS = 30 * 86_400_000;
export const STUCK_WINDOW_MS = 30 * 60_000;
/** The texts shared: her last five and the replies to them. */
export const SHARED_TEXTS = 10;

/** Two answers in a row that were not understood. */
const MISSES_TO_OFFER = 2;
/** The same text this many times in a row. */
const REPEATS_TO_OFFER = 3;

const normal = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Updates the phone's count of texts not understood, and says whether she
 * seems stuck now. `unclear` is the engine's own verdict on this text and
 * `reply` the answer it is about to send: the same text three times counts
 * only when it got the same answer each time.
 */
export function seemsStuck(data: HouseholdData, me: PhoneRecord, unclear: boolean, reply: string, now: number): boolean {
  const last = me.misses;
  if (unclear) me.misses = { n: last && now - last.at <= STUCK_WINDOW_MS ? last.n + 1 : 1, at: now };
  else if (last) delete me.misses;
  if (unclear && (me.misses?.n ?? 0) >= MISSES_TO_OFFER) return true;

  // data.messages is newest first and already holds the text just received.
  const four = lastFour(me.number);
  const mine = data.messages.filter(m => m.direction === 'in' && m.phone === four).slice(0, REPEATS_TO_OFFER);
  if (mine.length < REPEATS_TO_OFFER) return false;
  const first = normal(mine[0]!.body);
  if (first === '' || !mine.every(m => normal(m.body) === first && now - m.at <= STUCK_WINDOW_MS)) return false;
  const answers = data.messages.filter(m => m.direction === 'out' && m.phone === four).slice(0, REPEATS_TO_OFFER - 1);
  return answers.length === REPEATS_TO_OFFER - 1 && answers.every(m => m.body === reply.slice(0, 320));
}

/** Whether the offer may be made to this phone now (apart from whether she seems stuck). */
export function mayOffer(me: PhoneRecord, now: number): boolean {
  if (me.verifiedAt === null || now - me.verifiedAt > SHARE_NEW_DAYS * 86_400_000) return false;
  return me.shareOfferedAt === undefined || now - me.shareOfferedAt > SHARE_COOLDOWN_MS;
}

/** Takes out what could point to a person: links, long numbers (phone numbers, ZIP codes, codes) and email addresses. */
export function scrub(body: string): string {
  return body
    .replace(/https?:\/\/\S+|\b[\w.-]+\.(?:com|org|net|ics)\/\S*/gi, '(link)')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(email)')
    .replace(/\+?\(?\d[\d\s().-]{6,}\d/g, '(number)')
    .replace(/\b\d{5}(?:-\d{4})?\b/g, '(number)')
    .replace(/\b[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d\b/g, '(number)')
    .replace(/\bJOIN\s+[A-Z0-9]{6,}\b/gi, 'JOIN (code)');
}

export interface SharedLine {
  /** in: what she sent; out: what the site answered. */
  dir: 'in' | 'out';
  text: string;
}

/**
 * The texts to share: those of this phone up to the offer (sent at
 * `offerAt`), the offer itself left out, oldest first, scrubbed.
 */
export function textsToShare(data: HouseholdData, number: string, offerAt: number): SharedLine[] {
  const four = lastFour(number);
  const mine = data.messages.filter(m => m.phone === four && m.at <= offerAt);
  // The newest text sent at offerAt is the offer: it is not shared.
  const offer = mine.findIndex(m => m.direction === 'out' && m.at === offerAt);
  if (offer >= 0) mine.splice(offer, 1);
  return mine
    .slice(0, SHARED_TEXTS)
    .reverse()
    .map(m => ({ dir: m.direction === 'in' ? 'in' : 'out', text: scrub(m.body) }));
}
