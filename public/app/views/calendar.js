/*
 * The home screen's month, drawn from S.grid (src/app/grid.ts). The month
 * pages by Hebrew month or by civil month, as the Dates setting has it
 * (dates.js). A lined grid; in each day:
 *   - a strip at the top: the civil day at the left, the Hebrew day at the
 *     right in Hebrew letters (not in the civil setting); the strip is dark
 *     on today and shaded on Shabbat and Yom Tov;
 *   - under it two halves: the day at the left, the night that begins that
 *     evening at the right. A half is tinted for what falls in it (a period,
 *     a hefsek taharah, a clean day, mikvah night, an onah, Or Zarua), with a
 *     word from about 700 px and a symbol below that; the empty halves of a
 *     niddah day are tinted pink. A clean day is the night before and the day.
 * Under the month: a key of the tints.
 *
 * Choosing today or an earlier day opens the log dialog for it (logdialog.js);
 * a later day opens nothing. Arrow keys move between days, across months.
 */
import { button, h } from '../lib.js';
import { S, go, t } from '../store.js';
import { cleanDayNumber, isDone, isNight, spoken } from './marks.js';
import { addDays, fmtDate, refresh, region, weekdayOf } from './shared.js';
import { notice } from './record.js';
import { datesMode, spokenDate } from './dates.js';
import { openLog } from './logdialog.js';

const WEEKDAYS = [
  ['Sun', 'Sunday'],
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
];
const KIND_ORDER = { flow: 0, hefsek: 1, clean_day: 2, mikvah: 3, onah: 4 };

/** What is shown: the page (a month's key), the chosen day, and the day whose popup is open. */
const cal = { page: null, selected: null, grid: null, mode: null };

let idx = { grid: null };

function push(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** A Hebrew day as a number: '14' -> 14; 'י״ד' -> 14 (the letters' values added up). */
const LETTERS = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ל: 30 };
function hebrewNumber(text) {
  if (/^\d+$/.test(text)) return Number(text);
  let n = 0;
  for (const ch of text) n += LETTERS[ch] || 0;
  return n;
}

/**
 * The niddah days: from the day a period began through the date of its
 * mikvah night. A period that began before the grid starts at its first day.
 */
function niddahDays(events, first, last) {
  const set = new Set();
  const fill = (a, b) => {
    for (let d = a; d <= b; d = addDays(d, 1)) set.add(d);
  };
  let start = null;
  let seen = false;
  let lastStep = null;
  for (const e of events) {
    if (e.kind === 'flow') {
      if (start === null) start = e.startDate;
      lastStep = e.startDate;
    } else if (e.kind === 'hefsek' || e.kind === 'clean_day') {
      if (start === null && !seen) start = first;
      if (start !== null) lastStep = e.endDate;
    } else if (e.kind === 'mikvah') {
      if (start === null && !seen) start = first;
      if (start !== null) fill(start, e.startDate);
      start = null;
      lastStep = null;
    } else continue;
    seen = true;
  }
  if (start !== null) fill(start, lastStep && lastStep > start ? (lastStep > last ? last : lastStep) : start);
  return set;
}

/** Indexes S.grid by date, once for each new state. */
function index() {
  if (idx.grid === S.grid) return idx;
  const days = new Map(S.grid.days.map(d => [d.date, d]));
  const starting = new Map();
  for (const e of S.grid.events) {
    if (e.allDay) {
      for (let d = e.startDate; d <= e.endDate; d = addDays(d, 1)) push(starting, d, e);
    } else push(starting, e.startDate, e);
  }
  for (const list of starting.values()) list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (isNight(a) ? 1 : 0) - (isNight(b) ? 1 : 0));
  const first = S.grid.days[0].date;
  const last = S.grid.days[S.grid.days.length - 1].date;
  idx = { grid: S.grid, days, starting, niddah: niddahDays(S.grid.events, first, last), halves: halvesOf(S.grid.events), pages: {} };
  return idx;
}

// ---------- pages: civil months or Hebrew months ----------

const FALL = ['Tishrei', 'Cheshvan', 'Kislev', 'Teves', 'תשרי', 'חשון', 'חשוון', 'מרחשון', 'כסלו', 'טבת'];

