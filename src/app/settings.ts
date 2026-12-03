/**
 * Settings that are not halachic choices: the location, the phones, the
 * reminders, how the calendar looks. Validated whenever they are saved.
 */
import { DEFAULT_CALENDAR_SHOW, SHOWN_KINDS, type CalendarShow } from '../engine/calendar';
import { civilToAbs, isValidTimeZone } from '../engine/civil';
import { DATE_STYLES, type DateStyle } from '../engine/dates';
import { ALL_CLEAN_DAYS, DEFAULT_REMINDER_OPTIONS, type ReminderKind, type ReminderOptions } from '../engine/present';
import type { GeoPoint } from '../engine/sun';
import type { TermLanguage } from '../engine/terms';
import { dayTimes, type ZmanimOptions } from '../engine/zmanim';

export interface PlaceSetting {
  name: string;
  latitude: number;
  longitude: number;
  timeZone: string;
  /** Metres above sea level */
  elevation: number;
}

export interface PhoneRecord {
  /** E.164, e.g. +17325550123 */
  number: string;
  name: string;
  /** May record events by text message. */
  canUpdate: boolean;
  /** Which reminders this phone receives. */
  reminders: ReminderKind[];
  /** When the owner of the phone proved it by entering the code sent to it. */
  verifiedAt: number | null;
  /** When consent to receive text messages was given in the dashboard. */
  consentAt: number | null;
  /** The phone replied STOP; nothing is sent to it until it replies START. */
  optedOut: boolean;
  /** Texts in a row that were not understood, and when the last one came (chat/share.ts). */
  misses?: { n: number; at: number };
  /** When this phone was last asked whether to share its last texts with the operator (chat/share.ts). */
  shareOfferedAt?: number;
}

export interface AppSettings {
  place: PlaceSetting | null;
  useElevation: boolean;
  /** Halachic terms in English letters or in Hebrew script, on the dashboard and in the calendar. */
  terms: TermLanguage;
  /**
   * Which date follows the weekday wherever a date is written out (the
   * pages, the calendar, the texts): the Hebrew date, the civil date, or
   * both. Accounts saved before there was a choice read as 'hebrew'.
   */
  dates: DateStyle;
  calendar: {
    /** The calendar's name in Google Calendar and in the subscription feed. */
    name: string;
    /** Words (in the chosen form of the terms), or symbols only. */
    style: 'words' | 'discreet';
    /** How far back events are kept up to date in Google Calendar. */
    historyDays: number;
    /** Which kinds of event the calendar app shows. The app's own month calendar shows all of them. */
    show: CalendarShow;
  };
  reminders: ReminderOptions;
  /**
   * When an event is recorded "now" within this many minutes of sunrise or
   * sunset, the reply says so and asks for confirmation of day or night.
   */
  boundaryMarginMinutes: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  place: null,
  useElevation: false,
  terms: 'en',
  dates: 'hebrew',
  calendar: { name: 'Betaharah', style: 'words', historyDays: 400, show: { ...DEFAULT_CALENDAR_SHOW } },
  reminders: DEFAULT_REMINDER_OPTIONS,
  // The owner: "Texts close to sunrise or sunset - default should be 60 minutes" (Settings, Reminders, Advanced).
  boundaryMarginMinutes: 60,
};

export const REMINDER_KINDS: ReminderKind[] = ['hefsek', 'bedikah_morning', 'bedikah_afternoon', 'mikvah', 'mikvah_book', 'onah'];

/**
 * Kinds of reminder that were renamed or replaced, as stored in accounts
 * saved before: the question the morning after the mikvah night
 * ('mikvah_confirm') became the reminder to book the mikvah. Someone who had
 * the old one on gets the new one.
 */
const FORMER_KINDS: Record<string, ReminderKind> = { mikvah_confirm: 'mikvah_book' };

/** A stored list of kinds, with former names mapped to the current ones and anything unknown left out. */
export function currentKinds(list: unknown): ReminderKind[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<ReminderKind>();
  for (const k of list) {
    const kind = typeof k === 'string' ? (FORMER_KINDS[k] ?? k) : null;
    if (kind && (REMINDER_KINDS as string[]).includes(kind)) out.add(kind as ReminderKind);
  }
  return [...out];
}

