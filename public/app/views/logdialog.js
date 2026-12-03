/*
 * The log dialog: what is recorded on the date (each with Delete), what can
 * be logged, a date and a time, the date's sunrise (when the day begins)
 * and sunset, and Save.
 *
 * Opened by the header's Log button or by choosing today or an earlier day
 * on the calendar. Every option is offered on every date; the date decides
 * their order, and the likeliest is first in bold: the hefsek taharah from
 * the first day it can be done until it is logged; a period on a day an onah
 * falls. Nothing is chosen until it is tapped: every row is the same plain
 * tint until then, and the chosen one takes its colour. Mikvah night is
 * never logged: it follows from the hefsek taharah and the seven clean days.
 *
 * A sheet along the bottom on a phone, a small window on a wide screen
 * (a native modal <dialog>, outside the page's root). Save records the entry
 * (POST /api/entries); the dialog closes and the server's sentence, with
 * Undo, is shown under the month. Delete (DELETE /api/entries/:id) asks once,
 * in the row, and the dialog stays open.
 */
import { api, h, icon } from '../lib.js';
import { S, t, adopt, render as redrawPage } from '../store.js';
import { addDays, dayTimes, fmtDate } from './shared.js';
import { isDone, isNight } from './marks.js';
import { announce } from './record.js';

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const TIMED = new Set(['flow', 'stain', 'broken']);

function label(kind) {
  switch (kind) {
    case 'flow':
      return 'Period';
    case 'stain':
      return cap(t('{stain}'));
    case 'hefsek':
      return cap(t('{hefsek}').split(' ')[0]);
    case 'broken':
      return cap(t('{bedikah}')) + ' not clean';
    default:
      return kind;
  }
}

function glyph(kind) {
  if (kind === 'flow') {
    const svg = icon('droplet');
    svg.classList.add('filled');
    return svg;
  }
  if (kind === 'stain') return icon('droplet');
  if (kind === 'hefsek') return icon('check');
  return icon('close');
}