/** The Hebrew year of a page: the grid's, when it sends it; otherwise worked out from the civil year. */
function hebrewYear(day) {
  if (day.hebrewYear !== undefined && day.hebrewYear !== null) return String(day.hebrewYear);
  const [y, m] = day.date.split('-').map(Number);
  return String(y + 3760 + (m >= 9 && FALL.includes(day.hebrewMonth) ? 1 : 0));
}

const shortMonth = date => fmtDate(date, { month: 'short' });
const yearOf = date => date.slice(0, 4);

/** "Nov – Dec 2026", "Dec 2026 – Jan 2027", "Nov 2026". */
function civilSpan(a, b) {
  if (a.slice(0, 7) === b.slice(0, 7)) return shortMonth(a) + ' ' + yearOf(a);
  if (yearOf(a) === yearOf(b)) return shortMonth(a) + ' – ' + shortMonth(b) + ' ' + yearOf(b);
  return shortMonth(a) + ' ' + yearOf(a) + ' – ' + shortMonth(b) + ' ' + yearOf(b);
}

/** The pages for a setting: [{ key, cells: [{ date, day }], title, sub }], in order; and which page each date is on. */
function pagesFor(i, mode) {
  if (i.pages[mode]) return i.pages[mode];
  const pages = [];
  const of = new Map();
  if (mode === 'hebrew') {
    let cur = null;
    for (const d of S.grid.days) {
      // The grid's stable month id when it sends one; otherwise a new month starts on its first day.
      const id = d.hebrewMonthId !== undefined && d.hebrewMonthId !== null ? 'h' + d.hebrewMonthId + (d.hebrewYear !== undefined ? '-' + d.hebrewYear : '') : null;
      const fresh = !cur || (id !== null ? id !== cur.key : d.monthStart);
      if (fresh) {
        cur = { key: id || 'h' + d.date, cells: [], first: d };
        // A month that began before the grid: its earlier days are drawn empty.
        const missing = cur.cells.length === 0 && !d.monthStart ? Math.max(0, hebrewNumber(d.hebrewDay) - 1) : 0;
        for (let k = missing; k > 0; k--) cur.cells.push({ date: addDays(d.date, -k), day: null });
        pages.push(cur);
      }
      cur.cells.push({ date: d.date, day: d });
      of.set(d.date, cur.key);
    }
    for (const p of pages) {
      p.title = p.first.hebrewMonth + ' ' + hebrewYear(p.first);
      p.sub = civilSpan(p.cells[0].date, p.cells[p.cells.length - 1].date);
    }
  } else {
    const months = [...new Set(S.grid.days.map(d => d.date.slice(0, 7)))];
    for (const month of months) {
      const [y, m] = month.split('-').map(Number);
      const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const cells = [];
      for (let d = 1; d <= length; d++) {
        const date = month + '-' + String(d).padStart(2, '0');
        const day = i.days.get(date) || null;
        cells.push({ date, day });
        if (day) of.set(date, month);
      }
      let sub = '';
      if (mode === 'both') {
        const inMonth = cells.filter(c => c.day);
        const a = inMonth[0].day.hebrewMonth;
        const b = inMonth[inMonth.length - 1].day.hebrewMonth;
        sub = a === b ? a : a + ' – ' + b;
      }
      pages.push({ key: month, cells, title: fmtDate(month + '-01', { month: 'long', year: 'numeric' }), sub });
    }
  }
  i.pages[mode] = { list: pages, of };
  return i.pages[mode];
}

function ensureState() {
  const i = index();
  const mode = datesMode();
  const p = pagesFor(i, mode);
  // A new day (or a first visit) starts on today; a new setting shows the chosen day's month.
  if (cal.grid !== S.grid || cal.mode !== mode) {
    if (!cal.selected || !i.days.has(cal.selected)) cal.selected = S.grid.today;
    if (cal.mode !== mode || !p.list.some(x => x.key === cal.page)) cal.page = p.of.get(cal.selected);
    cal.grid = S.grid;
    cal.mode = mode;
  }
  return { i, p };
}

// ---------- the month ----------

const cap1 = x => x.charAt(0).toUpperCase() + x.slice(1);