/** The phones of a stored household, with their kinds of reminder brought up to date. */
export function currentPhones(list: unknown): PhoneRecord[] {
  if (!Array.isArray(list)) return [];
  return (list as PhoneRecord[]).map(p => ({ ...p, reminders: currentKinds(p.reminders) }));
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function obj(input: unknown, what: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ValidationError(`${what}: expected an object`);
  return input as Record<string, unknown>;
}

function num(input: unknown, what: string, min: number, max: number, integer = false): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) throw new ValidationError(`${what}: expected a number`);
  if (integer && !Number.isInteger(input)) throw new ValidationError(`${what}: expected a whole number`);
  if (input < min || input > max) throw new ValidationError(`${what}: must be between ${min} and ${max}`);
  return input;
}

function bool(input: unknown, what: string): boolean {
  if (typeof input !== 'boolean') throw new ValidationError(`${what}: expected true or false`);
  return input;
}

function str(input: unknown, what: string, maxLength: number): string {
  if (typeof input !== 'string') throw new ValidationError(`${what}: expected text`);
  const s = input.trim();
  if (s.length > maxLength) throw new ValidationError(`${what}: too long`);
  return s;
}

function oneOf<T extends string>(input: unknown, what: string, values: readonly T[]): T {
  if (typeof input !== 'string' || !values.includes(input as T)) {
    throw new ValidationError(`${what}: must be one of ${values.join(', ')}`);
  }
  return input as T;
}

export const E164 = /^\+[1-9]\d{7,14}$/;

/** Tidies a typed phone number and checks it is in full international form. */
export function parsePhoneNumber(input: unknown, what = 'number'): string {
  const number = str(input, what, 24).replace(/[\s().-]/g, '');
  if (!E164.test(number)) throw new ValidationError('Write the full number with its country code, like +17325550123.');
  return number;
}

/** The parts of a phone's settings that its household can change. */
export function parsePhoneOptions(input: unknown): Pick<PhoneRecord, 'name' | 'canUpdate' | 'reminders'> {
  const o = obj(input, 'phone');
  if (!Array.isArray(o.reminders)) throw new ValidationError('reminders: expected a list');
  return {
    name: str(o.name, 'name', 40),
    canUpdate: bool(o.canUpdate, 'canUpdate'),
    reminders: [...new Set(o.reminders.map(r => oneOf(typeof r === 'string' ? (FORMER_KINDS[r] ?? r) : r, 'reminders', REMINDER_KINDS)))],
  };
}

/** Checks that sunrise, sunset and nightfall exist on every day of a year at this place. */
export function assertSunTimesExist(place: GeoPoint, zopts: ZmanimOptions): void {
  const start = civilToAbs({ y: 2026, m: 1, d: 1 });
  for (let abs = start; abs < start + 366; abs++) dayTimes(abs, place, zopts);
}

export function parsePlace(input: unknown): PlaceSetting {
  const o = obj(input, 'place');
  const place: PlaceSetting = {
    name: str(o.name, 'place.name', 80),
    latitude: num(o.latitude, 'place.latitude', -90, 90),
    longitude: num(o.longitude, 'place.longitude', -180, 180),
    timeZone: str(o.timeZone, 'place.timeZone', 64),
    elevation: num(o.elevation ?? 0, 'place.elevation', -430, 6000),
  };
  if (!place.name) throw new ValidationError('place.name: required');
  if (!isValidTimeZone(place.timeZone)) throw new ValidationError(`place.timeZone: "${place.timeZone}" is not a known time zone`);
  return place;
}

/** Which clean days get bedikah reminders: a set of 1 to 7, in order. Saved before there was a choice: all seven. */
function cleanDays(input: unknown): number[] {
  if (input === undefined) return [...ALL_CLEAN_DAYS];
  if (!Array.isArray(input)) throw new ValidationError('reminders.bedikot.days: expected a list');
  const days = new Set(input.map(d => num(d, 'reminders.bedikot.days', 1, 7, true)));
  return ALL_CLEAN_DAYS.filter(d => days.has(d));
}

/**
 * The reminder settings. Fields added later read as their defaults when an
 * account saved before has none: the bedikah days and parts (all seven days,
 * morning and before sunset) and the time of the text before Shabbat and Yom
 * Tov. `beforeRestDays` (a switch that once let reminders go out during
 * Shabbat and Yom Tov) is no longer read: nothing is ever sent then.
 */
