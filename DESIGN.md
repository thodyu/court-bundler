---
name: Court Bundler
description: Free, open-source and offline court bundles for Singapore litigation, drawn as a precision instrument.
colors:
  surface-ground: "rgb(247, 247, 248)"
  surface-panel: "rgb(255, 255, 255)"
  surface-sunk: "rgb(251, 251, 252)"
  surface-hover: "rgb(241, 241, 243)"
  ink: "rgb(11, 11, 12)"
  ink-2: "rgb(78, 78, 85)"
  ink-3: "rgb(98, 98, 105)"
  line: "rgb(227, 227, 230)"
  line-2: "rgb(207, 207, 212)"
  line-control: "rgb(133, 133, 140)"
  solid: "rgb(11, 11, 12)"
  solid-hover: "rgb(46, 46, 51)"
  on-solid: "rgb(255, 255, 255)"
  signal: "rgb(194, 65, 12)"
  signal-wash: "rgb(255, 243, 237)"
  focus: "rgb(11, 11, 12)"
typography:
  screen-title:
    fontFamily: "Geist, Segoe UI, Microsoft YaHei, Nirmala UI, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  detail-title:
    fontFamily: "Geist, Segoe UI, Microsoft YaHei, Nirmala UI, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Geist, Segoe UI, Microsoft YaHei, Nirmala UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist, Segoe UI, Microsoft YaHei, Nirmala UI, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "0.06em"
  small:
    fontFamily: "Geist, Segoe UI, Microsoft YaHei, Nirmala UI, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "4px"
  md: "6px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
components:
  button:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "30px"
  button-hover:
    backgroundColor: "{colors.surface-hover}"
  button-solid:
    backgroundColor: "{colors.solid}"
    textColor: "{colors.on-solid}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "30px"
  button-solid-hover:
    backgroundColor: "{colors.solid-hover}"
  field:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "30px"
  list-heading:
    backgroundColor: "{colors.surface-sunk}"
    textColor: "{colors.ink-3}"
    typography: "{typography.label}"
    padding: "0 16px"
    height: "32px"
  rail-item-current:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  status-bar:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.ink-2}"
    typography: "{typography.small}"
    height: "28px"
---

# Design System: Court Bundler

This file records the interface as the app ships it, read from `app/renderer/tokens.css`, the stylesheets beside it and the running screens. Its colours are the tokens' values written as `rgb()`. `PRODUCT.md` holds the voice, the brand commitments and the users. Where the two seem to differ, `PRODUCT.md` wins on voice and brand, and the stylesheets win on values.

## Overview

A precision instrument for a law firm's desk. One typeface, near-monochrome greys, a 4 px step and one signal colour kept for failures. The interface is the E2 layout: a top bar across the window, a rail of screens down the left, and in the work area each screen's title bar over a list with the chosen item's detail beside it. It is dense but calm. Nothing on it is decoration, and nothing looks like a sales page.

The top bar holds the logo's mark and the name "Court Bundler" together, then the tagline after a slash, the "Public preview" tag with the app's version from `package.json` (the tag reads "Public preview" alone until the version arrives), and who is acting with the control that switches user. The mark is `docs/logo/mark-bar.svg` (the logo's drawing for the top bar, which was part of the build's prototypes, not in this repository, build issue 205, recorded in `PRODUCT.md`), drawn inline in `app/renderer/index.html` at its own size of 17 by 20 px, in ink and the panel's white with no other colour, 8 px before the wordmark, and hidden from a screen reader. The window's icon is `app/main/court-bundler.ico`, with frames of 16, 20, 24, 32, 48, 64 and 256 px, which the app window and the PDF window are given when they are made. On a dark title bar the mark's white paper reads as a white square, so where Windows asks its apps for dark colours a window carries `app/main/court-bundler-dark.ico`, the same frames with white and ink exchanged, and it is given the other file when the theme changes (build issue 234). That exchange is the window's icon's alone, and the logo everywhere else stays ink on white. The title bar and the taskbar show the icon (build issue 206). The portable build writes the frames of 16, 24, 32, 48, 64 and 256 px of `app/main/court-bundler.ico` into `Court Bundler.exe`, so File Explorer shows the icon on the file, ink on white whatever the theme (build issue 233).

