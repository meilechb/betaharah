/* Shared texts: what people chose to send when the texting seemed not to understand them. Words only, no number or account. */
import { alert, button, card, confirmDialog, emptyState, h, skeleton, tag } from '/app/lib.js';
import { call, date, render, run } from '../state.js';

let data = null;
let error = '';

export async function loadShared(force) {
  if (data && !force) return;
  error = '';
  try {
    data = (await call('GET', '/api/admin/shared')).shared;
  } catch (err) {
    error = err.message || 'Could not load the shared texts.';
  }
  render();
}

async function remove(id, btn) {
  const ok = await confirmDialog({ title: 'Delete these texts?', body: 'They are gone for good once deleted.', confirmLabel: 'Delete', danger: true });
  if (!ok) return;
  run(
    () => call('DELETE', '/api/admin/shared/' + encodeURIComponent(id)),
    r => {
      data = r.shared;
      render();
    },
    btn,
  );
}

function conversation(set) {
  return card(
    {
      title: 'Shared ' + date(set.day),
      icon: 'message',
      headerAction: button({ label: 'Delete', variant: 'danger', onclick: ev => remove(set.id, ev.currentTarget) }),
    },
    h(
      'ol',
      { class: 'shared-lines' },
      set.lines.map(l => h('li', { class: 'shared-line ' + l.dir }, tag(l.dir === 'in' ? 'They sent' : 'Betaharah', l.dir === 'in' ? 'info' : null), ' ', h('span', { style: 'white-space: pre-wrap' }, l.text))),
    ),
  );
}

export function sharedPage() {
  if (error) return [alert({ kind: 'bad', role: 'alert' }, error), button({ label: 'Try again', onclick: () => loadShared(true) })];
  if (!data) return [skeleton({ lines: 6 })];
  const intro = alert(
    { kind: 'info' },
    'When a new phone seems stuck (two texts in a row not understood, or the same text three times), it is asked at most once a month whether to share its last texts. Links, long numbers and email addresses are taken out, and nothing names the person, the phone or the account. Turn the question off under Site settings.',
  );
  if (data.length === 0) return [intro, emptyState({ icon: 'message', title: 'Nothing shared yet', body: 'Texts people choose to share show up here.' })];
  return [intro, ...data.map(conversation)];
}
