/**
 * A new phone, text by text, with the exact replies. The same exchanges are
 * the transcript in docs/TEXTING.md.
 */
import { describe, expect, it } from 'vitest';
import { begin, greet, type ConverseOutput } from '../src/app/chat';
import { newHousehold } from '../src/app/model';
import { at, ME, phone, Phone } from './chat-fixtures';

const lines = (out: ConverseOutput | { out: Array<{ text: string }> }): string[] => out.out.map(m => m.text);

describe('from the first text to a finished setup', () => {
  it('teaches a new phone, then answers everyday texts', () => {
    const now = at(2026, 11, 24, 20, 15); // Tuesday evening

    expect(lines(greet({ text: 'Hi, what is this?', signup: 'open', inviteValid: null }))).toEqual([
      'Betaharah: a mikvah calendar by text. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help. Terms: betaharah.com/terms\nReply: JOIN',
    ]);
    for (const word of ['JOIN', 'yes', 'ok', 'sign me up']) {
      expect(greet({ text: word, signup: 'open', inviteValid: null }).action).toBe('create');
    }

    const data = newHousehold();
    data.phones.push({ ...phone(ME), verifiedAt: now });
    const started = begin({ data, from: ME, now }, 'setup');
    expect(lines(started)).toEqual(["Welcome to Betaharah. What's your zip code? It's just for sunset times. A Canadian postal code is fine too, or text skip."]);
    expect(data.phones[0]!.consentAt).toBe(now);
    const p = new Phone(data, now);
    p.chat = started.chat;

    expect(p.say('hello')).toMatch(/^I still need a zip code/);
    const ready = lines(p.send('08701'));
    expect(ready).toHaveLength(3);
    expect(ready[0]).toMatch(/^Got it, Lakewood \(08701\)\. You're all set/);
    expect(ready[1]).toMatch(/^Here's how to use it/);
    expect(ready[2]).toMatch(/^I'll text you discreet reminders/);
    expect(p.data.entries).toHaveLength(0);
    expect(p.data.halachicConfirmedAt).toBeNull();

    expect(p.say('thanks')).toBe('Anytime.');
    expect(p.say('peroid last night')).toMatch(/^Got it\. You can do the hefsek from /);
    p.say('undo');
    expect(p.say('period')).toBe('When did it start? Tonight, last night, or another day?');
    expect(p.say('last night')).toMatch(/^Got it\. You can do the hefsek from /);
    expect(p.say('status')).toMatch(/^You can do the hefsek from /);
    expect(p.say('hefsk today')).toMatch(/^Got it\. That's a bit early, so clean days start /);
    expect(p.say("when's my mikvah?")).toMatch(/^Mikvah |^Day |^Clean days /);
    expect(p.say('asdf')).toMatch(/^Not sure I caught that/);
    expect(p.data.entries.length).toBeGreaterThan(0);
  });
});
