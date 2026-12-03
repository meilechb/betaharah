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
 * Under the month: a key of the tints. Beside it on a wide screen (under
 * it on a phone): the chosen day, with a card for its day and one for its
 * night; and Now, the server's headline and detail.
 *
 * The header holds a switch, Calendar | Timeline (kept in this browser). The
 * timeline lists the days that matter from the start of the current period:
 * each row the date (civil at the left, Hebrew at the right), its day and its
 * night, with the same tints, words and times; a stretch with nothing in it
 * is one line with its dates. A row of today or earlier opens the log dialog.
 *
 * Choosing today or an earlier day opens the log dialog for it (logdialog.js);
 * a later day opens nothing. Arrow keys move between days, across months.
 */
import { button, h } from '../lib.js';
import { S, go, render, t } from '../store.js';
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
const cal = { page: null, selected: null, grid: null, mode: null, view: savedView() };

/** Calendar or Timeline, as this browser last had it. */
function savedView() {
  try {
    return localStorage.getItem('betaharah.view') === 'timeline' ? 'timeline' : 'calendar';
  } catch (e) {
    return 'calendar';
  }
}
function setView(view) {
  cal.view = view;
  try {
    localStorage.setItem('betaharah.view', view);
  } catch (e) {
    /* not kept: it only remembers the choice */
  }
  render();
  document.getElementById('view-' + view)?.focus();
}

/**
 * The months the calendar pages by, as chosen on the calendar (kept in this
 * browser); until one is chosen, the Dates setting. 'hebrew', or for English
 * months 'both' (the Hebrew day as well) or 'civil' (when the setting has the
 * civil day only).
 */
function monthsMode() {
  const setting = datesMode();
  let chosen = null;
  try {
    chosen = localStorage.getItem('betaharah.months');
  } catch (e) {
    chosen = null;
  }
  if (chosen === 'hebrew') return 'hebrew';
  if (chosen === 'civil') return setting === 'civil' ? 'civil' : 'both';
  return setting;
}
function setMonths(which) {
  try {
    localStorage.setItem('betaharah.months', which);
  } catch (e) {
    /* not kept: it only remembers the choice */
  }
  refresh('cal');
  document.getElementById('months-' + which)?.focus();
}
/** Hebrew | English months. */
function monthsSwitch() {
  const now = monthsMode() === 'hebrew' ? 'hebrew' : 'civil';
  const item = (which, label) => h('button', { type: 'button', id: 'months-' + which, class: 'view-opt', 'aria-pressed': String(now === which), onclick: () => setMonths(which) }, label);
  return h('div', { class: 'view-switch months-switch', role: 'group', 'aria-label': 'Months' }, item('hebrew', 'Hebrew'), item('civil', 'English'));
}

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
  const mode = monthsMode();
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
/** An onah's letters on a phone: B onah beinonis, Ch vest hachodesh, Hf vest haflagah. */
const ONAH_GLYPH = { beinonis: 'B', hachodesh: 'Ch', haflagah: 'Hf', בינונית: 'ב', החודש: 'ח', ההפלגה: 'ה' };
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
        put(e.startDate, 'day', { kind: 'hefsek', word: cap1(t('{hefsek}').split(' ')[0]) + (isDone(e) ? ' ✓' : ''), glyph: isDone(e) ? 'H✓' : 'H', projected: !isDone(e), when: !isDone(e) && e.end ? 'before ' + e.end : '' });
        break;
      case 'clean_day': {
        const n = cleanDayNumber(e);
        const m = { kind: 'clean', word: (he ? t('{clean_day}').split(' ').pop() : 'Clean') + ' ' + n, glyph: String(n), projected: Boolean(e.projected) };
        put(e.startDate, 'day', m);
        put(addDays(e.startDate, -1), 'night', m);
        break;
      }
      case 'mikvah':
        put(e.startDate, 'night', { kind: 'mikvah', word: he ? t('{mikvah_night}') : 'Mikvah', glyph: 'M', projected: Boolean(e.projected), when: e.start ? 'after ' + e.start : '' });
        break;
      case 'onah': {
        // which onah, by its full name in the chosen form of the terms: "Onah beinonis" or "עונה בינונית"
        const names = e.onahs || [];
        const short = names.map(n => n.split(' ').pop());
        const full = names.map(cap1);
        const oz = cap1(t('{or_zarua}'));
        const word = e.light ? oz + (full.length ? '\n' + full.join('\n') : '') : full.length ? full.join('\n') : cap1(t('{onah}'));
        const long = e.light ? oz + (names.length ? (S.terms === 'he' ? ': ' : ' of ') + names.join(', ') : '') : names.length ? cap1(names.join(', ')) : cap1(t('{onah}'));
        const glyph = e.light ? 'OZ' : short.length ? ONAH_GLYPH[short[0]] || short[0].charAt(0) : night ? '☾' : '☀';
        put(e.startDate, night ? 'night' : 'day', { kind: e.light ? 'oz' : 'onah', word, long, glyph: glyph + (!e.light && short.length > 1 ? '+' : ''), projected: false, when: e.start && e.end ? e.start + ' – ' + e.end : '' });
        break;
      }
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
    { class: 'half h-' + side + ' k-' + kind + (m && m.projected ? ' projected' : '') + (m && m.word.includes('\n') ? ' many' : '') + (now ? ' now' : ''), 'aria-hidden': 'true' },
    m ? h('span', { class: 'hw' }, m.word) : null,
    m ? h('span', { class: 'hg' }, m.glyph) : null,
  );
}

