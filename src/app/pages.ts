/**
 * The Help, Privacy, Terms and Donate pages. They are written by the server so
 * that they can name the person who runs the site, and list the ways to give,
 * as set in the operator's console. Every value the operator sets goes
 * through escapeHtml.
 */
import { NO_TEXTS, optionsLine, optionsOf } from './chat/site-texts';
import { ADMIN_EMAIL, claudeReady, donateReady, googleReady, MAX_MESSAGES_KEPT, MAX_PHONES, MAX_REMOVED_KEPT, PRIVACY_EMAIL, smsReady, type Site } from './model';

export const LAST_UPDATED = 'November 24, 2026';

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** One titled part of a page. `id` is the anchor the table of contents links to. */
interface Section {
  id: string;
  title: string;
  body: string;
}

interface Doc {
  title: string;
  /** Shown under the heading: the page's purpose, in a sentence or two (HTML). */
  intro: string;
  /** The search-result and share summary: plain text, under about 160 characters. */
  description: string;
  updated?: boolean;
  /** Whether search engines may list the page. Privacy and Terms may: Google's review of the sign-in looks for them. */
  indexable?: boolean;
  /** The page's own address, for the share tags: '/help'. */
  path: string;
  /** Whether the Donate page exists, and so is linked from the navigation. */
  donate: boolean;
  sections: Section[];
}

const SHARE_IMAGE = 'https://betaharah.com/brand/og-1200x630.png';

const donateLink = (donate: boolean): string => (donate ? '<a href="/donate">Donate</a>' : '');

function siteHeader(donate: boolean): string {
  return `<a class="skip" href="#main">Skip to the content</a>
<header class="site">
  <a class="brand" href="/"><img class="mark" src="/favicon.svg" alt="" width="28" height="28">Betaharah</a>
  <nav aria-label="Site"><a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a>${donateLink(donate)}<a class="button" href="/app/">Sign in</a></nav>
</header>`;
}

function siteFooter(donate: boolean): string {
  return `<footer class="site"><a href="/">Home</a><a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a>${donateLink(donate)}</footer>`;
}