## Colors

### Primary

**Ink** (rgb(11, 11, 12)) is the text, the focus ring, the solid button, the bar that marks the current rail item and list item, the square of a failed state and the logo's mark in the top bar. The interface has no brand hue. Its character comes from ink on greys.

### Secondary

**Signal** (rgb(194, 65, 12)) and its **wash** (rgb(255, 243, 237)) mark a failure, and only a failure: a check line, a count of failed lines while it is more than none, a fact of a built set whose check failed, and a running exe, shown by its own file name (`Court Bundler.exe`, or `electron.exe` in a clone), whose checksum does not match. A count of no failures stays grey.

### Neutral

- **Ground** (rgb(247, 247, 248)) behind the work area, which shows through the detail.
- **Panel** (rgb(255, 255, 255)) for the top bar, the rail, the title bars, the lists, the fields and the status line.
- **Sunk** (rgb(251, 251, 252)) for a list's heading band.
- **Hover** (rgb(241, 241, 243)) for a hovered control and the current rail item.
- **Ink 2** (rgb(78, 78, 85)) for secondary text and the status line, and **Ink 3** (rgb(98, 98, 105)) for terms and labels. Each meets 4.5 to 1 on every surface.
- **Line** (rgb(227, 227, 230)) between rows and panes, **Line 2** (rgb(207, 207, 212)) for a stronger rule, and **Line control** (rgb(133, 133, 140)) for the border of a field or a button, which meets 3 to 1.

### Named Rules

**The One Signal Rule.** The signal colour and its wash appear on a failure and nowhere else. A rule whose selector does not name a fail may not use them (`test/app/tokens.test.js`).

**The Token Rule.** No stylesheet names a colour, a size of type, a family or a space of its own. Each comes from `tokens.css`.

## Typography

Geist, shipped inside the app (`docs/fonts.md`), drawn at weights 400, 500 and 600. The stack falls back to Segoe UI, then Microsoft YaHei for Chinese and Nirmala UI for Tamil, so an index in those scripts draws. Figures are tabular everywhere, so dates, page numbers and counts line up in columns.

### Hierarchy

- **Detail title** (20 px, 600, tracked in -0.02em): the name of the chosen item at the head of a detail, such as a check line, a proposal or a licence.
- **Screen title** (17 px, 600): the title bar of each screen, which takes the focus when the screen opens.
- **Body** (13 px, 400, line height 1.5): rows, facts, forms and paragraphs, held to a measure of 72 characters, or 104 for a table of facts.
- **Small** (12 px): a row's second line, the status line and the disclaimer.
- **Label** (11 px, 500, capitals, tracked in 0.06em): the heading band of a list and the heading of a group of facts.

The scale is compact on purpose. Weight and the label's capitals carry the steps more than size does.

## Layout

The window is a grid: a 48 px top bar across, a 248 px rail at the left, and the work area. The work area holds the open screen over a 28 px status line that says what the last action did.

