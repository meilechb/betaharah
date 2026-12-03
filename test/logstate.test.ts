/**
 * What the log dialog offers on each day: the cycle's state on that day
 * (src/app/logstate.ts), worked out from the entries up to then.
 */
import { describe, expect, it } from 'vitest';
import { civilToAbs } from '../src/engine/civil';
import type { LogEntry } from '../src/engine/cycle';
import { isoDate } from '../src/app/grid';
import { logStates } from '../src/app/logstate';
import { BASIC } from './helpers';

const SUN = civilToAbs({ y: 2026, m: 11, d: 22 }); // a Sunday
const flow = (abs: number, part: 'day' | 'night' = 'day'): LogEntry => ({ id: `f${abs}${part}`, kind: 'flow', onah: { abs, part }, veset: true });
const hefsek = (abs: number): LogEntry => ({ id: `h${abs}`, kind: 'hefsek', abs });
const broken = (abs: number, part: 'day' | 'night' = 'day'): LogEntry => ({ id: `b${abs}${part}`, kind: 'broken', onah: { abs, part } });
const mikvah = (abs: number): LogEntry => ({ id: `m${abs}`, kind: 'mikvah', abs });

const on = (entries: LogEntry[], abs: number) => logStates(entries, BASIC, abs, abs)[isoDate(abs)]!;

describe('what can be logged on a day', () => {
  it('with nothing recorded, no period is open', () => {
    expect(on([], SUN)).toEqual({ state: 'clear', hefsekDue: false });
  });

  it('a period opens on its day; the hefsek is due from day 5', () => {
    const log = [flow(SUN)];
    expect(on(log, SUN - 1)).toEqual({ state: 'clear', hefsekDue: false });
    expect(on(log, SUN)).toEqual({ state: 'niddah', hefsekDue: false });
    expect(on(log, SUN + 3)).toEqual({ state: 'niddah', hefsekDue: false });
    expect(on(log, SUN + 4)).toEqual({ state: 'niddah', hefsekDue: true });
  });

  it('a period that began at night opens on the next day, not the evening it began', () => {
    // Saturday night belongs to the Hebrew date of Sunday
    const log = [flow(SUN, 'night')];
    expect(on(log, SUN - 1).state).toBe('clear');
    expect(on(log, SUN).state).toBe('niddah');
  });

  it('the hefsek day and the clean days are counting; the day after the night of immersion is clear', () => {
    const log = [flow(SUN), hefsek(SUN + 4)];
    expect(on(log, SUN + 3).state).toBe('niddah');
    expect(on(log, SUN + 4).state).toBe('counting');
    expect(on(log, SUN + 11).state).toBe('counting'); // the seventh clean day
    expect(on(log, SUN + 12).state).toBe('clear'); // its night was the night of immersion
  });

  it('a recorded immersion closes the period', () => {
    const log = [flow(SUN), hefsek(SUN + 4), mikvah(SUN + 12)];
    expect(on(log, SUN + 12).state).toBe('clear');
  });

  it('a bedikah that is not clean opens the period again for a new hefsek, which counts again', () => {
    const log = [flow(SUN), hefsek(SUN + 4), broken(SUN + 6)];
    expect(on(log, SUN + 5).state).toBe('counting');
    expect(on(log, SUN + 6)).toEqual({ state: 'niddah', hefsekDue: true });
    expect(on([...log, hefsek(SUN + 6)], SUN + 6).state).toBe('counting');
  });

  it('one pass gives every day from the first to the last', () => {
    const all = logStates([flow(SUN), hefsek(SUN + 4)], BASIC, SUN - 2, SUN + 13);
    expect(Object.keys(all)).toHaveLength(16);
    const letter = { clear: '.', niddah: 'N', counting: 'C' } as const;
    expect(Object.values(all).map(d => letter[d.state]).join('')).toBe('..NNNNCCCCCCCC..');
  });
});
