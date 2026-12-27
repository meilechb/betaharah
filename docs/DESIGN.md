# The design system

One set of rules for every page and component: the home page, Help, Privacy,
Terms, sign-in, the dashboard and the operator console. Apple's Human
Interface Guidelines are the base. Spacing, grid, type and responsive rules
that Apple leaves open for the web come from the other systems listed at the
end, reduced to one scale each. The colours, the two typefaces and the look
stay Betaharah's own.

The values are tokens in `public/site.css`. `test/design.test.ts` fails when a
stylesheet uses a space, text size, line height, weight, corner or breakpoint
that is not listed here. `docs/UI.md` describes the components.

## 1. Order of importance

When two rules conflict, the earlier one wins.

1. **Accessible.** Anyone can read it and operate it (section 2).
2. **Clear.** The main thing on a page is seen first and named literally.
3. **Consistent.** The same thing looks and works the same on every page.
4. **Compact.** Space is saved last, and never below the minimums here.

## 2. Accessibility

| Rule | Value | From |
|---|---|---|
| Text contrast | 4.5:1; 3:1 from 24px, or from 18.5px in weight 600 | Apple, WCAG AA |
| Control borders and icons that carry meaning | 3:1 | WCAG AA |
| Tap target on a touch screen | 44 × 44px | Apple, Fluent |
| Small control with a mouse | 36px high | Apple's minimum on a Mac is 20pt, its default 28pt |
| Smallest text | 12px, everywhere | Apple's minimum on iOS is 11pt; the other systems stop at 12 |
| Text size | in `rem`, so the reader's browser setting applies; the page works at 200% | Apple |
| Colour | never the only signal: a word, a symbol or an icon goes with it | Apple |
| Focus | a 3px outline, always visible | |
| Motion | off under `prefers-reduced-motion` | Apple |