function layout(doc: Doc): string {
  const full = `${doc.title} · Betaharah`;
  const toc = doc.sections.map(s => `<li><a href="#${s.id}">${s.title}</a></li>`).join('');
  const sections = doc.sections.map(s => `<section id="${s.id}" aria-labelledby="${s.id}-h">\n<h2 id="${s.id}-h">${s.title}</h2>\n${s.body}\n</section>`).join('\n\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${doc.indexable ? 'index,follow' : 'noindex'}">
<title>${escapeHtml(full)}</title>
<meta name="description" content="${escapeHtml(doc.description)}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#2a3c6e">
<meta property="og:site_name" content="Betaharah">
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(full)}">
<meta property="og:description" content="${escapeHtml(doc.description)}">
<meta property="og:url" content="https://betaharah.com${doc.path}">
<meta property="og:image" content="${SHARE_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(full)}">
<meta name="twitter:description" content="${escapeHtml(doc.description)}">
<meta name="twitter:image" content="${SHARE_IMAGE}">
<link rel="preload" href="/fonts/heebo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/bellefair-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="/pages.css">
</head>
<body class="doc-page">
${siteHeader(doc.donate)}
<main class="doc" id="main">
<header class="doc-head">
<h1>${escapeHtml(doc.title)}</h1>
${doc.updated ? `<p class="updated">Last updated ${LAST_UPDATED}</p>` : ''}
<p class="intro">${doc.intro}</p>
</header>
<nav class="toc" aria-labelledby="toc-title">
<p class="toc-title" id="toc-title">On this page</p>
<ol>${toc}</ol>
</nav>
${sections}
<p class="to-top"><a href="#main">Back to the top</a></p>
</main>
${siteFooter(doc.donate)}
</body>
</html>
`;
}

/** Who runs the site, as a sentence fragment, and how to reach them. */
function contact(site: Site): { who: string; how: string } {
  const name = site.config.contactName.trim();
  const who = name ? escapeHtml(name) : 'Betaharah';
  const extra = site.config.contactEmail.trim();
  const listed = new Set([PRIVACY_EMAIL, ADMIN_EMAIL]);
  const more = extra && !listed.has(extra) ? ` You can also write to <a href="mailto:${escapeHtml(extra)}">${escapeHtml(extra)}</a>.` : '';
  const how = `Privacy questions: <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>. The person who runs the site: <a href="mailto:${ADMIN_EMAIL}">${ADMIN_EMAIL}</a>.${more}`;
  return { who, how };
}

function textingNumber(site: Site): string | null {
  return smsReady(site) ? (site.secrets.telnyxNumber ?? null) : null;
}

/** The number to text JOIN to, when a person may sign up that way (the same rule as GET /api/public). */
function joinNumber(site: Site): string | null {
  return site.config.textSignup && site.config.signup !== 'closed' ? textingNumber(site) : null;
}

/** A texting number as a link that opens the phone's messages: '+18885550100' is shown as (888) 555-0100. */
function numberLink(number: string, body?: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(number);
  const shown = m ? `(${m[1]}) ${m[2]}-${m[3]}` : number;
  const href = `sms:${number}${body ? `?body=${encodeURIComponent(body)}` : ''}`;
  return `<a class="nowrap" href="${escapeHtml(href)}">${escapeHtml(shown)}</a>`;
}

/** What each main option does, by its id (the labels are the operator's: src/app/chat/messages.ts). */
const MAIN_MEANINGS: Record<string, string> = {
  period: 'A period began. The reply asks when: now, last night, or another day.',
  hefsek: 'Hefsek taharah done: today, yesterday, or another day.',
  status: 'Where things stand.',
  more: 'History, undo, a stain, the settings and the account.',
};
export function helpPage(site: Site): string {
  const c = contact(site);
  const number = textingNumber(site);
  const join = joinNumber(site);
  const rows = optionsOf(site.texts ?? NO_TEXTS, 'menu.main')
    .map(([id, label]) => `  <tr><td><code>${escapeHtml(label)}</code></td><td>${MAIN_MEANINGS[id] ?? ''}</td></tr>`)
    .join('\n');
  const line = optionsLine(site.texts ?? NO_TEXTS, optionsOf(site.texts ?? NO_TEXTS, 'menu.main').map(([, l]) => l));
  return layout({
    title: 'Help',
    path: '/help',
    description: 'How to start with Betaharah, record dates by text message, set reminders, and see your mikvah calendar in Google Calendar or any calendar app.',
    donate: donateReady(site),
    intro: 'How to start, how to record by text message, and how to see the dates in your calendar.',
    sections: [
      {
        id: 'getting-started',
        title: 'Getting started',
        body: `<ol class="steps">
  ${googleReady(site) ? '<li><strong>Sign in with Google, or with your phone number.</strong> With Google, nothing else is asked. With a phone, you get a six-digit code by text and type it in. If you like, you can also set a password for a phone under Settings.</li>' : '<li><strong>Sign in with your phone number.</strong> You get a six-digit code by text message and type it in. There is nothing else to fill in. If you like, you can also set a password under Settings, and sign in with that.</li>'}
  <li><strong>Choose your location.</strong> Sunrise, sunset and nightfall are calculated for it.</li>
  <li><strong>Choose your customs.</strong> Until you save them, the calendar uses the stricter option of each.</li>
  <li><strong>Record the most recent dates</strong>: when the last period began, and its hefsek taharah. Once the seven clean days are over, the calendar takes it that she immersed on the mikvah night.</li>
  <li><strong>Optional: put it in your calendar and turn on text reminders</strong>, both under Settings.</li>
</ol>`,
      },
      {
        id: 'by-text',
        title: 'Recording by text message',
        body: `${number ? `<p class="number-line">Text <strong>${numberLink(number)}</strong> from a phone that is on your account.</p>` : '<p class="number-line">Text messaging is not available on this site yet. Everything can be recorded on the website.</p>'}
<p>Every text ends with its options, for example <code>${escapeHtml(line)}</code>. Reply with one of them, or in words. On a phone with RCS they are buttons.</p>
<table class="commands">
  <caption>The main options</caption>
  <thead><tr><th scope="col">Option</th><th scope="col">Meaning</th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>
<p>A time or a date can go with the word: <code>period last night</code>, <code>period Nov 22 night</code>, <code>hefsek yesterday</code>. Every reply says what was recorded, and offers UNDO.</p>`,
      },
      {
        id: 'text-only',
        title: 'Using it by text only',
        body: `<p>An account can be created and used entirely by text message.</p>
${
  join
    ? `<p class="number-line">To start, text <strong>JOIN</strong> to <strong>${numberLink(join, 'JOIN')}</strong>. The replies ask for the ZIP code, the customs and the most recent dates, each with its options.</p>`
    : '<p class="number-line">Signing up by text message is not open on this site at the moment. You can sign up on the website.</p>'
}
<ul>
  <li><strong>A second phone</strong>: MORE, then ACCOUNT, PHONES and ADD give a code. The other phone texts <code>JOIN</code> and the code to the same number.</li>
  <li><strong>STOP</strong> stops all texts to the phone, <strong>START</strong> turns them back on, <strong>HELP</strong> sends a short description.</li>
  <li>The site texts only numbers that texted it, and a number asking on the website for a sign-in code or a code to add it to an account.</li>
</ul>`,
      },
      {
        id: 'reminders',
        title: 'Reminders',
        body: `<p>Reminders are off until you turn them on for a phone, under Settings or by text (REMINDERS, then TURN ON). You choose which ones each phone receives and when. Nothing is sent on Shabbos or Yom Tov: what falls on those days is sent beforehand, or held until afterwards, or dropped, depending on what it is.</p>
<p>To stop all texts to a phone, reply <strong>STOP</strong>. To turn them back on, reply <strong>START</strong>. Reply <strong>HELP</strong> for a short description. Message frequency varies with your settings. Message and data rates may apply.</p>`,
      },
      {
        id: 'calendar',
        title: 'Seeing it in your calendar',
        body: `<p>There are two ways, both optional.</p>
<ul>
  <li><strong>Google Calendar.</strong> Under Settings, connect Google Calendar. That is separate from signing in. The site creates one new calendar and keeps it up to date within about a minute of each change. It can see and change only that one calendar. To share it with your spouse, share that calendar from Google Calendar.</li>
  <li><strong>A subscription link</strong>, for Apple Calendar, Outlook, or Google Calendar without connecting an account. Under Settings, create the link and add it in your calendar app as a subscribed calendar (in Google Calendar: Other calendars, +, From URL). The calendar app decides how often it looks for changes; Google says it can take up to 12 hours. Anyone who has the link can read the calendar, so treat it like a password. You can replace or remove it at any time.</li>
</ul>
<p>By default your calendar app shows only the onos, the start of each period and the hefsek taharah; the niddah days, the seven clean days and the mikvah night can be switched on under Settings, Calendar.</p>
<p>Event titles can be written in words or as symbols only, for a calendar other people may see.</p>`,
      },
      {
        id: 'sharing',
        title: 'Sharing an account',
        body: `<p>Husband and wife can use one account. Under Settings, add the second phone: a code is texted to it, and once it is entered that phone can sign in, record by text and receive its own choice of reminders. By text, a phone on the account texts <code>ADD</code>, and the other phone texts <code>JOIN</code> and the code it got. An account can have up to ${MAX_PHONES} phones.</p>`,
      },
      {
        id: 'terms',
        title: 'English or Hebrew terms',
        body: `<p>The site is in English. Under Settings you can choose whether halachic terms are written in English letters (hefsek taharah) or in Hebrew (<span lang="he">הפסק טהרה</span>). The choice also applies to the calendar events.</p>
<p>Dates are written with the Hebrew date, the civil date, or both (Settings, Language and dates, or <code>DATES</code> by text), after a plain day such as <em>tomorrow</em>, <em>Thursday</em> or <em>Monday night</em>; a night is named by the evening it begins, and a Hebrew date can also be texted, as in <code>period 15 kislev night</code>.</p>`,
      },
      {
        id: 'what-it-is-not',
        title: 'What this is not',
        body: `<p class="callout">The calendar calculates dates from what you record and the customs you choose. It does not give halachic rulings. Where a vest kavua may have been established, it says so but does not apply it.</p>`,
      },
      {
        id: 'contact',
        title: 'Contact',
        body: `<p>This site is run by ${c.who}. ${c.how}</p>
<p class="credit">Places for ZIP and postal codes: postal code data from <a href="https://www.geonames.org/">GeoNames</a>, licensed under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, shortened and rounded.</p>`,
      },
    ],
  });
}

export function privacyPage(site: Site): string {
  const c = contact(site);
  return layout({
    title: 'Privacy',
    path: '/privacy',
    description: 'What Betaharah keeps, how it is encrypted, who can see it, and how to download or delete your data. No advertising, no analytics, no tracking.',
    donate: donateReady(site),
    updated: true,
    indexable: true,
    intro: `Betaharah is a free service run by ${c.who}. It has no advertising, no analytics and no tracking. This page says exactly what is kept and who can see it.`,
    sections: [
      {
        id: 'kept',
        title: 'What is kept',
        body: `<ul>
  <li><strong>Your phone number</strong>, if you add one, and the number of any other phone on the account.</li>
  <li><strong>If you sign in with Google:</strong> the email address and name on that Google account, used only to recognize you. The site asks Google for <code>openid</code>, <code>email</code> and <code>profile</code> for sign-in, and nothing else at that step.</li>
  <li><strong>Your settings</strong>: location, customs, reminder choices.</li>
  <li><strong>The dates you record</strong>, and the last ${MAX_REMOVED_KEPT} entries you removed (so that a mistake can be traced).</li>
  <li><strong>The last ${MAX_MESSAGES_KEPT} text messages</strong> between your phones and the service.</li>
  <li><strong>If you set a password</strong>: a salted, keyed hash of it, from which the password cannot be read.</li>
  <li><strong>If you connect Google Calendar</strong>: a token from Google that lets the site manage the one calendar it creates. The only calendar permission asked for is <code>https://www.googleapis.com/auth/calendar.app.created</code>. The site cannot see your other calendars or your contacts.</li>
</ul>
<p>A name or email is kept only when you sign in with Google. A date of birth is never asked for.</p>`,
      },
      {
        id: 'by-text',
        title: 'Signing up by text',
        body: `<p>An account can also be created by texting JOIN to the site's number. Texting JOIN counts as the request to create an account and to receive the replies. A phone joins an existing account by texting JOIN and the code that a phone on that account got by texting ADD. The site does not text a number that has not texted it, except a sign-in code or a code to add a phone that a person asked for on the website by entering that number. What is kept, how it is protected and how it can be deleted are the same as for an account made on the website.</p>`,
      },
      {
        id: 'protected',
        title: 'How it is protected',
        body: `<ul>
  <li>Everything about your account, including the dates, settings, phone numbers, messages and the Google token, is encrypted (AES-256-GCM) before it is written to the database.</li>
  <li>The table used to look up an account by phone number holds only a keyed fingerprint of each number, not the number.</li>
  <li>Reminder texts waiting to be sent are encrypted too.</li>
  <li>Each account can be read only through its own sign-in, a text from one of its own phones, or its own calendar link. One account cannot read another.</li>
  <li>All connections use HTTPS. The only cookie is the one that keeps you signed in.</li>
</ul>
<div class="callout">
<p><strong>What encryption does not do.</strong> The encryption key is held by the server, apart from the database. That protects your data if the database alone is copied or looked through. It does not hide your data from the server itself: the server has to read your dates to work out the calendar and send reminders. The person who operates the site can open an account. The operator's console lists each account's phone numbers, the Google email used to sign in, and how many texts the account was sent this month. It does not show an account's text messages or its stored calendar entries. The operator sees the words of your texts only if the site asks whether you want to share them and you reply YES; they are then shown without your number, name or account.</p>
</div>`,
      },
      {
        id: 'others',
        title: 'Who else handles it',
        body: `<ul>
  <li><strong>Cloudflare</strong> hosts the site and the database. The database contents are encrypted as described above. Cloudflare handles each request, including your network address, in order to deliver it.</li>
  <li><strong>Telnyx</strong> and the mobile carriers deliver the text messages, so they handle your phone number and the words of each text. If that matters to you, choose the "discreet" wording for reminders, which uses letters and times only.</li>
  <li><strong>Google</strong>, if you sign in with Google or connect a calendar. Sign-in receives the email and name on that account. Connecting a calendar writes the events into a calendar the site creates in your Google account.</li>
${claudeReady(site) ? '  <li><strong>Anthropic</strong>, whose Claude reads a text message the site does not understand on its own (for example "I got my period this morning"), to work out which command it means. Only those texts are sent, with the local date and time and the last text the site sent to that phone; never your phone number or name. Anything that would change your records is asked first, and changed only if you reply YES.</li>\n' : ''}${donateReady(site) ? '  <li><strong>Payment services</strong>, if you donate: the links on the <a href="/donate">Donate page</a> lead to other sites, which have their own terms and privacy policies. The payment is made there; this site never sees card or bank details.</li>\n' : ''}</ul>
<p><strong>Limited Use.</strong> Betaharah's use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. Information received from Google is used only to sign you in and, if you connect it, to keep the one calendar this site creates. It is not sold, not used for advertising, and not used to train a model.</p>
<p>Your information is not sold, rented or given to anyone else. No mobile information is shared with third parties or affiliates for marketing or promotional purposes. Text-message opt-in data and consent are not shared with any third party.</p>`,
      },
      {
        id: 'logs',
        title: 'Logs and limits',
        body: `<p>The server keeps no log of the pages or addresses requested. Errors are logged without any account's data. To stop abuse of sign-in codes, a keyed fingerprint of the network address that asked for a code is kept for up to one hour. The same kind of fingerprint is kept for ten minutes for the "Try it" calendar on the home page; the dates tried there are not kept at all.</p>`,
      },
      {
        id: 'calendar-link',
        title: 'The calendar link',
        body: `<p>If you create a calendar subscription link, anyone who has that link can read your calendar without signing in. Share it only with your spouse. You can replace or remove the link under Settings; the old one stops working at once.</p>`,
      },
      {
        id: 'your-data',
        title: 'Seeing, taking and deleting your data',
        body: `<p>Under Settings you can download everything kept about your account, and you can delete the account. Deleting removes all of it from the database immediately and withdraws the site's access to your Google calendar (the calendar itself stays in your Google account for you to delete). Cloudflare keeps a restore history of the database for 7 days; after that, deleted data cannot be recovered by anyone.</p>
<p>Replying STOP to a text stops all texts to that phone.</p>`,
      },
      {
        id: 'adults',
        title: 'Adults only',
        body: '<p>This service is for adults.</p>',
      },
      {
        id: 'changes',
        title: 'Changes and contact',
        body: `<p>If this page changes in a way that matters, the change is noted here with a new date. ${c.how}</p>`,
      },
    ],
  });
}