/** Hebrew numerals for a day of the month: 14 -> י״ד, 1 -> א׳. */
const ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
const TENS = ['', 'י', 'כ', 'ל'];
function gematria(n) {
  let letters = n === 15 ? 'טו' : n === 16 ? 'טז' : TENS[Math.floor(n / 10)] + ONES[n % 10];
  return letters.length === 1 ? letters + '׳' : letters.slice(0, -1) + '״' + letters.slice(-1);
}
const MONTHS_HE = { Nisan: 'ניסן', Iyar: 'אייר', Sivan: 'סיון', Tammuz: 'תמוז', Av: 'אב', Elul: 'אלול', Tishrei: 'תשרי', Cheshvan: 'חשון', Kislev: 'כסלו', Teves: 'טבת', Shvat: 'שבט', Adar: 'אדר', 'Adar I': 'אדר א׳', 'Adar II': 'אדר ב׳' };
/** The Hebrew day in Hebrew letters, whatever the terms setting. */
function hebrewDayLetters(day) {
  const d = String(day.hebrewDay);
  return /^\d+$/.test(d) ? gematria(Number(d)) : d;
}
const hebrewMonthLetters = day => MONTHS_HE[day.hebrewMonth] || day.hebrewMonth;

/**
 * What falls in each half of each date: { day, night }, each null or
 * { kind, word, glyph, projected }. A clean day is the night before and the day.
 * When two things fall in one half, the one that matters more is shown.
 */
const RANK = { period: 6, hefsek: 5, mikvah: 4, clean: 3, onah: 2, oz: 1 };
function halvesOf(events) {
  const map = new Map();
  const at = date => {
    if (!map.has(date)) map.set(date, { day: null, night: null });
    return map.get(date);
  };
  const put = (date, half, m) => {
    const slot = at(date);
    if (!slot[half] || RANK[m.kind] > RANK[slot[half].kind]) slot[half] = m;
  };
  const he = S.terms === 'he';
  for (const e of events) {
    const night = isNight(e);
    switch (e.kind) {
      case 'flow':
        put(e.startDate, night ? 'night' : 'day', { kind: 'period', word: 'Period', glyph: '●', projected: false });
        break;
      case 'hefsek':
        put(e.startDate, 'day', { kind: 'hefsek', word: cap1(t('{hefsek}').split(' ')[0]) + (isDone(e) ? ' ✓' : ''), glyph: isDone(e) ? 'H✓' : 'H', projected: !isDone(e) });
        break;
      case 'clean_day': {
        const n = cleanDayNumber(e);
        const m = { kind: 'clean', word: (he ? t('{clean_day}').split(' ').pop() : 'Clean') + ' ' + n, glyph: String(n), projected: Boolean(e.projected) };
        put(e.startDate, 'day', m);
        put(addDays(e.startDate, -1), 'night', m);
        break;
      }
      case 'mikvah':
        put(e.startDate, 'night', { kind: 'mikvah', word: he ? t('{mikvah_night}') : 'Mikvah', glyph: 'M', projected: Boolean(e.projected) });
        break;
      case 'onah':
        put(e.startDate, night ? 'night' : 'day', e.light ? { kind: 'oz', word: cap1(t('{or_zarua}')), glyph: night ? '☾' : '☀', projected: false } : { kind: 'onah', word: cap1(t('{onah}')), glyph: night ? '☾' : '☀', projected: false });
        break;
      default:
    }
  }
  return map;
}

function dayLabel(date, day, events, niddah) {
  const parts = [spokenDate(date)];
  if (niddah) parts.push(cap1(t('{niddah} day')));
  if (day.rest) parts.push(t('{shabbat} or {yom_tov}'));
  for (const e of events) parts.push(spoken(e));
  if (events.length === 0) parts.push('Nothing marked');
  return parts.join('. ') + '.';
}

/** One half of a day: its tint, and a word (wide screens) or a symbol (phones). */
function half(side, m, niddah, now) {
  const kind = m ? m.kind : niddah ? 'niddah' : 'none';
  return h(
    'span',
    { class: 'half h-' + side + ' k-' + kind + (m && m.projected ? ' projected' : '') + (now ? ' now' : ''), 'aria-hidden': 'true' },
    m ? h('span', { class: 'hw' }, m.word) : null,
    m ? h('span', { class: 'hg' }, m.glyph) : null,
  );
}

