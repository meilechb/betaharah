/**
 * Asking a stuck new phone, rarely, whether to share its last texts with
 * the operator (src/app/chat/share.ts), and what is shared.
 */
import { describe, expect, it } from 'vitest';
import { converse, type ChatState, type ConverseOutput } from '../src/app/chat';
import { scrub, SHARE_COOLDOWN_MS, SHARE_NEW_DAYS, textsToShare } from '../src/app/chat/share';
import { addMessage, lastFour, type HouseholdData } from '../src/app/model';
import { household, lookupPostal, makeRandom, ME, nearestPostal, NOW } from './chat-fixtures';

const MIN = 60_000;

/** A phone that records each text both ways in the household's messages, as the server does. */
class Talk {
  chat: ChatState | null = null;
  random = makeRandom();
  last: ConverseOutput | null = null;
  constructor(
    public data: HouseholdData,
    public now = NOW,
    public shareOffer = true,
  ) {}
  say(text: string): string[] {
    addMessage(this.data, { direction: 'in', phone: lastFour(ME), body: text, at: this.now, status: 'received' });
    const out = converse({ data: this.data, chat: this.chat, from: ME, text, now: this.now, limits: { maxPhones: 4 }, lookupPostal, nearestPostal, random: this.random, shareOffer: this.shareOffer });
    for (const m of out.out) addMessage(this.data, { direction: 'out', phone: lastFour(ME), body: m.text, at: this.now, status: 'sent' });
    this.chat = out.chat;
    this.last = out;
    this.now += MIN;
    return out.out.map(m => m.body);
  }
}

/** A household whose phone joined recently. */
function fresh(): HouseholdData {
  const data = household();
  data.phones[0]!.verifiedAt = NOW - 86_400_000;
  return data;
}

const OFFER = /^Sorry, I'm not getting this right\. Can I send your last few texts/;

describe('the offer to share', () => {
  it('comes after two texts in a row that are not understood, as a second text with YES and NO', () => {
    const t = new Talk(fresh());
    expect(t.say('blorp')).toHaveLength(1);
    const out = t.say('zzzz qqq');
    expect(out).toHaveLength(2);
    expect(out[1]).toMatch(OFFER);
    expect(out[1]).toContain('never your number or name');
    expect(t.last!.out[1]!.text).toMatch(/\nReply: YES, NO$/);
    expect(t.chat?.key).toBe('share.offer');
  });

  it('comes when the same text is sent three times in a row', () => {
    const t = new Talk(fresh());
    t.say('status');
    t.say('Status');
    const out = t.say('status!');
    expect(out).toHaveLength(2);
    expect(out[1]).toMatch(OFFER);
  });

  it('is not made for one miss, for misses far apart, or for texts that are understood', () => {
    const t = new Talk(fresh());
    t.say('blorp');
    t.say('status');
    expect(t.say('blorp')).toHaveLength(1);
    t.now += 31 * MIN;
    expect(t.say('qwerty')).toHaveLength(1);
  });

  it('is made at most once in 30 days, only to a phone that joined in the last 90 days, and only when the operator allows it', () => {
    const t = new Talk(fresh());
    t.say('blorp');
    expect(t.say('blorp2')[1]).toMatch(OFFER);
    t.say('no');
    t.say('blorp');
    expect(t.say('blorp2')).toHaveLength(1);
    t.now += SHARE_COOLDOWN_MS;
    t.say('blorp');
    expect(t.say('blorp2')[1]).toMatch(OFFER);

    const old = fresh();
    old.phones[0]!.verifiedAt = NOW - (SHARE_NEW_DAYS + 1) * 86_400_000;
    const o = new Talk(old);
    o.say('blorp');
    expect(o.say('blorp2')).toHaveLength(1);

    const off = new Talk(fresh(), NOW, false);
    off.say('blorp');
    expect(off.say('blorp2')).toHaveLength(1);
  });

  it('NO sends nothing; YES asks the server to share the texts up to the offer', () => {
    const t = new Talk(fresh());
    t.say('blorp');
    t.say('blorp2');
    expect(t.say('no')).toEqual(["No problem, I won't send anything."]);
    expect(t.last!.effects).toEqual([]);

    const y = new Talk(fresh());
    y.say('blorp');
    const offerAt = y.now;
    y.say('blorp2');
    expect(y.say('yes')).toEqual(['Thank you, I sent them. The team will look at what went wrong.']);
    expect(y.last!.effects).toEqual([{ type: 'share_texts', number: ME, at: offerAt, ifFailed: expect.objectContaining({ body: "Sorry, I couldn't send them right now." }) }]);
  });
});

describe('what is shared', () => {
  it('the texts of that phone up to the offer, oldest first, without the offer', () => {
    const t = new Talk(fresh());
    t.say('status');
    t.say('blorp');
    const offerAt = t.now;
    t.say('blorp2');
    t.say('yes');
    const lines = textsToShare(t.data, ME, offerAt);
    expect(lines.map(l => l.dir)).toEqual(['in', 'out', 'in', 'out', 'in', 'out']);
    expect(lines[0]).toEqual({ dir: 'in', text: 'status' });
    expect(lines[5]!.text).toMatch(/^Not sure I caught that/);
    expect(lines.some(l => OFFER.test(l.text) || l.text === 'yes')).toBe(false);
  });

  it('takes out links, long numbers, postal codes, codes and email addresses', () => {
    expect(scrub('my zip is 08701')).toBe('my zip is (number)');
    expect(scrub('call me at (732) 555-0101 or +1 732 555 0101')).toBe('call me at (number) or (number)');
    expect(scrub('Your calendar link: https://betaharah.com/cal/Tok_abc.ics Anyone with it')).toBe('Your calendar link: (link) Anyone with it');
    expect(scrub('write to a.b@example.com')).toBe('write to (email)');
    expect(scrub('JOIN NRMAAABZ')).toBe('JOIN (code)');
    expect(scrub('H3W 1A1 is my code')).toBe('(number) is my code');
    expect(scrub('period Nov 22 night')).toBe('period Nov 22 night');
    expect(scrub('hefsek 11/26')).toBe('hefsek 11/26');
  });
});
