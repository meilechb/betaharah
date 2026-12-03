/**
 * Merging two accounts into one.
 *
 * A person can end up with two accounts: one made with a phone number and
 * one made with Google. A phone number and a Google account each belong to
 * one account only, so adding the other account's phone (or Google) to this
 * one cannot simply be done. Instead, once the person has proved that they
 * own the other account's phone (the texted code) or Google account (Google's
 * sign-in), the site offers to merge the two.
 *
 * That proof is enough: the same code, or the same Google sign-in, would sign
 * them in to the other account, where they could read or delete everything.
 * It is carried to the merge page as a short-lived signed ticket that names
 * both accounts and the sign-in that proved the other one. The ticket is
 * good only for the account that is signed in, and only while that sign-in
 * still belongs to the other account.
 *
 * The account that is signed in is the one that remains. The person chooses
 * whose dates and settings it keeps (or to combine the dates of both); every
 * way of signing in to either account moves to it, within the limit of
 * MAX_PHONES phones and one Google sign-in. The other account's document is
 * decrypted, its chosen parts are written into the remaining account (which
 * is encrypted with that account's own id bound in), and the other account
 * is deleted, all in one database transaction (store.mergeHouseholds).
 */
import { absToCivil } from '../engine/civil';
import type { LogEntry } from '../engine/cycle';
import { sign, verifySigned } from './crypto';
import type { Env } from './env';
import { MAX_MESSAGES_KEPT, MAX_PHONES, MAX_REMOVED_KEPT, MAX_SEEN_TEXTS, type HouseholdData, type StoredEntry } from './model';
import { ValidationError } from './settings';

/** How long the merge page may be left open after the proof. */
export const MERGE_TICKET_MS = 30 * 60_000;

export interface MergeTicket {
  /** The account that is signed in, and remains. */
  thisId: string;
  /** The account that is merged into it and then deleted. */
  otherId: string;
  /** What proved the other account: one of its phones, or its Google account. */
  proof: 'phone' | 'google';
  /** The keyed fingerprint of that phone number or Google account. */
  proofHash: string;
}

export async function makeMergeTicket(env: Env, t: MergeTicket, now: number): Promise<string> {
  return sign(env.ENCRYPTION_KEY, 'merge', JSON.stringify({ a: t.thisId, b: t.otherId, k: t.proof, p: t.proofHash, x: now + MERGE_TICKET_MS }));
}

/** The ticket, or null if it is forged, damaged or too old. */
export async function readMergeTicket(env: Env, token: unknown, now: number): Promise<MergeTicket | null> {
  if (typeof token !== 'string' || token.length > 1000) return null;
  const payload = await verifySigned(env.ENCRYPTION_KEY, 'merge', token);
  if (!payload) return null;
  try {
    const { a, b, k, p, x } = JSON.parse(payload) as Record<string, unknown>;
    if (typeof a !== 'string' || typeof b !== 'string' || a === b || (k !== 'phone' && k !== 'google') || typeof p !== 'string') return null;
    if (typeof x !== 'number' || x <= now) return null;
    return { thisId: a, otherId: b, proof: k, proofHash: p };
  } catch {
    return null;
  }
}

// ---------- what the merge page shows of each account ----------

export interface AccountSummary {
  entries: number;
  /** The civil dates of the first and last entry, 'YYYY-MM-DD'; null with no entries. */
  firstEntry: string | null;
  lastEntry: string | null;
  place: string | null;
  customsSaved: boolean;
  phones: Array<{ number: string; name: string }>;
  googleEmail: string | null;
  googleCalendar: boolean;
  calendarLink: boolean;
}

/** The civil day an entry falls on: a night, and the mikvah night, begin on the evening of the civil day before their Hebrew date. */
function entryDay(e: LogEntry): number {
  if ('onah' in e) return e.onah.part === 'night' ? e.onah.abs - 1 : e.onah.abs;
  return e.kind === 'mikvah' ? e.abs - 1 : e.abs;
}