function monthGrid(i, page, mode) {
  const cells = [];
  const nowHalf = S.today && S.today.part === 'night' ? 'night' : 'day';
  for (let k = 0; k < weekdayOf(page.cells[0].date); k++) cells.push(h('td', { class: 'pad' }));
  for (const { date, day } of page.cells) {
    if (!day) {
      cells.push(h('td', { class: 'out' }, h('span', { class: 'day none', 'aria-hidden': 'true' })));
      continue;
    }
    const events = i.starting.get(date) || [];
    const halves = i.halves.get(date) || { day: null, night: null };
    const isToday = date === S.grid.today;
    const future = date > S.grid.today;
    const niddah = i.niddah.has(date);
    const selected = date === cal.selected;
    cells.push(
      h(
        'td',
        {},
        h(
          'button',
          {
            type: 'button',
            id: 'day-' + date,
            class: 'day' + (day.rest ? ' rest' : '') + (isToday ? ' today' : '') + (selected ? ' selected' : '') + (future ? ' future' : '') + (niddah ? ' niddah' : ''),
            tabindex: selected ? '0' : '-1',
            'aria-haspopup': future ? null : 'dialog',
            'aria-current': isToday ? 'date' : null,
            'aria-label': dayLabel(date, day, events, niddah),
            onclick: () => choose(date),
          },
          h(
            'span',
            { class: 'num' },
            h('span', { class: 'cd' }, String(Number(date.slice(8)))),
            mode === 'civil' ? null : h('span', { class: 'hd', lang: 'he' }, hebrewDayLetters(day), day.monthStart ? h('span', { class: 'hm' }, ' ' + hebrewMonthLetters(day)) : null),
          ),
          h('span', { class: 'halves' }, half('day', halves.day, niddah, isToday && nowHalf === 'day'), half('night', halves.night, niddah, isToday && nowHalf === 'night')),
        ),
      ),
    );
  }
  while (cells.length % 7 !== 0) cells.push(h('td', { class: 'pad' }));
  const rows = [];
  for (let k = 0; k < cells.length; k += 7) rows.push(h('tr', {}, cells.slice(k, k + 7)));
  return h(
    'table',
    { class: 'month', 'aria-labelledby': 'cal-title', onkeydown: onKey },
    h('thead', {}, h('tr', {}, WEEKDAYS.map(([short, long], k) => h('th', { scope: 'col', abbr: long, class: k === 6 ? 'sat' : null }, h('span', { 'aria-hidden': 'true' }, k === 6 ? t('{shabbat}') : short), h('span', { class: 'visually-hidden' }, long))))),
    h('tbody', {}, rows),
  );
}

// ---------- choosing a day, moving ----------

const focusId = id => {
  const el = document.getElementById(id);
  if (el) el.focus({ preventScroll: true });
};

/** Chooses a day (moves the focus there). */
function select(date, focus) {
  const { i, p } = ensureState();
  if (!i.days.has(date)) return;
  cal.selected = date;
  cal.page = p.of.get(date);
  refresh('cal');
  if (focus) focusId('day-' + date);
}

/** A day was tapped: it is chosen, and today or an earlier day opens the log dialog for it. */
function choose(date) {
  select(date, true);
  if (date <= S.grid.today) openLog({ date, opener: 'day-' + date });
}

/** Shows a day on the calendar (from "Coming up"). */
export async function showDate(date) {
  if (!S.grid) return;
  const { i, p } = ensureState();
  if (!i.days.has(date)) return;
  cal.selected = date;
  cal.page = p.of.get(date);
  await go('today');
  focusId('day-' + date);
  document.getElementById('day-' + date)?.scrollIntoView({ block: 'nearest' });
}

/** Back from the full form: the focus goes to what opened it, or to the chosen day. */
export function focusDay(openerId) {
  const el = openerId ? document.getElementById(openerId) : null;
  if (el) el.focus();
  else focusId('day-' + cal.selected);
}

