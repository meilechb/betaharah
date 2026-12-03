/**
 * The conversation engine (src/app/chat): every reply ends with its
 * options; replies are read by option, by word, or as a date; nothing is
 * guessed; digits are never commands.
 */
import { describe, expect, it } from 'vitest';
import { begin, CHAT_TTL_MS, converse, greet, joinWord, validChat, type ChatState } from '../src/app/chat';
import { inviteCode, postalOf } from '../src/app/chat/engine';
import { repairs } from '../src/app/chat/gsm';
import { matchGeneral, matchOption, NO_TEXTS, optionsOf, parseSiteTexts } from '../src/app/chat/site-texts';
import { newHousehold } from '../src/app/model';
import { REMINDER_KINDS } from '../src/app/settings';
import { at, bodies, household, labels, lookupPostal, makeRandom, ME, nearestPostal, NOW, phone, Phone, PLACES, SPOUSE } from './chat-fixtures';

const MAIN = ['PERIOD', 'HEFSEK', 'STATUS', 'MORE'];

describe('signing up: greet', () => {
  it('open: any text gets one welcome with JOIN as its option; JOIN creates the account', () => {
    const hi = greet({ text: 'Hi', signup: 'open', inviteValid: null });
    expect(hi.action).toBe('reply');
    expect(hi.out).toHaveLength(1);
    expect(hi.out[0]!.text).toBe(
      'Betaharah: a mikvah calendar by text. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help. Terms: betaharah.com/terms\nReply: JOIN',
    );
    expect(hi.out[0]!.suggestions).toEqual([{ label: 'JOIN', send: 'JOIN' }]);
    for (const t of ['JOIN', 'join', ' Join. ']) expect(greet({ text: t, signup: 'open', inviteValid: null })).toEqual({ action: 'create', out: [] });
  });
  it('by invitation: JOIN <word> creates the account only with a valid sign-up invitation', () => {
    expect(greet({ text: 'JOIN spring26', signup: 'invite', inviteValid: true, inviteKind: 'signup' })).toEqual({ action: 'create', out: [], invite: 'spring26' });
    expect(greet({ text: 'JOIN', signup: 'invite', inviteValid: null }).out[0]!.body).toMatch(/^Betaharah: a mikvah calendar by text, by invitation\. Text JOIN and the invitation word\./);
    expect(greet({ text: 'JOIN wrong', signup: 'invite', inviteValid: false }).out[0]!.body).toMatch(/isn't valid or has expired, so nothing was set up\./);
  });
  it('open, with a word that is not valid: not created (a mistyped code must not make a second account)', () => {
    expect(greet({ text: 'JOIN WRONGCODE', signup: 'open', inviteValid: false }).action).toBe('reply');
  });
  it('closed: nothing is sent, whatever is typed', () => {
    for (const t of ['Hi', 'JOIN', 'JOIN word']) expect(greet({ text: t, signup: 'closed', inviteValid: false }).out).toEqual([]);
  });
  it('an invitation from an account adds the phone in every sign-up mode', () => {
    for (const signup of ['open', 'invite', 'closed'] as const) {
      expect(greet({ text: 'JOIN NRMAAABZ', signup, inviteValid: true, inviteKind: 'phone' })).toEqual({ action: 'join', out: [], invite: 'NRMAAABZ' });
    }
  });
  it('joinWord reads only "JOIN <one word>"', () => {
    expect(joinWord('JOIN abc')).toBe('abc');
    expect(joinWord(' join NRMAAABZ. ')).toBe('NRMAAABZ');
    for (const t of ['JOIN', 'JOIN a b', 'please JOIN abc', 'JOINabc']) expect(joinWord(t), t).toBeNull();
  });
});

describe('begin', () => {
  it('setup: asks for the ZIP code first, with SKIP', () => {
    const data = newHousehold();
    data.phones.push(phone(ME));
    const out = begin({ data, from: ME, now: NOW }, 'setup');
    expect(bodies(out)).toBe("Welcome to Betaharah. What's your zip code? It's just for sunset times. A Canadian postal code is fine too, or text skip.");
    expect(labels(out)).toEqual(['SKIP']);
    expect(out.chat).toMatchObject({ v: 2, key: 'setup.start', expect: 'zip', ctx: { setup: true, walk: true } });
    expect(data.phones[0]!.consentAt).toBe(NOW);
  });
  it('joined: names the other phones', () => {
    const data = household({ spouse: true });
    const out = begin({ data, from: SPOUSE, now: NOW }, 'joined');
    expect(bodies(out)).toBe('This phone is now on the account with the phone ending 0101. Text "reminders on" if you\'d like reminders here too.');
    expect(labels(out)).toEqual([]);
  });
});

describe('the setup conversation', () => {
  function started(place = false): Phone {
    const data = household({ place });
    const p = new Phone(data);
    p.chat = begin({ data, from: ME, now: NOW }, 'setup').chat;
    return p;
  }
  it('a ZIP that is not found asks again with SKIP; a Canadian postal code works; the name is made GSM-7', () => {
    const p = started();
    expect(p.say('99999')).toBe('I couldn\'t find a place for 99999. For places outside the US and Canada, set your location on the website.');
    expect(p.options()).toEqual(['SKIP', 'WEB LINK', 'MENU']);
    expect(p.say('h3w 1a1')).toMatch(/^Got it, Cote-Saint-Luc \(H3W\)\. You're all set/);
  });
  it('SKIP leaves the location for later and explains how to text', () => {
    const p = started();
    expect(p.say('skip')).toMatch(/^You're all set and reminders are on \(text your zip code/);
    expect(p.data.app.place).toBeNull();
    expect(p.data.phones[0]!.consentAt).toBe(NOW);
  });
  it('a typo during the zip question asks again and keeps her place', () => {
    const p = started();
    expect(p.say('hello')).toMatch(/^I still need a zip code/);
    expect(p.chat?.expect).toBe('zip');
    expect(p.say('08701')).toMatch(/^Got it, Lakewood \(08701\)\. You're all set/);
  });
  it('RCS: a shared location answers the ZIP question', () => {
    const p = started();
    const l = PLACES['60645']!;
    expect(p.send('', { location: { latitude: l.latitude, longitude: l.longitude } }).out[0]!.body).toMatch(/^Got it, Chicago \(60645\)\. You're all set/);
  });
  it('does not ask the customs or when the last period began', () => {
    const p = started();
    const reply = p.say('08701');
    expect(reply).not.toMatch(/Custom 1 of 12/);
    expect(reply).not.toMatch(/last period/);
    expect(p.data.halachicConfirmedAt).toBeNull();
    expect(p.data.entries).toHaveLength(0);
  });
  it('SETUP starts again and offers to keep the location', () => {
    const p = started();
    p.send('08701');
    expect(p.say('setup')).toBe('Your location is Lakewood, NJ 08701. Text a new zip code to change it, or skip to keep it.');
    expect(p.options()).toEqual(['KEEP', 'SKIP']);
    expect(p.say('keep')).toBe('Got it, Lakewood (08701). You\'re all set and reminders are on. Text "reminders off" anytime, or STOP to unsubscribe.');
  });
});

describe('reading a reply', () => {
  it('an option is chosen by its label, in any case, with punctuation, or tapped', () => {
    for (const t of ['STATUS', 'status', ' Status. ', 'status!']) {
      const p = new Phone(household());
      p.send('menu');
      expect(p.say(t), t).toBe('You\'re tehorah.');
    }
  });
  it('an option is chosen by one of its own words', () => {
    const p = new Phone(household());
    p.send('period');
    expect(p.options()).toEqual(['NOW', 'LAST NIGHT', 'ANOTHER DAY']);
    expect(p.say('another one')).toBe('Which day? For example, "Nov 22 night" or "Tuesday".');
  });
  it('two options matching is not understood, and changes nothing', () => {
    const data = household();
    const p = new Phone(data);
    p.send('reminders');
    p.send('kinds');
    expect(p.say('am or pm bedikah')).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    expect(p.options()).toEqual(MAIN);
    expect(data.phones[0]!.reminders).toEqual(REMINDER_KINDS);
    expect(matchOption('yes no', [['yes', 'YES'], ['no', 'NO']])).toBe('ambiguous');
  });
  it('a digit alone is answered like any reply that was not understood; no text mentions a digit command', () => {
    for (const d of ['1', '2', '9', '0', '5.']) {
      const data = household();
      const p = new Phone(data);
      expect(p.say(d), d).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
      expect(p.options()).toEqual(MAIN);
      expect(data.entries).toEqual([]);
    }
  });
  it('? is a word for the main options', () => {
    const p = new Phone(household());
    expect(p.say('?')).toMatch(/^You can text "period"/);
    expect(p.options()).toEqual([]);
  });
  it('the general words work at any time, with or without options waiting', () => {
    const p = new Phone(household());
    p.send('calendar');
    expect(p.say('where am I')).toBe('You\'re tehorah.');
    expect(p.say('I started bleeding')).toBe('When did it start? Tonight, last night, or another day?');
  });
  it('options last 24 hours; a YES-or-NO question about something that cannot be undone only 30 minutes', () => {
    expect(CHAT_TTL_MS).toBe(24 * 3_600_000);
    const data = household();
    const p = new Phone(data);
    // a confirmation answered within the half hour
    p.send('delete account');
    p.wait(29);
    expect(p.say('no')).toBe('Okay, I didn\'t change anything.');
    // after it, YES deletes nothing
    p.send('delete account');
    p.wait(31);
    const late = p.send('YES');
    expect(bodies(late)).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    expect(late.effects).toEqual([]);
    expect(data.entries.length).toBeGreaterThanOrEqual(0);
    // ordinary options stay for a day, and not longer
    p.send('period');
    p.wait(23 * 60);
    expect(bodies(p.send('another day'))).not.toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    p.send('period');
    p.wait(24 * 60 + 1);
    expect(bodies(p.send('another day'))).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
  });
  it('a malformed or older stored state counts as none', () => {
    expect(validChat({ v: 1, at: NOW, setup: false, q: { kind: 'zip' } })).toBeNull();
    expect(validChat({ v: 2, at: NOW, key: 'no.such', opts: [], ctx: {} })).toBeNull();
    expect(validChat({ v: 2, at: NOW, key: 'menu.main', opts: [['x', 'A VERY LONG LABEL OF MANY WORDS']], ctx: {} })).toBeNull();
    expect(validChat({ v: 2, at: NOW, key: 'menu.main', opts: optionsOf(NO_TEXTS, 'menu.main'), ctx: { action: { type: 'boom' } } })).toBeNull();
    expect(validChat({ v: 2, at: NOW, key: 'menu.main', opts: optionsOf(NO_TEXTS, 'menu.main'), ctx: {} })).not.toBeNull();
  });
  it('a reply naming another action leaves the options for it', () => {
    const p = new Phone(household());
    p.send('history');
    expect(p.say('status')).toBe('You\'re tehorah.');
    const general = matchGeneral('my period started', { period: ['period', 'started'], hefsek: ['hefsek'] });
    expect(general).toEqual({ id: 'period', rest: ['my'] });
  });
});

describe('recording', () => {
  it('PERIOD asks when, with the options that fit the hour', () => {
    const day = new Phone(household(), at(2026, 11, 24, 12));
    day.send('period');
    expect(day.options()).toEqual(['NOW', 'LAST NIGHT', 'ANOTHER DAY']);
    const night = new Phone(household(), at(2026, 11, 24, 21));
    night.send('period');
    expect(night.options()).toEqual(['NOW', 'TODAY BY DAY', 'ANOTHER DAY']);
  });
  it('NOW, LAST NIGHT and TODAY BY DAY record, each confirmed with UNDO and STATUS', () => {
    const p = new Phone(household(), at(2026, 11, 24, 12));
    p.send('period');
    expect(p.say('NOW')).toBe('Got it. You can do the hefsek from Shabbos.');
    expect(p.options()).toEqual([]);
    p.send('UNDO');
    p.send('period');
    expect(p.say('last night')).toBe('Got it. You can do the hefsek from Shabbos.');
    const n = new Phone(household(), at(2026, 11, 24, 21));
    n.send('flow');
    expect(n.say('today by day')).toBe('Got it. You can do the hefsek from Shabbos.');
  });
  it('written words record too: "period yesterday night", "period now", "flow at 9pm", "stain day"', () => {
    const p = new Phone(household(), at(2026, 11, 24, 12));
    expect(p.say('period yesterday night')).toBe('Got it. You can do the hefsek from Shabbos.');
    p.say('undo');
    expect(p.say('my period started now')).toBe('Got it. You can do the hefsek from Shabbos.');
    p.say('undo');
    expect(p.say('flow at 9pm')).toMatch(/^Got it\./);
    p.say('undo');
    expect(p.say('stain day')).toBe('Got it. You can do the hefsek from Shabbos.');
  });
  it('words that do not say when ask "when?" and record nothing', () => {
    const data = household();
    const p = new Phone(data);
    expect(p.say('period tomorrow')).toBe('When did it start? Tonight, last night, or another day?');
    expect(data.entries).toEqual([]);
  });
  it('HEFSEK offers TODAY, YESTERDAY, ANOTHER DAY', () => {
    const p = new Phone(household(), at(2026, 11, 28, 15));
    p.send('period 11/22 night');
    p.wait(1);
    expect(p.say('hefsek')).toBe('Which day was the hefsek? Today, yesterday, or another day?');
    expect(p.options()).toEqual(['TODAY', 'YESTERDAY', 'ANOTHER DAY']);
    expect(p.say('today')).toMatch(/^Got it\. Clean days start tomorrow, mikvah Sat night, Dec 5 after \d:\d\d PM\.$/);
    p.send('undo');
    expect(p.say('hefsek yesterday')).toMatch(/^Got it\. Clean days start today, mikvah Fri night after/);
  });
  it('the immersion is under MORE, OTHER ENTRIES; nothing prompts for it', () => {
    const p = new Phone(household(), at(2026, 12, 5, 10));
    p.send('period 11/22 night');
    p.send('hefsek 11/27');
    expect(p.say('more')).toBe('Here\'s what else you can do:');
    expect(p.options()).toEqual(['OTHER ENTRIES', 'HISTORY', 'UNDO', 'SETTINGS', 'ACCOUNT']);
    expect(p.say('other entries')).toBe('What would you like to record?');
    expect(p.options()).toEqual(['STAIN', 'COUNT BROKEN', 'IMMERSION']);
    expect(p.say('mikvah last night')).toBe("Mazel tov, you're tehorah.");
  });
  it('COUNT BROKEN and the refusals', () => {
    const p = new Phone(household(), at(2026, 11, 24, 12));
    p.send('more');
    p.send('other entries');
    p.send('count broken');
    expect(p.say('now')).toBe('You\'re not counting clean days right now, so I didn\'t record that.');
    expect(p.options()).toEqual(MAIN);
    expect(p.say('hefsek today')).toBe('There\'s no open period right now, so I didn\'t record that.');
    expect(p.say('period now')).toMatch(/^Got it/);
    expect(p.say('period now')).toBe('That\'s already recorded.');
  });
  it('UNDO removes the latest entry of the last 48 hours and gives the status', () => {
    const p = new Phone(household(), at(2026, 11, 24, 12));
    expect(p.say('undo')).toBe('Nothing recent to take off. Older dates can be changed on the website.');
    expect(p.options()).toEqual([]);
    p.send('period now');
    expect(p.say('UNDO')).toBe('Done, I took that off.');
  });
});

describe('status', () => {
  it('in each phase', () => {
    const p = new Phone(household(), at(2026, 11, 24, 12));
    expect(p.say('status')).toBe('You\'re tehorah.');
    expect(p.options()).toEqual(['PERIOD', 'HEFSEK', 'HISTORY', 'MORE']);
    p.send('period 11/22 night');
    expect(p.say('status')).toMatch(/^You can do the hefsek from Fri, before sunset at \d:\d\d PM\.$/);
    p.now = at(2026, 11, 28, 12);
    expect(p.say('status')).toMatch(/^You can do the hefsek today, before sunset at \d:\d\d PM\.$/);
    p.send('hefsek today');
    expect(p.say('status')).toMatch(/^Clean days start tomorrow\. Mikvah is Sat night, Dec 5, after \d:\d\d PM\.$/);
    p.now = at(2026, 12, 1, 12);
    expect(p.say('where')).toMatch(/^Clean day 3 of 7\. Mikvah is Sat night, after \d:\d\d PM\.$/);
    p.now = at(2026, 12, 5, 19);
    expect(p.say('status')).toMatch(/^(Mikvah is tonight, after \d:\d\d PM\.|Not tonight\. Mikvah is .*)$/);
    p.now = at(2026, 12, 7, 12);
    expect(p.say('status')).toMatch(/^You're tehorah\. Your next onah is .+, from \d+:\d\d [AP]M\.$/);
  });
  it('without a location', () => {
    const p = new Phone(household({ place: false }));
    expect(p.say('status')).toBe('Your location isn\'t set yet.');
    expect(p.options()).toEqual(['LOCATION', 'MENU']);
  });
});

describe('history', () => {
  it('lists the latest five by ordinal options; an erase needs YES', () => {
    const data = household();
    const p = new Phone(data, at(2026, 11, 24, 12));
    p.send('period 11/1 day');
    p.send('hefsek 11/6');
    expect(p.say('history')).toBe('Your latest entries: first: hefsek Fri, Nov 6; second: flow Sun, Nov 1 by day. Want to erase one?');
    expect(p.options()).toEqual(['FIRST', 'SECOND', 'MENU']);
    expect(p.say('second')).toBe('Erase flow Sun, Nov 1 by day?');
    expect(p.options()).toEqual(['YES', 'NO']);
    expect(p.say('no')).toBe('Okay, I didn\'t change anything.');
    expect(data.entries).toHaveLength(2);
    p.send('history');
    p.send('first');
    expect(p.say('yes')).toMatch(/^Erased hefsek Fri, Nov 6\. You can do the hefsek /);
    expect(data.entries).toHaveLength(1);
  });
  it('none yet; the year shown when not this year', () => {
    const p = new Phone(household());
    expect(p.say('history')).toBe('You don\'t have any entries yet.');
    p.send('period 12/20/2025 day');
    expect(p.say('history')).toBe('Your latest entries: first: flow Shabbos, Dec 20, 2025 by day. Want to erase one?');
  });
});

describe('settings by text', () => {
  it('LOCATION with and without a ZIP code; a bare ZIP outside a question is not taken', () => {
    const data = household();
    const p = new Phone(data);
    expect(p.say('11219')).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    expect(p.say('location')).toBe('Your location is Lakewood, NJ 08701. To change it, text a new ZIP code.');
    expect(p.say('11219')).toBe('Got it, your location is now Brooklyn, NY 11219.');
    expect(p.say('zip 08701')).toBe('Got it, your location is now Lakewood, NJ 08701.');
    expect(p.say('location here')).toBe('That doesn\'t look like a ZIP code. A ZIP code has 5 digits, and a Canadian postal code looks like H3W 1A1.');
  });
  it('RCS: a location shared with no question needs YES', () => {
    const data = household();
    const p = new Phone(data);
    const l = PLACES['60645']!;
    p.send('', { location: { latitude: l.latitude, longitude: l.longitude } });
    expect(bodies(p.last!)).toBe('Change your location to Chicago, IL 60645? Right now it\'s Lakewood, NJ 08701.');
    expect(p.say('yes')).toBe('Got it, your location is now Chicago, IL 60645.');
    expect(data.app.place!.name).toBe('Chicago, IL 60645');
  });
  it('REMINDERS: TURN ON carries the consent wording and sets consent; TURN OFF clears it', () => {
    const data = household();
    const p = new Phone(data);
    expect(p.say('reminders')).toBe('Reminders are off for this phone. 6 of 6 kinds are on, and the wording is discreet.');
    expect(p.options()).toEqual(['TURN ON', 'KINDS', 'WORDING', 'BEDIKOS', 'SHABBOS']);
    expect(p.say('turn on')).toBe(
      'Reminders are on for this phone (ending 0101). This phone agrees to receive reminder texts from Betaharah. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help.',
    );
    expect(data.phones[0]!.consentAt).toBe(NOW);
    expect(p.say('reminders on')).toBe('Reminders are already on for this phone.');
    expect(p.say('reminders off')).toBe('Okay, reminders are off for this phone. You can still text me anytime.');
    expect(data.phones[0]!.consentAt).toBeNull();
    data.phones[0]!.optedOut = true;
    expect(p.say('reminders on')).toBe('This phone replied STOP, so I can\'t text it. Text START to turn texts back on.');
  });
  it('KINDS: each option turns one kind on or off', () => {
    const data = household();
    const p = new Phone(data);
    p.send('kinds');
    expect(p.options()).toEqual(['TAHARA', 'AM BEDIKAH', 'PM BEDIKAH', 'MIKVAH NIGHT', 'BOOKING', 'ONAH']);
    expect(p.say('onah')).toBe('Done. On: tahara, am bedikah, pm bedikah, mikvah night, booking. Off: onah.');
    expect(p.say('am')).toBe('Done. On: tahara, pm bedikah, mikvah night, booking. Off: am bedikah, onah.');
    expect(p.say('ONAH')).toBe('Done. On: tahara, pm bedikah, mikvah night, booking, onah. Off: am bedikah.');
    expect(data.phones[0]!.reminders).toEqual(['hefsek', 'bedikah_afternoon', 'mikvah', 'mikvah_book', 'onah']);
  });
  it('WORDING: plain or discreet, for the household', () => {
    const data = household();
    const p = new Phone(data);
    expect(p.say('wording')).toBe('Reminders use discreet wording on every phone. Discreet is the shorter one.');
    expect(p.say('plain')).toBe('Done. Reminders now use plain wording on every phone.');
    expect(data.app.reminders.style).toBe('plain');
    expect(p.say('wording plain')).toBe('Reminders already use plain wording.');
  });
  it('BEDIKOT: which clean days (all, 1 and 7, or written), and the morning and before-sunset reminders', () => {
    const data = household();
    const p = new Phone(data);
    p.send('reminders');
    expect(p.say('bedikot')).toBe('Bedikah reminders are on for clean days all 7. Morning: on. Before sunset: on.');
    expect(p.options()).toEqual(['DAYS', 'MORNING OFF', 'BEFORE SUNSET OFF', 'MENU']);
    expect(p.say('days')).toBe('Bedikah reminders are set for clean days all 7. For other days, text their numbers, like 1 2 7.');
    expect(p.options()).toEqual(['ALL DAYS', '1 AND 7', 'MENU']);
    expect(p.say('1 and 7')).toBe('Done. Bedikah reminders are on for clean days 1 and 7. Morning: on. Before sunset: on.');
    expect(data.app.reminders.bedikot.days).toEqual([1, 7]);
    expect(p.say('morning off')).toBe('Done. Bedikah reminders are on for clean days 1 and 7. Morning: off. Before sunset: on.');
    expect(p.options()).toEqual(['DAYS', 'MORNING ON', 'BEFORE SUNSET OFF', 'MENU']);
    expect(data.app.reminders.bedikot.morning).toBe(false);
    expect(p.say('sunset')).toBe('Done. Bedikah reminders are on for clean days 1 and 7. Morning: off. Before sunset: off.');
    expect(p.say('morning')).toBe('Done. Bedikah reminders are on for clean days 1 and 7. Morning: on. Before sunset: off.');
    p.send('days');
    expect(p.say('1 and 7')).toBe('That\'s already set. Bedikah reminders are on for clean days 1 and 7. Morning: on. Before sunset: off.');
    // the day numbers, written as she likes; a single digit is data here, not a command
    p.send('days');
    expect(p.say('1, 2 and 7')).toBe('Done. Bedikah reminders are on for clean days 1, 2 and 7. Morning: on. Before sunset: off.');
    p.send('days');
    expect(p.say('7')).toBe('Done. Bedikah reminders are on for clean days 7 only. Morning: on. Before sunset: off.');
    p.send('days');
    expect(p.say('1-3 7')).toBe('Done. Bedikah reminders are on for clean days 1, 2, 3 and 7. Morning: on. Before sunset: off.');
    p.send('days');
    expect(p.say('8 9')).toBe('Sorry, I didn\'t get that. Clean days are 1 to 7, so text something like 1 2 7.');
    expect(p.say('all days')).toBe('Done. Bedikah reminders are on for clean days all 7. Morning: on. Before sunset: off.');
    expect(data.app.reminders.bedikot).toMatchObject({ days: [1, 2, 3, 4, 5, 6, 7], morning: true, beforeSunset: false });
    // outside the options, a digit is still never a command
    p.send('menu');
    expect(p.say('7')).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    // "reminders bedikot" at any time
    expect(p.say('reminders bedikot')).toMatch(/^Bedikah reminders are on for /);
  });
  it('SHABBAT: the time of the one text before Shabbat and Yom Tov, changed by writing a time', () => {
    const data = household();
    const p = new Phone(data);
    p.send('reminders');
    expect(p.say('shabbat')).toBe('Before Shabbos and Yom Tov, I send one text that morning at 9:00 AM with what\'s coming up. To change the time, text one like 8:30 AM.');
    expect(p.options()).toEqual(['BEDIKOS', 'MENU']);
    expect(p.say('8:30 am')).toBe('Done. The text before Shabbos and Yom Tov will come at 8:30 AM that morning.');
    expect(data.app.reminders.restEve).toEqual({ hour: 8, minute: 30 });
    p.send('reminders shabbos');
    expect(p.say('10')).toBe('Done. The text before Shabbos and Yom Tov will come at 10:00 AM that morning.');
    p.send('reminders shabbat');
    expect(p.say('25:00')).toBe('Sorry, I didn\'t get that time. Try something like 8:30 AM.');
    expect(p.say('7am')).toBe('Done. The text before Shabbos and Yom Tov will come at 7:00 AM that morning.');
    expect(data.app.reminders.restEve).toEqual({ hour: 7, minute: 0 });
  });
  it('CALENDAR: create, show, replace (YES), remove (YES)', () => {
    const data = household();
    const p = new Phone(data);
    p.random = makeRandom();
    expect(p.say('calendar')).toBe('You don\'t have a calendar link yet. With one, you can see your calendar in any calendar app.');
    expect(p.say('create link')).toBe('Your calendar link: https://betaharah.com/cal/Tok0001_abcdefghijklmnopqrstuvw.ics Anyone with it can see your calendar.');
    expect(p.say('calendar')).toBe('Your calendar link is on.');
    expect(p.options()).toEqual(['SHOW LINK', 'NEW LINK', 'REMOVE LINK', 'MENU']);
    expect(p.say('new link')).toBe('Replace the calendar link? The old link stops working.');
    expect(p.say('yes')).toBe('Here\'s your new calendar link: https://betaharah.com/cal/Tok0002_abcdefghijklmnopqrstuvw.ics The old one no longer works.');
    p.send('calendar');
    p.send('remove link');
    expect(p.say('yes')).toBe('Done, the calendar link is removed.');
    expect(data.calendarLinkToken).toBeNull();
    expect(p.say('calendar off')).toBe('You don\'t have a calendar link.');
  });
  it('TERMS: HEBREW or ENGLISH', () => {
    const data = household();
    const p = new Phone(data);
    expect(p.say('terms')).toBe('The calendar and website show halachic terms in English letters. Texts always use English letters.');
    expect(p.say('hebrew')).toBe('Done. The calendar and website now show terms in Hebrew.');
    expect(data.app.terms).toBe('he');
    expect(p.say('terms hebrew')).toBe('Terms are already in Hebrew.');
  });
  it('WEB LINK: the server texts the link; nothing else is sent', () => {
    const p = new Phone(household());
    p.send('more');
    p.send('account');
    const out = p.send('web link');
    expect(out.out).toEqual([]);
    expect(out.effects).toEqual([
      expect.objectContaining({ type: 'web_link', number: ME, text: 'Here\'s your Betaharah sign-in link for this phone. It works once, within 10 minutes: @@LINK@@\nReply: MENU' }),
    ]);
  });
  it('website-only things answer with one line', () => {
    for (const t of ['password', 'download my data', 'google', 'times']) expect(new Phone(household()).say(t), t).toMatch(/^Passwords, downloads, Google Calendar and reminder times are on the website/);
  });
});

describe('phones and the account', () => {
  it('PHONES lists them; REMOVE needs YES and leaves the removal to the server', () => {
    const data = household({ spouse: true });
    const p = new Phone(data);
    expect(p.say('phones')).toBe('Phones on this account: first ending 0101 (this phone, reminders off); second ending 0102 (reminders off).');
    expect(p.options()).toEqual(['ADD', 'REMOVE', 'LEAVE', 'MENU']);
    expect(p.say('remove')).toBe('Which phone should I remove? second ending 0102.');
    expect(p.options()).toEqual(['SECOND', 'MENU']);
    expect(p.say('second')).toBe('Remove the phone ending 0102? It will no longer see the calendar or get reminders.');
    const out = p.send('yes');
    expect(bodies(out)).toBe('Done, I removed the phone ending 0102.');
    expect(out.effects).toEqual([expect.objectContaining({ type: 'remove_phone', number: SPOUSE })]);
  });
  it('ADD gives a code to pass on and texts nobody else; a number already on it, or a full account, changes nothing', () => {
    const data = household({ spouse: true });
    const p = new Phone(data);
    p.random = makeRandom();
    const out = p.send('add');
    const effect = out.effects[0]!;
    expect(effect.type).toBe('join_code');
    if (effect.type !== 'join_code') return;
    expect(bodies(out)).toBe(`On the other phone, text JOIN ${effect.code} to this number within 7 days. The code works only once.`);
    expect(p.say('add (732) 555-0102')).toBe('The number ending 0102 is already on this account.');
    expect(p.say('add me please')).toBe('Just text ADD by itself, and I\'ll send a code for the other phone.');
    data.phones.push(phone('+17325550103'), phone('+17325550104'));
    expect(p.say('add')).toBe('This account already has 4 phones, which is the most it can have.');
  });
  it('JOIN from a phone on an account', () => {
    const p = new Phone(household());
    expect(p.say('join')).toBe('This phone is already signed up.');
    expect(p.say('JOIN NRMAAABZ')).toBe('This phone is already on an account, so I didn\'t change anything.');
  });
  it('LEAVE needs YES, and the last phone cannot leave', () => {
    expect(new Phone(household()).say('leave')).toBe('This is the only phone on the account, so it can\'t leave.');
    const p = new Phone(household({ spouse: true }));
    expect(p.say('leave')).toBe('Take this phone off the account? It will get no more reminders and cannot see the calendar.');
    const out = p.send('YES');
    expect(bodies(out)).toBe('Done. This phone is no longer on the account.');
    expect(out.effects).toEqual([expect.objectContaining({ type: 'leave', number: ME })]);
  });
  it('DELETE ACCOUNT needs YES', () => {
    const p = new Phone(household());
    expect(p.say('delete account')).toBe("Delete your account and all your dates? This can't be undone. Reply DELETE to confirm, or NO to keep it.");
    expect(p.options()).toEqual(['NO']);
    expect(p.say('yes')).toBe("Delete your account and all your dates? This can't be undone. Reply DELETE to confirm, or NO to keep it.");
    expect(p.say('no')).toBe('Okay, I didn\'t change anything.');
    p.send('delete account');
    const out = p.send('DELETE');
    expect(bodies(out)).toBe('Your account is deleted.');
    expect(out.effects).toEqual([expect.objectContaining({ type: 'delete_account' })]);
  });
});

describe("the operator's wording", () => {
  it('a changed body and label are used in the next text, and the changed label is matched', () => {
    const texts = parseSiteTexts({ messages: { 'menu.main': { body: 'Hello from Betaharah.', labels: { status: 'WHERE AM I' } } }, prefix: 'Choose:' });
    const p = new Phone(household());
    p.texts = texts;
    const out = p.send('menu');
    expect(out.out[0]!.text).toBe('Hello from Betaharah.\nChoose: PERIOD, HEFSEK, WHERE AM I, MORE');
    expect(p.say('where am i')).toBe('You\'re tehorah.');
  });
  it('changed general words are read', () => {
    const p = new Phone(household());
    p.texts = parseSiteTexts({ words: { status: ['status', 'situation'] } });
    expect(p.say('situation')).toBe('You\'re tehorah.');
    expect(p.say('where')).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
  });
});

describe('small parts', () => {
  it('postal codes', () => {
    expect(postalOf('08701')).toBe('08701');
    expect(postalOf('08701-1234')).toBe('08701');
    expect(postalOf('h3w 1a1')).toBe('H3W 1A1');
    expect(postalOf('H3W')).toBe('H3W');
    for (const t of ['0870', '123456', 'ABC', '']) expect(postalOf(t), t).toBeNull();
  });
  it('codes for adding a phone come only from the injected source', () => {
    expect(inviteCode(() => 'aaaaaaaa')).toMatch(/^[A-HJ-NP-Z]{8}$/);
    expect(inviteCode(makeRandom())).toBe(inviteCode(makeRandom()));
  });
  it('no repair of an outgoing text was ever needed', () => expect(repairs).toEqual({ folded: 0, shortened: 0 }));
  it('a phone not on the household gets nothing', () => {
    const out = converse({ data: household(), chat: null as ChatState | null, from: '+19999999999', text: 'status', now: NOW, limits: { maxPhones: 4 }, lookupPostal, nearestPostal, random: makeRandom() });
    expect(out.out).toEqual([]);
  });
});
