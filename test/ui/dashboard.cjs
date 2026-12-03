// The signed-in dashboard in a real browser, on the operator's test account.
//
//   1. a .dev.vars file as described in test/ui-check.cjs (DASHBOARD_PASSWORD=local-test-password)
//   2. npx wrangler dev --port 8812 --persist-to <a new empty directory>
//   3. node test/ui/dashboard.cjs <directory for screenshots> http://127.0.0.1:8812
//
// Covers: the home screen (only the header, the status line, the month, the hint and Key), the
// month calendar (the three Dates settings, navigation, keyboard across a month boundary, events
// on the right days, the tinted niddah days), the Key, a day's popup (the menu by what is expected, record with one tap, Edit and Delete,
// Undo, a refusal in the full form, outside tap and Escape, inside the screen at 360 px), the menu (every entry,
// the way back to the calendar, Escape, the browser's Back), the alerts on "Coming up" with the
// count on Menu, the Log, Customs (edit, discard, the leave guard, save), the Settings page (its
// sections: settings.cjs), "Try a text", both forms of the terms, no sideways scrolling at 360 px;
// the Texting page and the home without a location; accounts signed in with Google or with no
// phone (state rewritten in the browser); Sign out in the menu; a failed load. Exits 0 when every
// step passed.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const base = process.argv[3] || 'http://127.0.0.1:8812';
const ADMIN_PASSWORD = 'local-test-password';
const H = { 'x-betaharah': '1' };

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/status of (40[0-9]|429)/.test(m.text())) errors.push('console: ' + m.text());
  });
  const step = async (name, fn) => {
    const before = errors.length;
    try {
      await fn();
      if (errors.length > before) throw new Error(errors.slice(before).join(' | '));
      console.log('ok  ', name);
    } catch (e) {
      console.log('FAIL', name, '-', e.message.split('\n')[0]);
      errors.push(name);
      await page.screenshot({ path: out + '/dash-fail-' + errors.length + '.png', fullPage: true }).catch(() => undefined);
    }
  };
  const noSideways = async label => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 1) throw new Error((label || 'the page') + ' is ' + wide + 'px wider than the screen');
  };
  const state = async () => (await (await page.request.get(base + '/api/state', { headers: H })).json()).state;
  const removeEntry = async id => {
    const r = await page.request.delete(base + '/api/entries/' + encodeURIComponent(id), { headers: H });
    if (!r.ok()) throw new Error('could not remove ' + id + ': ' + r.status());
  };
  const pageIs = id => page.waitForSelector('main.page-' + id);
  /** Opens a page from the menu. */
  const menuTo = async id => {
    await page.click('#menu-button');
    await page.waitForSelector('dialog#menu[open]');
    await page.click('dialog#menu #menu-' + id);
    await pageIs(id);
  };
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const monthName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const isNight = e => e.kind === 'mikvah' || e.startDate !== e.endDate || /\(night\)/.test(e.title);
  /** The days of the Hebrew month a date is in, as the grid has them. */
  const hebrewMonthOf = (s, date) => {
    const days = s.grid.days;
    let at = days.findIndex(d => d.date === date);
    let a = at;
    while (a > 0 && !days[a].monthStart) a -= 1;
    let b = at + 1;
    while (b < days.length && !days[b].monthStart) b += 1;
    return days.slice(a, b);
  };
  /** Closes the log dialog when it is open. */
  const closeLog = async () => {
    if (await page.locator('#log-dialog').count()) {
      await page.keyboard.press('Escape');
      await page.waitForSelector('#log-dialog', { state: 'detached' });
    }
  };
  /** Shows a date's month (with the previous and next buttons), closing the log dialog first. */
  const showMonthOf = async date => {
    await closeLog();
    for (let k = 0; k < 6 && !(await page.locator('#day-' + date).count()); k += 1) {
      const first = await page.$eval('table.month button.day', b => b.id.slice(4));
      await page.click(date < first ? '#cal-prev' : '#cal-next');
    }
  };
  /** Chooses a day: today or an earlier day opens the log dialog for it. */
  const openDay = async date => {
    await showMonthOf(date);
    await page.click('#day-' + date);
    await page.waitForSelector('#log-dialog[open]');
  };
  /** The log dialog inside the screen. */
  const logInside = async label => {
    await page.waitForFunction(() => {
      const el = document.getElementById('log-dialog');
      return el && el.getAnimations().every(a => a.playState !== 'running');
    });
    const r = await page.$eval('#log-dialog', el => {
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: window.innerWidth, h: window.innerHeight };
    });
    if (r.left < 0 || r.right > r.w + 1 || r.top < 0 || r.bottom > r.h + 1) throw new Error((label || 'the log dialog') + ' is outside the screen: ' + JSON.stringify(r));
  };
  /** The options in the log dialog, in order: ['broken', 'flow']. */
  const logOptions = () => page.$$eval('#log-dialog .log-opt', els => els.map(e => e.id.replace('log-opt-', '')));
  /** The half of a day an event falls in, and the tint it should have there. */
  const halfOf = e => {
    switch (e.kind) {
      case 'flow':
        return [isNight(e) ? 'h-night' : 'h-day', 'k-period'];
      case 'hefsek':
        return ['h-day', 'k-hefsek'];
      case 'clean_day':
        return ['h-day', 'k-clean'];
      case 'mikvah':
        return ['h-night', 'k-mikvah'];
      default:
        return [isNight(e) ? 'h-night' : 'h-day', e.light ? 'k-oz' : 'k-onah'];
    }
  };

  // The state the server sends is rewritten in the browser for the cases the test account is not.
  let shapeOf = null;
  let routed = false;
  const reshape = async shape => {
    shapeOf = shape;
    if (routed) return;
    routed = true;
    await page.route('**/api/state', async route => {
      const r = await route.fetch();
      const json = await r.json();
      if (shapeOf && json && json.state) json.state = shapeOf(JSON.parse(JSON.stringify(json.state)));
      await route.fulfill({ response: r, json });
    });
  };
  const unshape = async () => {
    shapeOf = null;
    if (routed) await page.unroute('**/api/state');
    routed = false;
  };
  /** A fresh load of the home (not only a change of the hash), so that /api/state is asked again. */
  const openHome = async () => {
    await page.goto('about:blank');
    await page.goto(base + '/app/#today');
    await page.waitForSelector('#cal-title, #no-location');
  };
  const hashIs = async want => {
    for (let i = 0; i < 40 && (await page.evaluate(() => location.hash)) !== want; i += 1) await page.waitForTimeout(50);
    const got = await page.evaluate(() => location.hash);
    if (got !== want) throw new Error('address is ' + got + ', expected ' + want);
  };
  const noLeftovers = async label => {
    const text = await page.textContent('#root');
    const m = /\b(undefined|null|NaN)\b/.exec(text);
    if (m) throw new Error((label || 'the page') + ' shows "' + m[1] + '"');
  };

  await step('open the test account', async () => {
    const r1 = await page.request.post(base + '/api/admin/login', { headers: H, data: { password: ADMIN_PASSWORD } });
    if (!r1.ok()) throw new Error('admin login ' + r1.status());
    const r2 = await page.request.post(base + '/api/admin/demo', { headers: H });
    if (!r2.ok()) throw new Error('demo ' + r2.status());
    await page.goto(base + '/app/');
    await page.waitForSelector('#cal-title');
  });

  const s0 = await state();
  const today = s0.grid.today;

  // ----- the home screen -----

  await step('home: the header with the switch, Log and Menu; the month and its key; beside it now and the chosen day', async () => {
    if (await page.locator('nav.tabs, .demo-banner, .date-line').count()) throw new Error('tabs, the banner or the date line are still there');
    if ((await page.textContent('#demo-tag')).trim() !== 'Test account') throw new Error('no "Test account" tag');
    if ((await page.textContent('#menu-button')).trim() !== 'Menu') throw new Error('Menu: ' + (await page.textContent('#menu-button')));
    if ((await page.getAttribute('#log-button', 'aria-label')) !== 'Log') throw new Error('no Log button');
    if ((await page.textContent('#status-headline')).trim() !== s0.status.headline) throw new Error('headline');
    if (s0.status.detail && (await page.textContent('#status-detail')).trim() !== s0.status.detail) throw new Error('detail');
    if (await page.locator('.status-line button, .status-line a').count()) throw new Error('a button in the status line');
    for (const sel of ['.upcoming-card', '#up-steps', '.legend-groups', '#record-panel', '.record-form', '#text-card', '.demo-card', '#demo-text', '.onboarding', '.alert', '#day-pop', '#log-dialog', '.today-box'])
      if (await page.locator(sel).count()) throw new Error(sel + ' is on the home screen');
    const kids = await page.$$eval('main.page-today .home > *', els => els.map(e => e.classList[0]));
    if (kids.join('|') !== 'cal-wrap') throw new Error('home holds: ' + kids.join(', '));
    if ((await page.locator('#cal-legend li').count()) !== 9) throw new Error('the key under the month');
    if (!(await page.locator('header #view-calendar').count())) throw new Error('the switch is not in the header');
    if (!(await page.locator('.cal-side #chosen-day').count())) throw new Error('no chosen day');
    if (!(await page.locator('.cal-side #status-line').count())) throw new Error('now is not beside the month');
    const words = await page.evaluate(() => document.getElementById('root').innerText.split(/\s+/).filter(x => /[A-Za-z]/.test(x)).length);
    console.log('     words on the home screen:', words);
    if (words > 80) throw new Error(words + ' words on the home screen');
    // An empty hash and #calendar are the calendar too.
    await page.goto(base + '/app/#calendar');
    await page.waitForSelector('main.page-today #cal-title');
    await noSideways('home');
  });

  await step('the day\'s times: the chosen day and the log dialog show when the day begins (sunrise) and sunset, from the grid', async () => {
    const g = s0.grid.days.find(d => d.date === today);
    const shown = async sel => (await page.$$eval(sel + ' dd', els => els.map(e => e.textContent.trim()))).join('|');
    if (!(await page.textContent('#sel-times dt')).includes('Day begins (sunrise)')) throw new Error('no "Day begins (sunrise)"');
    if ((await shown('#sel-times')) !== g.sunrise + '|' + g.sunset) throw new Error('chosen day: ' + (await shown('#sel-times')));
    await page.click('#day-' + today);
    await page.waitForSelector('#log-dialog[open] #log-times');
    if ((await shown('#log-times')) !== g.sunrise + '|' + g.sunset) throw new Error('log dialog: ' + (await shown('#log-times')));
    // another date: its own times
    const prev = s0.grid.days[s0.grid.days.findIndex(d => d.date === today) - 1];
    await page.fill('#log-date', prev.date);
    await page.dispatchEvent('#log-date', 'change');
    await page.waitForFunction(t => document.querySelector('#log-times dd')?.textContent.trim() === t, prev.sunrise);
    if ((await shown('#log-times')) !== prev.sunrise + '|' + prev.sunset) throw new Error('log dialog, the day before: ' + (await shown('#log-times')));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
  });

  // ----- the month calendar, by Hebrew month (the default) -----

  const hm = hebrewMonthOf(s0, today);
  await step('calendar: pages by Hebrew month; the civil day at the left, the Hebrew day at the right in Hebrew letters', async () => {
    const title = (await page.textContent('#cal-title')).trim();
    if (!new RegExp('^' + hm[0].hebrewMonth + ' \\d{4}$').test(title)) throw new Error('title ' + title);
    if (!/^[A-Z][a-z]{2}( – [A-Z][a-z]{2})? \d{4}$|^[A-Z][a-z]{2} \d{4} – [A-Z][a-z]{2} \d{4}$/.test((await page.textContent('#cal-sub')).trim())) throw new Error('civil span ' + (await page.textContent('#cal-sub')));
    if ((await page.textContent(`#day-${today} .cd`)).trim() !== String(Number(today.slice(8)))) throw new Error('the left number is not the civil day');
    if (!/^[א-ת׳״]+/.test((await page.textContent(`#day-${today} .hd`)).trim())) throw new Error('the right number is not in Hebrew letters: ' + (await page.textContent(`#day-${today} .hd`)));
    const boxes = await page.evaluate(id => ['.cd', '.hd'].map(s => document.querySelector('#day-' + id + ' ' + s).getBoundingClientRect().left), today);
    if (!(boxes[0] < boxes[1])) throw new Error('the civil day is not at the left');
    for (const x of hm) if (!(await page.locator('#day-' + x.date).count())) throw new Error('no ' + x.date);
    const n = await page.locator('table.month button.day:not(.other)').count();
    if (n !== hm.length) throw new Error(n + ' days for a month of ' + hm.length);
    if ((await page.getAttribute(`#day-${today}`, 'aria-current')) !== 'date') throw new Error('today is not marked');
    if (!(await page.getAttribute(`#day-${today}`, 'aria-label')).startsWith('Today, ')) throw new Error('today is not labelled');
    if (await page.locator('#cal-today').count()) throw new Error('"Today" shown on this month');
  });

  await step('calendar: the first and last weeks are whole, with the days of the months before and after dimmed', async () => {
    const all = await page.$$eval('table.month button.day', bs => bs.map(b => ({ date: b.id.slice(4), other: b.classList.contains('other') })));
    if (all.length % 7 !== 0) throw new Error(all.length + ' days: not whole weeks');
    const inMonth = new Set(hm.map(x => x.date));
    for (const d of all) if (d.other === inMonth.has(d.date)) throw new Error(d.date + (d.other ? ' is dimmed' : ' is not dimmed'));
    // one day after another, with no gap
    for (let k = 1; k < all.length; k += 1) if (all[k].date !== addDays(all[k - 1].date, 1)) throw new Error('a gap after ' + all[k - 1].date);
    if (new Date(all[0].date + 'T12:00:00Z').getUTCDay() !== 0) throw new Error('the first week does not start on Sunday');
    // choosing a dimmed day keeps this month
    const after = all[all.length - 1];
    if (after.other) {
      const title = await page.textContent('#cal-title');
      await page.click('#day-' + after.date);
      if (await page.locator('#log-dialog').count()) await closeLog();
      if ((await page.textContent('#cal-title')) !== title) throw new Error('choosing a day of the next month turned the page');
      await page.click('#day-' + today);
      if (await page.locator('#log-dialog').count()) await closeLog();
    }
  });

  await step('calendar: Hebrew | English switches the months, and is remembered', async () => {
    if ((await page.getAttribute('#months-hebrew', 'aria-pressed')) !== 'true') throw new Error('Hebrew is not chosen by default');
    await page.click('#months-civil');
    await page.waitForFunction(t => document.getElementById('cal-title').textContent === t, monthName(today));
    if ((await page.getAttribute('#months-civil', 'aria-pressed')) !== 'true') throw new Error('English is not shown as chosen');
    const first = today.slice(0, 7) + '-01';
    if (!(await page.locator('#day-' + first + ':not(.other)').count())) throw new Error('the 1st of the month is not in this month');
    await page.reload();
    await page.waitForSelector('#cal-title');
    if ((await page.textContent('#cal-title')) !== monthName(today)) throw new Error('the choice was not remembered');
    await page.click('#months-hebrew');
    await page.waitForFunction(m => document.getElementById('cal-title').textContent.startsWith(m), hm[0].hebrewMonth);
    if ((await page.getAttribute('#months-hebrew', 'aria-pressed')) !== 'true') throw new Error('Hebrew is not shown as chosen');
    await page.evaluate(() => localStorage.removeItem('betaharah.months'));
  });

  await step('calendar: an onah says which onah it is', async () => {
    const o = s0.grid.events.find(e => e.kind === 'onah' && e.onahs.length);
    if (!o) throw new Error('the test account has no onah');
    await showMonthOf(o.startDate);
    const label = await page.getAttribute('#day-' + o.startDate, 'aria-label');
    for (const name of o.onahs) if (!label.includes(name)) throw new Error('the day does not say ' + name + ': ' + label);
    const [side] = halfOf(o);
    const glyph = (await page.textContent(`#day-${o.startDate} .half.${side} .hg`)).trim();
    if (!/^(OZ|B|Ch|Hf|ב|ח|ה)\+?$/.test(glyph)) throw new Error('symbol ' + glyph);
    if (!(await page.textContent('#cal-legend')).includes('Hf haflagah')) throw new Error('the key does not explain the symbols');
    await showMonthOf(today);
  });

  await step('calendar events are in the right half of the right day', async () => {
    const inMonth = new Set(hm.map(x => x.date));
    const events = s0.grid.events.filter(e => inMonth.has(e.startDate));
    if (events.length === 0) throw new Error('the test account has no events this month');
    for (const e of events) {
      const label = await page.getAttribute(`#day-${e.startDate}`, 'aria-label');
      const title = e.title.replace(' (projected)', '');
      if (!label || !label.includes(title)) throw new Error(e.startDate + ' does not mention ' + title + ': ' + label);
      if (label.includes('(projected)')) throw new Error(e.startDate + ' says "(projected)": ' + label);
      const [side] = halfOf(e);
      const cls = await page.getAttribute(`#day-${e.startDate} .half.${side}`, 'class');
      if (/k-none|k-niddah/.test(cls)) throw new Error('nothing in the ' + side + ' of ' + e.startDate + ' for ' + e.kind);
    }
    const empty = hm.find(d => !s0.grid.events.some(e => e.startDate <= addDays(d.date, 1) && e.endDate >= d.date));
    if (empty && (await page.locator(`#day-${empty.date} .half:not(.k-none):not(.k-niddah)`).count()) !== 0) throw new Error('a tint on an empty day ' + empty.date);
    // a symbol on a phone, no words
    if (await page.locator('table.month .hw:visible').count()) throw new Error('words in the halves at 390 px');
  });

  await step('calendar: the niddah days are tinted from the day the period began through its mikvah night', async () => {
    const flows = s0.grid.events.filter(e => e.kind === 'flow');
    const f = flows[flows.length - 1];
    const m = s0.grid.events.find(e => e.kind === 'mikvah' && e.startDate >= f.startDate);
    if (!f || !m) throw new Error('the test account has no period with a mikvah night');
    await showMonthOf(f.startDate);
    let seen = 0;
    for (let d = addDays(f.startDate, -1); d <= addDays(m.startDate, 1); d = addDays(d, 1)) {
      if (!(await page.locator('#day-' + d).count())) continue;
      const inside = d >= f.startDate && d <= m.startDate;
      const cls = await page.getAttribute('#day-' + d, 'class');
      if (cls.includes('niddah') !== inside) throw new Error(d + (inside ? ' is not marked niddah' : ' is marked niddah'));
      const label = await page.getAttribute('#day-' + d, 'aria-label');
      if (label.includes('Niddah day') !== inside) throw new Error(d + ': the label does not say so: ' + label);
      if (!inside && (await page.locator(`#day-${d} .half.k-niddah`).count())) throw new Error(d + ' is tinted pink');
      if (inside) seen += 1;
    }
    if (seen < 3) throw new Error('only ' + seen + ' niddah days shown');
    if ((await page.locator('table.month .half.k-niddah').count()) === 0) throw new Error('no empty half tinted pink');
    await page.screenshot({ path: out + '/dash-home-tinted-390.png' });
  });

  const yesterday = addDays(today, -1);

  await step('a later day opens nothing', async () => {
    await showMonthOf(today);
    const later = hm.map(x => x.date).find(d => d > today) || null;
    if (later) {
      await page.click('#day-' + later);
      await page.waitForTimeout(300);
      if (await page.locator('#log-dialog').count()) throw new Error('the log dialog opened for a later day');
      if ((await page.evaluate(() => document.activeElement.id)) !== 'day-' + later) throw new Error('the focus is not on the day');
    }
  });

  await step('today: the log dialog with that day\'s options, no mikvah, a date and a time; Escape closes it and the focus goes back to the day', async () => {
    await openDay(today);
    const opts = await logOptions();
    if (opts.length < 2) throw new Error('options: ' + opts.join());
    if (opts.includes('mikvah')) throw new Error('mikvah offered');
    if ((await page.locator('#log-dialog .log-opt.on').count()) !== 0) throw new Error('an option is chosen before a tap');
    if ((await page.inputValue('#log-date')) !== today) throw new Error('the date is not today');
    if (!/^\d{2}:\d{2}$/.test(await page.inputValue('#log-time'))) throw new Error('no time now');
    if ((await page.textContent('#log-save')).trim() !== 'Save') throw new Error('the button is not "Save"');
    if ((await page.getAttribute('#log-date', 'max')) !== today) throw new Error('a later date can be chosen');
    // every row the same width
    const widths = await page.$$eval('#log-dialog .log-opt', els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().width)))]);
    if (widths.length !== 1) throw new Error('rows of different widths: ' + widths.join());
    await logInside();
    await page.screenshot({ path: out + '/dash-log-today-390.png' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
    if ((await page.evaluate(() => document.activeElement.id)) !== 'day-' + today) throw new Error('the focus did not go back to the day');
    // a tap outside closes it too
    await openDay(today);
    await page.mouse.click(5, 5);
    await page.waitForSelector('#log-dialog', { state: 'detached' });
  });

  await step('the log dialog stays inside the screen at 360 px', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openDay(today);
    await logInside('the log dialog at 360 px');
    await noSideways('360 px with the log dialog');
    await page.screenshot({ path: out + '/dash-log-360.png' });
    await closeLog();
    await page.setViewportSize({ width: 390, height: 860 });
  });

  await step('the Log button: today\'s options (the clean days), today; the focus goes back to it', async () => {
    await closeLog();
    await page.click('#log-button');
    await page.waitForSelector('#log-dialog[open]');
    const opts = await logOptions();
    if (opts.join() !== 'broken,flow') throw new Error('options: ' + opts.join());
    if ((await page.inputValue('#log-date')) !== today) throw new Error('the date is not today');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
    if ((await page.evaluate(() => document.activeElement.id)) !== 'log-button') throw new Error('the focus did not go back to Log');
  });

  await step('arrow keys move between days, and across a month boundary; Enter opens the dialog and Up and Down move in it', async () => {
    await showMonthOf(today);
    const firstDay = await page.$eval('table.month button.day:not(.other)', b => b.id.slice(4));
    const before = await page.textContent('#cal-title');
    await page.focus('#day-' + firstDay);
    await page.keyboard.press('ArrowLeft');
    const prev = addDays(firstDay, -1);
    await page.waitForFunction(id => document.activeElement && document.activeElement.id === id, 'day-' + prev);
    if ((await page.textContent('#cal-title')) === before) throw new Error('the month did not change');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(id => document.activeElement && document.activeElement.id === id, 'day-' + firstDay);
    if ((await page.textContent('#cal-title')) !== before) throw new Error('did not come back');
    if (await page.locator('#log-dialog').count()) throw new Error('the arrow keys opened the dialog');
    await page.focus('#day-' + yesterday).catch(() => undefined);
    if ((await page.evaluate(() => document.activeElement.id)) === 'day-' + yesterday) {
      await page.keyboard.press('Enter');
      await page.waitForSelector('#log-dialog[open]');
      const a = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowDown');
      const b = await page.evaluate(() => document.activeElement.id);
      if (a === b || !b.startsWith('log-opt-')) throw new Error('Down did not move in the dialog: ' + a + ' ' + b);
      await closeLog();
    }
  });

  await step('previous and next month, and "Today" only when another month is shown', async () => {
    await closeLog();
    const here = await page.textContent('#cal-title');
    await page.click('#cal-prev');
    const prevTitle = await page.textContent('#cal-title');
    if (prevTitle === here) throw new Error('the month did not change');
    await page.waitForSelector('#cal-today');
    await page.click('#cal-next');
    await page.click('#cal-next');
    const nextTitle = await page.textContent('#cal-title');
    if (nextTitle === here || nextTitle === prevTitle) throw new Error('next month: ' + nextTitle);
    await page.click('#cal-today');
    if ((await page.textContent('#cal-title')) !== here) throw new Error('Today did not come back');
    if (await page.locator('#cal-today').count()) throw new Error('"Today" still shown');
  });

  await step('timeline: the switch; the days that matter with their day and night; a quiet stretch is one line; a row opens the log dialog; the choice is kept', async () => {
    await closeLog();
    await showMonthOf(today);
    if ((await page.getAttribute('#view-calendar', 'aria-pressed')) !== 'true') throw new Error('the calendar is not the first view');
    await page.click('#view-timeline');
    await page.waitForSelector('#timeline');
    if (await page.locator('#cal-title').count()) throw new Error('the month is still shown');
    if ((await page.getAttribute('#view-timeline', 'aria-pressed')) !== 'true') throw new Error('the switch does not show Timeline');
    // today is a row, with the half it is now ringed
    await page.waitForSelector(`#tl-${today}[aria-current="date"]`);
    if ((await page.locator(`#tl-${today} .tl-half.now`).count()) !== 1) throw new Error('the half of now is not ringed');
    // every event from the start of the period on is in its half of its row
    const flow = s0.grid.events.filter(e => e.kind === 'flow' && e.startDate <= today).pop();
    const shown = s0.grid.events.filter(e => e.startDate >= flow.startDate && e.kind !== 'clean_day');
    for (const e of shown) {
      if (!(await page.locator('#tl-' + e.startDate).count())) throw new Error('no row for ' + e.startDate + ' (' + e.kind + ')');
      const [side, tint] = halfOf(e);
      if (!(await page.getAttribute(`#tl-${e.startDate} .tl-half.${side}`, 'class')).includes(tint)) throw new Error(e.startDate + ': ' + e.kind + ' not in the ' + side);
    }
    if ((await page.locator('#timeline .tl-quiet').count()) === 0) throw new Error('no quiet stretch as one line');
    if ((await page.textContent('#timeline')).includes('Nothing')) throw new Error('words for an empty stretch');
    await noSideways('timeline');
    await page.screenshot({ path: out + '/dash-timeline-390.png', fullPage: true });
    // a row of an earlier day opens the log dialog for it; a later day's row opens nothing
    await page.click('#tl-' + flow.startDate);
    await page.waitForSelector('#log-dialog[open]');
    if ((await page.inputValue('#log-date')) !== flow.startDate) throw new Error('the dialog is not for that day');
    await closeLog();
    const later = await page.$$eval('#timeline .tl-row.future', els => els.map(e => e.id));
    if (later.length) {
      await page.click('#' + later[0]);
      await page.waitForTimeout(300);
      if (await page.locator('#log-dialog').count()) throw new Error('a later day opened the dialog');
    }
    // kept after a reload; back to the calendar
    await openHome().catch(() => undefined);
    await page.waitForSelector('#timeline');
    await page.click('#view-calendar');
    await page.waitForSelector('#cal-title');
  });

  await step('the recorded hefsek taharah has a tick; mikvah night is in the night half', async () => {
    const inMonth = new Set(hm.map(x => x.date));
    const hefsek = s0.grid.events.find(e => e.kind === 'hefsek' && e.title.includes('✓') && inMonth.has(e.startDate));
    if (hefsek && (await page.textContent(`#day-${hefsek.startDate} .half.h-day .hg`)) !== 'H✓') throw new Error('the recorded hefsek has no tick');
    const plan = s0.grid.events.find(e => e.kind === 'mikvah' && inMonth.has(e.startDate));
    if (plan && !(await page.getAttribute(`#day-${plan.startDate} .half.h-night`, 'class')).includes('k-mikvah')) throw new Error('mikvah night is not in the night half');
    if (/\(projected\)/.test(await page.textContent('#root'))) throw new Error('"(projected)" on the page');
  });

  // ----- logging -----

  await step('an earlier clean day: nothing chosen until a tap; the chosen row takes its colour; Save records with the time; Undo removes it', async () => {
    await openDay(yesterday);
    const opts = await logOptions();
    if (opts.join() !== 'broken,flow') throw new Error('options in the clean days: ' + opts.join());
    if (await page.locator('#log-dialog .log-opt.likely').count()) throw new Error('an option made likely in the clean days');
    if ((await page.inputValue('#log-time')) !== '') throw new Error('a time filled in for an earlier day');
    const plain = await page.$eval('#log-opt-flow', el => getComputedStyle(el).backgroundColor);
    // Save with nothing chosen does nothing
    await page.click('#log-save');
    await page.waitForSelector('#log-error');
    await page.click('#log-opt-flow');
    await page.waitForSelector('#log-opt-flow.on[aria-checked="true"]');
    if ((await page.$eval('#log-opt-flow', el => getComputedStyle(el).backgroundColor)) === plain) throw new Error('the chosen row did not take its colour');
    // a time is needed for an earlier day
    await page.click('#log-save');
    await page.waitForSelector('.log-time.invalid');
    await page.fill('#log-time', '10:00');
    await page.screenshot({ path: out + '/dash-log-chosen-390.png' });
    const before = (await state()).entryCount;
    const headline = await page.textContent('#status-headline');
    await page.click('#log-save');
    await page.waitForSelector('#cal-said .rec-done');
    try {
      if (await page.locator('#log-dialog').count()) throw new Error('the dialog stayed open');
      if ((await state()).entryCount !== before + 1) throw new Error('not recorded');
      if ((await page.textContent('#status-headline')) === headline) throw new Error('the page did not change');
    } finally {
      await page.click('#rec-undo');
    }
    await page.waitForSelector('#cal-said .rec-done:has-text("Removed")');
    if ((await state()).entryCount !== before) throw new Error('Undo did not remove it');
    if ((await page.textContent('#status-headline')) !== headline) throw new Error('the page did not go back');
  });

  await step('the options follow the cycle on the chosen date: before the period only a period; changing the date changes them', async () => {
    await openHome();
    const s = await state();
    const clear = Object.keys(s.logging).filter(d => s.logging[d].state === 'clear').sort()[0];
    if (!clear) throw new Error('no day before the period in the state: ' + JSON.stringify(s.logging));
    if (s.logging[today].state !== 'counting') throw new Error('today is not in the clean days: ' + JSON.stringify(s.logging[today]));
    await page.click('#log-button');
    await page.waitForSelector('#log-dialog[open]');
    await page.click('#log-opt-broken');
    await page.fill('#log-date', clear);
    await page.dispatchEvent('#log-date', 'change');
    await page.waitForFunction(() => !document.getElementById('log-opt-broken'));
    const opts = (await logOptions()).join();
    if (opts !== 'flow') throw new Error('options before the period: ' + opts);
    if (await page.locator('#log-dialog .log-opt.on').count()) throw new Error('an option no longer offered is still chosen');
    await page.screenshot({ path: out + '/dash-log-clear-390.png' });
    await closeLog();
  });

  await step('a bedikah that is not clean asks for the new hefsek taharah: Skip closes; Save hefsek records it and the count starts again', async () => {
    await openHome();
    const before = (await state()).entryCount;
    // Skip
    await openDay(yesterday);
    await page.click('#log-opt-broken');
    await page.fill('#log-time', '10:00');
    await page.click('#log-save');
    await page.waitForSelector('#log-ask');
    if (!/Log a new hefsek\?/.test(await page.textContent('#log-ask'))) throw new Error('ask: ' + (await page.textContent('#log-ask')));
    if ((await page.inputValue('#log-hefsek-date')) !== yesterday) throw new Error('the hefsek date is not the day of the bedikah');
    if ((await state()).entryCount !== before + 1) throw new Error('the bedikah was not recorded');
    await logInside('the hefsek question');
    await page.screenshot({ path: out + '/dash-log-ask-hefsek-390.png' });
    await page.click('#log-skip');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
    await page.waitForSelector('#cal-said .rec-done');
    if ((await state()).logging[yesterday].state !== 'niddah') throw new Error('yesterday is not waiting for a hefsek after the bedikah');
    // the day now offers the hefsek taharah first, in bold, and no second bedikah
    await openDay(yesterday);
    const opts = (await logOptions()).join();
    if (opts !== 'hefsek,flow') throw new Error('options after the bedikah: ' + opts);
    await closeLog();
    // Save hefsek, then both removed again
    const broken = (await state()).entries.find(e => e.kind === 'broken');
    await removeEntry(broken.id);
    await openHome();
    await openDay(yesterday);
    await page.click('#log-opt-broken');
    await page.fill('#log-time', '10:00');
    await page.click('#log-save');
    await page.waitForSelector('#log-hefsek-save');
    await page.click('#log-hefsek-save');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
    await page.waitForSelector('#cal-said .rec-done');
    try {
      const s = await state();
      if (s.entryCount !== before + 2) throw new Error('not both recorded: ' + s.entryCount);
      if (s.logging[yesterday].state !== 'counting') throw new Error('the count did not start again');
    } finally {
      for (const e of (await state()).entries.filter(x => x.date === yesterday && (x.kind === 'broken' || x.kind === 'hefsek'))) await removeEntry(e.id);
      await openHome();
    }
    if ((await state()).entryCount !== before) throw new Error('not removed again');
  });

  await step('an entry on a day is listed in its dialog and can be deleted there', async () => {
    await openHome();
    // log a period yesterday, then delete it from the dialog
    await openDay(yesterday);
    const before = await page.locator('#log-recorded li').count();
    await page.click('#log-opt-flow');
    await page.fill('#log-time', '10:15');
    await page.click('#log-save');
    await page.waitForSelector('#log-dialog', { state: 'detached' });
    await openDay(yesterday);
    if ((await page.locator('#log-recorded li').count()) !== before + 1) throw new Error('the period is not listed in the dialog');
    const id = await page.$$eval('#log-recorded .log-rec.k-flow .log-rec-del', els => els[els.length - 1].id);
    await page.click('#' + id);
    if (!/Delete period\?/i.test(await page.textContent('#log-recorded'))) throw new Error('Delete is not asked');
    await page.click('#log-del-no');
    if (!(await page.locator('#' + id).count())) throw new Error('Keep did not keep it');
    await page.click('#' + id);
    await page.click('#log-del-yes');
    await page.waitForFunction(n => document.querySelectorAll('#log-recorded li').length === n, before);
    await closeLog();
  });

  await step('the full form: its own page; no immersion; an entry for another time with a note', async () => {
    await page.evaluate(() => (location.hash = '#record'));
    await pageIs('record');
    await page.waitForSelector('#rec-kind-flow');
    if (await page.locator('#rec-kind-mikvah').count()) throw new Error('immersion offered');
    await page.click('#rec-kind-stain');
    await page.click('#r-rec-mode-other');
    await page.fill('#rec-date', yesterday);
    await page.click('#rec-submit');
    await page.waitForSelector('.record-card fieldset.how.invalid');
    await page.click('#r-rec-how-day');
    await page.fill('#rec-note', 'checked by the browser test');
    await page.click('#rec-submit');
    await page.waitForSelector('main.page-record .rec-done');
    if (!/Recorded/i.test(await page.textContent('.rec-done'))) throw new Error('confirmation');
    await page.click('#back-home');
    await pageIs('today');
  });

  await step('the day a hefsek taharah can be done: offered first, in bold (rewritten state)', async () => {
    // The test account is in the clean days; the state is rewritten so that yesterday is the hefsek day.
    await reshape(s => {
      const flow = s.grid.events.filter(e => e.kind === 'flow').pop();
      const events = s.grid.events.filter(e => !(e.kind === 'hefsek' && e.startDate >= flow.startDate) && !(e.kind === 'clean_day' && e.startDate >= flow.startDate) && !(e.kind === 'mikvah' && e.startDate >= flow.startDate));
      events.push({ ...flow, key: 'hefsek:test', kind: 'hefsek', title: 'Hefsek taharah (projected)', description: '', projected: true, allDay: false, startDate: yesterday, endDate: yesterday, start: '3:00 PM', end: '4:30 PM' });
      events.push({ ...flow, key: 'mikvah:test', kind: 'mikvah', title: 'Mikvah night (projected)', description: '', projected: true, allDay: false, startDate: addDays(yesterday, 7), endDate: addDays(yesterday, 7), start: '5:00 PM', end: '6:00 PM' });
      return { ...s, entries: s.entries.filter(e => e.kind !== 'hefsek' || !/Nov|Dec/.test(e.text)), grid: { ...s.grid, events }, logging: { ...s.logging, [yesterday]: { state: 'niddah', hefsekDue: true } } };
    });
    await openHome();
    await openDay(yesterday);
    const opts = await logOptions();
    if (opts[0] !== 'hefsek') throw new Error('options: ' + opts.join());
    if (!(await page.getAttribute('#log-opt-hefsek', 'class')).includes('likely')) throw new Error('the hefsek taharah is not in bold');
    if ((await page.$eval('#log-opt-hefsek', el => getComputedStyle(el).fontWeight)) < 600) throw new Error('not bold');
    if ((await page.textContent('#log-opt-hefsek')).trim() !== 'Hefsek') throw new Error('label ' + (await page.textContent('#log-opt-hefsek')));
    await page.screenshot({ path: out + '/dash-log-hefsek-day-390.png' });
    await closeLog();
    await unshape();
    await openHome();
  });

  // ----- the menu -----

  await step('menu: every entry opens its page with a way back to the calendar; Escape closes it; Back works', async () => {
    await closeLog();
    await page.click('#menu-button');
    await page.waitForSelector('dialog#menu[open]');
    const items = await page.$$eval('dialog#menu .menu-item', els => els.map(e => (e.querySelector(':scope > span') || e).textContent.trim()));
    if (items.join('|') !== 'Calendar|Coming up|History|Customs|Settings|Texting|Try a text|Help|Sign out') throw new Error('menu: ' + items.join('|'));
    if ((await page.getAttribute('#menu-help', 'href')) !== '/help') throw new Error('Help link');
    if ((await page.getAttribute('#menu-today', 'aria-current')) !== 'page') throw new Error('the calendar is not marked current');
    await page.screenshot({ path: out + '/dash-menu-390.png' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog#menu', { state: 'detached' });
    if ((await page.evaluate(() => document.activeElement.id)) !== 'menu-button') throw new Error('the focus did not go back to Menu');
    // by keyboard: Enter opens it, Tab moves in it, Enter chooses
    await page.focus('#menu-button');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog#menu[open]');
    if ((await page.evaluate(() => document.activeElement.id)) !== 'menu-today') throw new Error('the focus is not on the current page');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await pageIs('coming');
    await page.waitForSelector('dialog#menu', { state: 'detached' });
    for (const id of ['coming', 'log', 'customs', 'settings', 'texting', 'try']) {
      await menuTo(id);
      if (id === 'settings') {
        if (!(await page.evaluate(() => location.hash)).startsWith('#settings')) throw new Error('address ' + (await page.evaluate(() => location.hash)));
      } else await hashIs('#' + id);
      await page.waitForSelector('#back-home:has-text("Calendar")');
      if (await page.locator('#cal-title').count()) throw new Error('the month is on ' + id);
      await noSideways(id);
    }
    await page.goBack();
    await pageIs('texting');
    await page.goBack();
    await pageIs('settings');
    await page.goForward();
    await pageIs('texting');
    await page.click('#back-home');
    await pageIs('today');
    await menuTo('log');
    await page.click('#home-link');
    await pageIs('today');
  });

  await step('alerts: a count on Menu, listed at the top of "Coming up", not on the home screen', async () => {
    await reshape(s => ({ ...s, alerts: [{ level: 'warn', text: 'A test notice from the browser check.' }] }));
    await openHome();
    if ((await page.textContent('#menu-button .menu-count')).trim() !== '1') throw new Error('no count on Menu');
    if (!(await page.getAttribute('#menu-button', 'aria-label')).includes('1 alert')) throw new Error('the count is not in the label');
    if (await page.locator('#root .alert').count()) throw new Error('the alert is on the home screen');
    await page.click('#menu-button');
    await page.waitForSelector('#menu-coming .menu-count');
    await page.click('#menu-coming');
    await pageIs('coming');
    await page.waitForSelector('#coming-alerts .alert:has-text("A test notice from the browser check.")');
    const order = await page.evaluate(() => [document.getElementById('coming-alerts'), document.getElementById('upcoming-card')].map(el => el.getBoundingClientRect().top));
    if (!(order[0] < order[1])) throw new Error('the alerts are not at the top');
    await page.screenshot({ path: out + '/dash-coming-alert-390.png', fullPage: true });
    await unshape();
    await openHome();
    const real = (await state()).alerts.length;
    if ((await page.locator('#menu-button .menu-count').count()) !== (real ? 1 : 0)) throw new Error('the count does not follow the alerts (' + real + ')');
  });

  await step('coming up: until the mikvah night, then each onah with its reasons; the calendar button shows that day', async () => {
    await menuTo('coming');
    await page.waitForSelector('#up-steps h3:text-is("Until mikvah night")');
    await page.waitForSelector('#up-steps .up-clean_day.group');
    await page.waitForSelector('#up-onot h3:text-is("Onos of separation")');
    const first = await page.textContent('#up-onot .up-row .up-desc');
    if (!/beinonis|haflagah|hachodesh/i.test(first)) throw new Error('no reason shown: ' + first);
    if (await page.locator('#up-onot details').count()) throw new Error('reasons hidden behind a toggle');
    await page.click('#up-onot .up-row button.up-show');
    await pageIs('today');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id.startsWith('day-'));
    if (await page.locator('#log-dialog').count()) throw new Error('the dialog opened');
  });

  await step('the entry is in History with its note, and can be removed; a past entry can be started from History', async () => {
    await menuTo('log');
    const row = page.locator('li.entry:has-text("checked by the browser test")');
    await row.waitFor();
    await row.locator('button[aria-label^="Options for"]').click();
    await row.locator('button:has-text("Remove")').click();
    await page.waitForSelector('dialog[open] h2:has-text("Remove this entry?")');
    await page.click('dialog button:has-text("Remove entry")');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.waitForSelector('li.entry:has-text("checked by the browser test")', { state: 'detached' });
    await page.click('#rec-open');
    await page.waitForSelector('#rec-kind-flow');
    await page.click('#rec-kind-hefsek');
    await page.waitForSelector('#rec-date');
    await page.click('#rec-cancel');
  });

  // ----- Try a text -----

  await step('Try a text: a typed text and its reply', async () => {
    await menuTo('try');
    await page.fill('#demo-text', 'status');
    await page.click('#demo-send');
    await page.waitForSelector('#demo-thread .msg.in .bubble:has-text("status")');
    await page.waitForSelector('#demo-thread .msg.out');
    const tagText = await page.textContent('#demo-thread .msg.out .tag');
    if (tagText !== 'simulated') throw new Error('status tag: ' + tagText);
    if ((await page.inputValue('#demo-text')) !== '') throw new Error('the box was not emptied');
  });

  await step('Try a text: the options of the reply are buttons; a quick button', async () => {
    await page.waitForSelector('#demo-thread .msg.out .bubble:has-text("Reply: PERIOD, HEFSEK, HISTORY, MORE")');
    const labels = await page.$$eval('.reply-extras .chip', b => b.map(x => x.textContent.trim()));
    if (labels.join() !== 'PERIOD,HEFSEK,HISTORY,MORE') throw new Error('buttons: ' + labels.join());
    let before = await page.locator('#demo-thread .msg').count();
    await page.click('.reply-extras button[aria-label="Send MORE"]');
    await page.waitForFunction(n => document.querySelectorAll('#demo-thread .msg').length > n, before);
    await page.waitForSelector('#demo-thread .msg.in .bubble:has-text("MORE")');
    await page.waitForSelector('.reply-extras button[aria-label="Send OTHER ENTRIES"]');
    before = await page.locator('#demo-thread .msg').count();
    await page.click('#demo-q-MENU');
    await page.waitForFunction(n => document.querySelectorAll('#demo-thread .msg').length > n, before);
    if (await page.locator('.quick-btn strong:text-matches("^[0-9?]$")').count()) throw new Error('a digit is offered');
  });

  await step('the texts are in the Log, marked simulated', async () => {
    await menuTo('log');
    await page.waitForSelector('.messages-card .msg .tag:has-text("simulated")');
  });

  // ----- Customs -----

  await step('customs: change, discard', async () => {
    await menuTo('customs');
    await page.click('#cu-orZarua');
    await page.locator('#cu-orZarua-body label.choice:has(input:not(:checked))').first().click();
    await page.waitForSelector('.save-bar.dirty:has-text("Unsaved changes")');
    await page.waitForSelector('#cu-row-orZarua .tag:has-text("Changed")');
    await page.click('#cu-discard');
    await page.waitForSelector('.save-bar.dirty', { state: 'detached' });
  });

  await step('customs: leaving with unsaved changes asks first', async () => {
    await page.locator('#cu-orZarua-body label.choice:has(input:not(:checked))').first().click();
    await page.click('#back-home');
    await page.waitForSelector('dialog[open] h2:has-text("Leave without saving?")');
    await page.click('dialog button:has-text("Stay")');
    await page.waitForSelector('dialog', { state: 'detached' });
    await pageIs('customs');
    await page.click('#menu-button');
    await page.click('dialog#menu #menu-today');
    await page.waitForSelector('dialog[open] h2:has-text("Leave without saving?")');
    await page.click('dialog button:has-text("Stay")');
    await page.waitForSelector('dialog', { state: 'detached' });
    await pageIs('customs');
  });

  await step('customs: save and confirm', async () => {
    await page.click('#cu-save');
    await page.waitForSelector('.toast:has-text("Customs saved")');
    await page.waitForSelector('.save-bar', { state: 'detached' });
    await page.waitForSelector('p:has-text("Last saved:")');
  });

  const PAGES = ['today', 'coming', 'log', 'customs', 'settings', 'try'];
  await step('Hebrew terms keep an unsaved change and stay left-to-right; every page at 360 px', async () => {
    await page.locator('#cu-orZarua-body label.choice:has(input:not(:checked))').first().click();
    await page.click('#terms-he');
    await page.waitForSelector('#terms-he[aria-pressed="true"]');
    await page.waitForSelector('.choice-title:has-text("אור זרוע")');
    await page.waitForSelector('.save-bar.dirty');
    if ((await page.evaluate(() => getComputedStyle(document.body).direction)) !== 'ltr') throw new Error('direction');
    await page.click('#cu-discard');
    await page.setViewportSize({ width: 360, height: 800 });
    for (const name of PAGES) {
      await menuTo(name);
      await page.waitForTimeout(100);
      await noSideways(name);
      if (/\{[a-z_]+\}/.test(await page.textContent('#root'))) throw new Error('an unfilled term on ' + name);
      await page.screenshot({ path: out + '/dash-' + name + '-360-he.png', fullPage: true });
    }
  });

  await step('back to English terms; every page at 360 px', async () => {
    await menuTo('customs');
    await page.click('#terms-en');
    await page.waitForSelector('#terms-en[aria-pressed="true"]');
    await page.waitForSelector('.choice-title:has-text("Or Zarua")');
    for (const name of PAGES) {
      await menuTo(name);
      await page.waitForTimeout(100);
      await noSideways(name);
      await page.screenshot({ path: out + '/dash-' + name + '-360-en.png', fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 860 });
  });

  // ----- Settings -----

  await step('settings: the page opens with its list of sections', async () => {
    await menuTo('settings');
    await page.waitForSelector('#st-nav-location');
    const rows = await page.locator('[id^="st-nav-"]').count();
    if (rows !== 8) throw new Error('sections listed: ' + rows);
    await page.click('#st-nav-texting');
    await page.waitForSelector('#st-pane-texting');
  });

  // ----- the three Dates settings (S.app.dates, rewritten in the browser until the server sends it) -----

  const withDates = v => s => ({ ...s, app: { ...s.app, dates: v } });
  await step('dates "civil": pages by civil month, the civil day only; the keyboard across a month boundary', async () => {
    await reshape(withDates('civil'));
    await openHome();
    if ((await page.textContent('#cal-title')) !== monthName(today)) throw new Error('title ' + (await page.textContent('#cal-title')));
    if (await page.locator('#cal-sub').count()) throw new Error('a Hebrew span under the title');
    if ((await page.textContent(`#day-${today} .cd`)).trim() !== String(Number(today.slice(8)))) throw new Error('the number is not the civil day');
    if (await page.locator('table.month .hd').count()) throw new Error('Hebrew numbers shown');
    const first = today.slice(0, 7) + '-01';
    if (await page.locator('#day-' + first).count()) {
      await page.focus('#day-' + first);
      await page.keyboard.press('ArrowUp');
      await page.waitForFunction(id => document.activeElement && document.activeElement.id === id, 'day-' + addDays(first, -7));
      if ((await page.textContent('#cal-title')) !== monthName(addDays(first, -7))) throw new Error('did not move to the month before');
    }
    await page.screenshot({ path: out + '/dash-home-civil-390.png' });
  });

  await step('dates "both": pages by civil month, the civil day at the left, the Hebrew day at the right', async () => {
    await reshape(withDates('both'));
    await openHome();
    if ((await page.textContent('#cal-title')) !== monthName(today)) throw new Error('title');
    if (!(await page.textContent('#cal-sub')).includes(s0.grid.days.find(d => d.date === today).hebrewMonth)) throw new Error('no Hebrew months under the title');
    if ((await page.textContent(`#day-${today} .cd`)).trim() !== String(Number(today.slice(8)))) throw new Error('left number');
    if (!/^[\u05d0-\u05ea׳״]+/.test((await page.textContent(`#day-${today} .hd`)).trim())) throw new Error('right number');
    await page.screenshot({ path: out + '/dash-home-both-390.png' });
  });

  await step('dates "hebrew" (and with no setting): Page Down and Up move by Hebrew month', async () => {
    await reshape(withDates('hebrew'));
    await openHome();
    const here = await page.textContent('#cal-title');
    if (!here.startsWith(hm[0].hebrewMonth)) throw new Error('title ' + here);
    await page.focus('#day-' + today);
    await page.keyboard.press('PageDown');
    await page.waitForFunction(t => document.getElementById('cal-title').textContent !== t, here);
    const next = await page.textContent('#cal-title');
    await page.keyboard.press('PageUp');
    await page.waitForFunction(t => document.getElementById('cal-title').textContent === t, here);
    if (next === here) throw new Error('no change');
    await unshape();
    await openHome();
    if ((await page.textContent('#cal-title')) !== here) throw new Error('the default is not the Hebrew month');
  });

  for (const [w, scheme] of [
    [390, 'light'],
    [1280, 'light'],
    [390, 'dark'],
    [1280, 'dark'],
  ]) {
    await step(`screenshots at ${w} px, ${scheme}`, async () => {
      await page.setViewportSize({ width: w, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      for (const name of PAGES) {
        await menuTo(name);
        await page.waitForTimeout(100);
        await noSideways(name);
        await page.screenshot({ path: `${out}/dash-${name}-${w}-${scheme}.png`, fullPage: true });
      }
      if (w === 1280) {
        // a small window in the middle; words in the halves
        await menuTo('today');
        await openDay(yesterday);
        const box = await page.locator('#log-dialog').boundingBox();
        if (box.width > 420) throw new Error('the dialog is ' + box.width + ' px wide');
        await logInside();
        if ((await page.locator('table.month .hw:visible').count()) === 0) throw new Error('no words in the halves at 1280 px');
        await page.screenshot({ path: `${out}/dash-log-${w}-${scheme}.png` });
        await closeLog();
        // an onah's own names in its half
        const o = s0.grid.events.find(e => e.kind === 'onah' && !e.light && e.onahs.length);
        await showMonthOf(o.startDate);
        const word = (await page.textContent(`#day-${o.startDate} .half.${halfOf(o)[0]} .hw`)).toLowerCase();
        for (const name of o.onahs) if (!word.includes(name.toLowerCase())) throw new Error('the half says ' + word + ', not ' + name);
        await showMonthOf(today);
      }
    });
  }

  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 860 });

  // ----- Texting; the home without a location; accounts without a phone -----

  /** As an ordinary account where texting works (not the test account). */
  const REAL = s => ({ ...s, demo: false, sms: { ...s.sms, simulated: false } });
  const GOOGLE_ONLY = s => ({ ...REAL(s), account: { ...s.account, number: null, method: 'google', hasPassword: false, googleEmail: 'ada@example.com' }, phones: [] });
  const PHONE_AND_GOOGLE = s => ({ ...REAL(s), account: { ...s.account, number: null, method: 'google', hasPassword: false, googleEmail: 'ada@example.com' }, phones: s.phones.slice(0, 1).map(p => ({ ...p, me: false })) });

  await step('texting: the test account has "Try a text" and no card with the number', async () => {
    await unshape();
    await openHome();
    await menuTo('texting');
    if (await page.locator('#text-card').count()) throw new Error('the card is shown on the test account');
    await page.waitForSelector('#texting-none');
  });

  await step('texting: "Text this number" with the number, the main options and a link to Texting; no "Try a text" in the menu', async () => {
    await reshape(REAL);
    await openHome();
    if (await page.locator('#demo-tag').count()) throw new Error('the test-account tag on an ordinary account');
    await page.click('#menu-button');
    if (await page.locator('#menu-try').count()) throw new Error('"Try a text" in the menu');
    await page.click('#menu-texting');
    await page.waitForSelector('#text-card :text("Text this number")');
    const s = await state();
    const number = s.sms.number.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
    if ((await page.textContent('#text-number')).trim() !== number) throw new Error('number');
    if ((await page.getAttribute('#text-number', 'href')) !== 'sms:' + s.sms.number) throw new Error('not a text link');
    const options = await page.$$eval('#text-card kbd', k => k.map(x => x.textContent));
    if (options.join(' ') !== 'PERIOD HEFSEK STATUS MORE') throw new Error('options: ' + options.join(' '));
    if (!(await page.textContent('#text-note')).includes('Every text ends with its options; answer by word.')) throw new Error('no line on options');
    await noLeftovers('texting');
    await page.click('#text-all');
    await hashIs('#settings/texting');
    await page.waitForSelector('#st-pane-texting');
  });

  await step('texting: no "Text this number" while the account has no phone; nothing breaks for a Google account', async () => {
    await reshape(GOOGLE_ONLY);
    await openHome();
    await menuTo('texting');
    if (await page.locator('#text-card').count()) throw new Error('shown without a phone');
    await noLeftovers('texting, Google, no phone');
    await reshape(PHONE_AND_GOOGLE);
    await openHome();
    await menuTo('texting');
    await page.waitForSelector('#text-card');
    for (const name of ['today', 'coming', 'log', 'customs', 'settings']) {
      await menuTo(name);
      await noLeftovers(name + ', phone and Google');
    }
  });

  await step('no location: the home shows the sentence and one button to Settings, Location, instead of the calendar', async () => {
    await reshape(s => ({ ...REAL(s), status: null, grid: null, upcoming: [] }));
    await openHome();
    await page.waitForSelector('#no-location:text-is("Nothing can be calculated until a location is chosen.")');
    if (await page.locator('#cal-title, .status-line, #text-card').count()) throw new Error('more than the sentence and the button');
    if ((await page.locator('main.page-today a, main.page-today button').count()) !== 1) throw new Error('not one button');
    await noSideways('home without a location');
    await page.screenshot({ path: out + '/dash-no-location-390.png' });
    await menuTo('coming');
    await noLeftovers('coming up without a location');
    await page.click('#back-home');
    await page.click('#choose-location');
    await hashIs('#settings/location');
    await page.waitForSelector('#st-title:has-text("Location")');
    await unshape();
  });

  // ----- the header and Sign out -----

  await step('header: one row that fits at 360 px; Menu is a 44 px target on the title’s line', async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openHome();
    const btn = page.locator('#menu-button');
    const b = await btn.boundingBox();
    const t = await page.locator('header.dash-top h1').boundingBox();
    if (b.height < 44) throw new Error('only ' + b.height + ' px high');
    if (Math.abs(b.y + b.height / 2 - (t.y + t.height / 2)) > 12) throw new Error('not on the title’s line');
    if (b.x + b.width > 360) throw new Error('off the screen');
    if (b.x < t.x + t.width) throw new Error('overlaps the title');
    await noSideways('header at 360 px');
    await page.screenshot({ path: out + '/dash-header-360.png' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(100);
    if ((await page.locator('header.dash-top').boundingBox()).height > 80) throw new Error('header is more than one row at 1280 px');
    await page.setViewportSize({ width: 390, height: 860 });
  });

  await step('menu: Sign out with unsaved customs asks first; then signs out', async () => {
    await menuTo('customs');
    if (!(await page.isVisible('#cu-orZarua-body label.choice'))) await page.click('#cu-orZarua');
    await page.locator('#cu-orZarua-body label.choice:has(input:not(:checked))').first().click();
    await page.waitForSelector('.save-bar.dirty');
    await page.click('#menu-button');
    await page.click('#menu-sign-out');
    await page.waitForSelector('dialog[open] h2:has-text("Leave without saving?")');
    await page.click('dialog button:has-text("Stay")');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.click('#cu-discard');
    await page.waitForSelector('.save-bar.dirty', { state: 'detached' });
    await page.click('#menu-button');
    await page.click('#menu-sign-out');
    await page.waitForSelector('form.login');
    const r = await page.request.get(base + '/api/state', { headers: H });
    if (r.status() !== 401) throw new Error('still signed in: ' + r.status());
    if (/Kislev|Teves|Shvat|Adar|Nisan|Iyar|Sivan|Tamuz|Elul|Tishrei|Cheshvan/.test(await page.textContent('body'))) throw new Error('the account is still on screen');
    if (await page.locator('dialog').count()) throw new Error('a sheet was left open');
  });

  // ----- a page that cannot be loaded -----

  for (const [label, fulfil, heading] of [
    ['the site cannot be loaded', { status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The site is being updated. Try again in a minute.' }) }, 'Could not load'],
    ['the site is not set up', { status: 200, contentType: 'application/json', body: JSON.stringify({ configured: false }) }, 'Not set up yet'],
  ]) {
    await step('a failed load (' + label + '): the reason and "Back to the home page"', async () => {
      const c = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const p = await c.newPage();
      const own = [];
      p.on('pageerror', e => own.push('pageerror: ' + e.message));
      p.on('console', m => {
        if (m.type() === 'error' && !/status of 503/.test(m.text())) own.push('console: ' + m.text());
      });
      await p.route('**/api/public', route => route.fulfill(fulfil));
      await p.goto(base + '/app/');
      await p.waitForSelector(`.card.login h2:has-text("${heading}")`);
      if (fulfil.status === 503) await p.waitForSelector('.alert:has-text("The site is being updated")');
      const a = p.locator('a:has-text("Back to the home page")');
      if ((await a.getAttribute('href')) !== '/') throw new Error('link: ' + (await a.getAttribute('href')));
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 1) throw new Error(wide + ' px wider than the screen');
      await p.screenshot({ path: out + '/dash-failed-' + (fulfil.status === 503 ? 'load' : 'setup') + '-360.png' });
      await c.close();
      if (own.length) throw new Error(own.join(' | '));
    });
  }

  await browser.close();
  if (errors.length) {
    console.log('\n' + errors.length + ' problem(s):\n  ' + errors.join('\n  '));
    process.exit(1);
  }
  console.log('\nall steps passed');
})();