/** One day of the month; other: a day of the month before or after, shown to fill its week. */
function dayCell(i, date, day, mode, other) {
  const nowHalf = S.today && S.today.part === 'night' ? 'night' : 'day';
  const events = i.starting.get(date) || [];
  const halves = i.halves.get(date) || { day: null, night: null };
  const isToday = date === S.grid.today;
  const future = date > S.grid.today;
  const niddah = i.niddah.has(date);
  const selected = date === cal.selected;
  return h(
    'td',
    { class: other ? 'other' : null },
    h(
      'button',
      {
        type: 'button',
        id: 'day-' + date,
        class: 'day' + (other ? ' other' : '') + (day.rest ? ' rest' : '') + (isToday ? ' today' : '') + (selected ? ' selected' : '') + (future ? ' future' : '') + (niddah ? ' niddah' : ''),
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
      niddah && !halves.day && !halves.night
        ? h('span', { class: 'halves' }, h('span', { class: 'half whole k-niddah' + (isToday ? ' now' : ''), 'aria-hidden': 'true' }))
        : h('span', { class: 'halves' }, half('day', halves.day, niddah, isToday && nowHalf === 'day'), half('night', halves.night, niddah, isToday && nowHalf === 'night')),
    ),
  );
}

/** A day before or after the month, to fill its week: the day itself when the grid has it, otherwise an empty square. */
function otherCell(i, date, mode) {
  const day = i.days.get(date);
  return day ? dayCell(i, date, day, mode, true) : h('td', { class: 'pad' });
}

function monthGrid(i, page, mode) {
  const cells = [];
  const first = page.cells[0].date;
  const last = page.cells[page.cells.length - 1].date;
  for (let k = weekdayOf(first); k > 0; k--) cells.push(otherCell(i, addDays(first, -k), mode));
  for (const { date, day } of page.cells) {
    if (!day) {
      cells.push(h('td', { class: 'out' }, h('span', { class: 'day none', 'aria-hidden': 'true' })));
      continue;
    }
    cells.push(dayCell(i, date, day, mode, false));
  }
  for (let k = 1; cells.length % 7 !== 0; k++) cells.push(otherCell(i, addDays(last, k), mode));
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

/** Chooses a day (moves the focus there). stay: a day of the next or previous month shown on this page does not turn the page. */
function select(date, focus, stay) {
  const { i, p } = ensureState();
  if (!i.days.has(date)) return;
  cal.selected = date;
  if (!(stay && document.getElementById('day-' + date))) cal.page = p.of.get(date);
  refresh('cal');
  if (focus) focusId('day-' + date);
}

/** A day was tapped: it is chosen, and today or an earlier day opens the log dialog for it. */
function choose(date) {
  select(date, true, true);
  if (date <= S.grid.today) openLog({ date, opener: 'day-' + date });
}

/** Shows a day on the calendar (from "Coming up"). */
export async function showDate(date) {
  if (!S.grid) return;
  const { i, p } = ensureState();
  if (!i.days.has(date)) return;
  cal.selected = date;
  cal.page = p.of.get(date);
  cal.view = 'calendar';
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
    ['onah', cap1(t('{onah}')) + (S.terms === 'he' ? ': ב בינונית · ח החודש · ה ההפלגה' : ': B beinonis · Ch hachodesh · Hf haflagah')],
    ['oz', cap1(t('{or_zarua}'))],
  ];
  return h(
    'ul',
    { class: 'cal-key', id: 'cal-legend', 'aria-label': 'Key' },
    h('li', { class: 'key-halves' }, h('span', { class: 'key-short' }, 'Left: day · right: night'), h('span', { class: 'key-long' }, 'Left half: the day · right half: the night that begins that evening')),
    items.map(([k, label]) => h('li', {}, h('span', { class: 'sw k-' + k, 'aria-hidden': 'true' }), label)),
    h('li', {}, h('span', { class: 'sw sw-today', 'aria-hidden': 'true' }), 'Today'),
  );
}

// ---------- the timeline ----------

/** "Tue, Dec 1". */
const rowDate = date => fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' });

/** One half in the timeline: its tint, its word and its time. */
function cell(side, m, niddah, now) {
  const kind = m ? m.kind : niddah ? 'niddah' : 'none';
  return h(
    'span',
    { class: 'tl-half h-' + side + ' k-' + kind + (m && m.projected ? ' projected' : '') + (now ? ' now' : '') },
    m ? h('span', { class: 'tl-word' }, (side === 'day' ? '☀ ' : '☾ ') + (m.long || m.word)) : niddah ? h('span', { class: 'tl-word' }, cap1(t('{niddah}'))) : null,
    m && m.when ? h('span', { class: 'tl-when' }, m.when) : null,
  );
}

/**
 * The days that matter, from the start of the current period (or today)
 * to the end of what the calendar works out: each with its day and its
 * night; a stretch with nothing in it is one line with its dates.
 */
function timeline(i) {
  const today = S.grid.today;
  const days = S.grid.days;
  const lastFlow = S.grid.events.filter(e => e.kind === 'flow' && e.startDate <= today).pop();
  const from = lastFlow ? lastFlow.startDate : today;
  const nowHalf = S.today && S.today.part === 'night' ? 'night' : 'day';
  const rows = [];
  let quiet = null;
  const flush = () => {
    if (!quiet) return;
    const [a, b] = quiet;
    rows.push(h('li', { class: 'tl-quiet' }, a === b ? rowDate(a) : rowDate(a) + ' – ' + rowDate(b)));
    quiet = null;
  };
  for (const day of days) {
    const date = day.date;
    if (date < from) continue;
    const halves = i.halves.get(date) || { day: null, night: null };
    const niddah = i.niddah.has(date);
    const isToday = date === today;
    if (!halves.day && !halves.night && !niddah && !isToday) {
      quiet = quiet ? [quiet[0], date] : [date, date];
      continue;
    }
    flush();
    const past = date <= today;
    rows.push(
      h(
        'li',
        {},
        h(
          'button',
          {
            type: 'button',
            class: 'tl-row' + (isToday ? ' today' : '') + (past ? '' : ' future'),
            id: 'tl-' + date,
            'aria-haspopup': past ? 'dialog' : null,
            'aria-current': isToday ? 'date' : null,
            'aria-label': dayLabel(date, day, i.starting.get(date) || [], niddah),
            onclick: () => {
              if (past) openLog({ date, opener: 'tl-' + date });
            },
          },
          h('span', { class: 'tl-date' }, h('span', { class: 'tl-civil' }, rowDate(date)), h('span', { class: 'tl-heb', lang: 'he' }, hebrewDayLetters(day) + ' ' + hebrewMonthLetters(day))),
          cell('day', halves.day, niddah, isToday && nowHalf === 'day'),
          cell('night', halves.night, niddah, isToday && nowHalf === 'night'),
        ),
      ),
    );
  }
  // a quiet stretch at the end runs only to where the calendar stops: it is not shown
  return h('ol', { class: 'timeline', id: 'timeline', 'aria-label': 'Timeline' }, rows);
}

/** Calendar or Timeline (in the header, on the home page). */
export function viewSwitch() {
  const item = (view, label) => h('button', { type: 'button', id: 'view-' + view, class: 'view-opt', 'aria-pressed': String(cal.view === view), onclick: () => setView(view) }, label);
  return h('div', { class: 'view-switch', role: 'group', 'aria-label': 'View' }, item('calendar', 'Calendar'), item('timeline', 'Timeline'));
}

/** "Sunday, Dec 20". */
const longDate = date => fmtDate(date, { weekday: 'long', month: 'short', day: 'numeric' });

/** The chosen day: its dates, and a card for its day and one for its night. */
function chosenDay(i) {
  const date = cal.selected;
  const day = i.days.get(date);
  if (!day) return null;
  const halves = i.halves.get(date) || { day: null, night: null };
  const niddah = i.niddah.has(date);
  const card = (side, m) => {
    const kind = m ? m.kind : niddah ? 'niddah' : 'none';
    const times = side === 'day' ? (day.sunrise && day.sunset ? day.sunrise + ' – ' + day.sunset : '') : day.sunset ? 'from ' + day.sunset : '';
    const what = m ? (m.long || m.word) + (m.when ? ', ' + m.when : '') : niddah ? cap1(t('{niddah}')) : 'Nothing';
    return h(
      'div',
      { class: 'sel-card k-' + kind + (m && m.projected ? ' projected' : ''), id: 'sel-' + side },
      h('p', { class: 'sel-when' }, (side === 'day' ? '☀ Day' : '☾ Night') + (times ? ' · ' + times : '')),
      h('p', { class: 'sel-what' }, what),
    );
  };
  return h(
    'section',
    { class: 'side-card sel-day', id: 'chosen-day', 'aria-labelledby': 'sel-title' },
    h(
      'div',
      { class: 'sel-head' },
      h('h2', { id: 'sel-title' }, longDate(date)),
      h('span', { class: 'sel-heb', lang: 'he', dir: 'rtl' }, hebrewDayLetters(day) + ' ' + hebrewMonthLetters(day)),
    ),
    h('div', { class: 'sel-cards' }, card('day', halves.day), card('night', halves.night)),
  );
}

/** Now: the server's headline and its detail. */
function nowCard() {
  if (!S.status) return null;
  const prog = cleanProgress();
  return h(
    'section',
    { class: 'side-card now-card status-line' + (prog ? ' in-clean' : ''), id: 'status-line', 'aria-label': 'Now' },
    h('p', { class: 'now-eyebrow' }, 'Now'),
    h('p', { class: 'status-text' }, h('span', { class: 'headline', id: 'status-headline' }, S.status.headline), S.status.detail ? h('span', { class: 'detail', id: 'status-detail' }, S.status.detail) : null),
  );
}

/** The month and its key, or the timeline; beside it (below it on a phone) the chosen day and now. Call only when S.grid is set. */
export function homeCalendar() {
  return region('cal', () => {
    const { i, p } = ensureState();
    const said = notice('day');
    const aside = h('aside', { class: 'cal-side', 'aria-label': 'The chosen day' }, nowCard(), cal.view === 'timeline' ? null : chosenDay(i));
    if (cal.view === 'timeline') {
      return h('div', { class: 'cal-wrap' }, h('div', { class: 'cal-main tl-main' }, said ? h('div', { class: 'cal-said', id: 'cal-said' }, said) : null, timeline(i)), aside);
    }
    const mode = monthsMode();
    const at = p.list.findIndex(x => x.key === cal.page);
    const page = p.list[at];
    const prev = p.list[at - 1];
    const next = p.list[at + 1];
    const onToday = p.of.get(S.grid.today) === cal.page;
    return h(
      'div',
      { class: 'cal-wrap' },
      h(
        'section',
        { class: 'cal-main', 'aria-labelledby': 'cal-title' },
        h(
          'div',
          { class: 'month-nav' },
          h(
            'div',
            { class: 'month-title' },
            h('h2', { id: 'cal-title', 'aria-live': 'polite', lang: mode === 'hebrew' && S.terms === 'he' ? 'he' : null }, page.title),
            page.sub ? h('p', { class: 'month-sub', id: 'cal-sub' }, page.sub) : null,
          ),
          h('div', { class: 'today-slot' }, monthsSwitch(), onToday ? null : h('button', { type: 'button', class: 'cal-btn', id: 'cal-today', onclick: () => select(S.grid.today, true) }, 'Today')),
          button({ label: 'Previous month', icon: 'chevron-left', iconOnly: true, disabled: !prev, className: 'cal-arrow', attrs: { id: 'cal-prev' }, onclick: () => goPage(prev.key) }),
          button({ label: 'Next month', icon: 'chevron-right', iconOnly: true, disabled: !next, className: 'cal-arrow', attrs: { id: 'cal-next' }, onclick: () => goPage(next.key) }),
        ),
        monthGrid(i, page, mode),
        said ? h('div', { class: 'cal-said', id: 'cal-said' }, said) : null,
        key(),
      ),
      aside,
    );
  });
}
