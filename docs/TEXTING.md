# Betaharah by text message

Everything in Betaharah can be done by text message alone: signing up,
setting up, recording, and managing the account. This page describes how
texting works. Every text the service sends, with its options and its
current wording, is listed in the operator's console under **Texts** (the
registry is `src/app/chat/messages.ts`); the server is
`src/app/conversation.ts`, the engine `src/app/chat/`.

The examples were produced by the engine itself (`test/chat-script.test.ts`
checks the same texts). They assume Lakewood, NJ, on Tuesday 24 November
2026. `>` is what the person sends and `<` what Betaharah sends back.

## How a text reads

Most replies are a sentence, not a menu. A real choice (a custom, which
phone, yes or no) still lists its options, on SMS after `Reply:` and on RCS
as buttons. Recording, status, reminders and the first-time walkthrough do
not add that line: the words she can text are in the sentence, and she can
text them any time.

```
> status
< Day 3 of 7. Mikvah Wednesday night, after 5:16.
```

- There are no digit commands. A digit sent alone is answered like any
  reply that was not understood.
- The main options are `PERIOD, HEFSEK, STATUS, MORE`. `MORE` shows the
  rest in small groups (never more than six options in one text):
  `OTHER ENTRIES` (stain, count broken, immersion), `HISTORY`, `UNDO`,
  `SETTINGS` (reminders, location, customs, calendar, terms, dates) and `ACCOUNT`
  (phones, the sign-in link, setup, deleting the account).
- Each text fits one SMS segment (160 GSM-7 characters) where it can, and
  never more than two (306). At most two texts go back for one received,
  except the first-time walkthrough, which is three.
- Dates are written as the household chooses (DATES, or Settings on the
  website): Hebrew (the default), civil, or both, from the same helpers as
  the website (`src/engine/dates.ts`). The day of a Hebrew date is written
  in Hebrew letters and the month in English letters (`י״ח Cheshvan`), so
  that it is not mistaken for a civil date. Hebrew letters make a text
  UCS-2 (70 characters to a segment instead of 160), so a reply whose
  letters would take it past two segments keeps digits (`18 Cheshvan`).
  Only the dates filled in are changed, never the wording of a text (which
  may show what to type, like `E.g. 3 Adar II`).
  A time is named in plain words first: `today`, `tonight`, `tomorrow`,
  `tomorrow night`, `yesterday`, `last night`, a weekday alone within the
  coming six days (`Thu`, `Shabbos`, `Mon night`); otherwise the weekday and
  the date: `Tue, 16 Kislev` / `Tue, Nov 26` / `Tue, Nov 26 (16 Kislev)`,
  and for a night the date of its evening and the Hebrew date it begins:
  `Mon night, eve of 16 Kislev` / `Mon night, Nov 25` /
  `Mon night, Nov 25 (eve of 16 Kislev)`. A reminder says "today" or
  "tomorrow" only when all the time it may be sent falls on one date. A
  date that was typed is repeated in full with its year. Every default text
  fits its segments in all three settings (test/texts.test.ts); for that,
  three defaults were shortened: the confirmation of a hefsek names the
  first clean day only (`Clean days from ...`), `status.before_first_day`
  is `Clean days begin ... Mikvah ...`, and `status.before_hefsek_later` is
  `Niddah since ... Hefsek can be done ... before ...`.

## How a reply is read

In this order:

1. **The carrier words** (STOP, START, HELP and the others Telnyx acts on)
   are handled first, exactly as before. HELP and START get the wording
   filed with the carrier.
2. **A digit alone, an empty text (a picture), or a text over 400
   characters**: not understood.
