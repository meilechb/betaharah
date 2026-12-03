/** What is stored for one household, and for the site as a whole. */
import type { LogEntry } from '../engine/cycle';
import type { RestText } from '../engine/present';
import type { SiteTexts } from './chat/site-texts';
import type { ChatState } from './chat/types';
import { DEFAULT_HALACHIC_SETTINGS, type HalachicSettings } from '../engine/settings';
import { DEFAULT_APP_SETTINGS, type AppSettings, type PhoneRecord } from './settings';

export interface StoredEntry {
  entry: LogEntry;
  /** 'dashboard' or 'sms' */
  source: string;
  note: string | null;
  createdAt: number;
}

export interface SyncState {
  /** Something changed since the calendar was last brought fully up to date. */
  dirty: boolean;
  lastRunAt: number | null;
  lastOkAt: number | null;
  lastError: string | null;
}

export interface MessageRecord {
  direction: 'in' | 'out';
  /** Last four digits of the phone, for display */
  phone: string;
  body: string;
  at: number;
  status: string;
}

/** A reminder waiting to be sent to one phone, or a note that it was dealt with. */
export interface QueuedReminder {
  /** The reminder's stable identity; with `to`, it is sent at most once. */
  key: string;
  /** The phone it goes to, E.164. */
  to: string;
  at: number;
  /** It is no longer sent from this time on. */
  until: number;
  /** The words to send, in the default wording; emptied once it has been dealt with. */
  text: string;
  /** The same by its message key, sent in the operator's wording with its options; dropped once dealt with. */
  msg?: { key: string; vars: Record<string, string>; day?: number };
  /**
   * The text of a Shabbat or Yom Tov (src/engine/present.ts): its lines,
   * worded in the operator's wording when it is sent, less those that a text
   * of the same days already brought to this phone. Dropped once dealt with.
   */
  rest?: RestText;
  /** For a text of a Shabbat or Yom Tov taken for sending: the keys of the reminders it carried. */
  covered?: string[];
  status: 'pending' | 'sending' | 'sent' | 'dropped';
  /** After a failed attempt: not to be tried again before this time. */
  notBefore: number;
  /** When it was taken for sending, sent, or dropped. */
  doneAt: number | null;
}

/**
 * Everything about one household. It is stored as a single encrypted
 * document, so none of it is readable in the database.
 */
export interface HouseholdData {
  halachic: HalachicSettings;
  /** When the halachic settings were last reviewed and saved; null if never. */
  halachicConfirmedAt: number | null;
  app: AppSettings;
  /** The phones that can sign in to this household. */
  phones: PhoneRecord[];
  entries: StoredEntry[];
  /** Recently removed entries, kept so that a mistaken removal can be traced. */
  removed: Array<StoredEntry & { removedAt: number }>;
  google: { calendarId: string; refreshToken: string; connectedAt: number } | null;
  sync: SyncState;
  /** Secret part of the calendar subscription link, if one was created. */
  calendarLinkToken: string | null;
  /** The most recent text messages, newest first. */
  messages: MessageRecord[];
  /** The coming reminders for each phone, and a record of those already dealt with. */
  queue: QueuedReminder[];
  /** Texts sent to this household in one calendar month, for its monthly limit. */
  usage: { month: string; texts: number };
  /** Ids of the latest received texts, so that one delivered twice is acted on once. */
  seenTexts: string[];
  /** When the guided first steps were shown and closed; null until then. */
  welcomedAt: number | null;
  /**
   * The operator's test account (see demo.ts). No text is ever sent for it:
   * each one is recorded as simulated instead.
   */
  demo: boolean;
  /**
   * The question each phone was asked by text and has not answered yet
   * (the conversation engine's pending question, src/app/chat), by phone
   * number; null when no phone has one open. Kept here, inside the
   * encrypted document, so that nothing about a conversation is readable
   * in the database.
   */
  chat: Record<string, ChatState> | null;
  /** The Google account that can sign in, if one was connected. The subject id is not stored here. */
  googleLogin: { email: string; name: string } | null;
}

export function newHousehold(): HouseholdData {
  return {
    // Copies, so that changing one household's settings can never change the defaults.
    halachic: structuredClone(DEFAULT_HALACHIC_SETTINGS),
    halachicConfirmedAt: null,
    app: structuredClone(DEFAULT_APP_SETTINGS),
    phones: [],
    entries: [],
    removed: [],
    google: null,
    sync: { dirty: true, lastRunAt: null, lastOkAt: null, lastError: null },
    calendarLinkToken: null,
    messages: [],
    queue: [],
    usage: { month: '', texts: 0 },
    seenTexts: [],
    welcomedAt: null,
    demo: false,
    chat: null,
    googleLogin: null,
  };
}

export const MAX_MESSAGES_KEPT = 30;
export const MAX_REMOVED_KEPT = 50;
export const MAX_PHONES = 4;
export const MAX_SEEN_TEXTS = 60;

