/**
 * What can be logged on each day of the month calendar, for the website's
 * log dialog. The order is the order of the cycle:
 *
 *   - 'clear': no period is open (none recorded, or she has immersed, or is
 *     taken to have immersed on her night of immersion). Only a period or a
 *     stain can be logged.
 *   - 'niddah': a period is open and no hefsek taharah is in force (none yet,
 *     or the count was broken). A hefsek taharah can be logged, and a period.
 *   - 'counting': a hefsek taharah is in force and the seven clean days are
 *     not over. A bedikah that is not clean, a stain or a period can be logged.
 *
 * Each day's state is worked out from the entries up to the end of its
 * daytime (a hefsek that day included, a period that night not), with the
 * same calculation that checks an entry before it is recorded (processLog),
 * so the dialog offers what the server accepts.
 */
import { processLog, sortLog, type LogEntry, type NiddahPeriod } from '../engine/cycle';
import { onahIndex } from '../engine/onah';
import type { HalachicSettings } from '../engine/settings';
import { isoDate } from './grid';

export type LogState = 'clear' | 'niddah' | 'counting';

export interface DayLogState {
  state: LogState;
  /** In 'niddah': the hefsek taharah can be done on this day (the days of waiting are over). */
  hefsekDue: boolean;
}

/** Where an entry falls, as processLog orders them: an onah index times ten, then an order within the onah. */
function position(e: LogEntry): number {
  switch (e.kind) {
    case 'mikvah':
      return onahIndex({ abs: e.abs, part: 'night' }) * 10;
    case 'hefsek':
      return onahIndex({ abs: e.abs, part: 'day' }) * 10 + 5;
    default:
      return onahIndex(e.onah) * 10 + 2;
  }
}

/** The state on the day `abs` of the last period worked out from the entries before the end of its daytime. */
function stateOf(p: NiddahPeriod | undefined, abs: number): DayLogState {
  if (!p || p.mikvahDoneAbs !== null || p.closedByNextPeriod) return { state: 'clear', hefsekDue: false };
  if (p.hefsekAbs !== null) {
    // From the day after the night of immersion she is taken to have immersed.
    if (p.mikvahNightAbs !== null && abs >= p.mikvahNightAbs) return { state: 'clear', hefsekDue: false };
    return { state: 'counting', hefsekDue: false };
  }
  return { state: 'niddah', hefsekDue: abs >= p.earliestHefsekAbs };
}

/**
 * The state of each day from `firstAbs` to `lastAbs`, by civil date
 * ('YYYY-MM-DD'). Later days have none: nothing is logged ahead of time.
 * The log is worked out again only on the days an entry is added to it.
 */
export function logStates(entries: readonly LogEntry[], settings: HalachicSettings, firstAbs: number, lastAbs: number): Record<string, DayLogState> {
  const sorted = sortLog(entries);
  const out: Record<string, DayLogState> = {};
  let n = 0;
  let last: NiddahPeriod | undefined;
  let worked = -1;
  for (let abs = firstAbs; abs <= lastAbs; abs++) {
    const end = onahIndex({ abs, part: 'day' }) * 10 + 9;
    while (n < sorted.length && position(sorted[n] as LogEntry) <= end) n++;
    if (n !== worked) {
      last = processLog(sorted.slice(0, n), settings).periods.at(-1);
      worked = n;
    }
    out[isoDate(abs)] = stateOf(last, abs);
  }
  return out;
}