/** Where a link leads, for the line under its button: 'www.paypal.com'. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The ways to give that the operator entered in the console. The site takes
 * no payment: each way is a plain link to the operator's own payment page, or
 * the note (for a way without a link). Only called when donateReady(site).
 */
export function donatePage(site: Site): string {
  const { links, note } = site.config.donate;
  const buttons = links.length
    ? `<ul class="give-links">
${links.map(l => `  <li><a class="button give-link" href="${escapeHtml(l.url)}" rel="noopener noreferrer">${escapeHtml(l.label)}</a><span class="give-host">Opens ${escapeHtml(hostOf(l.url))}</span></li>`).join('\n')}
</ul>`
    : '';
  const written = note ? `<p class="give-note">${escapeHtml(note)}</p>` : '';
  const elsewhere = links.length ? "Each link opens the payment service's own site. The payment is made there, under that service's terms and privacy policy. " : '';
  return layout({
    title: 'Donate',
    path: '/donate',
    description: 'Betaharah is free. Ways to give toward what it costs to run, for anyone who wants to.',
    donate: true,
    intro: 'Betaharah is free. This page lists ways to give toward what it costs to run, for anyone who wants to.',
    sections: [
      {
        id: 'costs',
        title: 'What it costs to run',
        body: `<p>The site has no charge, no advertising and nothing to buy. The person who runs it pays for:</p>
<ul>
  <li>every text message, sent or received: about 1 cent each. Sign-in codes, replies and reminders are all text messages.</li>
  <li>the phone number the texts come from: about $1 a month.</li>
</ul>`,
      },
      {
        id: 'optional',
        title: 'Giving is optional',
        body: '<p>The service is the same for everyone, whether or not they give. Nothing on the site depends on it, and the site is not told who gives.</p>',
      },
      {
        id: 'ways',
        title: 'Ways to give',
        body: `${buttons}
${written}
<p>${elsewhere}Betaharah never sees card or bank details.</p>`,
      },
    ],
  });
}