function iso(abs: number): string {
  const { y, m, d } = absToCivil(abs);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function summarize(data: HouseholdData): AccountSummary {
  const days = data.entries.map(e => entryDay(e.entry));
  return {
    entries: data.entries.length,
    firstEntry: days.length ? iso(Math.min(...days)) : null,
    lastEntry: days.length ? iso(Math.max(...days)) : null,
    place: data.app.place?.name ?? null,
    customsSaved: data.halachicConfirmedAt !== null,
    phones: data.phones.map(p => ({ number: p.number, name: p.name })),
    googleEmail: data.googleLogin?.email ?? null,
    googleCalendar: data.google !== null,
    calendarLink: data.calendarLinkToken !== null,
  };
}

// ---------- the person's choices ----------

export interface MergeChoice {
  /** Whose dates are kept: this account's, the other's, or both together. */
  keep: 'this' | 'other' | 'both';
  /** Whose settings and customs are kept. With keep 'this' or 'other' it is the same account. */
  settingsFrom: 'this' | 'other';
  /** Phone numbers, from either account, that are not to be kept. */
  dropPhones: string[];
  /** When both accounts have a Google sign-in: the one to keep. */
  googleFrom: 'this' | 'other' | null;
}

export function parseMergeChoice(body: Record<string, unknown>): MergeChoice {
  const keep = body.keep;
  if (keep !== 'this' && keep !== 'other' && keep !== 'both') throw new ValidationError('Choose whose dates to keep.');
  let settingsFrom: 'this' | 'other';
  if (keep === 'both') {
    if (body.settingsFrom !== 'this' && body.settingsFrom !== 'other') throw new ValidationError('Choose whose settings to keep.');
    settingsFrom = body.settingsFrom;
  } else {
    settingsFrom = keep;
  }
  const raw = body.dropPhones ?? [];
  if (!Array.isArray(raw) || raw.length > 2 * MAX_PHONES || raw.some(n => typeof n !== 'string')) throw new ValidationError('dropPhones: a list of numbers');
  const googleFrom = body.googleFrom === 'this' || body.googleFrom === 'other' ? body.googleFrom : null;
  return { keep, settingsFrom, dropPhones: [...new Set(raw as string[])], googleFrom };
}

/** Two entries that say the same thing, whatever their ids. */
function sameEntryKey(e: LogEntry): string {
  switch (e.kind) {
    case 'flow':
      return `flow:${e.onah.abs}:${e.onah.part}:${e.veset}`;
    case 'stain':
    case 'broken':
      return `${e.kind}:${e.onah.abs}:${e.onah.part}`;
    case 'hefsek':
    case 'mikvah':
      return `${e.kind}:${e.abs}`;
  }
}

export interface MergeResult {
  /** The document the remaining account is saved with. */
  data: HouseholdData;
  /** Phone numbers, from either account, that no longer sign in. */
  droppedPhones: string[];
  /** Whose Google sign-in is let go, if both had one. */
  droppedGoogle: 'this' | 'other' | null;
  /** Google Calendar connections that are no longer used, whose access is to be withdrawn. */
  revokeTokens: string[];
}

export class MergeRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MergeRefused';
  }
}

/**
 * Works out the merged document. `self` is the account that is signed in
 * and remains; `other` is merged into it. Neither is changed. `signedInWith`
 * is the number of the phone this session signed in with, which must stay.
 */