function onKey(e) {
  const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const on = e.target && e.target.id && e.target.id.startsWith('day-') ? e.target.id.slice(4) : null;
  if (!on) return;
  const from = on;
  let to = null;
  if (moves[e.key] !== undefined) to = addDays(from, moves[e.key]);
  else if (e.key === 'Home') to = addDays(from, -weekdayOf(from));
  else if (e.key === 'End') to = addDays(from, 6 - weekdayOf(from));
  else if (e.key === 'PageUp' || e.key === 'PageDown') {
    const { p } = ensureState();
    const at = p.list.findIndex(x => x.key === cal.page);
    const target = p.list[at + (e.key === 'PageUp' ? -1 : 1)];
    if (target) {
      const here = p.list[at].cells.findIndex(c => c.date === from);
      const days = target.cells.filter(c => c.day);
      const same = target.cells[Math.min(here, target.cells.length - 1)];
      to = same && same.day ? same.date : (here < target.cells.length / 2 ? days[0] : days[days.length - 1]).date;
    }
  }
  if (to === null) return;
  e.preventDefault();
  if (index().days.has(to)) select(to, true);
}

function goPage(key) {
  const { p } = ensureState();
  const page = p.list.find(x => x.key === key);
  if (!page) return;
  cal.page = key;
  const days = page.cells.filter(c => c.day);
  cal.selected = days.some(c => c.date === S.grid.today) ? S.grid.today : days[0].date;
  refresh('cal');
}

// ---------- the home calendar ----------

/**
 * Where now is in the seven clean days (after sunset, the day that begins tonight), from the calendar's events:
 * { day: 1..7, total: 7 } on a clean day, otherwise null.
 */
export function cleanProgress() {
  if (!S.grid) return null;
  const i = index();
  // after sunset the Hebrew day that begins tonight is the one the status line speaks of
  const date = S.today && S.today.part === 'night' ? addDays(S.grid.today, 1) : S.grid.today;
  const e = (i.starting.get(date) || []).find(x => x.kind === 'clean_day');
  const n = e ? cleanDayNumber(e) : null;
  return n ? { day: n, total: 7 } : null;
}

/** The key under the month: one swatch per tint. */
function key() {
  const items = [
    ['period', 'Period'],
    ['niddah', cap1(t('{niddah}'))],
    ['hefsek', cap1(t('{hefsek}').split(' ')[0])],
    ['clean', S.terms === 'he' ? t('{clean_days}') : 'Clean day'],
    ['mikvah', S.terms === 'he' ? t('{mikvah_night}') : 'Mikvah night'],
    ['onah', cap1(t('{onah}'))],
    ['oz', cap1(t('{or_zarua}'))],
  ];
  return h(
    'ul',
    { class: 'cal-key', id: 'cal-legend', 'aria-label': 'Key' },
    h('li', { class: 'key-halves' }, h('span', { class: 'sw-pair', 'aria-hidden': 'true' }, h('span', {}, '☀'), h('span', {}, '☾')), 'Day · night'),
    items.map(([k, label]) => h('li', {}, h('span', { class: 'sw k-' + k, 'aria-hidden': 'true' }), label)),
  );
}

/** The month and its key. Call only when S.grid is set. */
export function homeCalendar() {
  return region('cal', () => {
    const { i, p } = ensureState();
    const mode = datesMode();
    const at = p.list.findIndex(x => x.key === cal.page);
    const page = p.list[at];
    const prev = p.list[at - 1];
    const next = p.list[at + 1];
    const onToday = p.of.get(S.grid.today) === cal.page;
    const said = notice('day');
    return h(
      'div',
      { class: 'cal-wrap' },
      h(
        'div',
        { class: 'cal-main' },
        h(
          'div',
          { class: 'month-nav' },
          button({ label: 'Previous month', icon: 'chevron-left', iconOnly: true, disabled: !prev, attrs: { id: 'cal-prev' }, onclick: () => goPage(prev.key) }),
          h(
            'div',
            { class: 'month-title' },
            h('h2', { id: 'cal-title', 'aria-live': 'polite', lang: mode === 'hebrew' && S.terms === 'he' ? 'he' : null }, page.title),
            page.sub ? h('p', { class: 'month-sub', id: 'cal-sub' }, page.sub) : null,
          ),
          button({ label: 'Next month', icon: 'chevron-right', iconOnly: true, disabled: !next, attrs: { id: 'cal-next' }, onclick: () => goPage(next.key) }),
          h('div', { class: 'today-slot' }, onToday ? null : button({ label: 'Today', size: 'sm', attrs: { id: 'cal-today' }, onclick: () => select(S.grid.today, true) })),
        ),
        monthGrid(i, page, mode),
        said ? h('div', { class: 'cal-said', id: 'cal-said' }, said) : null,
        key(),
      ),
    );
  });
}