Every screen fills the work area. Its 52 px title bar and any band under it stay in place: the plain notice on the Matter screen, the demo-mode notice on the Deadlines screen, and the form, the counts and the summary on the Check report. Below them the list (440 px, 232 px for the saved inputs beside a form on the Bundle and Exhibit set screens, or 456 px for the Data panel's files) and the detail each scroll on their own. A new Check report starts at the top of both. The disclaimer lies one scroll below the screen.

Spacing runs on a 4 px base in steps of 4, 8, 12, 16, 24 and 32. A list's rows are inset 8 px by 16 px, a detail is inset 16 px by 24 px, and a group of facts starts 24 px below the one before. Terms of a table of facts are 136 px wide, and a form's terms 216 px.

The demo sizes are 1366 by 689 at the smallest and 1920 by 1080. The page never scrolls sideways, and the top bar, the rail and the status line stay in view at every size.

## Elevation & Depth

Flat. Panes meet at 1 px lines, and nothing casts a shadow. The only shadows are drawn inside an element, as marks: the 2 px bar of ink on the left of the current rail item and the current list item, and the hairline ring of a deadline's "confirm" tag and of the status markers that are drawn open.

## Shapes

Gently rounded controls (6 px) and smaller tags (4 px). Rows, panes and bars are square. The status markers are 8 px squares, cornered at 1 px, and circles.

## Components

### Buttons

A plain button is panel white with a 1 px border in the control grey, 30 px high, with medium weight text. It turns the hover grey under the pointer. The Matter, Bundle, Check report, Exhibit set and Deadlines screens each have one **solid** button in ink with white text, for the screen's main action ("Choose matter folder", "Build the bundle", "Run the check", "Build the exhibit set", "Propose the dates"). The Data panel and the Licences screen have none. A disabled control keeps its place in a lighter line and grey text.

### Inputs / Fields

30 px high, panel white, a 1 px border in the control grey and 6 px corners. A form puts each term in a column of its own beside its field, and a table of rows holds one document or exhibit to a row. The Bundle form's table shows the column of its own bundle kind only, "Party" on a disputed bundle and "Authenticity disputed by" on an agreed one, so the Description field has the room. A value in the other column is kept, out of sight, until the kind changes back, and a build is sent the columns of its kind only.

When a Bundle or Exhibit set form holds changes that no build has used, an order changed with "Move up" or "Move down" among them, opening an item, "New" or "Fill the form" first shows a line in the form under its name. It says what will be lost, in ink on the sunk ground in a box of the stronger line, with "Keep the form" and "Discard the changes" under it, and the focus goes to "Keep the form". It is no modal, and no failure, so it has no signal colour.

### Navigation

The rail lists the screens, each a bold name over one plain line on what it does, with Licences at its foot. The open screen's item has the hover grey and the 2 px bar of ink. The rail is one Tab stop at the open screen, and the arrow keys move through it.

### Lists

A list starts with a heading band in the label style with its count at the right, a bare number. Each item is a button with a first line in body text and a second in small grey text. The current item has the hover grey and the 2 px bar of ink. A list of items is one Tab stop, and the arrow keys move through it.

### Status markers

One set for every screen, an 8 px mark before the status word:

- **fail**: a filled square in the signal colour, with the word in the signal colour.
- **warn**: a filled square in ink.
- **needs a lawyer**: an open square.
- **needs a person** and **proposed**: an open circle.
- **not triggered**: a faint open square.
- **pass**: a filled square in the stronger line grey.
- A confirmed or directed date: a filled square in ink 2.

A status word names its status in its own `data-status`, except in the table of check lines in a build's result (the Bundle and Exhibit set screens), where the word takes its status from its row, which is the line's own. A row marked a fail draws its word and its square as a fail's.

A fact whose value is a fail, the tally of a build's checks while one fails or a checksum check that does not match, carries the fail's square before its value, and its value is in the signal colour.

### States

Every detail and every result shows one of the same states, each with a 14 px heading at 600 in ink. **Empty**: a heading and a paragraph that says what goes here and how to fill it. **Working**: a 2 px line moves along the top while a heading says what the app is doing, and under reduced motion the line stands still. **Failed**: a small square of ink before the heading, and the reason in ink, with how to try again.

### Focus

A 2 px ring of ink, 2 px outside a control. A list or a detail that Tab stops on draws its ring 2 px inside its edge, so the work area does not cut it off.

## Do's and Don'ts

### Do:

- **Do** keep the signal colour for a failure and nothing else.
- **Do** say a count as its number alone in a list's heading.
- **Do** give every screen its title bar, its list and its detail, and let the panes scroll, not the screen.
- **Do** draw each state with the shell's empty, working and failed looks.

### Don't:

- **Don't** draw anything that imitates the marks, crests or look of a Singapore court, the judiciary or the government (`PRODUCT.md`).
- **Don't** add a shadow, a gradient or a second accent colour.
- **Don't** open a modal for a task the screen can hold.
- **Don't** write a stylesheet rule for a screen whose subject could lie outside that screen (`test/app/screen-scope.test.js`).