export function termsPage(site: Site): string {
  const c = contact(site);
  return layout({
    title: 'Terms',
    path: '/terms',
    description: 'The terms for using Betaharah, a free mikvah calendar by text message: what it calculates, text messages, your account, and no warranty.',
    donate: donateReady(site),
    updated: true,
    indexable: true,
    intro: `Betaharah is a free service run by ${c.who}. By using it you agree to the following.`,
    sections: [
      {
        id: 'what-it-does',
        title: 'What it does, and what it does not',
        body: `<ul>
  <li>It calculates dates from what you record, by the customs you select, for the location you choose. If something is recorded wrongly or a setting does not match your custom, the result will be wrong.</li>
  <li><strong>It does not give halachic rulings.</strong> It calculates dates from what you record and the customs you choose.</li>
  <li>Times are astronomical calculations for your location. They can differ by a minute or two from a printed calendar. Do not rely on the last minutes before a time.</li>
  <li>It is not medical advice.</li>
  <li>You are responsible for checking what it shows. Text messages and calendar updates can be late or fail to arrive.</li>
</ul>`,
      },
      {
        id: 'text-messages',
        title: 'Text messages',
        body: `<dl class="terms-list">
  <dt>Program</dt>
  <dd>Betaharah. Sign-in codes when you ask for one; a code to add a phone to an account when someone on that account asks for it on the website; replies to the texts you send; and, only if you turn them on, reminders about the dates in your calendar.</dd>
  <dt>Consent</dt>
  <dd>You ask for a sign-in code by entering your number on the sign-in page. Or you create an account by texting JOIN to the site's number: texting JOIN counts as your request to create an account and to receive the replies. A phone texting JOIN and a code joins the account that made the code. Reminders are off until you turn them on for a phone, on the website or by texting REMINDERS ON. Add only phones whose owners have agreed. Consent to receive texts is not a condition of anything.</dd>
  <dt>Frequency</dt>
  <dd>Message frequency varies with your settings and your calendar.</dd>
  <dt>Cost</dt>
  <dd>The service is free. Message and data rates may apply from your mobile carrier.</dd>
  <dt>Stopping</dt>
  <dd>Reply <strong>STOP</strong> to any text to stop all texts to that phone. Reply <strong>START</strong> to turn them back on. Reply <strong>HELP</strong> for help, or see the <a href="/help">Help page</a>.</dd>
  <dt>Carriers</dt>
  <dd>Carriers are not liable for delayed or undelivered messages.</dd>
  <dt>Privacy</dt>
  <dd>See the <a href="/privacy">Privacy page</a> for how phone numbers are handled.</dd>
</dl>`,
      },
      {
        id: 'account',
        title: 'Your account',
        body: `<ul>
  <li>Use only phone numbers that are yours or whose owner has agreed.</li>
  <li>Keep your sign-in codes, your password and your calendar link to yourself.</li>
  <li>You can delete your account at any time under Settings.</li>
  <li>The operator may limit or remove accounts that abuse the service, and may limit the number of text messages to keep the service free.</li>
</ul>`,
      },
      {
        id: 'warranty',
        title: 'No warranty',
        body: '<p>The service is provided as it is, without any warranty, and may change or stop. To the extent the law allows, the operator is not liable for loss or harm that comes from using it or from relying on what it shows.</p>',
      },
      {
        id: 'contact',
        title: 'Contact',
        body: `<p>${c.how}</p>`,
      },
    ],
  });
}

/** The answer to any address that is not a page: a 404 with the way back. */
export function notFoundPage(site: Site): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found · Betaharah</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#2a3c6e">
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="/pages.css">
</head>
<body class="doc-page">
${siteHeader(donateReady(site))}
<main class="doc" id="main">
<header class="doc-head">
<h1>Page not found</h1>
<p class="intro">There is no page at this address. It may have been typed wrongly, or a link may be out of date.</p>
</header>
<p class="not-found-links"><a class="button primary" href="/">Go to the home page</a> <a href="/app/">Sign in</a> <a href="/help">Help</a></p>
</main>
${siteFooter(donateReady(site))}
</body>
</html>
`;
}