A day in a calendar on a 360px phone is 44px or more in height and about 43px
in width (37px in the home page's example), because seven days share the row.
This is the only exception to 44px.
A link inside a sentence keeps the height of its line.

## 3. Spacing

One 4px scale. The number in the name is the count of 4px steps.

| Token | px | Use |
|---|---|---|
| `--space-half` | 2 | optical alignment inside a component |
| `--space-1` | 4 | icon and its word; tight pairs |
| `--space-2` | 8 | between controls in a row; label and field |
| `--space-3` | 12 | rows of a list; side padding of small controls |
| `--space-4` | 16 | between cards on a phone; padding of a card on a phone; between groups inside a card |
| `--space-6` | 24 | padding of a card from 600px; between cards and columns |
| `--space-8` | 32 | between parts of a page |
| `--space-10`, `-12` | 40, 48 | above a new subject |
| `--space-16` to `-24` | 64, 80, 96 | sections of the home page |

- Things that belong together are closer than things that do not: the space
  inside a group is always smaller than the space around it.
- A space that is not on the scale is not used. A 1px line may be offset by 1px.

## 4. Type

Bellefair for `h1` and `h2` and for the site's name. Heebo for everything else.
Three weights: 400 for text, 500 for labels and links in navigation, 600 for
emphasis and buttons. Every size has one line height, also on the 4px grid.

| Token | Size / line | Use |
|---|---|---|
| `--text-xs` | 12 / 16 | the smallest: tags, counts, the days of a calendar and its key |
| `--text-sm` | 14 / 20 | help, details, small buttons |
| `--text-base` | 16 / 24 | text, fields, buttons, `h3` in a card |
| `--text-lg` | 20 / 28 | lead paragraphs; the site's name on a phone |
| `--text-xl` | 24 / 32 | titles of cards, dialogs and sections; the site's name from 840px |
| `--text-2xl` | 28 / 36 | figures |
| `--text-3xl` | 32 / 40 | the title of a page |
| `--text-4xl` | 40 / 48 | section titles of the home page from 840px |
| `--text-5xl` | 48 / 56 | the headline of the home page from 840px |

- One `h1`. Headings go down one level at a time.
- Sentence case, left aligned, never all capitals. Running text is at most 640px
  wide (`--measure`), and small print at most 70 characters.
- Headings break into lines of similar length, and a paragraph does not leave one
  word alone on its last line (`text-wrap`).
- Size changes at a breakpoint, in steps of the scale, and only for the
  headline and section titles of the home page and the month's title.

## 5. Grid and responsive rules

Layout depends on the width of the window, never on the kind of device.

| Width | Name | Side margin | Layout |
|---|---|---|---|
| under 600 | compact | 16 | one column; sheets from the bottom |
| 600 to 839 | medium | 24 | one column, cards may stand in pairs; dialogs in the middle |
| 840 to 1199 | expanded | 24 | a side column or side list appears; links instead of a menu where they fit |
| 1200 and over | large | 32 | content stops at 1200px; the words in the calendar's days appear |

Under 600px the header of the dashboard's home shows the mark without the site's
name, beside the Calendar | Timeline switch.

- Content widths: 640 for text and forms (`--measure`), 720 for a page of one
  column (`--page-max`), 1200 for a page of several (`--page-wide`). The side
  margin is added to these, so the edges line up on every page.
- What matters first comes first in one column. A second column goes below it.
- Nothing scrolls sideways at 360px.

## 6. Shape and depth

| Token | px | Use |
|---|---|---|
| `--radius-xs` | 4 | swatches, marks |
| `--radius-sm` | 8 | small controls, items in a list |
| `--radius-md` | 12 | buttons, fields, alerts |
| `--radius-lg` | 16 | cards |
| `--radius-xl` | 24 | sheets and dialogs |
| `--radius-pill` | | tags, switches, round buttons |

A card has a line and no shadow. A shadow means that something lies above the
page: a menu, a toast, a dialog. The home page's cards keep their soft shadow,
and the raised part of a switch has a small one.

## 7. Components

- **Buttons.** Heights 36 (small), 44 (standard), 52 (the one main action of a
  sign-in or home page section). Labels are 16px, and 14px on a small button.
  Controls in one row have one height. One primary button in a card or dialog; the
  others are secondary or links. Choices of equal rank are the same size and
  differ in style, not size. A destructive action is never the primary button
  of a page; it is red and asks first.
- **Fields.** 44px high, the label above, help below, the error in the same
  place as the help.
- **Page titles.** Every page has its title above its cards, not inside one.
- **Cards.** No box with a line inside another card: a line between rows is enough.
  Padding 16, and 24 from 600px; 16 in the dashboard's side column.
  Title 24/32.
- **Headers.** The mark is 28px (24px in the dashboard under 840px) and the
  name has one size, on every page.
- **The way back** is the same on every page: a chevron and the name of the page
  it goes to, at the top left.

## 8. Exceptions

- The drawing of an iPhone on the home page (`.iphone`, `.imsg`) copies Apple's
  Messages and keeps its sizes.
- The colours of "Continue with Google" are set by Google.
- Raw colours are allowed only in the home page's closing panel and shadows.

## 9. What was taken from where

| Source | Taken |
|---|---|
| Apple HIG: [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [typography](https://developer.apple.com/design/human-interface-guidelines/typography), [layout](https://developer.apple.com/design/human-interface-guidelines/layout), [buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | the base: targets, contrast, smallest text, text that scales, few typefaces, one or two prominent buttons, layout by size and not by device |
| Material 3: [window size classes](https://developer.android.com/develop/ui/views/layout/use-window-size-classes) | the breakpoints 600, 840 and 1200 |
| Carbon: [spacing](https://carbondesignsystem.com/elements/spacing/overview/), [2x grid](https://carbondesignsystem.com/elements/2x-grid/overview/), [type sets](https://carbondesignsystem.com/elements/typography/type-sets/) | small steps inside components and large steps in layout; no fluid type inside containers |
| Atlassian: [spacing](https://atlassian.design/foundations/spacing), [grid](https://atlassian.design/foundations/grid-beta/), [typography](https://atlassian.design/foundations/typography) | names by step, side margins that grow from 16 to 32, line heights in `rem`, order of headings |
| Fluent 2: [layout](https://fluent2.microsoft.design/layout), [typography](https://fluent2.microsoft.design/typography) | the 4px base, sentence case, 44px targets on the web |
| Ant Design: [design.md](https://ant.design/design.md), [font](https://ant.design/docs/spec/font) | one primary action, no one-off values, weights 400, 500 and 600 |

These systems have different spacing scales. Only the 4px scale of section 3
is used; no value was added from another.