function parseReminders(input: unknown): ReminderOptions {
  const o = obj(input, 'reminders');
  const hefsek = obj(o.hefsek, 'reminders.hefsek');
  const bedikot = obj(o.bedikot, 'reminders.bedikot');
  const mikvah = obj(o.mikvah, 'reminders.mikvah');
  // Saved before the reminder to book the mikvah replaced the question about immersion: its setting, as it was.
  const book = obj(o.mikvahBook ?? o.mikvahConfirm, 'reminders.mikvahBook');
  const onah = obj(o.onah, 'reminders.onah');
  const eve = o.restEve === undefined ? DEFAULT_REMINDER_OPTIONS.restEve : obj(o.restEve, 'reminders.restEve');
  return {
    style: oneOf(o.style, 'reminders.style', ['plain', 'discreet'] as const),
    hefsek: { on: bool(hefsek.on, 'reminders.hefsek.on'), minutesBeforeSunset: num(hefsek.minutesBeforeSunset, 'reminders.hefsek.minutesBeforeSunset', 20, 600, true) },
    bedikot: {
      on: bool(bedikot.on, 'reminders.bedikot.on'),
      morningHour: num(bedikot.morningHour, 'reminders.bedikot.morningHour', 0, 23, true),
      morningMinute: num(bedikot.morningMinute, 'reminders.bedikot.morningMinute', 0, 59, true),
      minutesBeforeSunset: num(bedikot.minutesBeforeSunset, 'reminders.bedikot.minutesBeforeSunset', 20, 600, true),
      days: cleanDays(bedikot.days),
      morning: bedikot.morning === undefined ? true : bool(bedikot.morning, 'reminders.bedikot.morning'),
      beforeSunset: bedikot.beforeSunset === undefined ? true : bool(bedikot.beforeSunset, 'reminders.bedikot.beforeSunset'),
    },
    mikvah: { on: bool(mikvah.on, 'reminders.mikvah.on'), minutesBeforeSunset: num(mikvah.minutesBeforeSunset, 'reminders.mikvah.minutesBeforeSunset', 20, 600, true) },
    mikvahBook: {
      on: bool(book.on, 'reminders.mikvahBook.on'),
      hour: num(book.hour, 'reminders.mikvahBook.hour', 0, 23, true),
      minute: num(book.minute, 'reminders.mikvahBook.minute', 0, 59, true),
    },
    onah: { on: bool(onah.on, 'reminders.onah.on'), minutesBefore: num(onah.minutesBefore, 'reminders.onah.minutesBefore', 0, 1440, true) },
    restEve: { hour: num(eve.hour, 'reminders.restEve.hour', 0, 23, true), minute: num(eve.minute, 'reminders.restEve.minute', 0, 59, true) },
    hefsekMaxDays: num(o.hefsekMaxDays, 'reminders.hefsekMaxDays', 1, 30, true),
  };
}

function calendarName(input: unknown): string {
  const name = str(input, 'calendar.name', 40);
  if (!name) throw new ValidationError('calendar.name: required');
  return name;
}

/**
 * What the calendar app shows. Saved before this setting existed: the
 * defaults. Saved while the niddah days and the onot were one switch
 * ('apart'): that switch is read as the onot, and the niddah days are off.
 */
function parseShow(input: unknown): CalendarShow {
  if (input === undefined) return { ...DEFAULT_CALENDAR_SHOW };
  const o = obj(input, 'calendar.show');
  const from = o.apart !== undefined && o.onot === undefined && o.niddah === undefined ? { ...o, onot: o.apart, niddah: false } : o;
  const show = {} as CalendarShow;
  for (const kind of SHOWN_KINDS) show[kind] = bool(from[kind], `calendar.show.${kind}`);
  return show;
}

