/*
 * Settings: merging another account into this one (#settings/merge).
 *
 * Opened when adding a phone, or signing in with Google, proves a phone or
 * Google account that belongs to another account (see src/app/merge.ts). The
 * server's offer is a short-lived ticket; this view shows both accounts side
 * by side, asks whose dates and settings to keep (and, when needed, which
 * phones or Google account to leave out), and merges. It is not in the list
 * of sections: there is nothing to see here without an offer.
 */
import { alert, api, button, confirmDialog, h, linkButton, pretty, radioGroup, checkRow } from '../../lib.js';
import { render } from '../../store.js';
import { attempt } from '../shared.js';
import { open, replace } from './route.js';
import { blockRow, group, infoRow, save } from './ui.js';

const fresh = () => ({ token: null, preview: null, loading: false, error: '', keep: null, settingsFrom: 'this', drop: new Set(), googleFrom: null, submitError: '' });
let m = fresh();

/** Keeps an offer to be shown when the merge view opens (from /app/?merge=... after Google sign-in). */
export function setMergeToken(token) {
  m = { ...fresh(), token };
}

/** Whether an offer to merge is waiting to be answered (the guided setup steps aside for it). */
export const mergePending = () => m.token !== null;

/** Opens the merge view for an offer (from adding a phone in Settings). */
export function startMerge(token) {
  setMergeToken(token);
  open('merge');
}

function load() {
  if (!m.token || m.preview || m.loading) return;
  m.loading = true;
  attempt(() => api('GET', '/api/merge?token=' + encodeURIComponent(m.token)), {
    done: r => {
      m.loading = false;
      m.preview = r;
      render();
    },
    fail: message => {
      m.loading = false;
      m.error = message;
      render();
    },
  });
}

/** "12 entries, 3 Mar 2025 to 22 Nov 2026" */
function entriesText(a) {
  if (!a.entries) return 'No dates recorded';
  const d = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const n = a.entries === 1 ? '1 entry' : a.entries + ' entries';
  return a.firstEntry === a.lastEntry ? n + ', ' + d(a.firstEntry) : n + ', ' + d(a.firstEntry) + ' to ' + d(a.lastEntry);
}

function signInsText(a) {
  const ways = a.phones.map(p => pretty(p.number) + (p.name ? ' (' + p.name + ')' : ''));
  if (a.googleEmail) ways.push('Google: ' + a.googleEmail);
  return ways.length ? ways.join(', ') : 'None';
}

function accountGroup(title, id, a) {
  return group(
    { title, id },
    infoRow({ title: 'Signs in with', summary: signInsText(a) }),
    infoRow({ title: 'Dates', summary: entriesText(a) }),
    infoRow({ title: 'Location', summary: a.place || 'Not set' }),
    infoRow({ title: 'Customs', summary: a.customsSaved ? 'Saved' : 'Not saved yet' }),
    infoRow({ title: 'Google Calendar', summary: a.googleCalendar ? 'Connected' : 'Not connected' }),
    infoRow({ title: 'Calendar link', summary: a.calendarLink ? 'Made' : 'None' }),
  );
}

function allPhones(p) {
  return [...p.this.phones, ...p.other.phones];
}

function merge(btn) {
  const p = m.preview;
  m.submitError = '';
  if (!m.keep) {
    m.submitError = 'Choose whose dates to keep.';
    render();
    return;
  }
  const keptPhones = allPhones(p).filter(x => !m.drop.has(x.number)).length;
  if (keptPhones > p.maxPhones) {
    m.submitError = 'Leave out ' + (keptPhones - p.maxPhones) + ' more phone' + (keptPhones - p.maxPhones === 1 ? '' : 's') + '. An account can have at most ' + p.maxPhones + '.';
    render();
    return;
  }
  if (p.this.googleEmail && p.other.googleEmail && !m.googleFrom) {
    m.submitError = 'Choose which Google account to keep.';
    render();
    return;
  }
  confirmDialog({
    title: 'Merge the accounts?',
    body: 'Everything you chose to keep moves to this account, and the other account is then deleted. This cannot be undone.',
    confirmLabel: 'Merge accounts',
    danger: true,
  }).then(ok => {
    if (!ok) return;
    const body = { token: m.token, keep: m.keep, settingsFrom: m.keep === 'both' ? m.settingsFrom : m.keep, dropPhones: [...m.drop], googleFrom: m.googleFrom };
    attempt(() => api('POST', '/api/merge', body), {
      button: btn,
      done: r => {
        m = fresh();
        save('phones', () => Promise.resolve(r), { message: 'The accounts are merged' }).then(() => replace('phones'));
      },
      fail: message => {
        m.submitError = message;
        render();
      },
    });
  });
}

