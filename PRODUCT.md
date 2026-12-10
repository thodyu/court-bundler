# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary user is a lawyer or a practice manager at a small Singapore litigation firm, of one to five PCs. They are not developers. They prepare court bundles and exhibit sets for filing, and they judge in the first minute whether a tool is safe to trust with client files.

Two other audiences read the repository: a firm's IT contractor or a developer who checks the safety claims and the code, and anyone who reports a wrong bundle, check or date as a GitHub issue.

## Product Purpose

Court Bundler builds the bundle a court requires from a folder of case documents, builds affidavit exhibit sets, and checks a bundle against the Practice Directions before filing, citing the paragraph behind every check. It also proposes the commonest court deadlines for a lawyer to approve.

It is free and open-source, and not commercial. Success is that a firm sees a credible tool it can use freely and safely, and reports what is wrong as issues.

## Positioning

Offline, with no AI, free, and written to the Singapore Practice Directions. The app makes no network call and runs no model, so documents never leave the firm's PCs. It cites the rule behind every check and every date, and a lawyer decides. Neighbouring tools (Bundledocs, Opus 2, JusBundle, Litigation Ready) are paid, cloud-based or AI-driven.

## Operating Context

A Windows 11 PC in a small firm, used beside eLitigation, Word and Acrobat. The app is an Electron desktop app, given as a portable zip with no installer. Matter folders live on the firm's own PCs or shared drive.

## Capabilities and Constraints

- The first public release is a public preview, version 0.x. The bundle builder, the exhibit set and the check report are for real matters, with a person checking every output before filing. The deadline proposer stays in demo mode behind the live-use lock, which only the firm's own lawyer lifts.
- The app makes no network call, so every font and image ships inside the app. A font's licence must allow embedding in an app (for example the SIL Open Font Licence 1.1), and each is recorded with its licence before it enters the app or a prototype.
- The PDFs the app writes follow the court's own forms and fonts. The app's interface type is separate from them.
- `docs/spec.md` is the source for what the app does.

## Brand Commitments

- The name is Court Bundler, with "free, open-source" carried in the tagline.
- The maintainer is named in public as `thodyu` only, and the copyright line reads "The Court Bundler authors".
- The brand never imitates the marks, crests or look of a Singapore court, the judiciary or the government, and the project claims no tie to them.
- The brand's character is a precision instrument, picked by the maintainer on 7 December 2026 from six prototypes: a strict grid, near-monochrome, one signal colour kept for failures, tabular figures, dense but calm. The other five were set aside.
- The interface layout is E2, a left rail and a split view, picked by the maintainer on 7 December 2026 from three layouts. The rail lists the screens, each with one plain line on what it does, and each screen is a list with the selected item's detail beside it.
- The logo is L5 with no index tab, picked by the maintainer on 9 December 2026 from five directions. It is three stacked sheets with round corners, the middle one drawn as the letter C and the front one as the letter B, in ink and white only, with the wordmark in Geist. Its source files (the mark, its drawings for 16 px and for the top bar, the README header and the social card) were part of the build's prototypes, which are not in this repository. The public files are in `docs/logo/`: the top bar's mark, the drawings the app icon `app/main/court-bundler.ico` is built from, each with a twin in which white and ink are exchanged, for the icon a window carries on a dark title bar, `app/main/court-bundler-dark.ico` (build issue 234), and the README header (with a second for GitHub's dark theme) and the social card as rasters. The other four directions were set aside.

## Evidence on Hand

- The demo matter, built by `tools/demo-reset` from synthetic fixtures. Every document in it is synthetic.
- No testimonials, users, firms or endorsements exist. Future work must not invent any.

## Product Principles

1. A lawyer decides. The app proposes and cites, and never gives legal advice.
2. Documents never leave the PC, and the app shows that they did not.
3. Every rule is cited at source, and where a rule needs judgement the app says so.
4. Credible before clever: nothing on screen looks unfinished or like a sales pitch.

## Accessibility & Inclusion

The whole demo runs by keyboard (Tab, the arrow keys and Enter). Text meets WCAG 2.2 AA contrast. Index text can hold Chinese, Malay and Tamil.
