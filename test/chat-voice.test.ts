/**
 * The redesigned texting voice: onboarding, plain-English logging, typos,
 * a pending question that keeps her place, and the short replies.
 */
import { describe, expect, it } from 'vitest';
import { begin, greet } from '../src/app/chat';
import { newHousehold } from '../src/app/model';
import { at, household, ME, NOW, phone, Phone, texts } from './chat-fixtures';
import { inboundKind } from '../src/app/service';

const READY = 'Got it, Lakewood (08701). You\'re all set and reminders are on. Text "reminders off" anytime, or STOP to unsubscribe.';
const SKIPPED = 'You\'re all set and reminders are on (text your zip code anytime for exact sunset times). Text "reminders off" anytime, or STOP to unsubscribe.';
const HOW =
  'Here\'s how to use it - just text me in plain English:\n- Period: "period", "started last night", or "got my period Tuesday"\n- Hefsek: "hefsek today"\n- Mikvah: "went to the mikvah"\n- Dates: "status" or "when\'s my mikvah?"\n- Undo a mistake: "undo"';
const MORE =
  'I\'ll text you discreet reminders for hefsek, bedikos, booking the mikvah, mikvah night, and onah. Reply "done" or text "reminders" to change them.\n\nWe start with the stricter customs. You can customize them or see your full calendar at betaharah.com (or text "web" for a sign-in link). Text "help" anytime.';

describe('onboarding', () => {
  it('joins on the filed disclosure, then teaches her in three texts', () => {
    expect(greet({ text: 'hello?', signup: 'open', inviteValid: null }).out.map(m => m.text).join(' | ')).toBe(
      'Betaharah: a mikvah calendar by text. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help. Terms: betaharah.com/terms\nReply: JOIN',
    );
    for (const word of ['JOIN', 'join!', 'Yes.', 'OK', 'start', 'sign me up', 'Sign me up.']) {
      expect(greet({ text: word, signup: 'open', inviteValid: null }).action, word).toBe('create');
    }
    expect(greet({ text: 'maybe later', signup: 'open', inviteValid: null }).action).not.toBe('create');

    const data = newHousehold();
    data.phones.push({ ...phone(ME), verifiedAt: NOW });
    const started = begin({ data, from: ME, now: NOW }, 'setup');
    expect(texts(started)).toBe("Welcome to Betaharah. What's your zip code? It's just for sunset times. A Canadian postal code is fine too, or text skip.");
    expect(data.phones[0]!.consentAt).toBe(NOW);
    expect(data.halachicConfirmedAt).toBeNull();

    const p = new Phone(data, NOW);
    p.chat = started.chat;
    expect(p.say('asdf')).toBe('I still need a zip code for sunset times, like 08701. Or text skip.');
    expect(p.chat?.expect).toBe('zip');
    expect(p.send('08701').out.map(m => m.text)).toEqual([READY, HOW, MORE]);
    expect(p.say('skip')).not.toMatch(/zip code/);
  });

  it('skip still teaches her, and a second setup does not repeat the walkthrough', () => {
    const data = newHousehold();
    data.phones.push({ ...phone(ME), verifiedAt: NOW, consentAt: NOW });
    const p = new Phone(data, NOW);
    p.chat = begin({ data, from: ME, now: NOW }, 'setup').chat;
    expect(p.send('skip').out.map(m => m.text)).toEqual([SKIPPED, HOW, MORE]);
    p.say('setup');
    expect(p.send('08701').out.map(m => m.text)).toEqual([READY]);
  });
});