function choices(p) {
  const both = p.this.entries > 0 && p.other.entries > 0;
  const phones = allPhones(p);
  const tooMany = phones.length > p.maxPhones;
  return [
    group(
      { title: 'What to keep', id: 'merge-keep' },
      blockRow(
        radioGroup({
          legend: 'Dates, settings and customs',
          name: 'merge-keep',
          value: m.keep,
          options: [
            { value: 'this', label: 'This account’s', help: entriesText(p.this) },
            { value: 'other', label: 'The other account’s', help: entriesText(p.other) },
            both ? { value: 'both', label: 'Both accounts’ dates together', help: 'An entry that is in both is kept once. Check the dates afterwards.' } : null,
          ].filter(Boolean),
          onchange: v => {
            m.keep = v;
            m.submitError = '';
            render();
          },
        }),
        m.keep === 'both'
          ? radioGroup({
              legend: 'Settings and customs from',
              name: 'merge-settings',
              value: m.settingsFrom,
              options: [
                { value: 'this', label: 'This account' },
                { value: 'other', label: 'The other account' },
              ],
              onchange: v => {
                m.settingsFrom = v;
                m.submitError = '';
                render();
              },
            })
          : null,
      ),
    ),
    tooMany
      ? group(
          { title: 'Phones', id: 'merge-phones', intro: 'Together the accounts have ' + phones.length + ' phones. An account can have at most ' + p.maxPhones + '. Untick the ones to leave out; they will no longer sign in or get texts.' },
          blockRow(
            phones.map(x =>
              checkRow({
                id: 'merge-phone-' + x.number.replace(/\D/g, ''),
                label: pretty(x.number) + (x.name ? ' (' + x.name + ')' : ''),
                help: x.number === p.signedInWith ? 'You are signed in with it, so it stays.' : null,
                checked: !m.drop.has(x.number),
                disabled: x.number === p.signedInWith,
                onchange: e => {
                  if (e.target.checked) m.drop.delete(x.number);
                  else m.drop.add(x.number);
                },
              }),
            ),
          ),
        )
      : null,
    p.this.googleEmail && p.other.googleEmail
      ? group(
          { title: 'Google sign-in', id: 'merge-google', intro: 'An account signs in with one Google account. The other stops signing in here.' },
          blockRow(
            radioGroup({
              legend: 'Google account to keep',
              name: 'merge-google',
              value: m.googleFrom,
              options: [
                { value: 'this', label: p.this.googleEmail },
                { value: 'other', label: p.other.googleEmail },
              ],
              onchange: v => {
                m.googleFrom = v;
                m.submitError = '';
                render();
              },
            }),
          ),
        )
      : null,
    group(
      { title: 'Merge', id: 'merge-go' },
      blockRow(
        h('p', { class: 'help' }, 'The phones and Google sign-in of both accounts move here. Phones from the other account sign in again once. The other account is deleted.'),
        h(
          'div',
          { class: 'actions' },
          linkButton({ href: '/api/merge/export?token=' + encodeURIComponent(m.token), download: 'betaharah-other-account.json', label: 'Download the other account’s data', icon: 'download', attrs: { id: 'merge-export' } }),
        ),
        m.submitError ? alert({ kind: 'bad', role: 'alert' }, m.submitError) : null,
        h('div', { class: 'actions' }, button({ label: 'Merge accounts', variant: 'primary', attrs: { id: 'merge-confirm' }, onclick: e => merge(e.currentTarget) })),
      ),
    ),
  ];
}

function view() {
  load();
  const p = m.preview;
  let body;
  if (!m.token) body = [alert({ kind: 'info' }, 'There is nothing to merge. To merge another account into this one, add its phone in Phones, or its Google account in Sign-in.')];
  else if (m.error) body = [alert({ kind: 'bad', role: 'alert' }, m.error)];
  else if (!p) body = [h('p', { class: 'help' }, 'Loading…')];
  else body = [h('div', { class: 'st-two' }, accountGroup('This account', 'merge-this', p.this), accountGroup('The other account', 'merge-other', p.other)), ...choices(p)];
  return {
    title: 'Merge accounts',
    parent: '',
    lead: p ? 'You proved that the other account is yours. Choose what to keep, and the two become one account.' : null,
    body,
  };
}

export const mergeSection = {
  id: 'merge',
  title: 'Merge accounts',
  icon: 'user',
  summary: () => '',
  flag: () => null,
  view,
};
