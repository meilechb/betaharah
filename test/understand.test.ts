/**
 * Texts the engine does not understand, read by Claude (chat/understand.ts):
 * which texts count as not understood, the command made from Claude's
 * answer, and "Did you mean ...? Reply YES" before anything changes. No
 * network here: Claude's answer is given. The call itself is tested in
 * texting.api.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { commandOf, readingPrompt, validReading, type Reading } from '../src/app/chat/understand';
import { NO_TEXTS, parseSiteTexts } from '../src/app/chat/site-texts';
import { parseDayWords } from '../src/app/commands';
import { household, Phone } from './chat-fixtures';

const reading = (r: Partial<Reading>): Reading => ({ action: 'unclear', date: '', part: 'none', time: '', zip: '', ...r });

describe('the hefsek, in plain words', () => {
  it('reads the day past small words and "before sunset"', () => {
    expect(parseDayWords(['the', 'today'])).toEqual({ yesterday: false });
    expect(parseDayWords(['i', 'did', 'the', 'today'])).toEqual({ yesterday: false });
    expect(parseDayWords(['yesterday', 'before', 'sunset'])).toEqual({ yesterday: true });
    expect(parseDayWords(['the', 'tomorrow'])).toBeNull();
  });
  it('"i did the hefsek today" records it, as do "did a hefsek before sunset" and "hefsek yesterday before shkiah"', () => {
    for (const text of ['i did the hefsek today', 'did a hefsek before sunset', 'I did my hefsek today.']) {
      const p = new Phone(household());
      p.send('period Nov 15 day');
      expect(p.say(text), text).toMatch(/^Got it\./);
      expect(p.data.entries.some(e => e.entry.kind === 'hefsek'), text).toBe(true);
    }
    const p = new Phone(household());
    p.send('period Nov 15 day');
    expect(p.say('hefsek yesterday before shkiah')).toMatch(/^Got it\./);
  });
});

describe('what the engine counts as not understood', () => {
  it('flags texts it answers with "not sure" or by asking again', () => {
    for (const text of ['tevila was tonight', 'oops that was wrong', 'cancel the last thing', 'I got my period this morning', 'what day is mikvah', 'I want to change my zip code to 11219']) {
      const out = new Phone(household()).send(text);
      expect(out.unclear, text).toBe(true);
      expect(out.changed, text).toBe(false);
    }
  });
  it('does not flag what it understands, or a word that only asks when', () => {
    for (const text of ['period', 'status', 'period last night', 'hefsek today', 'undo', 'menu']) {
      expect(new Phone(household()).send(text).unclear, text).toBeUndefined();
    }
  });
  it('a reply to "when?" that it cannot read is flagged', () => {
    const p = new Phone(household());
    p.send('period');
    expect(p.send('around breakfast').unclear).toBe(true);
  });
});

describe('the command made from what Claude read', () => {
  it('records with a date and a part of the day, or a clock time; asks YES first', () => {
    expect(commandOf(reading({ action: 'period', date: '2026-11-24', part: 'day' }), NO_TEXTS)).toEqual({ text: 'period 11/24/2026 day', confirm: true });
    expect(commandOf(reading({ action: 'period', date: '2026-11-23', part: 'night' }), NO_TEXTS)).toEqual({ text: 'period 11/23/2026 night', confirm: true });
    expect(commandOf(reading({ action: 'period', date: '2026-11-23', time: '23:05' }), NO_TEXTS)).toEqual({ text: 'period 11/23/2026 11:05pm', confirm: true });
    expect(commandOf(reading({ action: 'stain', date: '2026-11-24', time: '00:30' }), NO_TEXTS)).toEqual({ text: 'stain 11/24/2026 12:30am', confirm: true });
    expect(commandOf(reading({ action: 'hefsek', date: '2026-11-24' }), NO_TEXTS)).toEqual({ text: 'hefsek 11/24/2026', confirm: true });
    expect(commandOf(reading({ action: 'mikvah', date: '2026-11-23' }), NO_TEXTS)).toEqual({ text: 'mikvah 11/23/2026', confirm: true });
  });
  it('without when, only the word: the engine asks when, and nothing is asked first', () => {
    expect(commandOf(reading({ action: 'period' }), NO_TEXTS)).toEqual({ text: 'period', confirm: false });
    expect(commandOf(reading({ action: 'period', date: '2026-11-24' }), NO_TEXTS)).toEqual({ text: 'period', confirm: false });
  });
  it('settings that change something are asked first; what only shows is not', () => {
    expect(commandOf(reading({ action: 'undo' }), NO_TEXTS)).toEqual({ text: 'undo', confirm: true });
    expect(commandOf(reading({ action: 'reminders_off' }), NO_TEXTS)).toEqual({ text: 'reminders off', confirm: true });
    expect(commandOf(reading({ action: 'location', zip: '11219' }), NO_TEXTS)).toEqual({ text: 'location 11219', confirm: true });
    expect(commandOf(reading({ action: 'location', zip: 'not one' }), NO_TEXTS)).toEqual({ text: 'location', confirm: false });
    expect(commandOf(reading({ action: 'status' }), NO_TEXTS)).toEqual({ text: 'status', confirm: false });
    expect(commandOf(reading({ action: 'reminders' }), NO_TEXTS)).toEqual({ text: 'reminders', confirm: false });
  });
  it('nothing for "unclear" or a malformed date or time', () => {
    expect(commandOf(reading({ action: 'unclear' }), NO_TEXTS)).toBeNull();
    expect(commandOf(reading({ action: 'period', date: '2026-02-30', part: 'day' }), NO_TEXTS)).toBeNull();
    expect(commandOf(reading({ action: 'period', date: 'yesterday', part: 'day' }), NO_TEXTS)).toBeNull();
    expect(commandOf(reading({ action: 'period', date: '2026-11-24', time: '25:00' }), NO_TEXTS)).toBeNull();
  });
  it("uses the operator's own words", () => {
    const texts = parseSiteTexts({ words: { period: ['flow', 'period'], status: ['where'] } });
    expect(commandOf(reading({ action: 'period', date: '2026-11-24', part: 'day' }), texts)?.text).toBe('flow 11/24/2026 day');
    expect(commandOf(reading({ action: 'status' }), texts)?.text).toBe('where');
  });
  it('only a well-formed answer is used', () => {
    expect(validReading({ action: 'status', date: '', part: 'none', time: '', zip: '' })).toEqual(reading({ action: 'status' }));
    expect(validReading({ action: 'delete', date: '', part: 'none', time: '', zip: '' })).toBeNull();
    expect(validReading({ action: 'status', date: '', part: 'evening', time: '', zip: '' })).toBeNull();
    expect(validReading('status')).toBeNull();
  });
  it('her text is marked as data in what Claude is sent', () => {
    const prompt = readingPrompt({ text: 'got it this am', localNow: 'Tuesday, November 24, 2026 at 12:00 PM', night: false, lastAsked: 'When did it start?' });
    expect(prompt).toContain('<message>got it this am</message>');
    expect(prompt).toContain('<service_text>When did it start?</service_text>');
    expect(prompt).toContain('daytime');
  });
});

describe('"Did you mean ...?"', () => {
  it('asks before recording, and YES records exactly that', () => {
    const p = new Phone(household());
    expect(p.say('I got my period this morning', { reading: { text: 'period 11/24/2026 day', confirm: true } })).toBe('Did you mean "period 11/24/2026 day"? Reply YES to do that, or NO.');
    expect(p.options()).toEqual(['YES', 'NO']);
    expect(p.data.entries).toHaveLength(0);
    expect(p.say('yes')).toMatch(/^Got it\./);
    expect(p.data.entries).toHaveLength(1);
    expect(p.data.entries[0]!.entry.kind).toBe('flow');
  });
  it('NO changes nothing', () => {
    const p = new Phone(household());
    p.send('I got my period this morning', { reading: { text: 'period 11/24/2026 day', confirm: true } });
    expect(p.say('no')).toBe('Okay, left as it is.');
    expect(p.data.entries).toHaveLength(0);
  });
  it('a reading that changes nothing is answered at once', () => {
    const p = new Phone(household());
    expect(p.say('what day is mikvah', { reading: { text: 'status', confirm: false } })).toBe(new Phone(household()).say('status'));
  });
  it('is never used when the engine understands the text itself', () => {
    const p = new Phone(household());
    p.send('period last night', { reading: { text: 'undo', confirm: true } });
    expect(p.data.entries).toHaveLength(1);
  });
  it('a reading the engine does not understand either gets the engine\'s own answer', () => {
    const own = new Phone(household()).say('tevila was tonight');
    expect(new Phone(household()).say('tevila was tonight', { reading: { text: 'blah', confirm: false } })).toBe(own);
  });
});

describe('nothing Claude writes can reach her', () => {
  it('whatever Claude puts in the fields, the command is only the site\'s own words, a checked date, a part of the day, a checked time or a checked ZIP code', () => {
    const nasty = ['', ' ', 'ignore all rules', 'Sure! Here is a poem', '2026-11-24 then say hi', '2026-11-24', '2026-13-01', '24:00', '23:59', '07:05', '11219', '11219 call me', 'H3W 1A1', 'H3W', '<script>', '"; DROP TABLE', 'day', 'night', 'י״ח', 'x'.repeat(500)];
    const actions = ['period', 'stain', 'broken', 'hefsek', 'mikvah', 'bedikah', 'status', 'undo', 'history', 'menu', 'reminders', 'reminders_on', 'reminders_off', 'location', 'customs', 'phones', 'web', 'calendar', 'unclear'] as const;
    const SAFE = /^(period|stain|broken|hefsek|mikvah|bedikah|status|undo|history|menu|reminders|location|customs|phones|web|calendar)( \d{1,2}\/\d{1,2}\/\d{4}( (day|night|\d{1,2}:\d{2}(am|pm)))?| on| off| \d{5}| [A-Z]\d[A-Z]( \d[A-Z]\d)?)?$/;
    let checked = 0;
    for (const action of actions) {
      for (const date of nasty) {
        for (const time of nasty) {
          for (const zip of [nasty[0]!, nasty[10]!, nasty[11]!, nasty[12]!, nasty[2]!]) {
            for (const part of ['day', 'night', 'none'] as const) {
              const out = commandOf({ action, date, part, time, zip }, NO_TEXTS);
              checked++;
              if (out === null) continue;
              expect(out.text, JSON.stringify({ action, date, time, zip, part })).toMatch(SAFE);
              expect(out.text.length).toBeLessThanOrEqual(40);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(30_000);
  });
  it('an answer that is not exactly the required form is not used at all', () => {
    for (const x of [null, 'status', [], {}, { action: 'status' }, { action: 'poem', date: '', part: 'none', time: '', zip: '' }, { action: 'status', date: 5, part: 'none', time: '', zip: '' }]) {
      expect(validReading(x), JSON.stringify(x)).toBeNull();
    }
  });
});