describe('plain English, typos, and a question that waits', () => {
  const fresh = (): Phone => new Phone(household(), NOW);

  it('logs a period that already names the day, and asks when it does not', () => {
    const p = fresh();
    expect(p.say('started last night')).toMatch(/^Got it\. You can do the hefsek from /);
    expect(p.data.entries).toHaveLength(1);
    p.say('undo');
    expect(p.say('got my period Tuesday')).toMatch(/^Got it\. You can do the hefsek from /);
    p.say('undo');
    expect(p.say('period')).toBe('When did it start? Tonight, last night, or another day?');
    expect(p.say('no idea')).toMatch(/Tonight, last night, or another day/);
    expect(p.say('last night')).toMatch(/^Got it\. You can do the hefsek from /);
  });

  it('reads typos and everyday words, and never says the old robotic lines', () => {
    const p = fresh();
    expect(p.say('peroid today')).toMatch(/^Got it\. You can do the hefsek from /);
    expect(p.say('hefsk today')).toMatch(/^Got it\. That's a bit early, so clean days start /);
    expect(p.say("when's my mikvah")).toMatch(/Mikvah /);
    expect(p.say('staus')).toMatch(/Mikvah |Day |Clean days |Hefsek /);
    expect(p.say('went to the mikvah')).toMatch(/^Mazel tov, you're tehorah|^Not yet|^There's no open period|^The hefsek has to come first/);
    expect(p.say('bedika')).toBe('Got it.');
    expect(p.say('done')).toBe('Got it.');
    expect(p.say('thanks')).toBe('Anytime.');
    expect(p.say('ty')).toBe('Anytime.');
    expect(p.say('sounds good')).toBe('Anytime.');
    expect(p.say('?')).toMatch(/^You can text "period"/);
    expect(p.say('asdf')).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    expect(p.say('undo')).toBe('Done, I took that off.');
    const blob = [p.say('status'), p.last?.out.map(m => m.text).join('\n')].join('\n');
    expect(blob).not.toMatch(/Recorded:|Not understood|nothing was changed|Step \d|Custom \d of 12|Reply: PERIOD/);
  });

  it('a bare night answers the question she was just asked', () => {
    const p = fresh();
    p.say('period last night');
    p.say('hefsek');
    const answered = p.say('yesterday');
    expect(answered).not.toMatch(/Not sure/);
    expect(p.chat?.expect).not.toBe('date');
  });

  it('reminders and the website are one text, not a menu', () => {
    const p = fresh();
    expect(p.say('reminders off')).toMatch(/off/);
    p.say('web');
    expect(p.last?.effects.some(e => e.type === 'web_link')).toBe(true);
    expect(p.say('customs')).toMatch(/stricter|Customs|custom/);
  });

  it('deleting the account takes the word DELETE', () => {
    const p = fresh();
    p.say('delete account');
    expect(p.say('yes')).toMatch(/Reply DELETE/);
    expect(p.data.phones).toHaveLength(1);
    expect(p.say('DELETE')).toMatch(/deleted|gone|closed/i);
  });
});

describe('STOP still leaves the conversation before the engine', () => {
  it('reads stop, unsubscribe and cancel as opt-out', () => {
    const kind = (text: string) => inboundKind({ text, autoresponseType: null });
    expect(kind('stop')).toBe('stop');
    expect(kind('UNSUBSCRIBE')).toBe('stop');
    expect(kind('cancel')).toBe('stop');
    expect(kind('help')).toBe('help');
  });
});

describe('a Tuesday evening, message by message', () => {
  it('prints nothing and locks the onboarding and a day of use', () => {
    const now = at(2026, 11, 24, 20, 15);
    const data = newHousehold();
    data.app.dates = 'civil';
    data.phones.push({ ...phone(ME), verifiedAt: now });
    const started = begin({ data, from: ME, now }, 'setup');
    const p = new Phone(data, now);
    p.chat = started.chat;
    expect(texts(started)).toBe("Welcome to Betaharah. What's your zip code? It's just for sunset times. A Canadian postal code is fine too, or text skip.");
    expect(p.send('08701').out.map(m => m.text)).toEqual([READY, HOW, MORE]);
    expect(texts(p.send('started last night'))).toBe('Got it. You can do the hefsek from Shabbos.');
    expect(texts(p.send('status'))).toBe('You can do the hefsek from Shabbos, before sunset at 4:32 PM.');
    expect(texts(p.send('hefsek today'))).toBe("Got it. That's a bit early, so clean days start Sun and mikvah is Sat night, Dec 5 after 5:16 PM.");
    expect(texts(p.send('undo'))).toBe('Done, I took that off.');
    expect(texts(p.send('thanks'))).toBe('Anytime.');
    expect(texts(p.send('asdf'))).toBe('Not sure I caught that. You can text "period", "hefsek", "mikvah", "status", or "help".');
    expect(texts(p.send('undo'))).toBe('Done, I took that off.');

    const day = new Phone(household(), now);
    expect(texts(day.send('period Nov 16 night'))).toBe('Got it. You can do the hefsek from Shabbos, Nov 21.');
    expect(texts(day.send('hefsek today'))).toBe('Got it. Clean days start tomorrow, mikvah Tue night, Dec 1 after 5:17 PM.');
    expect(texts(day.send('status'))).toBe('Clean day 1 of 7. Mikvah is Tue night, Dec 1, after 5:17 PM.');
    expect(texts(day.send('went to the mikvah'))).toBe('Not yet. Mikvah night is Tue night, Dec 1, after 5:17 PM.');
  });
});