3. **The free text the last text asked for**: a ZIP code, or a date ("Nov
   22 night", "11/26", "yesterday", "last night", "9pm").
4. **The options of the last text sent to that phone.** They are kept in
   the household's encrypted record until the next text replaces them, or
   for 24 hours. A reply chooses an option when, ignoring case and
   punctuation, it equals the option's label, or contains one of the
   option's own words as a whole word (a word of its label that no other
   option has, and for the main options their general words), and exactly
   one option matches. Two matching is not understood. A reply that names a
   general word of something else (for example `status` while the options
   of the history are waiting) goes to that word instead.
5. **The general words**, at any time. Each is a list the operator can
   change:

   | Does | Words |
   |---|---|
   | Period began | period, flow, started, bleeding, niddah, saw (and a one-letter slip, such as peroid) |
   | Hefsek done | hefsek, hefsk |
   | Mikvah | mikvah, mikva, tevilah, tovel, dipped, immersion |
   | Bedikah | bedikah, bedika, checked, and "done" when nothing else is waiting |
   | Status | status, where, "when's my mikvah", next |
   | Undo | undo, mistake |
   | Main options | menu, options, more (`?` too; `more` shows MORE's page) |
   | Stain, count broken | stain; broken |
   | History, location, customs, nightfall, vestos | history; location, zip; customs, custom; nightfall; vestos, vesatot |
   | Reminders, kinds, wording | reminders, reminder; kinds; wording |
   | Phones, add, leave | phones, phone; add; leave |
   | Calendar, terms, dates, sign-in link, setup, delete | calendar; terms; dates; web, website; setup; delete |
   | Join (already signed up) | join |
   | On the website only | password, download, export, google, times |

   A word that records takes a time or a date after it: `period now`,
   `period last night`, `period yesterday 9pm`, `period Nov 22 night`,
   `hefsek yesterday`, `hefsek 11/26`. A few settings take one too:
   `location 08701`, `reminders on`, `reminders off`, `wording discreet`,
   `terms hebrew`, `dates both`, `calendar link`, `pause vestos`, `resume vestos`,
   `delete account`.
6. **A question that is still waiting** (when it started, which day, the
   zip code): an unclear reply asks the same question again and changes
   nothing.
7. **Otherwise**: `Not sure I caught that. You can text "period", "hefsek",
   "mikvah", "status", or "help".` Nothing is changed.

A one-letter slip on a core word (peroid, hefsk, mikva, staus, remiders) is
read as that word.

**With Claude** (when the operator saved an Anthropic key; see
[OPERATOR.md](OPERATOR.md)): a text that would get step 6 or 7, or that
names an action but says when in words the engine does not read ("I got my
period this morning"), is first read by Claude (`src/app/chat/understand.ts`).
Claude may only name one command and fill in a date, a part of the day, a
clock time or a ZIP code; the engine reads the command made from it as if
she had typed it. Before anything is recorded or changed she is asked:

```
> I got my period this morning
< Did you mean "period 11/24/2026 day"? Reply YES to do that, or NO.
```

YES does exactly that command; NO changes nothing. A command that changes
nothing (status, menu, reminders) is answered at once. If Claude is not
sure or cannot be reached, the answer is steps 6 and 7 as above.

## Signing up

A text from a number that has no account is answered only if the operator
allows sign-up by text (`textSignup`, off as shipped), sign-up is not
closed, the number has an allowed prefix and is not reserved for fiction,
and the limits below are not reached. The exception is a phone joining an
account with a code, which works in every mode.

```
> Hi
< Betaharah: a mikvah calendar by text. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help. Terms: betaharah.com/terms
  Reply: JOIN
> yes
< Welcome to Betaharah. What's your zip code? It's just for sunset times. A Canadian postal code is fine too, or text skip.
```

`JOIN`, `yes`, `ok`, `start` and `sign me up` all create the account (any
case, punctuation ignored). A second text that is one of those is not
dropped by the one-reply-a-day cap. `HELP` and `INFO` still get the filed
carrier reply. `START` from a phone that already has an account, or while
sign-up by text is off, still gets the filed START reply.

By invitation, JOIN and an invitation word creates the account; anything
else gets one text saying sign-up is by invitation, and a word that is not
valid gets one text. While sign-up is closed, nothing is sent: each reply
costs money and invites more texts. A word after JOIN that is not valid
never creates an account.

**Limits for numbers without an account** (constants in
`src/app/conversation.ts`, counted by keyed fingerprints only): one reply
per number in 24 hours, 50 replies a day for the site, 25 accounts a day by
text, and 30 texts an hour from any one number. HELP and START have their
own limits (4 per number a day, 100 a day for the site).

## Setup

Joining turns reminders on. The only question is the zip code, for sunset
times. A typo asks again and keeps her place. Customs stay on the stricter
standard until she changes them on the website (or texts `customs`). Nothing
asks when her last period began.

```
> 08701
< Got it, Lakewood (08701). You're all set and reminders are on. Text "reminders off" anytime, or STOP to unsubscribe.
< Here's how to use it - just text me in plain English:
  - Period: "period", "started last night", or "got my period Tuesday"
  - Hefsek: "hefsek today"
  - Mikvah: "went to the mikvah"
  - Dates: "status" or "when's my mikvah?"
  - Undo a mistake: "undo"
< I'll text you discreet reminders for hefsek, bedikos, booking the mikvah, mikvah night, and onah. Reply "done" or text "reminders" to change them.

  We start with the stricter customs. You can customize them or see your full calendar at betaharah.com (or text "web" for a sign-in link). Text "help" anytime.
```

`skip` leaves the zip for later and still sends the walkthrough. `setup`
starts the zip question again.

## Recording

```
> period
< When did it start? Tonight, last night, or another day?
> last night
< Got it. Hefsek from Shabbos.
> hefsek today
< Got it. Clean days start tomorrow, mikvah Wednesday night after 5:16.
> went to the mikvah
< Mazel tov, you're tehorah.
> thanks
< Anytime.
```

A period, hefsek or mikvah that already names the day is recorded at once
(`started last night`, `got my period Tuesday`, `hefsek today`, `mikvah
11/13`). `peroid`, `hefsk`, `mikva`, `staus` and `remiders` are read as the
words they were meant to be. `undo` takes the last entry off. `?` is a
short reminder of what she can text. `DELETE` (the word itself, not `yes`)
confirms deleting the account.

- Stain and count broken (under MORE, OTHER ENTRIES) ask "when?" with the
  same options as PERIOD. The immersion is there too, optional: it asks
  which night (TONIGHT at night, LAST NIGHT, ANOTHER DAY). Nothing prompts
  for it.
- A date is month/day (`11/22`, `11/22/26`) or a month name and day (`nov
  22`, `november 22 2025`). Without a year it is the most recent such date
  not after today. A period, stain or broken count needs day, night or a
  time after the date ("night" is the night that begins that evening); a
  hefsek or immersion takes the date alone.
- A Hebrew date in English letters, day then month, is read too: `15
  kislev day`, `period 3 teves night`, `hefsek 12 kislev`, with the usual
  spellings (`cheshvan`/`heshvan`, `tevet`/`teves`, `shevat`/`shvat`,
  `adar i`/`adar 1`, `adar ii`/`adar2`...). It is the most recent such date
  that has begun. Its night is the night before its day (`15 kislev
  night` began on the evening of 14 Kislev), and a clock time is the time
  within that Hebrew date (after sunset: the evening before). In a leap
  year, plain `adar` asks which one (`date.adar`).
- Every website check applies (no period open, before the period began, a
  time to come, already recorded); a refusal for a written date adds the
  date as it was read: `Not recorded: no period is open. (Read as Thu, 7
  Kislev 5786.)`
- A time shortly after sunrise or sunset adds `Counted as night: sunset
  was 4:31 PM.` (information only). "Shortly" is the account's "Texts close
  to sunrise or sunset" setting (Reminders, Advanced): 60 minutes for new
  accounts; an account keeps the number it saved.
- `undo` removes the latest entry of the last 48 hours and gives the
  status; `history` lists the latest five as FIRST to FIFTH, and erasing
  one asks YES or NO.
- A phone that may not record (set on the website) is told so, and can use
  everything else.

## Status

`status` (or `where`) answers in the words of the phase: `You're tehorah.` (with
the next onah when there is one), `Niddah since ... Hefsek from ...`,
`Clean days begin ...`, `Clean day 3 of 7. Mikvah ... after ...`, `Mikvah
tonight after ...`. Its options are PERIOD, HEFSEK, HISTORY, MORE.

## Reminders

Off for each phone until turned on (`reminders`, then `TURN ON`, or
`reminders on`), which is the consent:

```
< Reminders are on for this phone (ending 0101). This phone agrees to receive reminder texts from Betaharah. Msg frequency varies. Msg&data rates may apply. Reply STOP to stop, HELP for help.
  Reply: KINDS, STATUS
```

The hefsek reminder offers `DONE`, which records the hefsek on the day the
reminder was about; every other reminder offers `STATUS`:

```
< Hefsek taharah: today, before sunset at 4:33 PM.
  Reply: DONE, STATUS
> done
< Recorded: hefsek today. Clean days from tomorrow. Mikvah Thu night, eve of 24 Kislev after 5:16 PM.
  Reply: UNDO, STATUS
```

`kinds` shows which kinds this phone gets, and each option (TAHARA, AM
BEDIKAH, PM BEDIKAH, MIKVAH NIGHT, BOOKING, ONAH) turns one on or off.
`wording` chooses plain or discreet wording for the whole account (the
discreet hefsek reminder is `H today before 4:33 PM.`, with the same
options). The other reminder times are set on the website.

`bedikos` (or BEDIKOS from REMINDERS; `bedikot` is understood too) sets the bedikah reminders of the
account; DAYS asks which clean days, and the numbers written in reply are
data (`1 2 7`, `1,7`, `1-3 7`, or a single `7`):

```
> bedikos
< Bedikah reminders are on: clean days all 7; morning on; before sunset on.
  Reply: DAYS, MORNING OFF, BEFORE SUNSET OFF, MENU
> days
< Bedikah reminders on clean days all 7. Other days: their numbers, such as 1 2 7.
  Reply: ALL DAYS, 1 AND 7, MENU
> 1 and 7
< Changed. Bedikah reminders are on: clean days 1 and 7; morning on; before sunset on.
  Reply: DAYS, MORNING OFF, BEFORE SUNSET OFF, MENU
```

`shabbos` (or SHABBOS from REMINDERS; `shabbat` is understood too) shows the time of the text before
Shabbos and Yom Tov; a time written in reply (`8:30 AM`, `9`, `13:00`)
changes it.

### Shabbos and Yom Tov

Nothing is sent from candle lighting until nightfall. What would fall in
that time is one text, the morning the days begin (default 9:00 AM; at the
latest 90 minutes before candle lighting): a first line, then one line per
day's reminder in time order, the morning and before-sunset bedikah of a day
on one line. Each line is its own text in the registry (`reminder.rest.*`,
plain and discreet), so the operator can word each:

```
< Over Shabbos. Tomorrow: clean day 2, bedikah morning and before 4:32 PM.
  Reply: STATUS
< Over Yom Tov and Shabbos. Tomorrow: clean day 3, bedikah morning and before 7:42 PM. Fri: clean day 4, bedikah morning and before 7:43 PM. Shabbos: clean day 5, bedikah morning and before 7:44 PM.
  Reply: STATUS
```

It is one queued item per phone (`rest:<first day>`): a refresh updates it
until it is sent and never sends it again. Each sent text keeps the keys of
the reminders it carried (`covered`); what becomes known later, before
candle lighting, goes at once as `rest:<day>:more:<n>` with only the new
lines; after the days end, `rest:<day>:after` brings only what is still
ahead and no text brought. Too long for two segments, it goes as two texts,
split between lines.

## Settings, phones and the account

- **Location**: `location` shows it; a ZIP code then changes it, or
  `location 11219` at once. By RCS, a location shared without a question
  asks YES or NO. Places outside the US and Canada are set on the website.
- **Customs**: `customs` lists them in three pages of options (and ALL 12
  goes through all twelve); each custom offers its options and KEEP.
  Pausing vestos asks YES or NO; `resume vestos` turns them back on
  (`vesatot` is understood too, as are the other earlier spellings).
- **Calendar**: CREATE LINK, SHOW LINK, NEW LINK (YES or NO), REMOVE LINK
  (YES or NO). Google Calendar is connected on the website.
- **Terms**: HEBREW or ENGLISH, for the calendar and the website; texts
  are always in English letters.
- **Dates**: HEBREW, CIVIL or BOTH, for the texts, the calendar and the
  website (`dates civil` at once). The change is confirmed with today's
  date written the new way: `Changed: dates are Hebrew and civil, e.g. Tue,
  Nov 24 (14 Kislev).`
- **Phones**: `phones` lists them (first, second...); ADD gives an
  eight-letter code that the other phone texts back as `JOIN <code>` within
  7 days (nothing is sent to the other phone); REMOVE asks which, then YES
  or NO; LEAVE asks YES or NO (the only phone cannot leave). At most four
  phones.
- **WEB LINK**: one plain SMS with a sign-in link that works once, within
  10 minutes, for this phone only.
- **Delete account**: asks YES or NO; the account is deleted before the
  reply is sent.

Anything that cannot be undone asks YES or NO first: erasing an entry,
removing a phone, leaving, deleting the account, replacing or removing the
calendar link, pausing vestos, and a shared location.

## The texts filed with the carrier

Three texts keep the wording filed for the toll-free verification and
carry no options line: the sign-in code (`Betaharah code: {code}. It
expires in {minutes} minutes. Do not share it.`), the reply to HELP
(`Betaharah: text ? for commands. Help: admin@betaharah.com. Reply STOP to
opt out.`) and the reply to START (`Betaharah: you're subscribed to
reminder texts. Message frequency varies. Msg&data rates may apply. Reply ?
for help, STOP to opt out.`). The operator can change them like the others;
the Texts page marks them.

## The operator's wording

The console's **Texts** page shows every message, grouped, with when it
is sent, how it looks by SMS and by RCS with example values, and its
length and number of segments. The operator can change each body (with its
placeholders), each option label, the general words and the prefix of the
options line. The changes are one readable row of the `site` table
(`texts`), loaded with the site's settings in its one query, so a text
costs no extra query. A change is checked before it is saved:

- required placeholders present, no unknown placeholder;
- only GSM-7 characters (the one that is not is named);
- the whole text with the example values and the options line at most 306
  characters (two segments);
- labels: 1 to 20 letters, digits and spaces, unique within the message,
  no word the carrier acts on (STOP, START, HELP, INFO, CANCEL, END, QUIT,
  ...), and no general word of another action;
- general words: one word each, not digits only, not a carrier word, in
  one list only, and not a word of an option that does something else.

The ids of the options (what each does) are fixed in the code.

## How the server runs it

`converse()` (pure: no database, network, clock or randomness of its own)
gets the household, the phone's pending options (`ChatState`: the
message's key, the options as shown, what free text it asked for, and what
its options need, such as the history's entry ids), the text, and the
operator's wording; it returns the texts, the new options, the effects
only the server can carry out (a code for a phone, removing a phone,
leaving, deleting the account, the sign-in link) and whether the household
changed. Every received text takes this one path: the webhook, the test
account's "Try a text" box, and the console's simulator.

Reminders are queued with their message key and values and rendered in the
operator's wording when they are sent; a reminder sent becomes the last
text to that phone, so its options (DONE, STATUS) answer the next reply.