/** The household's date and clock time now: { date: 'YYYY-MM-DD', time: 'HH:MM' }. */
function nowLocal() {
  const date = S.grid ? S.grid.today : new Date().toISOString().slice(0, 10);
  let time = '';
  try {
    time = new Intl.DateTimeFormat('en-GB', { timeZone: S.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  } catch (e) {
    time = new Date().toTimeString().slice(0, 5);
  }
  return { date, time };
}

/**
 * What a date can have, the likeliest first: { kinds, likely }.
 * all: every option (the header's button), in the same order.
 */
export function optionsFor(date, all) {
  const events = S.grid ? S.grid.events : [];
  const flow = events.filter(e => e.kind === 'flow' && e.startDate <= date).pop();
  const niddah = Boolean(flow) && !events.some(e => e.kind === 'mikvah' && e.startDate >= flow.startDate && e.startDate < date);
  const hefsekDone = Boolean(flow) && events.some(e => e.kind === 'hefsek' && isDone(e) && e.startDate >= flow.startDate);
  const wait = Number(S.halachic && S.halachic.settings && S.halachic.settings.minWaitDays) || 5;
  const earliest = flow ? addDays(flow.startDate, wait - 1 + (isNight(flow) ? 1 : 0)) : null;
  const clean = events.some(e => e.kind === 'clean_day' && e.startDate === date);
  const onah = events.some(e => e.kind === 'onah' && (e.startDate === date || e.endDate === date));
  // every option is always offered; the day only decides which comes first, and which is bold
  let order;
  let likely = null;
  if (niddah && !hefsekDone && earliest && date >= earliest) {
    order = ['hefsek', 'stain', 'flow', 'broken'];
    likely = 'hefsek';
  } else if (niddah && !hefsekDone) order = ['flow', 'stain', 'hefsek', 'broken'];
  else if (clean) order = ['broken', 'stain', 'flow', 'hefsek'];
  else if (onah) {
    order = ['flow', 'stain', 'hefsek', 'broken'];
    likely = 'flow';
  } else order = ['flow', 'stain', 'hefsek', 'broken'];
  if (all) order = [...new Set([...(likely ? [likely] : []), 'flow', 'stain', 'hefsek', 'broken'])];
  return { kinds: order, likely };
}

// ---------- the dialog ----------

let st = null;

function draw() {
  const dlg = document.getElementById('log-dialog');
  if (!dlg) return;
  const body = dlg.querySelector('.log-body');
  body.replaceChildren(...content());
}

function choose(kind) {
  st.kind = kind;
  st.error = '';
  draw();
  document.getElementById('log-opt-' + kind)?.focus();
}

/** What is recorded on the dialog's date, each with Delete (asked once, in the row). */
function recordedList() {
  const list = (S.entries || []).filter(e => e.date === st.date && e.kind !== 'mikvah');
  if (!list.length) return null;
  return h(
    'ul',
    { class: 'log-recorded', id: 'log-recorded', 'aria-label': 'Recorded' },
    list.map(e => {
      const asking = st.del === e.id;
      const part = e.part === 'night' ? ' ☾' : e.part === 'day' ? ' ☀' : '';
      return h(
        'li',
        { class: 'log-rec k-' + e.kind + (asking ? ' asking' : '') },
        h('span', { class: 'log-ic', 'aria-hidden': 'true' }, glyph(e.kind)),
        h('span', { class: 'log-rec-what' }, asking ? 'Delete ' + label(e.kind).toLowerCase() + '?' : label(e.kind) + part),
        asking
          ? h(
              'span',
              { class: 'log-rec-acts' },
              h('button', { type: 'button', class: 'log-rec-yes', id: 'log-del-yes', onclick: ev => remove(e, ev.currentTarget) }, 'Delete'),
              h('button', { type: 'button', class: 'log-rec-no', id: 'log-del-no', onclick: () => ((st.del = null), draw(), document.getElementById('log-del-' + e.id)?.focus()) }, 'Keep'),
            )
          : h(
              'button',
              { type: 'button', class: 'log-rec-del', id: 'log-del-' + e.id, 'aria-label': 'Delete ' + label(e.kind).toLowerCase(), onclick: () => ((st.del = e.id), draw(), document.getElementById('log-del-no')?.focus()) },
              icon('trash'),
            ),
      );
    }),
  );
}

async function remove(e, btn) {
  if (btn) btn.disabled = true;
  try {
    const result = await api('DELETE', '/api/entries/' + encodeURIComponent(e.id));
    if (result && result.state) adopt(result.state);
    st.del = null;
    st.message = '';
    draw();
    redrawPage();
    (document.querySelector('#log-recorded .log-rec-del') || document.getElementById('log-opt-' + (st.likely || st.kinds[0])))?.focus();
  } catch (err) {
    st.del = null;
    st.message = (err && err.message) || 'Could not delete.';
    draw();
  }
}

/** '19:40' -> '7:40 PM'. */
function clock(time) {
  if (!time) return '';
  const [hh, mm] = time.split(':').map(Number);
  return (hh % 12 || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (hh < 12 ? 'AM' : 'PM');
}

/** A native picker under the words it shows: a tap anywhere on the field opens it. */
function openPicker(e) {
  try {
    if (e.target.showPicker) e.target.showPicker();
  } catch (err) {
    /* the browser opens its own */
  }
}

function content() {
  const today = nowLocal().date;
  const options = h(
    'div',
    { class: 'log-options', role: 'radiogroup', 'aria-label': 'What to log' },
    st.kinds.map(kind =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          id: 'log-opt-' + kind,
          class: 'log-opt k-' + kind + (kind === st.likely ? ' likely' : '') + (kind === st.kind ? ' on' : ''),
          'aria-checked': String(kind === st.kind),
          onclick: () => choose(kind),
          onkeydown: e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const at = st.kinds.indexOf(kind);
            const next = st.kinds[(at + (e.key === 'ArrowDown' ? 1 : -1) + st.kinds.length) % st.kinds.length];
            document.getElementById('log-opt-' + next)?.focus();
          },
        },
        h('span', { class: 'log-ic', 'aria-hidden': 'true' }, glyph(kind)),
        h('span', {}, label(kind)),
      ),
    ),
  );
  const timeNeeded = st.kind ? TIMED.has(st.kind) : true;
  const when = h(
    'div',
    { class: 'log-when' },
    h(
      'label',
      { class: 'log-field log-date' },
      icon('calendar'),
      h('span', { class: 'visually-hidden' }, 'Date'),
      h('span', { class: 'log-shown', 'aria-hidden': 'true' }, st.date ? fmtDate(st.date, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Date'),
      h('input', {
        type: 'date',
        id: 'log-date',
        onclick: openPicker,
        value: st.date,
        max: today,
        min: S.grid ? S.grid.days[0].date : null,
        onchange: e => {
          st.date = e.target.value;
          if (!st.timeTouched) st.time = st.date === today ? nowLocal().time : '';
          draw();
          document.getElementById('log-date')?.focus();
        },
      }),
    ),
    h(
      'label',
      { class: 'log-field log-time' + (timeNeeded ? '' : ' off') + (st.error === 'time' ? ' invalid' : '') },
      h('span', { class: 'visually-hidden' }, 'Time'),
      h('span', { class: 'log-shown' + (st.time ? '' : ' empty'), id: 'log-time-shown', 'aria-hidden': 'true' }, st.time ? clock(st.time) : 'Time'),
      h('input', {
        type: 'time',
        id: 'log-time',
        onclick: openPicker,
        value: st.time,
        disabled: !timeNeeded,
        'aria-invalid': st.error === 'time' ? 'true' : null,
        oninput: e => {
          st.time = e.target.value;
          st.timeTouched = true;
          if (st.error === 'time') st.error = '';
          const shown = document.getElementById('log-time-shown');
          if (shown) {
            shown.textContent = st.time ? clock(st.time) : 'Time';
            shown.classList.toggle('empty', !st.time);
          }
        },
      }),
    ),
  );
  const said = st.message ? h('p', { class: 'log-error', role: 'alert', id: 'log-error' }, st.message) : null;
  const save = h('button', { type: 'submit', class: 'log-save', id: 'log-save' }, 'Save');
  return [recordedList(), options, when, dayTimes(st.date, 'log-times'), said, save].filter(Boolean);
}

async function submit(e) {
  e.preventDefault();
  const btn = document.getElementById('log-save');
  st.message = '';
  if (!st.kind) {
    st.message = 'Choose one.';
    draw();
    document.getElementById('log-opt-' + st.kinds[0])?.focus();
    return;
  }
  const body = { kind: st.kind };
  const now = nowLocal();
  if (TIMED.has(st.kind)) {
    if (!st.time) {
      st.error = 'time';
      draw();
      document.getElementById('log-time')?.focus();
      return;
    }
    if (st.date === now.date && !st.timeTouched) body.when = 'now';
    else {
      body.date = st.date;
      body.time = st.time;
    }
  } else body.date = st.date;
  if (btn) {
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
  }
  try {
    const result = await api('POST', '/api/entries', body);
    const dlg = document.getElementById('log-dialog');
    st.saved = true;
    if (dlg && dlg.open) dlg.close();
    announce(result, 'day');
  } catch (err) {
    st.message = (err && err.message) || 'Could not save.';
    draw();
    document.getElementById('log-error')?.focus();
  }
}

/**
 * Opens the dialog. o: { date, opener, all }.
 *   openLog({ all: true, opener: 'log-button' })        every option, today, now
 *   openLog({ date: '2026-11-26', opener: 'day-2026-11-26' })
 */
export function openLog(o) {
  const old = document.getElementById('log-dialog');
  if (old) old.remove();
  const now = nowLocal();
  const date = o.date || now.date;
  const { kinds, likely } = optionsFor(date, Boolean(o.all));
  st = { date, time: date === now.date ? now.time : '', timeTouched: false, kinds, likely, kind: null, error: '', message: '', saved: false };
  const dlg = h(
    'dialog',
    { class: 'log-dialog', id: 'log-dialog', 'aria-label': 'Log' },
    h('span', { class: 'log-grip', 'aria-hidden': 'true' }),
    h('form', {
      class: 'log-body',
      method: 'dialog',
      novalidate: true,
      tabindex: '-1',
      onsubmit: submit,
      // from the dialog itself, Down goes to the first option and Up to the last
      onkeydown: e => {
        if (e.target !== e.currentTarget || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
        e.preventDefault();
        document.getElementById('log-opt-' + st.kinds[e.key === 'ArrowDown' ? 0 : st.kinds.length - 1])?.focus();
      },
    }),
  );
  dlg.addEventListener('click', e => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    const saved = st && st.saved;
    if (!saved) {
      const el = o.opener ? document.getElementById(o.opener) : null;
      if (el) el.focus();
    }
  });
  document.body.append(dlg);
  draw();
  dlg.showModal();
  // nothing looks chosen until it is tapped: the focus starts on the dialog itself
  dlg.querySelector('.log-body')?.focus();
}