export function addMessage(data: HouseholdData, m: MessageRecord): void {
  data.messages.unshift({ ...m, body: m.body.slice(0, 320) });
  if (data.messages.length > MAX_MESSAGES_KEPT) data.messages.length = MAX_MESSAGES_KEPT;
}

export function lastFour(number: string): string {
  return number.slice(-4);
}

/** A phone that has proved its number and agreed to texts, and has not replied STOP. */
export function canText(p: PhoneRecord): boolean {
  return p.verifiedAt !== null && p.consentAt !== null && !p.optedOut;
}

// ---------- the site ----------

export interface SiteConfig {
  /** Who may create an account. */
  signup: 'open' | 'invite' | 'closed';
  /** Master switch for sending text messages. */
  smsEnabled: boolean;
  /** Whether a person may create an account by texting JOIN to the site's number (subject to `signup`). */
  textSignup: boolean;
  /** Whether to send through the RCS agent (with SMS as the fallback) once its keys are saved. */
  rcsEnabled: boolean;
  /**
   * Whether a new phone that seems stuck is asked, rarely, to share its
   * last texts with the operator (src/app/chat/share.ts).
   */
  shareOffer: boolean;
  /** Numbers must begin with one of these to sign up or be added, e.g. "+1". */
  allowedPrefixes: string[];
  /** Most sign-in codes sent in one day, across everyone. */
  dailyCodeLimit: number;
  /** Most text messages sent in one month, across everyone. */
  monthlyMessageLimit: number;
  /** Most text messages sent to one household in one month. */
  householdMonthlyLimit: number;
  /** Shown on the help, privacy and terms pages. */
  contactName: string;
  contactEmail: string;
  /**
   * Ways to give toward the cost of running the site, shown on /donate: links
   * to the operator's own payment pages, and a note for ways without a link.
   * The site takes no payment itself. With no link and no note there is no page.
   */
  donate: DonateConfig;
}

export interface DonateConfig {
  links: Array<{ label: string; url: string }>;
  note: string;
}

export const MAX_DONATE_LINKS = 4;

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  signup: 'open',
  smsEnabled: true,
  textSignup: false,
  rcsEnabled: false,
  shareOffer: true,
  allowedPrefixes: ['+1'],
  dailyCodeLimit: 150,
  monthlyMessageLimit: 3000,
  householdMonthlyLimit: 200,
  contactName: 'Betaharah',
  contactEmail: 'privacy@betaharah.com',
  donate: { links: [], note: '' },
};

/** Standing mailboxes. They are live even when the operator has not typed a contact. */
export const PRIVACY_EMAIL = 'privacy@betaharah.com';
export const ADMIN_EMAIL = 'admin@betaharah.com';

export interface SiteSecrets {
  googleClientId?: string;
  googleClientSecret?: string;
  telnyxApiKey?: string;
  telnyxPublicKey?: string;
  /** The number messages are sent from and received on, E.164. */
  telnyxNumber?: string;
  /** The Telnyx messaging profile the number and the RCS agent belong to (needed to send by RCS). */
  telnyxMessagingProfileId?: string;
  /** The id of the approved RCS agent. */
  rcsAgentId?: string;
  /** Anthropic API key: Claude reads the texts the engine does not understand (chat/understand.ts). */
  anthropicApiKey?: string;
}

export const SITE_SECRET_KEYS = [
  'googleClientId',
  'googleClientSecret',
  'telnyxApiKey',
  'telnyxPublicKey',
  'telnyxNumber',
  'telnyxMessagingProfileId',
  'rcsAgentId',
  'anthropicApiKey',
] as const;

export interface Site {
  config: SiteConfig;
  secrets: SiteSecrets;
  /** The operator's wording of the texts (src/app/chat/site-texts.ts); the defaults when absent. */
  texts?: SiteTexts;
}

export function smsReady(site: Site): boolean {
  return site.config.smsEnabled && Boolean(site.secrets.telnyxApiKey && site.secrets.telnyxPublicKey && site.secrets.telnyxNumber);
}

/** RCS is used when it is switched on, texting works, and the agent and its messaging profile are saved. */
export function rcsReady(site: Site): boolean {
  return smsReady(site) && site.config.rcsEnabled && Boolean(site.secrets.rcsAgentId && site.secrets.telnyxMessagingProfileId);
}

/** The /donate page, and every link to it, exists once the operator has saved a link or a note. */
export function donateReady(site: Site): boolean {
  return site.config.donate.links.length > 0 || site.config.donate.note !== '';
}

/** Claude reads the texts the engine does not understand once its key is saved. */
export function claudeReady(site: Site): boolean {
  return Boolean(site.secrets.anthropicApiKey);
}

export function googleReady(site: Site): boolean {
  return Boolean(site.secrets.googleClientId && site.secrets.googleClientSecret);
}