export function mergeData(self: HouseholdData, other: HouseholdData, choice: MergeChoice, signedInWith: string | null): MergeResult {
  if (self.demo || other.demo) throw new MergeRefused('The test account cannot be merged.');
  const main = choice.settingsFrom === 'this' ? self : other;
  const rest = main === self ? other : self;
  const data = structuredClone(main);

  // The dates.
  if (choice.keep === 'both') {
    const seen = new Set(main.entries.map(e => sameEntryKey(e.entry)));
    const ids = new Set(main.entries.map(e => e.entry.id));
    const added: StoredEntry[] = [];
    for (const e of rest.entries) {
      const key = sameEntryKey(e.entry);
      if (seen.has(key)) continue;
      seen.add(key);
      // Ids are random, so two accounts sharing one is unlikely; the entry is still kept if they do.
      let id = e.entry.id;
      while (ids.has(id)) id = `${id}m`;
      ids.add(id);
      added.push(structuredClone({ ...e, entry: { ...e.entry, id } }));
    }
    data.entries = [...data.entries, ...added];
    data.removed = [...data.removed, ...structuredClone(rest.removed)].sort((a, b) => b.removedAt - a.removedAt).slice(0, MAX_REMOVED_KEPT);
  } else {
    const kept = choice.keep === 'this' ? self : other;
    data.entries = structuredClone(kept.entries);
    data.removed = structuredClone(kept.removed);
  }

  // The phones: every phone of both accounts, less those the person let go.
  const drop = new Set(choice.dropPhones);
  const all = [...self.phones, ...other.phones];
  for (const n of drop) if (!all.some(p => p.number === n)) throw new ValidationError('That phone is not on either account.');
  if (signedInWith && drop.has(signedInWith)) throw new ValidationError('The phone you are signed in with stays on the account.');
  const phones = structuredClone(all.filter(p => !drop.has(p.number)));
  if (phones.length > MAX_PHONES) {
    throw new MergeRefused(`Together the accounts have ${all.length} phones, and an account can have at most ${MAX_PHONES}. Choose ${all.length - MAX_PHONES} to leave out.`);
  }
  data.phones = phones;
  const keptNumbers = new Set(phones.map(p => p.number));

  // The Google sign-in.
  let droppedGoogle: MergeResult['droppedGoogle'] = null;
  if (self.googleLogin && other.googleLogin) {
    if (!choice.googleFrom) throw new MergeRefused('Both accounts sign in with Google. Choose which Google account to keep.');
    data.googleLogin = structuredClone(choice.googleFrom === 'this' ? self.googleLogin : other.googleLogin);
    droppedGoogle = choice.googleFrom === 'this' ? 'other' : 'this';
  } else {
    data.googleLogin = structuredClone(self.googleLogin ?? other.googleLogin);
  }
  if (data.phones.length === 0 && !data.googleLogin) throw new ValidationError('Keep at least one phone, or a Google sign-in.');

  // Google Calendar and the calendar link: those of the account whose settings are kept, or else the other's.
  data.google = structuredClone(main.google ?? rest.google);
  const revokeTokens = [self.google, other.google].filter(g => g && g.refreshToken !== data.google?.refreshToken).map(g => (g as NonNullable<typeof g>).refreshToken);
  data.calendarLinkToken = main.calendarLinkToken ?? rest.calendarLinkToken;
  data.sync = { dirty: true, lastRunAt: null, lastOkAt: null, lastError: null };

  // What belongs to the phones: messages, reminders waiting, open questions by text.
  data.messages = [...self.messages, ...other.messages].sort((a, b) => b.at - a.at).slice(0, MAX_MESSAGES_KEPT).map(m => structuredClone(m));
  data.queue = structuredClone([...self.queue, ...other.queue].filter(q => keptNumbers.has(q.to)));
  const chats = { ...(other.chat ?? {}), ...(self.chat ?? {}) };
  const chat = Object.fromEntries(Object.entries(chats).filter(([n]) => keptNumbers.has(n)));
  data.chat = Object.keys(chat).length > 0 ? structuredClone(chat) : null;
  data.seenTexts = [...new Set([...other.seenTexts, ...self.seenTexts])].slice(-MAX_SEEN_TEXTS);

  // Texts sent this month count against the merged account's monthly limit.
  if (self.usage.month === other.usage.month) data.usage = { month: self.usage.month, texts: self.usage.texts + other.usage.texts };
  else data.usage = structuredClone(self.usage.month > other.usage.month ? self.usage : other.usage);

  const welcomed = [self.welcomedAt, other.welcomedAt].filter((t): t is number => t !== null);
  data.welcomedAt = welcomed.length ? Math.min(...welcomed) : null;
  data.demo = false;
  return { data, droppedPhones: all.filter(p => drop.has(p.number)).map(p => p.number), droppedGoogle, revokeTokens };
}