export function parseAppSettings(input: unknown): AppSettings {
  const o = obj(input, 'settings');
  const calendar = obj(o.calendar, 'calendar');
  return {
    place: o.place === null || o.place === undefined ? null : parsePlace(o.place),
    useElevation: bool(o.useElevation, 'useElevation'),
    terms: oneOf(o.terms, 'terms', ['en', 'he'] as const),
    dates: o.dates === undefined ? DEFAULT_APP_SETTINGS.dates : oneOf(o.dates, 'dates', DATE_STYLES),
    calendar: {
      name: calendarName(calendar.name),
      style: oneOf(calendar.style, 'calendar.style', ['words', 'discreet'] as const),
      historyDays: num(calendar.historyDays, 'calendar.historyDays', 30, 800, true),
      show: parseShow(calendar.show),
    },
    reminders: parseReminders(o.reminders),
    boundaryMarginMinutes: num(o.boundaryMarginMinutes, 'boundaryMarginMinutes', 0, 120, true),
  };
}

/** A short list of places to pick from; any other place can be entered by coordinates. */
export const PLACES: PlaceSetting[] = [
  { name: 'Lakewood, NJ', latitude: 40.0821, longitude: -74.2097, timeZone: 'America/New_York', elevation: 16 },
  { name: 'Brooklyn, NY', latitude: 40.6501, longitude: -73.9496, timeZone: 'America/New_York', elevation: 20 },
  { name: 'Monsey, NY', latitude: 41.1112, longitude: -74.0685, timeZone: 'America/New_York', elevation: 167 },
  { name: 'Monroe / Kiryas Joel, NY', latitude: 41.3418, longitude: -74.1679, timeZone: 'America/New_York', elevation: 256 },
  { name: 'Five Towns, NY', latitude: 40.6157, longitude: -73.7296, timeZone: 'America/New_York', elevation: 6 },
  { name: 'Passaic, NJ', latitude: 40.8568, longitude: -74.1285, timeZone: 'America/New_York', elevation: 30 },
  { name: 'Teaneck, NJ', latitude: 40.8976, longitude: -74.016, timeZone: 'America/New_York', elevation: 43 },
  { name: 'Baltimore, MD', latitude: 39.2904, longitude: -76.6122, timeZone: 'America/New_York', elevation: 10 },
  { name: 'Miami Beach, FL', latitude: 25.7907, longitude: -80.13, timeZone: 'America/New_York', elevation: 1 },
  { name: 'Cleveland, OH', latitude: 41.4993, longitude: -81.6944, timeZone: 'America/New_York', elevation: 199 },
  { name: 'Detroit, MI', latitude: 42.3314, longitude: -83.0458, timeZone: 'America/Detroit', elevation: 183 },
  { name: 'Toronto, ON', latitude: 43.6532, longitude: -79.3832, timeZone: 'America/Toronto', elevation: 76 },
  { name: 'Montreal, QC', latitude: 45.5019, longitude: -73.5674, timeZone: 'America/Toronto', elevation: 36 },
  { name: 'Chicago, IL', latitude: 41.8781, longitude: -87.6298, timeZone: 'America/Chicago', elevation: 181 },
  { name: 'Houston, TX', latitude: 29.7604, longitude: -95.3698, timeZone: 'America/Chicago', elevation: 12 },
  { name: 'Denver, CO', latitude: 39.7392, longitude: -104.9903, timeZone: 'America/Denver', elevation: 1609 },
  { name: 'Los Angeles, CA', latitude: 34.0522, longitude: -118.2437, timeZone: 'America/Los_Angeles', elevation: 89 },
  { name: 'London', latitude: 51.5074, longitude: -0.1278, timeZone: 'Europe/London', elevation: 11 },
  { name: 'Manchester', latitude: 53.4808, longitude: -2.2426, timeZone: 'Europe/London', elevation: 38 },
  { name: 'Antwerp', latitude: 51.2194, longitude: 4.4025, timeZone: 'Europe/Brussels', elevation: 7 },
  { name: 'Jerusalem', latitude: 31.7781, longitude: 35.2353, timeZone: 'Asia/Jerusalem', elevation: 786 },
  { name: 'Bnei Brak', latitude: 32.0849, longitude: 34.8352, timeZone: 'Asia/Jerusalem', elevation: 34 },
  { name: 'Melbourne', latitude: -37.8136, longitude: 144.9631, timeZone: 'Australia/Melbourne', elevation: 31 },
  { name: 'Johannesburg', latitude: -26.2041, longitude: 28.0473, timeZone: 'Africa/Johannesburg', elevation: 1753 },
];
