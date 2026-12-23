# Court Bundler build spec

This file is the build spec for Court Bundler. Sections 1 to 11 specify the demo, and section 12 specifies the public release of 0.1.0. Every later ticket in this repository builds from it. A build team that has read nothing else should be able to build, test and rehearse the demo from this file alone.

It was written on 18 October 2026 from a private research notebook: a wider build spec, an independent critique of it, and the court rules quoted at source. Where the critique asked for a change, the change is made here. The notebook is not needed to build from this file.

How to read it:

- **Rule IDs** (for example `ST-PAGE`) point to the rules table in section 3. Every check line and every proposed date cites one, except a line about the file itself (section 2.3).
- **The cut** is the five-moment demo this file specifies. **The wider spec** is the larger design it was cut from, and **the critique** is the independent review of that design. References such as "critique gap 4" say which of the critique's points a passage answers. They are for tracing only, and the passage itself holds everything the build needs.
- **Quotes** are word for word from the source, with the source's own punctuation, semicolons included. Where a quote is partial, the row says so.
- **Labels.** "Sourced" means read at the named source. "Assumed" means a judgement that a test or a lawyer must confirm. "Design choice" means this spec decides it and no rule does. "The safer reading" means that the Rules of Court 2021 or the Practice Directions allow two readings of a rule's words, and the app takes the one that never makes a user late or under-estimate a cost (build issue 167, R1). The app says that it chose the safer reading and why, flags the date or the line `confirm`, and quotes the rule. The lawyer who lifts the live-use lock confirms it.
- **Library and tool calls.** Names of pdf-lib, pdf.js, Electron, Chromium and PowerShell functions, options and flags (for example `updateMetadata`, `context.trailerInfo`, `isEvalSupported`, `setSpellCheckerEnabled`, `getLastWebPreferences`, `--log-net-log`, `Win32_Process`) are the spec's reading of those tools' own documentation and were not checked against the pinned versions. The ticket that first uses each one confirms it against the installed version and, where it differs, uses the equivalent and says so in its pull request. What the tickets found where the pinned versions of pdf.js, pdf-lib, Electron and npm differ from this reading is in `docs/notes/libraries.md`, each point with the test that shows it.
- **Acceptance tests** each name their input, their expected output and the rule ID they check. A test that checks no court rule names the property it checks instead: Data safety, Testability, Usability, Approval, Supply chain (what is installed and from where), Licences, Feasibility (the spike) or Demo readiness. Test IDs keep the numbers of the wider spec where a test came from it, so gaps in the numbering are tests that sit outside this cut.

## 0. The spec in brief

1. **What to build.** An offline Windows desktop app in Electron for small Singapore litigation firms of one to five PCs. It runs no AI and makes no network call.
2. **What the demo shows.** Five moments, nothing more:
   1. The State Courts civil bundle of documents, profile `STATE-CIVIL-EFS`, on Form 21 (agreed) and Form 22 (disputed).
   2. The pre-filing check report for that profile, citing the paragraph behind each check.
   3. One affidavit exhibit set, on profile `STATE-CIVIL-EFS` (open ruling 1).
   4. The deadline proposer, in demo mode.
   5. The data panel.
3. **What waits.** Supreme Court bundles, Family Justice Courts bundles, Syariah Court exhibits and every other profile are named in section 9 and not specified.
4. **Before live use.** A lawyer at the firm reads Order 3 of the Rules of Court 2021 at source and confirms the app's time rules. Until then the deadline proposer runs in demo mode only.

## 1. Scope and terms

### 1.1 The cut

| Moment | Feature | Section |
|---|---|---|
| 1 | F1, bundle of documents builder, profile `STATE-CIVIL-EFS` | 2.1 |
| 2 | F3, pre-filing check report, profile `STATE-CIVIL-EFS` | 2.3 |
| 3 | F2, affidavit exhibit set, profile `STATE-CIVIL-EFS` | 2.2 |
| 4 | F4, deadline proposer, demo mode | 2.4 |
| 5 | F5, data panel | 2.5 |

The cut has one profile. `GENERIC` is left out (open ruling 5). The editable Word index and the calendar (.ics) export are left out (open ruling 6).

In the cut, a court-directed date, a consent extension, a calendar row, the lift of the live-use lock and a field clash shown on a screen are engine and API only. The engine does each and its tests prove it, and the preload API takes the first three (the lock's lift has no API call yet), but no screen offers any of them. Their screens are next step 13 in section 9.

### 1.2 Common terms

- **Profile.** A court and filing system pair. The cut has one: `STATE-CIVIL-EFS`, the State Courts civil list filing through the Electronic Filing Service.
- **Matter folder.** A folder the firm chooses, on its file share or a local disk, holding one matter's app data (section 4.6).
- **Bundle file.** One PDF the app writes for one bundle: the agreed bundle (Form 21) or the disputed bundle (Form 22).
- **Submission.** The set of files the user marks to be filed together, with an intended filing date. A check run always works on one submission. A **document** in a submission is one PDF file in it. Design choice, from the wording of PD 86(1) (open fact 9).
- **Stamp.** A page number drawn at the top right of the page as the reader sees it, after any page rotation, inside the visible area (the CropBox, or the MediaBox when no CropBox is set).
- **Build record.** A JSON file the app writes beside each output, named `<output file name>.build.json`. It holds the app version, the profile, the settings (the cover setting among them), the SHA-256 of every source file and its path relative to the matter folder, or its file name alone when it sits outside the matter folder, the index entries in order with each entry's description, original or copy, party and authenticity entries, the scope of agreement text for an agreed bundle, the index's first page and page count, the page each entry starts on, for an exhibit set the marks and the page of each dividing sheet and of the contents table, and the SHA-256 of the output. Every page number in it is the page in the file as written.
- **Status of a check line.** One of `pass`, `fail`, `warn`, `not triggered`, `needs a lawyer` and `needs a person`.
- **Status of a deadline.** `Proposed` or `Confirmed`.
- **The `confirm` flag.** A marker, with its reason, on a deadline row or a check line whose rule the sources leave unsettled. On a deadline row it shows while the row is `Proposed`. When a lawyer confirms the row, the flag's reason stays in the approval record and the row shows `Confirmed`.
- The status and flag words above are shown exactly as written here, in lower case except `Proposed` and `Confirmed`.

### 1.3 Names

The app is **Court Bundler**. These names replace the wider spec's working names:

| Thing | Name |
|---|---|
| The app's data inside a matter folder | `<matter>/.court-bundler/` |
| The app's outputs inside a matter folder | `<matter>/court-bundler-output/` |
| The local cache, logs and Electron's own data on each PC | `%LOCALAPPDATA%\CourtBundler\` |
| The firm's users and roles | `<root>/.court-bundler/users/` |
| The app's producer string in PDF metadata | `Court Bundler <version>` |

## 2. Features and acceptance tests

All fixtures are synthetic (section 5). Each fixture has a manifest, `fixtures/<name>/manifest.json`, that holds its descriptions, dates, page counts and flags. Tests read their expected strings from the manifest and their expected numbers from this file.

### 2.1 F1. Bundle of documents builder

**What it does.** The user adds PDF or image files (JPG, PNG) to a matter. For each document the user sets a description, a date, original or copy, and for the disputed bundle the party whose document it is. For the agreed bundle the user may mark a document "authenticity in dispute" and say by whom, and must enter the scope of agreement. The app proposes chronological order from the dates entered, and the user may reorder. The app then writes one bundle file per bundle: cover page, index on the court's form, then the documents, with bookmarks and stamps. It writes a build record beside each file. It never changes a source file.

**What each bundle file holds** (critique gap 1). Each bundle file is one volume and one PDF, in this order:

1. **Cover page**, page 1. Design choice, on by default, because no State Courts rule requires a cover for a bundle (see the note under section 3.1). It holds, from the matter settings: the court name line (default "IN THE STATE COURTS OF THE REPUBLIC OF SINGAPORE"), the case number, the title of the action (for example "Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd"), the bundle name ("AGREED BUNDLE OF DOCUMENTS" or "DISPUTED BUNDLE OF DOCUMENTS"), the volume label from the form ("VOLUME II" or "VOLUME III"), the filing party, the date entered for the bundle, and the firm's name block as entered. The check report makes no cover claim for this profile. The bundle setting "cover page" (on by default) turns it off, and the index then starts on page 1.
2. **Index**, from page 2 (page 1 with the cover off), on Form 21 or Form 22 (layouts below). It lists this file's documents only.
3. **The documents**, in index order.

The cut builds Volume II (agreed) and Volume III (disputed) only, headed as the forms head them. It does not build Volume I and writes no index of all volumes (open ruling 2). There is no size-driven volume split in the cut. A bundle that breaks a limit is reported, and a split is offered only as a plan (see "Limits and submissions" below).

**Form 21 layout** (checked against the saved form on 30 October 2026, open ruling 7). From the saved form: heading lines "VOLUME II" and "INDEX TO AGREED BUNDLE OF DOCUMENTS", and the four columns below. The scope line, the two sections and the "Authenticity disputed by" line are not on the saved form. They are a design choice that places on the form what PD 73(7)(c) asks the index sheet to state. Below the heading, the line "Scope of agreement: " followed by the scope text the lawyer entered. Columns "No. (To be numbered serially)", "Description", "Original/Copy" and "Page". When any document is marked "authenticity in dispute", the index splits into two sections headed "Documents of which authenticity is not in dispute" and "Documents of which authenticity is in dispute" (the words of PD 73(7)(c)), and each disputed row shows a second line under its description, "Authenticity disputed by: <party>", in italic. Serial numbers run on across the sections in index order.

**Form 22 layout** (checked against the saved form on 30 October 2026, open ruling 7). Heading lines "VOLUME III" and "INDEX TO DISPUTED BUNDLE OF DOCUMENTS". Two sections, "Claimant's Documents" then "Defendant's Documents". The same four columns as Form 21. Serial numbers run on across the sections.

The forms show "With effect from 1 April 2022". That line belongs to the form file and is not printed on the index.

**Index rendering.** The index is HTML rendered in a hidden window and turned into PDF with `webContents.printToPDF`, A4 portrait. Its "Page" values depend on how many pages the index takes, so the builder renders the index once to count its pages, then renders it again with the page numbers filled in. If the second render has a different page count, the build stops with an error. The "Page" value of each row is the stamped number of that document's first page.

**Fonts** (critique gap 5). The index CSS names this font stack: `"Times New Roman", "Nirmala UI", "Microsoft YaHei", serif`. Times New Roman has no Chinese or Tamil glyphs, so Chromium falls back to Nirmala UI for Tamil and Microsoft YaHei for Chinese. Malay in Latin script uses Times New Roman. That these two fonts are present on Windows 11 by default is assumed, and the spike records the demo PC's installed fonts (open fact 6). Before printing, the render window runs a glyph probe: for each distinct character in the index text, it draws the character on a canvas in the index font stack and compares the pixels with the same draw of an unassigned code point (U+0378). An identical draw means the missing-glyph box, and the build stops with an error naming the character. The spike confirms that the probe catches a known missing glyph.

**Bookmarks.** One bookmark per index row, in index order, and none for the cover or the index, so the count equals the references in the index. Each title equals that row's description character for character, with nothing trimmed or added (the "Authenticity disputed by" line is not part of the title). Each destination is `[<first page of the document> /Fit]`. pdf-lib has no bookmark API, so the builder writes `/Outlines`, `/First`, `/Last`, `/Count`, `/Parent`, `/Prev`, `/Next`, `/Title` and `/Dest` itself, with each title as a UTF-16BE string with a byte order mark.

**Stamps.** Every page of the file is stamped, the cover and index included, starting at 1. The stamp is the page number alone, in 12 pt Times Roman (pdf-lib's `StandardFonts.TimesRoman`, digits only), right-aligned with its right edge 10 mm from the visible right edge and its top 8 mm below the visible top edge, upright as the reader sees the page. Design choice for the sizes. State Courts PD 88, the e-filing paragraph, says the cover page is numbered: "All pages (including, where applicable, the cover page, table of contents, separator sheets and exhibit sheets) of a document must be paginated" (ST-PAGE, open fact 4).

**Limits and submissions** (critique gap 2). The limits in PD 86(1) apply to a submission: at most 99 documents in a single submission, at most 9,999 pages in a single document, at most 400 MB for a single submission. A volume split filed in one submission does not cure the size limit. When a limit fails, the report:

1. fails the limit's rule ID (`ST-LIMIT-DOCS`, `ST-LIMIT-PAGES` or `ST-LIMIT-SIZE`) with the count found,
2. shows `ST-LIMIT-NOTICE` with the date to inform the Registrar by, marked `confirm` as the safer reading. The count ends on the day before the 14th calendar day before the intended filing date: O 3 r 3(4) says such a period "ends immediately before that date", and whether the 14th day before is itself in time is not settled (open fact 1). The line leads with the last working day on or before that counted day, by the seeded calendar, as the date to act by, and gives the counted day after it when the two differ (build issue 167, R7), and
3. offers, under the heading "An option to raise with the Registrar", a plan that groups the files into the fewest submissions that each meet the limits. The plan is shown, not built. The report says: "PD 86(4) names no split as the cure."

If no intended filing date is set, the report shows the notice rule without a date and asks for one.

**Byte-identical output** (critique gap 4). The same inputs and settings, built twice on the same PC with the same app version, give byte-identical PDFs. To get there:

- The builder creates its document with `PDFDocument.create({ updateMetadata: false })` and sets the Info dictionary itself: `Title` (the bundle name), `Producer` (`Court Bundler <version>`), and `CreationDate` and `ModDate` both set to 00:00 SGT on the bundle date in the matter settings. It sets no `Creator` and no `Author`.
- It copies only the page objects from the `printToPDF` output, never that file's Info dictionary, trailer ID or XMP metadata stream.
- It sets the trailer `/ID` itself (pdf-lib exposes it as `context.trailerInfo.ID`): both entries are the first 16 bytes of the SHA-256 of the build record's inputs, written as canonical JSON (keys sorted, no spaces).
- The spike tests whether `printToPDF` gives the same page objects for the same HTML twice in fresh processes (step SP6). If it does not, the builder keeps each rendered index in `<matter>/.court-bundler/render-cache/<SHA-256 of the index HTML>.pdf` and reuses it. T1.9 then requires byte identity for a rebuild with the cache, and identity of every non-index page object for a rebuild without it.

**Acceptance tests.**

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T1.4 | Fixtures `state-agreed` and `state-disputed` (section 5.2), profile `STATE-CIVIL-EFS`, one build each | Two PDFs. Each has a cover on page 1 with the fields listed above, then its index from page 2, on Form 21 (`state-agreed`, heading "VOLUME II", scope line present) or Form 22 (`state-disputed`, heading "VOLUME III", Claimant's Documents 1 to 4 then Defendant's Documents 5 to 8). Let k be the index's page count, read from the build record. Document 1 starts on page k + 2 and document n + 1 starts on start(n) + pages(n). Each "Page" value equals that start. Every page carries a stamp equal to its PDF page number, found by the stamp check of F3. Exactly 25 bookmarks in the agreed file and 8 in the disputed file, each title equal to its description and each pointing at its document's first page. The Original/Copy column matches the manifest. | ST-INDEX-FORM, ST-PAGE, ST-BM-COUNT, ST-BM-NAME, ST-VOL-INDEX, ST-ORIG-COPY |
| T1.4a | Fixture `state-agreed-auth`: 6 documents, documents 3 and 5 marked "authenticity in dispute" by "Defendant" | The Form 21 index has both sections. Documents 1, 2, 4 and 6 sit under "Documents of which authenticity is not in dispute" as rows 1 to 4. Documents 3 and 5 sit under "Documents of which authenticity is in dispute" as rows 5 and 6, each with the line "Authenticity disputed by: Defendant". The PDF holds the documents in index order. Bookmark titles equal the descriptions alone. | ST-AUTH-SECTIONS |
| T1.4b | Fixture `state-disputed`, built with the cover setting off, then given to a bundle check as a submission of one file | No cover. The index starts on page 1 and the build record gives the index's first page as 1. Document 1 starts on page k + 1, and the "Page" values and stamps follow. The check's ST-VOL-INDEX and ST-INDEX-FORM lines are `pass`. | ST-VOL-INDEX, ST-INDEX-FORM, ST-PAGE |
| T1.6 | Three submissions, each with intended filing date Mon 30 Nov 2026. (a) Fixture `limits-docs`: 101 one-page PDFs. (b) Fixture `limits-pages`: one PDF of 10,000 pages. (c) Fixture `limits-size`: one bundle file of 420 MB. | (a) Fails `ST-LIMIT-DOCS` with "101 documents, limit 99". (b) Fails `ST-LIMIT-PAGES` with "10,000 pages, limit 9,999". (c) Fails `ST-LIMIT-SIZE` with the size in MB and "limit 400 MB". Each shows `ST-LIMIT-NOTICE` with "Inform the Registrar by Fri 13 Nov 2026, the last working day before Sun 15 Nov 2026", flagged `confirm` as the safer reading, and the option heading "An option to raise with the Registrar" with a plan: (a) two submissions of 99 and 2 documents, (b) no plan, since one document cannot be split into submissions, and the line "Under PD 86(4), the solicitor will then be asked to attend before the Registrar for directions on how such documents should be filed.", (c) no plan, for the same reason, with the same line. No file is written except the report. | ST-LIMIT-DOCS, ST-LIMIT-PAGES, ST-LIMIT-SIZE, ST-LIMIT-NOTICE |
| T1.7 | Fixture `rotation`: a portrait page, a landscape page, a page with `/Rotate 90`, and a page whose CropBox is smaller than its MediaBox | On each page the stamp's top right corner sits 10 mm from the visible right edge and 8 mm below the visible top edge, as the reader sees it, and reads upright. Each stamp's bounding box, measured from the content stream with the page's rotation applied, fits inside 20 mm by 8 mm. | ST-PAGE |
| T1.8 | Any build, including T1.4 | The SHA-256 of every source file is the same before and after. No source file is opened for writing (checked by wrapping `fs` open calls in the test). | Data safety |
| T1.9 | The T1.4 inputs and settings, built twice | Byte-identical PDFs, under the rule above. The Info dictionary holds the bundle date and `Court Bundler <version>`, and the two `/ID` entries are equal. | Testability |
| T1.10 | Fixtures `encrypted.pdf` and `damaged.pdf`, each added to a bundle | Both refused before any build, by the engine when added and by the app at build, with a plain message naming the file ("<file name> is password-protected" or "<file name> cannot be read as a PDF"). No file is written to the output folder and no build event is written. | Data safety |
| T1.11 | Fixture `unicode`: one document whose description is "Tenancy agreement 租赁合同 / Perjanjian sewa / குத்தகை ஒப்பந்தம்" | The glyph probe passes. pdf.js text extraction of the index page, items joined in reading order and normalised to NFC, contains the description exactly. The bookmark title, read back with pdf.js `getOutline()`, equals the description exactly. If the spike shows that Chromium's text layer reorders the Tamil vowel sign "ை" (open fact 7), the extraction clause is checked by a person against a printed page and the result recorded. | ST-BM-NAME |
| T1.12 | Fixture `perf-600` on the demo PC recorded at the spike | A full build in 60 seconds or less, peak memory (`process.memoryUsage().rss`, sampled every 100 ms) 1.5 GB or less. Assumed targets, confirmed or reset at the spike. | Usability |

### 2.2 F2. Affidavit exhibit set

**What it does.** The user names the deponent, chooses "sworn" or "affirmed", enters the date of swearing if known, adds the exhibits in the order the affidavit refers to them, and gives each a "Nature of exhibit" text and a "Reference in affidavit" text (for example "para 5"). The user either adds the affidavit body as a PDF or enters its page count. The app writes one PDF:

1. the body, when a body PDF is given,
2. a contents table, when there are more than 10 exhibits (the user may add one for 10 or fewer),
3. for each exhibit, a dividing sheet and then the exhibit's pages.

It marks each exhibit with the deponent's initials ("TAK-1" style), bookmarks each exhibit, and stamps every page from 1 to the end, or from the body's page count plus 1 when only a count is given. It keeps a register of marks per deponent per matter, so a later affidavit by the same deponent continues the numbering. It fills only the exhibit mark, the deponent's name, the word sworn or affirmed, and the date entered. It writes no affidavit text. The commissioner signs.

**Initials.** The first letter of each word of the deponent's name as entered, upper case ("Test Alpha Kappa" gives "TAK"). The user may override them. The register is keyed by the name, trimmed and case-folded.

**Contents table.** Columns "Reference in affidavit", "Nature of exhibit" and "Page No." (the State Courts wording). The "Page No." of each row is the stamped number of that exhibit's dividing sheet. Design choice. The table fits on one A4 page for up to 25 rows. Longer tables run on to further pages, and every later page number moves on by the extra pages.

**Dividing sheet.** One A4 page with 35 mm margins (design choice, since no State Courts margin rule for dividing sheets was read). The mark in bold at the top centre, then the text of PD 62(4) with its blanks filled and without the quotation marks that enclose it in the practice direction:

> This is the exhibit marked TAK-1 referred to in the affidavit of Test Alpha Kappa and affirmed before me this 2 November 2026.
>
> Before me,
>
> \_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_
>
> A Commissioner for Oaths

The practice direction prints "SGD" where the signature goes. The app leaves a blank signature line by default, since the commissioner signs the printed sheet, and offers "SGD" as a setting for an e-filed copy. When no date is entered, the date is a blank line for hand completion.

**Bookmarks.** One per exhibit, titled with its mark ("TAK-1"), pointing at its dividing sheet, `/Fit`. None for the body or the contents table.

**A body PDF that already carries page numbers** (critique gap 7, open ruling 3). Before building, the app reads each body page's top 15% and bottom 15% with pdf.js (areas a design choice, as in F3). If every page that carries a number has it at the top right, equal to its PDF page number, the app leaves those pages unstamped and stamps the rest. If any page carries a number elsewhere, or a top-right number that does not match, the app stops and asks for a body PDF exported without page numbers, naming the pages. It never draws over the body's content.

**Mark-to-page table** (critique gap 8). Beside the PDF, the app writes `<output name> marks.html` and `<output name> marks.txt` (tab-separated), listing each mark, its dividing sheet page and its exhibit pages, so the lawyer can set exhibit page references in the body before it is final. State Courts PD 62(9) says those page numbers "should be set out alongside the number of the exhibit in question" (ST-EXH-PAGEREF, open fact 5). The app does not check the body.

**Acceptance tests.**

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T2.5 | Fixture `aff-state-11`: body PDF of 14 pages without page numbers, 11 exhibits of 2 pages each, deponent "Test Alpha Kappa", "affirmed", date 2 November 2026 | One PDF of 48 pages. Pages 1 to 14 are the body. Page 15 is the contents table with 11 rows and the three columns above, whose "Page No." values are 16, 19, 22 and on to 46 (16 + 3(n − 1) for exhibit n). Exhibit n's dividing sheet is on page 16 + 3(n − 1) and shows the mark TAK-n and the filled text above. Exactly 11 bookmarks, "TAK-1" to "TAK-11", each to its dividing sheet. Every page stamped 1 to 48. | ST-EXH-TOC, ST-EXH-DIVIDER, ST-EXH-BM, ST-EXH-PAGE |
| T2.2 | Fixture `aff-state-10`: as T2.5 with 10 exhibits | No contents table. TAK-1's dividing sheet is page 15. The report shows `ST-EXH-TOC` as "not triggered (10 or fewer)". With the setting "add a contents table" on, the same run adds one on page 15. | ST-EXH-TOC |
| T2.3 | After T2.5, a second affidavit by the same deponent in the same matter: body of 5 pages, 3 exhibits of 1 page each | Marks "TAK-12" to "TAK-14". No contents table. The register holds TAK-1 to TAK-14. | ST-EXH-RUN |
| T2.4 | Two writers on a fresh copy of the matter folder as T2.5 left it. The test starts two Node child processes with PC names `PC-A` and `PC-B`. Each reads the register, writes the file `read-done-<PC name>` in a temporary folder, waits until the other's file exists, then assigns the next mark to a different exhibit and writes its event. | Both events assign "TAK-12". When the store folds the events, it reports the clash and shows both. A final build is blocked with a message naming the mark and both PCs. After a user records a resolution event (one exhibit keeps TAK-12, the other takes TAK-13), the build proceeds. No two finished affidavits share a mark. | ST-EXH-RUN |
| T2.9 | Fixture `aff-state-order`: body of 14 pages whose text first mentions "TAK-2" on page 3, "TAK-1" on page 5, and "TAK-3" to "TAK-11" on pages 6 to 14 in turn, with 11 exhibits | A `warn` that the exhibits may not follow the order of reference, listing each mark's first page (TAK-1 page 5, TAK-2 page 3, and so on). It is a warning, since a text search can miss references. | ST-EXH-ORDER |
| T2.10 | The output of T2.5 | `marks.txt` has 11 rows. Row n reads `TAK-n`, then the dividing sheet page 16 + 3(n − 1), then the exhibit pages 17 + 3(n − 1) to 18 + 3(n − 1), tab-separated. `marks.html` holds the same rows. | ST-EXH-PAGEREF |
| T2.11 | Fixture `aff-state-11` with the body's page count entered as 14 and no body PDF | One PDF of 34 pages, stamped 15 to 48. The contents table, dividing sheets and bookmarks match T2.5. | ST-EXH-PAGE |
| T2.12 | Fixture `aff-body-numbered`: (a) a 4-page body with "1" to "4" at the bottom centre, (b) a 4-page body with "1" to "4" at the top right, 11 exhibits each | (a) Refused before the build, naming pages 1 to 4 and asking for a body exported without page numbers. Nothing is written. (b) Built. Body pages 1 to 4 keep their own numbers and get no second stamp. The stamp check passes on every page. | ST-EXH-PAGE |

### 2.3 F3. Pre-filing check report

**What it does.** It runs on one submission (one or more PDFs, built by the app or not) against profile `STATE-CIVIL-EFS`, as a bundle check or an affidavit check. Each check line carries a status, the rule ID, the paragraph, the quoted words from section 3, and the detail found (file, page, value). It writes the report as a PDF and an HTML file into `<matter>/court-bundler-output/reports/`, named `Check report <first file name> v<n>`. It never files anything.

**How a submission reaches the checker** (critique gap 3). The user picks the files to file together and an optional intended filing date. For each file the checker looks for its build record beside it. With a build record it compares the file against the record's index entries. Without one, the bookmark checks return `needs a person` with the list of bookmarks found, since there is no index to compare with. When a file's SHA-256 differs from the one in its build record, the report adds a `warn` line, "This file has changed since Court Bundler built it", and still compares against the record.

A line about the file itself (its build record, a changed file, a file not read) cites no rule and says so: "No court rule. Court Bundler's own check." (ruled on build issue 19, R-c)

**Checks.**

| Check | Method | Kind | Rule ID |
|---|---|---|---|
| Stamp at the top right, equal to the PDF page number, starting at 1 in each file (for an exhibit set built from a body page count, the PDF page number plus that count, read from the build record) | pdf.js text extraction. Look for a whole number in the top 15% of the visible page. One line per failing page: "missing" (no number in the top 15%), "wrong place" (the right number outside the right 30%) or "wrong number" | Both | ST-PAGE, ST-EXH-PAGE |
| Bookmark count equals index references | Count the outline's top-level entries and compare with the build record's index entries | Bundle | ST-BM-COUNT |
| Bookmark names equal index references | Match each bookmark to an index entry by destination page. Exact string compare, nothing trimmed. A missing bookmark counts once, under ST-BM-COUNT, not again here | Bundle | ST-BM-NAME |
| Each bundle file has its own index | Look for the form heading ("INDEX TO AGREED BUNDLE OF DOCUMENTS" or "INDEX TO DISPUTED BUNDLE OF DOCUMENTS") in the text of the pages from the build record's index first page to the end of its index page count. Without a build record, in pages 1 to 3 | Bundle | ST-VOL-INDEX |
| The index is on the form | In the index pages found above: the form's heading lines and the four column headings are present, and the rows hold the build record's entries in order, with serial numbers 1 upward and "Page" values equal to the record's start pages. Without a build record, the headings only, and the rows `needs a person`. When ST-VOL-INDEX finds no index, this line is `not triggered`, "no index to check", so a missing index fails once | Bundle | ST-INDEX-FORM |
| Each index row says original or copy | In the index pages found above: each row's Original/Copy cell reads "Original" or "Copy" and equals the build record. Without a build record, the cell is present and non-empty. `not triggered` when no index is found, as above | Bundle | ST-ORIG-COPY |
| Index of all volumes at the start of Volume I | None in the cut (open ruling 2). Always `needs a lawyer`, with the quote | Bundle | ST-VOL-INDEX |
| Scope of agreement stated | From the build record. Without one, `needs a person`. The content is always `needs a lawyer` | Bundle | ST-AUTH-SECTIONS |
| Documents per submission, pages per document, size per submission | File count, page count of each file, sum of file sizes in bytes (1 MB taken as 1,000,000 bytes, assumed, see open fact 1) | Both | ST-LIMIT-DOCS, ST-LIMIT-PAGES, ST-LIMIT-SIZE, ST-LIMIT-NOTICE |
| Scan resolution | For each image drawn over 90% or more of the visible page area, DPI = image pixel width ÷ drawn width in inches (and the same for height, taking the higher). `warn` above 300. `not triggered` when no page has such an image | Both | ST-DPI |
| Contents table before the first exhibit | With more than 10 exhibits: the page before the first dividing sheet holds the three column headings and one row per exhibit, with each "Page No." equal to that exhibit's dividing sheet page. With 10 or fewer: `not triggered`, "not triggered (10 or fewer)" | Affidavit | ST-EXH-TOC |
| Each exhibit has a dividing sheet | Each dividing sheet page named in the build record holds the exhibit's mark and the words "This is the exhibit marked". Without a build record, `needs a person` | Affidavit | ST-EXH-DIVIDER |
| Each exhibit is bookmarked with its mark | One top-level bookmark per exhibit, titled with its mark ("TAK-1"), pointing at its dividing sheet | Affidavit | ST-EXH-BM |
| Exhibit marks run on across the deponent's affidavits | The register of marks | Affidavit | ST-EXH-RUN |
| Exhibits follow the order of first reference | Text search of the body for the marks, when there are more than 10 exhibits | Affidavit | ST-EXH-ORDER |
| Relevance, authenticity, order of documents | None. Always `needs a lawyer`, with the quote | Bundle | ST-RELEVANCE, ST-AUTH-SECTIONS, ST-BUNDLE-GENERAL |

No cover check runs for this profile, since PD 72(1) asks for cover pages only on documents with a prescribed page limit.

The page areas (top 15%, right 30%), the 90% image share and the pages 1 to 3 search are design choices, set so that the app's own stamps and indexes are always found, and may be tuned at the spike. `ST-LIMIT-NOTICE` appears only when a limit line fails. ST-LIMIT-PAGES gives one line per file, and ST-LIMIT-DOCS and ST-LIMIT-SIZE one line per submission. Every other line is given once per file it applies to.

**Acceptance tests.**

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T3.1 | Fixture `broken-state` (section 5.2), one bundle check of its two files as one submission, each with its build record | Exactly these five `fail` lines and no other `fail`: (1) ST-PAGE, agreed file, page 37, "missing". (2) ST-PAGE, agreed file, page 50, "wrong place, found at the top left". (3) ST-BM-COUNT, agreed file, "19 bookmarks, 20 index references". (4) ST-BM-NAME, agreed file, index entry 7, "bookmark title has a trailing space". (5) ST-VOL-INDEX, disputed file, "no index found at the index pages". On the disputed file, ST-INDEX-FORM and ST-ORIG-COPY show `not triggered`, "no index to check". ST-DPI shows `not triggered` on both files. The lawyer-only lines show `needs a lawyer`. No "changed since" warning, since the fixture's build records hold the SHA-256 of the files as written. | ST-PAGE, ST-BM-COUNT, ST-BM-NAME, ST-VOL-INDEX |
| T3.2 | The two outputs of T1.4, one bundle check as one submission with intended filing date Mon 30 Nov 2026 | Exactly these lines. For each of the two files: ST-PAGE `pass`, ST-VOL-INDEX (own index) `pass`, ST-INDEX-FORM `pass`, ST-ORIG-COPY `pass`, ST-BM-COUNT `pass`, ST-BM-NAME `pass`, ST-LIMIT-PAGES `pass`, ST-VOL-INDEX (all volumes) `needs a lawyer`, ST-RELEVANCE `needs a lawyer`, ST-BUNDLE-GENERAL (order) `needs a lawyer`. ST-DPI is `pass` on the agreed file, whose two scans are 300 DPI, and `not triggered` on the disputed file. For the agreed file only: ST-AUTH-SECTIONS (scope stated) `pass` and ST-AUTH-SECTIONS (content) `needs a lawyer`. For the submission: ST-LIMIT-DOCS `pass` and ST-LIMIT-SIZE `pass`. No ST-LIMIT-NOTICE line, no `fail` and no `warn`. | ST-PAGE, ST-VOL-INDEX, ST-INDEX-FORM, ST-ORIG-COPY, ST-BM-COUNT, ST-BM-NAME, ST-DPI, ST-AUTH-SECTIONS, ST-RELEVANCE, ST-BUNDLE-GENERAL, ST-LIMIT-DOCS, ST-LIMIT-PAGES, ST-LIMIT-SIZE |
| T3.4 | Fixture `dpi-400`: one A4 page that is a full-page scan at 400 DPI (3,307 by 4,677 pixels) | `warn`, "about 400 DPI, above 300 DPI", citing PD 86(3) | ST-DPI |
| T3.5 | T3.2 run with the network cable in and Wi-Fi on | The report's PDF and HTML are written to the matter folder. A file-system watch on the user's profile folder and the temporary folder sees no new file from the app outside the matter folder and `%LOCALAPPDATA%\CourtBundler\`. The data panel shows no blocked request, and the T5.1 harness run beside it passes. | Data safety |

### 2.4 F4. Deadline proposer (demo mode until a lawyer confirms Order 3)

In the cut, a lawyer's directed date, consent extension and calendar row, and the lock's lift (T4.14, T4.16 and T4.20 among them), are engine and API only, as section 1.1 says. The text below describes what the engine does, and no screen offers these four yet.

**What it does.** The user picks a trigger, enters its date and time (24-hour, to the minute, Singapore time) and whether service was in or out of Singapore. For the statement of claim, the user also picks where the originating claim was served, which the notice of intention follows (O 6 r 6(1), build issue 115). The choice starts with neither option chosen, and left so, the notice is flagged `confirm`. The proposal's caption says which was picked, or that it was not given. The app proposes each due date the trigger starts, and shows the period, the rule ID, the rule cited, the quoted words, their source and the source's "last updated" date, or for the Rules' own text the date it was copied. Each proposal starts as `Proposed`. Only a user whose role is `lawyer` can mark it `Confirmed`. The app records the role, the name the firm entered for that user, the PC name and the time, as an event in the matter folder. It sends nothing anywhere.

**Court directions.** On any proposal a lawyer may enter a date the court has directed. That date then replaces the proposal and the row shows "Directed by the court", the name of the lawyer who entered it, and the default date beside it for reference. A consent extension of a directed date is recorded and not applied: the row keeps the court's date and "Directed by the court", shows the extension beside it, flagged `confirm`, and the extension counts as the document's one (time rule 6). Courts can direct otherwise, and this step makes that visible (critique gap 12, applied to the cut's own rules).

**Time rules the app applies, each shown on screen with its source.**

1. **After 5 pm.** Service after 17:00 is treated as service on the following day (TIME-5PM). Service at exactly 17:00 stays on that day, flagged `confirm`: O 7 r 8, which O 28 r 12(11) applies to service through the electronic filing service, names service "before 5 p.m." and "after 5 p.m." and not 5 pm itself, and that day is the safer reading, since it gives the earlier due date. When the deemed day is a non-court day, the deemed date stays that day, flagged `confirm`, since O 7 r 8(2) says only "the following day" (critique gap 11).
2. **Counting "within N days after".** The trigger day is not counted, so the due date is the trigger date plus N days, and 5 weeks is 35 days. Assumed until a lawyer confirms it against Order 3.
3. **Short periods.** For a period of 6 days or less, non-court days are left out of the count. A period of 7 days or more counts calendar days (TIME-SHORT).
4. **A period that ends on a non-court day.** The app shows the computed date, flags it `confirm`, and shows the next working day beside it, the day O 3 r 3(7) says the act is in time on. It never moves the date by itself (TIME-NONCOURT).
5. **"No later than 1 working day in advance".** Count back one working day from the hearing day, which is not counted, then one working day more (ST-TIME-SDH). Whether a filing on the working day before the hearing is in time is not settled, since O 3 r 3(4) says such a period "ends immediately before that date", so the app proposes the working day before it, flagged `confirm`. The safer reading (build issue 167, R1).
6. **Consent extension.** The app records one consent extension of up to 14 days per document and refuses a second or a longer one, showing the quote (TIME-EXT). The extension is counted in calendar days from the due date, whatever its length, flagged `confirm`: O 3 r 4(3) does not say how it is counted, and leaving non-court days out of a short one can give a later date. An extended date that is a non-court day is not moved, and the next working day is shown beside it, flagged `confirm`: whether O 3 r 3(7) reaches a time set by consent has two readings, so the row keeps the earlier date. An extension of a date the court set is recorded and not applied, flagged `confirm`: O 3 r 4(3) names a period set "by these Rules, or by any order", the app cannot tell an order from a direction, and the row keeps the court's date. The safer reading (build issue 167, R1).
7. **Late filing fee.** S$50 for every court day on any part of which a document is still unfiled after the period to file it expires (TIME-LATEFEE): the day the period expires on, every court day between, and the filing day whatever the time of filing. Non-court days are left out. So a filing after the due time on the due day is S$50, and a filing on the next court day is S$100 at any time of that day. When the due date is a non-court day, the count starts on the next working day, since O 3 r 3(7) makes the act in time on that day, and the due time applies on it. O 3 r 2(4)(e) does not say which part days count, so the app takes the fullest reading of the rule, the safer reading (build issue 167, R1 and R2). A fee above S$0 is flagged `confirm`, and the flag names the worked example in Supreme Court PD 100 beside the count: the example gives S$250, and this count gives S$300 for it.
8. **Outside the calendar.** The calendar covers 1 November 2026 to 31 December 2027. A computation that needs a day outside it is refused with "The non-court day calendar does not cover <date>".

**Periods shipped in the cut** (open ruling 4).

| Trigger | Period | Rule ID | Rule cited |
|---|---|---|---|
| Originating claim served, generally endorsed | Statement of claim within 14 days | TIME-SOC | O 6 r 5(5), digest para 11 |
| Statement of claim served, after an originating claim served in Singapore | Notice of intention to contest or not contest within 14 days | TIME-NOI-SG | O 6 r 6(1) |
| Statement of claim served, after an originating claim served out of Singapore | Notice within 21 days | TIME-NOI-OUT | O 6 r 6(2) |
| Statement of claim served in Singapore | Defence within 21 days | TIME-DEF-SG | O 6 r 7(1), digest para 13 |
| Statement of claim served out of Singapore | Defence within 5 weeks | TIME-DEF-OUT | O 6 r 7(2), digest para 13 |
| Originating application and supporting affidavit served in Singapore | Defendant's affidavit within 21 days | TIME-OA-AFF | O 6 r 12(1), digest para 17 |
| The same, served out of Singapore | Within 5 weeks | TIME-OA-AFF | O 6 r 12(2), digest para 17 |
| State Courts contested special date hearing | Bundles no later than 1 working day before, proposed a working day earlier (time rule 5) | ST-TIME-SDH | State Courts PD 74(1) |
| A period of N days entered by hand | N days, with the short-period rule | TIME-SHORT | O 3 r 3(6), digest para 29 |

The two notice rows follow where the originating claim was served, as O 6 r 6(1) says. When that is not given, the notice follows where the statement of claim was served and is flagged `confirm`. The two defence rows follow where the statement of claim was served and are always flagged `confirm`, since O 6 r 7 says only "A defendant who is served in Singapore" and does not say served with what (build issue 115, R4).

**Non-court day calendar.** The app seeds Saturdays, Sundays and the public holidays in section 3.3, each row with its source. A lawyer can add rows, each with a source. Each added row is a `calendar.add` event in `<root>/.court-bundler/calendar/`, written through the event store, and every matter of the firm counts it from then on (ruled on build issue 9, R2). The calendar screen's notice reads `The Rules of Court 2021 define a "non‑court day" as "a Saturday, Sunday or public holiday". This calendar holds Saturdays, Sundays and the public holidays, and a lawyer confirms the calendar before live use.`

**Live-use lock.** The proposer opens in demo mode with the banner: "Time rules from the Rules of Court 2021 and the judiciary's digest. Not for live matters until a lawyer at your firm has confirmed them." The banner no longer starts with "Demo", since the safer readings of build issue 167 are in. A `lawyer` user can lift the lock only by recording that they have read, at source, O 3 r 3 in full (counting, short periods, a period that ends on a non-court day), O 3 r 2(4)(e), O 3 r 4(3), O 6 rr 5, 6, 7 and 12, O 7 r 8, O 28 r 12(11), which applies O 7 r 8 to service through the electronic filing service (build issue 167, R11), the definition of "non-court day", and the calendar, and that the rule table matches. The record holds the role, the name, the PC, the time, the rule table's version and a SHA-256 digest of the calendar rows added by then. A row added or changed after the lift changes the digest, so the lock is on again until a lawyer confirms the calendar once more (ruled on build issue 9, R2). The demo never lifts the lock.

**Acceptance tests.**

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T4.1 | Statement of claim served in Singapore, Mon 2 Nov 2026, 10:00, after an originating claim served in Singapore | Notice of intention: Mon 16 Nov 2026. Defence: Mon 23 Nov 2026, flagged `confirm` on which service decides in or out of Singapore. Both `Proposed`. | TIME-NOI-SG, TIME-DEF-SG |
| T4.2 | The same, at 17:30 | Deemed served Tue 3 Nov 2026, with the 5 pm rule shown. Notice: Tue 17 Nov 2026. Defence: Tue 24 Nov 2026. | TIME-5PM |
| T4.3 | The same, at 17:00 exactly | Service stays Mon 2 Nov 2026, the safer reading, flagged `confirm` with a reason that starts "service at exactly 5 pm." and quotes "before 5 p.m." and "after 5 p.m." from O 7 r 8, and "Order 7, Rule 8 applies to service effected under this Rule" from O 28 r 12(11). | TIME-5PM |
| T4.4 | Statement of claim served out of Singapore, Mon 2 Nov 2026, 10:00, after an originating claim served out of Singapore | Notice: Mon 23 Nov 2026 (21 days). Defence: Mon 7 Dec 2026 (5 weeks), flagged `confirm` as in T4.1. | TIME-NOI-OUT, TIME-DEF-OUT |
| T4.5 | Statement of claim served in Singapore, Fri 11 Dec 2026, 10:00, after an originating claim served in Singapore | Notice: Fri 25 Dec 2026, a non-court day, flagged `confirm`, next working day Mon 28 Dec 2026 shown beside it. Defence: Fri 1 Jan 2027, a non-court day, flagged `confirm`, next working day Mon 4 Jan 2027. Neither date is moved. | TIME-NONCOURT |
| T4.6 | Statement of claim served in Singapore, Fri 11 Dec 2026, 17:30, after an originating claim served in Singapore | Deemed served Sat 12 Dec 2026, flagged `confirm` because the deemed day is a non-court day. Notice: Sat 26 Dec 2026, flagged `confirm`, next working day Mon 28 Dec 2026. Defence: Sat 2 Jan 2027, flagged `confirm`, next working day Mon 4 Jan 2027. | TIME-5PM, TIME-NONCOURT |
| T4.7 | A 3-day period from Thu 10 Dec 2026 | Tue 15 Dec 2026 (Fri 11, Mon 14, Tue 15) | TIME-SHORT |
| T4.8 | A 3-day period from Wed 23 Dec 2026 | Tue 29 Dec 2026 (Thu 24, Mon 28, Tue 29, with Christmas Day and the weekend left out) | TIME-SHORT |
| T4.9 | A 7-day period from Thu 10 Dec 2026 | Thu 17 Dec 2026 (calendar days) | TIME-SHORT |
| T4.11 | State Courts contested special date hearing on Mon 28 Dec 2026 | Bundles by Wed 23 Dec 2026, the working day before Thu 24 Dec 2026, flagged `confirm` as the safer reading | ST-TIME-SDH |
| T4.13 | Due 16:00 Mon 4 Apr 2022, filed 16:00 Mon 11 Apr 2022, with a test calendar for April 2022 of weekends only | Late filing fee S$300 (6 court days, Mon 4 to Fri 8 Apr 2022 and Mon 11 Apr 2022, the filing day), the fullest reading of O 3 r 2(4)(e), flagged `confirm` with the S$250 of the worked example in Supreme Court PD 100 named beside it. Filed at 17:00 on Mon 11 Apr 2022 it is S$300 too. Due 16:00 Mon 30 Nov 2026 and filed at 17:00 that day it is S$50, and filed at 16:00 it is S$0. Due 16:00 Fri 13 Nov 2026 and filed at 10:00 on Mon 16 Nov 2026 it is S$100. | TIME-LATEFEE |
| T4.14 | Record a consent extension of 14 days on a document, then try a second one on it, then try one of 15 days on another document | The second is refused with the "extended once" quote. The 15-day one is refused with the "maximum period of 14 days" quote. An extension is counted in calendar days, flagged `confirm` as the safer reading: 3 days from Fri 13 Nov 2026 gives Mon 16 Nov 2026. 1 day from Thu 24 Dec 2026 gives Fri 25 Dec 2026, a non-court day, not moved, with Mon 28 Dec 2026 beside it and a flag that says O 3 r 3(7) has two readings for a time set by consent. An extension of a court-directed date is recorded and not applied. | TIME-EXT |
| T4.15 | A user with role `staff` tries to confirm a date | Refused. A `lawyer` user confirms it. The event holds role, name, PC and time. | Approval |
| T4.16 | Try to lift the live-use lock as `staff`, then as `lawyer` without the confirmation record, then as `lawyer` with it | The first two are refused. The third lifts the lock and writes the record with the rule table's version. | Approval |
| T4.18 | Originating claim, generally endorsed, served Mon 2 Nov 2026, 10:00 | Statement of claim: Mon 16 Nov 2026 | TIME-SOC |
| T4.19 | Originating application and supporting affidavit served Mon 2 Nov 2026, 10:00, (a) in Singapore, (b) out of Singapore | (a) Defendant's affidavit: Mon 23 Nov 2026. (b) Mon 7 Dec 2026. | TIME-OA-AFF |
| T4.20 | After T4.11, a lawyer enters a court-directed date of Tue 22 Dec 2026 | The row shows Tue 22 Dec 2026, "Directed by the court", the lawyer's name, and the default Wed 23 Dec 2026 beside it. A `staff` user cannot enter a directed date. | ST-TIME-SDH, Approval |
| T4.21 | A 3-day period from Wed 29 Dec 2027 | Refused with "The non-court day calendar does not cover 1 Jan 2028", since the count reaches Thu 30 and Fri 31 Dec 2027 and then needs a day outside the calendar. | TIME-SHORT |

### 2.5 F5. Data panel

**What it does.** It shows where this matter's data lives (the matter folder, the output folder and the local cache), every file the app wrote for the matter with its time and SHA-256, the count of network requests the app blocked with their addresses, the app version, the Electron version, and the Electron checksum check, and the licences of everything shipped.

**The Electron checksum check.** Its source at run time is `tools/electron-pin.json`, written at set-up (section 4.1). It holds the version, the zip's file name, the zip's SHA-256 as read from `SHASUMS256.txt`, the SHA-256 of `electron.exe` after unpacking, the SHA-256 of the app's icon file and of `Court Bundler.exe` as the portable build makes it from the two (section 12), and the date verified. The panel hashes the running exe and holds it to one of the two hashes of an exe. `Court Bundler.exe`, told by its file name, is held to the hash of the built exe, and an exe of any other name, such as the `electron.exe` a clone is started with, to the hash of Electron's own. It shows that the exe matches or does not match, and which hash: "the pinned hash of Court Bundler.exe" or "the pinned hash of Electron's electron.exe". The panel's row for the running exe is labelled with the exe's own file name, the text after the last slash or backslash of its path, in the case the file system gives it, so the zip shows `Court Bundler.exe` and a clone shows `electron.exe`, and the row's value is the whole path. When the check has no file to name, the row's label stays "electron.exe" and its value is "None".

**Acceptance tests.**

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T5.1 | Run the whole demo script (section 6) with Wi-Fi on, using the harness `tools/net-watch.ps1`. The harness launches the app with `--log-net-log=<a new temporary file>`, then every 250 ms for the whole run lists the app's whole process tree (the main process and every descendant, found through their parent IDs, so the renderer, GPU and network utility processes are included) and that tree's TCP connections and UDP endpoints. It reads the tables that `Win32_Process`, `Get-NetTCPConnection` and `Get-NetUDPEndpoint` read, straight from Windows, since the cmdlets are too slow for a 250 ms poll, and a test compares its entries with the cmdlets'. | The poll records no connection or endpoint with a remote address other than loopback (127.0.0.0/8, also in its IPv4-mapped form ::ffff:127.0.0.0/104, and ::1) or unspecified (0.0.0.0, ::). The net log, which records requests too short for the poll to see, holds no host resolution (so no lookup of `wpad`), no PAC script fetch, no TCP or UDP connect to a remote host and no URL request. A request the session's filter cancels never reaches the network service, so it is not in the net log, and the panel shows the block log's count apart (ruled on build issue 22, F-B). | Data safety |
| T5.2 | Delete `%LOCALAPPDATA%\CourtBundler\` on one PC, then reopen the matter | All matter data is rebuilt from the matter folder. The panel shows the same files and hashes as before. | Data safety |
| T5.3 | Open the licences screen | One entry for every package in the shipped tree (`npm ls --omit=dev --all --json`), each with its name, version, licence expression from its package.json, and the full text of its licence file. The set of licence expressions shown equals the set in the tree. On the critique's reading of the registry, that set can hold MIT, Apache-2.0, "(MIT AND Zlib)", 0BSD, ISC, BlueOak-1.0.0 and "(MIT OR GPL-3.0-or-later)". For a package offered under a choice that includes the GPL, the entry states that the app takes the MIT option. Electron's `LICENSE` and Chromium's credits file (`LICENSES.chromium.html`) are shown too. Each font the app ships has an entry of its own, with its files and the full text of the licence file beside them (ruled on build issue 201, ruling 4). No entry is GPL or AGPL only. | Licences |
| T5.4 | Search the app's own shipped source, `engine/` and `app/` (not `node_modules/`, `test/`, `fixtures/` or `tools/`), for `http:`, `https:`, `net.request`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `shell.openExternal`, and imports of `http`, `https`, `net`, `tls`, `dgram` and `dns` (with or without `node:`) | No hit outside `app/main/net-block.js`, the one module that blocks requests. Libraries such as pdf.js hold some of these strings themselves, which is why the search covers the app's own source only. | Data safety |
| T5.5 | Read the diagnostic log in `%LOCALAPPDATA%\CourtBundler\logs\` after the demo script | It holds counts, rule IDs, timings, error codes and the demo's acting user's role only (ruled on build issue 22, D2). A search for the demo users' names and accounts finds none, and a search for every fixture's file names, descriptions and party and deponent names finds none. | Data safety |
| T5.6 | Start the app under the test harness and run each step. The harness runs the app's own preload, since the real preload proves the real exposure, and drives each step from the main process, which writes what each step gave to a result file (ruled on build issue 21, F3) | (a) `webContents.getLastWebPreferences()` on every window shows `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` and `webSecurity: true`. Electron 44.5.1 gives back no `spellcheck`, so `spellcheck: false` is tested where each window is made, and by (h) (ruled on build issue 21, R2). (b) The window's URL scheme is `app:`. A navigation to `file:///C:/` and one to `https://example.invalid/` are both prevented, and the URL stays the same. (c) The page's Content Security Policy equals the string in section 4.2. (d) A renderer `fetch('https://example.invalid/')` fails, and the page's `securitypolicyviolation` event names that address: the page's policy refuses it before the session's filter sees it. A load of that address that the main process starts in a hidden window is cancelled by the filter, and the block log gains exactly one entry for it (ruled on build issue 21, R1). (e) In the main process, `fetch`, `https.get` and `net.connect` to `example.invalid` each throw, and the block log gains one entry each. (f) A permission request (camera) is denied. (g) `window.open` opens no window. (h) `session.isSpellCheckerEnabled()` is false. (i) A search of `app/` finds no `autoUpdater` and no `crashReporter.start` outside `app/main/net-block.js`, which blocks the updater. (j) Every pdf.js `getDocument` call in `engine/` passes `isEvalSupported: false`. (k) The `userData` path is under `%LOCALAPPDATA%\CourtBundler\electron\`. (l) The PDF window (ruled on build issue 22, D1): a bundle built from the page and shown by its ID renders in the built-in viewer, its page count read back, and its settings read back as in (a) with no preload. A navigation from it is prevented and its URL stays the same. A request from it to `chrome://` with another host or to `https://example.invalid/` is cancelled by the filter and logged once, and so are the viewer's origin and `chrome://resources/` from any other window. A request to another `chrome-extension://` origin is refused: Chromium refuses an extension it does not hold before the filter sees the request, and the filter refuses it too. The viewer's download button is refused and logged. A build ID or address this run did not make, a file put in the output folder by hand, and a path outside the output folder are refused. The net log of the run holds no URL request, no name lookup and no connect to a remote host. | Data safety |

## 3. The rules table

Paragraph numbers are those of the live pages read on 15 and 16 October 2026, and for PD 88 and PD 62(9) on 29 October 2026: State Courts Practice Directions 2021, page showing "LAST UPDATED: 15 Jul 2026", at https://epd2021-statecourts.judiciary.gov.sg/, and the judiciary's "Digest 1" of the Rules of Court 2021, page showing "Last updated on 25 June 2026", at https://www.judiciary.gov.sg/civil/new-rules-of-court-2021/digest-1. Each profile file in `engine/profiles/` holds these "last updated" dates, so a later change can be spotted.

### 3.1 State Courts (civil, Electronic Filing Service)

| Rule ID | Source | Quote | What the app does |
|---|---|---|---|
| ST-BUNDLE-GENERAL | PD 72(6)(a) to (d) | "(a) Index pages must be prepared. For documents that involve multiple volumes, a table of contents for all volumes must be placed at the beginning of Volume I, and each volume must contain its own table of contents." "(b) Bookmarks should be created in a PDF file for each such reference in the index. There should be as many bookmarks in that PDF file as there are references in the index to documents in that PDF file." "(c) The name given to each bookmark should be the same as the corresponding reference in the index." "(d) The various documents in the bundle should be arranged chronologically or in some logical order." | (a) to (c) as ST-VOL-INDEX, ST-BM-COUNT and ST-BM-NAME. (d) proposes chronological order, and the report shows `needs a lawyer`. |
| ST-PAGE | PD 88 (partial quote), with PD 73(4) and 73(7)(d), which say the same | "All pages (including, where applicable, the cover page, table of contents, separator sheets and exhibit sheets) of a document must be paginated such that the printed page numbers correspond to the page numbers in the soft copy Portable Document Format (PDF) version of the document that is filed through the Electronic Filing Service, the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively." | Stamps every page and checks it |
| ST-RELEVANCE | PD 73(6) | "Only documents which are relevant or necessary for the trial may be included in the bundles." | `needs a lawyer` |
| ST-INDEX-FORM, ST-BM-COUNT | PD 73(7)(a), with 72(6)(b) | "An index of contents of each bundle in the manner and form set out in Form 21 or 22 of Appendix A1 of these Practice Directions must also be prepared. Bookmarks should be created in the Portable Document Format (PDF) file for each such reference in the index. There should be as many bookmarks in the PDF file as there are references in the index to documents in that PDF file." | Form 21 or 22 layout, one bookmark per reference |
| ST-BM-NAME | PD 73(7)(b), with 72(6)(c) | "The name given to each bookmark should be the same as the corresponding reference in the index." | Copies the description exactly |
| ST-AUTH-SECTIONS | PD 73(7)(c) (partial quote, the gap marked ...) | "The scope to which the agreement extends must be stated in the index sheet of the bundle of agreed documents." ... "to separate the documents into sections for documents of which authenticity is not in dispute and documents of which authenticity is in dispute and to indicate in the index sheet the documents of which authenticity is in dispute and by whom. Apart from the above, the various PDF documents should be arranged chronologically or in some logical order." | Scope line and sections from the user's entries. The lawyer decides the content. |
| ST-VOL-INDEX | PD 72(6)(a) | "(a) Index pages must be prepared. For documents that involve multiple volumes, a table of contents for all volumes must be placed at the beginning of Volume I, and each volume must contain its own table of contents." | Each bundle file has its own index. The all-volumes part is `needs a lawyer` in the cut (open ruling 2), and its line says what the app does not build (the note on Volume I below). |
| ST-ORIG-COPY | Forms 21 and 22, column "Original/Copy" | No e-filing rule. PD 73(8)(d) asks for it on hard copies: "Where originals and copies of documents are included in 1 bundle, it should be stated in the index which documents are originals and which are copies." | Original/Copy column. The report cites the forms. |
| ST-TIME-SDH | PD 74(1) (partial quote) | "any bundles to be relied on at a contested special date hearing shall be filed and served no later than 1 working day in advance of the hearing" | Proposes the working day before the 1 working day in advance, the safer reading, flagged `confirm` |
| ST-EXH-TOC | PD 62(2)(a) (partial quote) | "When there are more than 10 different documentary exhibits in an affidavit, there shall be" ... "(a) a table of contents of the documentary exhibits inserted before the first of such exhibits enumerating every exhibit in the affidavit" | Writes the contents table when there are more than 10 exhibits |
| ST-EXH-ORDER | PD 62(2)(b) | "(b) exhibits shall be set out in the sequence in which references are made to them in the affidavit." | Warns from a text search |
| ST-EXH-PAGE | PD 62(3) | The same words as PD 73(4): "the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively." | Stamps |
| ST-EXH-DIVIDER | PD 62(4) | "The exhibits in an affidavit shall be prefaced by a dividing sheet, marked, typed or stamped clearly with an exhibit mark as follows:" then "“This is the exhibit marked [letter of the alphabet or a number] referred to in the affidavit of [name of the deponent] and sworn/affirmed before me this [date on which the affidavit is sworn or affirmed]." then "Before me," then "SGD" then "A Commissioner for Oaths”" | Writes the sheet |
| ST-EXH-BM | PD 62(5) | "Each exhibit in the affidavit must be separately bookmarked in the PDF document that is filed. The names of the bookmarks should follow the initials of the deponent of the affidavit, *eg*, “TAK-1”, “TAK-2”." | Bookmarks |
| ST-EXH-RUN | PD 62(6) | "the numbering of the exhibits in all subsequent affidavits shall run consecutively throughout, and not begin again with each affidavit." | Register of marks |
| ST-EXH-PAGEREF | PD 62(9) | "Where the text of an affidavit makes reference to a documentary exhibit, the page number(s) of the affidavit where the relevant portions of the documentary exhibit can be found should be set out alongside the number of the exhibit in question." | `marks.txt` and `marks.html` give each exhibit's pages, for the lawyer to set out beside the exhibit's number in the body. The app does not check the body. |
| ST-LIMIT-DOCS, ST-LIMIT-PAGES, ST-LIMIT-SIZE | PD 86(1) | "(a) the total number of documents in a single submission must not exceed 99; (b) the total number of pages in a single document must not exceed 9,999; and (c) the size of a single submission must not exceed 400 mega-bytes." | Checks each submission |
| ST-LIMIT-NOTICE | PD 86(4) | "In the event that any solicitor wishes to file documents which exceed the limits specified in paragraph (1), he should inform the Registrar at least 14 days before the intended filing date. The solicitor will then be asked to attend before the Registrar for directions to be given on how the documents should be filed." | Shows the rule and the last working day on or before the day before the 14th day before the filing date, the safer reading, flagged `confirm`, when a limit fails |
| ST-DPI | PD 86(3) | "The resolution for scanning, unless otherwise directed by the Court, must be no more than 300 DPI." | Warns |

Note on cover pages: PD 72(1) reads "Cover pages are mandatory for all documents with a prescribed page limit." A bundle of documents has no prescribed page limit, so the app reports no cover failure for this profile. The cover it writes is a design choice (open ruling 9).

Note on hard copies: PD 73(8) opens "The following directions apply to hard copies tendered to the Registry or the Court:". So for an e-filed bundle the report cites PD 72(6)(a) for the index rules, not PD 73(8)(b), and the forms for the Original/Copy column, not PD 73(8)(d).

Note on Volume I: the lawyer packet of 3 November 2026 holds PD 73(5) and PD 73(8)(b) as read at source (build issue 167, question 5). PD 73(5) says the bundles of documents "must contain" three things. They are, as (a), "the last pleading (which incorporates all the previous pleadings)", as (b), "the orders of the Court given at the case conferences which are relevant for the trial", and as (c), "the documents which the parties are relying on at the trial, separating them into sections for documents of which authenticity is not in dispute and documents of which authenticity is in dispute". PD 73(8)(b)(i), for hard copies, says "the index of contents of all volumes of the bundle of documents must be placed at the beginning of Volume I". The old paragraph (4) of PD 73, which put the last pleading and the case conference orders in Volume I, the agreed documents in Volume II and the disputed ones in Volume III, was deleted by Amendment No. 5 of 2022 with effect from 28 July 2022. Forms 21 and 22 are still titled "Volume II" and "Volume III". The State Courts Guide to Preparing Trial Documents, which says "All information is correct as of 20 March 2025.", adds a third place for a document the other party does not agree to include: "you may prepare your own bundle of documents". So whether a trial bundle still has three volumes, and where a disputed document goes, is not settled. The app takes the safer reading in the one thing it builds here, the numbers of its volumes. It builds Volumes II and III only, under the forms' numbers, which Forms 21 and 22 still carry and which leave the number I for a first volume, and its `needs a lawyer` line says that it builds no Volume I, adds no pleading and no order, builds no party's own bundle and builds no index of all volumes, and that a Volume I is for the firm to prepare (build issue 167, R9).

### 3.2 Time rules (Rules of Court 2021, read through the judiciary's digest or, for seven rules, the Rules' own text)

TIME-NONCOURT, TIME-LATEFEE, TIME-EXT, TIME-NOI-SG and TIME-NOI-OUT quote the Rules' own words, from the Rules of Court 2021 as copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026 (build issue 115). TIME-5PM and TIME-BEFORE quote the Rules' own words too, from the copy in the lawyer packet of 3 November 2026 (build issue 167). The packet does not give the day of that copy, so their source reads "by 3 November 2026". The other quotes come from the judiciary's digest, which says it "highlights certain key features and points of note" and that "Reference should always be made to the relevant provisions in the ROC 2021". Their rule numbers are the digest's own footnotes. The Rules of Court 2021 apply to State Courts civil cases.

| Rule ID | Digest para | Quote | Rule cited |
|---|---|---|---|
| TIME-SOC | 11 | "the statement of claim must still be served within 14 days after the originating claim has been served" | O 6 r 5(5) |
| TIME-NOI-SG, TIME-NOI-OUT | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026 | O 6 r 6(1): "A defendant who is served an originating claim in Singapore must file and serve a notice of intention to contest or not contest within 14 days after the statement of claim is served on the defendant." O 6 r 6(2): "A defendant who is served out of Singapore must file and serve such a notice within 21 days after the statement of claim is served on the defendant." | O 6 r 6(1) and (2) |
| TIME-DEF-SG, TIME-DEF-OUT | 13 | "The defendant must then file and serve a defence to the originating claim within 21 days after the statement of claim is served on the defendant where it is served in Singapore" and "5 weeks where the defendant is served out of Singapore" | O 6 r 7(1) and (2) |
| TIME-OA-AFF | 17 | "the defendant must file and serve the defendant’s affidavit within 21 days after the originating application and supporting affidavit is served if service is in Singapore" and "within 5 weeks if service is effected out of Singapore" | O 6 r 12(1) and (2) |
| TIME-5PM | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) by 3 November 2026. Digest para 29 says the same of service after 5 pm | O 7 r 8(1): "Subject to any written law and these Rules (including Order 28 regulating the electronic filing service), when service is effected before 5 p.m. on any particular day, service is deemed to have been effected on that day." O 7 r 8(2): "When service is effected after 5 p.m. on any particular day, service is deemed to have been effected on the following day." O 28 r 12(11): "Order 7, Rule 8 applies to service effected under this Rule." (the first two parts are O 7 r 8(1) and (2), and the last is O 28 r 12(11), where this Rule is Order 28, Rule 12, on the service of documents through the electronic filing service) | O 7 r 8(1) and (2), O 28 r 12(11). O 28 r 12(11) applies O 7 r 8 to service through the electronic filing service (build issue 167, R6). Neither paragraph of O 7 r 8 names service at exactly 5 pm, so the app keeps it on that day, the safer reading, flagged `confirm`. |
| TIME-BEFORE | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) by 3 November 2026 | "Where an act is required to be done within or not less than a specified period before a specified date, the period ends immediately before that date." | O 3 r 3(4). No period of its own: ST-TIME-SDH and ST-LIMIT-NOTICE count back under it, each a day earlier than the last day the words could allow, the safer reading. |
| TIME-SHORT | 29 | "Non-court days are excluded in the calculation of time only where the period in question is 6 days or less. If the period in question is “7 days”, this means 7 calendar days including non-court days." | O 3 r 3(6) |
| TIME-EXT | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026 | "The period within which a person is required by these Rules, or by any order, to serve, file or amend any pleading or other document may be extended once by consent in writing for a maximum period of 14 days without an order of the Court being made for that purpose." | O 3 r 4(3) |
| TIME-LATEFEE | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026 | "Where there is non‑compliance with these Rules, any other written law, the Court’s orders or directions or any practice directions, the Court may exercise all or any of the following powers:" and, as paragraph (e), "impose a late filing fee of $50 for each day that a document remains unfiled after the expiry of the period within which the document is required to be filed, excluding non‑court days" (paragraphs (a) to (d) between the two parts, and the semicolon that ends paragraph (e), are left out) | O 3 r 2(4)(e) |
| TIME-WORKING-DAY | Glossary | "Working day Any day other than a “non-court day”" | Not stated |
| TIME-NONCOURT | None. The Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026 | "Where the time prescribed by these Rules, or by any judgment, order or direction, for doing any act expires on a non‑court day, the act is in time if done on the next day, not being a non‑court day." | O 3 r 3(7). Flag only: a proposed date is never moved. |

Worked example for T4.13. Supreme Court PD 100 quotes O 3 r 2(4)(e) in rule text, "impose a late filing fee of $50 for each day that a document remains unfiled after the expiry of the period within which the document is required to be filed, excluding non-court days", quoted here up to the semicolon that ends the paragraph, and gives this example: "where a document is required to be filed by 4.00 p.m. on Monday, 4 April 2022 pursuant to the Court’s order, but is only filed at 4.00 p.m. on Monday, 11 April 2022, the Court may order late filing fees of $250 to be paid by the filing party." The rule applies under the Rules of Court 2021 in the State Courts too. The example does not say which part days it counts. The app takes the fullest reading of the rule (time rule 7, build issue 167, R2), which counts the filing day whatever the time, so T4.13 expects S$300 for the example's dates, and the fee's flag names the example's S$250 beside that figure.

### 3.3 Non-court day calendar, seed rows

Saturdays and Sundays, plus the public holidays published by the Ministry of Manpower at https://www.mom.gov.sg/employment-practices/public-holidays (page "Last Updated: 19 June 2026"). The Rules of Court 2021, copied from Singapore Statutes Online on 25 October 2026, define a "non‑court day" as "a Saturday, Sunday or public holiday", so the weekend rows are Sourced. Holidays Act 1998 s 4(2) makes the Monday after a Sunday Schedule holiday a public holiday, so the seed flags neither Monday `confirm`.

| Date | Day | Holiday | Note |
|---|---|---|---|
| 8 Nov 2026 | Sunday | Deepavali | |
| 9 Nov 2026 | Monday | Deepavali, day after | Holidays Act 1998 s 4(2): "Subject to the provisions of this Act, if any day specified in the Schedule falls on a Sunday, the day next following not being itself a public holiday is declared a public holiday in Singapore." |
| 25 Dec 2026 | Friday | Christmas Day | |
| 1 Jan 2027 | Friday | New Year's Day | |
| 6 and 7 Feb 2027 | Saturday and Sunday | Chinese New Year | |
| 8 Feb 2027 | Monday | Chinese New Year, day after | As the 9 Nov 2026 row. |
| 10 Mar 2027 | Wednesday | Hari Raya Puasa | |
| 26 Mar 2027 | Friday | Good Friday | |
| 1 May 2027 | Saturday | Labour Day | |
| 17 May 2027 | Monday | Hari Raya Haji | |
| 20 May 2027 | Thursday | Vesak Day | |
| 9 Aug 2027 | Monday | National Day | |
| 28 Oct 2027 | Thursday | Deepavali | |
| 25 Dec 2027 | Saturday | Christmas Day | |

## 4. The architecture

### 4.1 Electron

The rule: use Electron's binary from Electron's official GitHub release, checked against the published checksums. Never install the `electron` npm package, because its `install.js` fetches the binary (the package's "bin" names "install-electron": "install.js").

Steps, done once at set-up and again at each Electron update:

1. **Pick the release.** Take the newest stable patch whose release date is at least 14 days before the download day. Electron supports "the latest 3 stable releases" on a cadence of "8 weeks". Today's pick is **v44.5.1**, published on 30 September 2026 (the GitHub releases API, read on 18 October 2026, when the cut-off was 4 October 2026). The build team picks again on its own download day by the same rule.
2. **Download by hand.** github.com's robots.txt disallows scripted fetches of release downloads ("Disallow: /*/download"). So a person downloads `electron-v44.5.1-win32-x64.zip` and `SHASUMS256.txt` from the release page in a browser, into a new empty folder under the system's temporary folder.
3. **Verify.** In PowerShell, `Get-FileHash -Algorithm SHA256` on the zip, compared with its line in `SHASUMS256.txt`. An optional second source: `npm pack electron@44.5.1 --ignore-scripts` fetches the package's tarball from registry.npmjs.org without installing or running it, and its `checksums.json` should hold the same hash. The set-up log records both.
4. **Unpack** into its own folder outside the repository. Hash `electron.exe`, work out the hash of `Court Bundler.exe` as the portable build makes it from that file and the app's icon (section 12), and write `tools/electron-pin.json` (section 2.5).
5. **Run** the app by pointing that `electron.exe` at the repository folder during development, and by copying the app into `resources/app` for the portable zip, which holds the app, Electron and its licence files only (build issue 251).

### 4.2 Security settings

Each has a test in T5.6. The Node network block, `spellcheck: false`, the `userData` path, `isEvalSupported: false` and the read-back of window settings are design choices added in this spec to the wider spec's list, each to close a path by which data could leave the PC or untrusted code could run.

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true` and `spellcheck: false` on every window. The first four are read back with `webContents.getLastWebPreferences()`. Electron 44.5.1 gives back no `spellcheck`, so it is checked where each window is made, and the session's spellchecker is off as well (ruled on build issue 21, R2).
- `devTools: false` on every window, and no application menu: `whenReady` calls `Menu.setApplicationMenu(null)` and refuses to start if a menu still reads back. So no shortcut opens the developer tools or reloads the page (F8 of build issue 21, done in ticket 9). Electron 44.5.1 gives back no `devTools` either, so the hand test shows that `openDevTools`, F12 and Ctrl+Shift+I open nothing in the app window or the PDF window, with each key seen to reach the window, and that Ctrl+R and F5 do not reload the app's page.
- The UI loads from a custom `app://` protocol, registered as standard and secure with `protocol.registerSchemesAsPrivileged` and served with `protocol.handle`. No `file://` pages and no remote pages.
- Content Security Policy: `default-src 'self'; connect-src 'none'; object-src 'none'`, with no inline scripts. The policy's own syntax needs the semicolons.
- `session.webRequest.onBeforeRequest` cancels every request whose scheme is not `app:`, `devtools:` or `blob:`, and writes it to the block log the data panel reads. A request the page's policy refuses never reaches the filter or the network, so it is not counted (ruled on build issue 21, R1). For the PDF window only, found by the request's `webContentsId`, it also lets through the built-in PDF viewer's own origin, `chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/`, and Chromium's built-in WebUI files at `chrome://resources/`, which the viewer loads and which come from Electron's own pack files, not the network. Without them the window is blank. Any other `chrome://` host and any other `chrome-extension://` origin is cancelled (ruled on build issue 22, D1). The session's `will-download` refuses every download, the viewer's download button among them, since it would write a copy outside the matter folder, and writes it to the block log.
- Node's own network modules are blocked in the main process. Before any other module loads, `app/main/net-block.js` replaces each of these with a function that throws and writes to the block log (widened as ruled on build issue 6, F3):
  - `globalThis.fetch` and `globalThis.WebSocket`
  - `request` and `get` of `http` and `https`, and `createConnection` of `http.Agent` and `https.Agent`
  - `http2.connect`
  - `connect` and `createConnection` of `net`, and `net.Socket.prototype.connect`
  - `tls.connect` and `tls.TLSSocket`
  - `dgram.createSocket`, and `send`, `connect` and `bind` of `dgram.Socket`
  - every `lookup`, `resolve` and `reverse` function of `dns`, of `dns/promises` and of each `Resolver`
  - `spawn`, `spawnSync`, `exec`, `execSync`, `execFile`, `execFileSync` and `fork` of `child_process`, and `ChildProcess.prototype.spawn`
  - `worker_threads.Worker`
  - in Electron, given Electron's module next: `request`, `fetch`, `resolveHost` and `WebSocket` of `net`, `openExternal`, `openPath` and `showItemInFolder` of `shell`, `utilityProcess.fork`, `setFeedURL` and `checkForUpdates` of `autoUpdater`, `setProxy`, `configureHostResolver`, `relaunch`, `setLoginItemSettings`, `setAsDefaultProtocolClient`, `setJumpList` and `setUserTasks` of `app`, `fetch`, `resolveHost`, `preconnect`, `downloadURL`, `createInterruptedDownload` and `setProxy` of every session as it is made, and `downloadURL` of every web contents as it is made (widened as ruled on build issue 21, F1, on its fixes, and on its re-check, N1, and on build issue 22, F-C). `app`'s `relaunch`, `setLoginItemSettings`, `setAsDefaultProtocolClient`, `setJumpList` and `setUserTasks` are blocked because each names a program for Electron or Windows to start, and the app starts no program. `setProxy` is blocked because Chromium's proxy service fetches a PAC script URL set through it, which the request filter may not see. `app.setProxy` sets the proxy, a PAC script URL among its settings, for the requests made without a session, and `app.configureHostResolver` names DNS-over-HTTPS servers, so both are blocked as the session's calls are. With both `setProxy` calls blocked the app cannot name a PAC URL, so `app.resolveProxy` and the session's other proxy calls stay open

  The session's request filter does not see the main process's own calls, so this closes that gap. The app refuses to start if a module of `app/` or `engine/` loaded before the block, or if Electron's own calls or the default session's are not blocked. A test in the pinned Electron lists every function of `net`, `app`, a session, the session module, `shell`, `utilityProcess` and a web contents, and fails on one that is neither blocked nor left open by name, so an Electron update that adds one is seen. The block replaces the public modules and Electron's calls. It does not replace Node's native bindings (`process.binding`) or `inspector`, which only code already running in the main process can reach (ruled on build issue 21, F7). That Electron starts cleanly with this block in place is assumed, and the spike confirms it (step SP10).
- `setPermissionRequestHandler` denies everything. `will-navigate` is prevented. `setWindowOpenHandler` denies. A frame may load only Chromium's credits file for the licences screen, and that frame is sandboxed with nothing allowed.
- The PDF window (ruled on build issue 22, D1). Moments 1, 2 and 3 each show the PDF they built in a second window, in Electron's built-in PDF viewer. The window has the settings above and no preload, and prevents every navigation, redirect, window and webview, and every frame navigation but a viewer frame's load from the viewer's own origin. It shows only a file the app built in this run for the open matter: each build, exhibit set and check report gives the page its PDF by an ID, and the page asks for the window through one preload call, `showBuild`, with that ID, never a path. `app://pdf/<ID>/<file name>` serves the file read-only, under the policy `default-src 'none'`, and only while it lies, by its real place, in the matter's output folder and has the SHA-256 it was built with. Opening another matter forgets the builds. The window is owned by the app window, and when the person closes it the app window and its page take the focus back, so the keyboard goes on where it left off (ticket 9). Not chosen: opening the PDF in the system's reader, which hands a path to another program.
- The spellchecker is off (`session.setSpellCheckerEnabled(false)` as well as the window setting), because Chromium may fetch dictionaries over the network. Assumed, so T5.1 must show no request.
- Chromium's proxy service is set to direct: the app's entry point appends the `no-proxy-server` switch with `app.commandLine.appendSwitch` before Electron is ready, and `beforeReady` refuses to start without it (ruled on build issue 22, F-A). Without it the proxy service runs WPAD auto-detection at start. It asks each network adapter's DHCP server for a PAC script and looks up `wpad` through the system's resolver, and that lookup leaves the PC. The two UDP connects to `[2001:4860:4860::8888]:443` the net log showed with it were the host resolver's IPv6 reachability check for the `wpad` lookup. A UDP connect sends no packet, since it only picks a route and a source address, and the check goes with the lookup. T5.1 shows neither.
- `app.setPath('userData', ...)` points Electron's own data at `%LOCALAPPDATA%\CourtBundler\electron\`.
- The app's temporary folder is `%LOCALAPPDATA%\CourtBundler\tmp\` (ruled on build issue 22, F-E). Before Electron is ready, `beforeReady` makes it if it is missing and points `TMP` and `TEMP` in `process.env` (which the app's child processes take) and `app.setPath('temp', ...)` at it. It refuses to start if the folder cannot be made or the three do not read back as it. Chromium makes an empty `<GUID>.tmp` in the temporary folder for each window, the main window, each hidden print window and each PDF window. In the user's temporary folder those files would break T3.5, whose watch allows the app to write only in the matter folder and `%LOCALAPPDATA%\CourtBundler\`.
- No auto-updater, no crash report upload, no telemetry. The network block replaces Electron's `autoUpdater` calls as well.
- pdf.js runs with `isEvalSupported: false`.
- The renderer reaches the engine only through a small preload API: choose files, choose the matter folder, read the firm's users and the licences, propose the order of a bundle's documents from their dates, under the index's headings (ruled on build issue 30, R1 and S1), build, check, show a file built in this run in the PDF window, read and write events in the matter folder, add a calendar row in the firm's calendar folder, switch the demo's acting user, read the data panel's facts, and read the profile in use (its ID, its court and filing system, and the pages its rules were read from with their dates), which the Matter screen shows and which reads no file (ruled on build issue 201, ruling 6). Every argument is checked in the main process, and only the app window's own page may call. A path from the page is refused unless it lies in the matter folder or the user chose it in a dialog, and a path with a `..` part, a network (UNC) or device path, or a reserved device name is refused wherever it lies. So a matter on the firm's share is opened through a mapped drive letter.
- The demo's acting user (ruled on build issue 22, D2). The main process holds it, one of the firm's users that `openUsers` gives, and the page asks for a switch through one preload call, `switchUser`, that takes a user ID from that list. Until a switch, a matter in demo mode whose firm users hold the demo's staff user (`demo-staff`, which `tools/demo-reset` records) acts as that user, so no event in the demo matter records the Windows user's account (ruled on build issue 22, G2). An unknown or malformed ID is refused, and no other call takes a user, so a call that carries its own is refused. Each event records the acting user's account as the event store records any user, and the diagnostic log records only the role, never a name. The switch exists only in demo mode, while the matter's live-use lock is on: once it is lifted the switch is refused, and every event records the Windows user. While a matter is open, the top bar names the acting user and role, and reads "Acting as the Windows user." when no user acts or the live-use lock is lifted. With no matter open, its line is empty. The demo-mode notice of the Deadlines screen says who acts in every state of that screen with a matter open: the acting user and role, or that the Windows user acts when no user does ("choose a user to propose or confirm a date"), or that the live-use lock is lifted and the app acts as the Windows user. With no matter open it says to open a matter folder to choose who the app acts as (ruled on build issue 204, ruling 2).

### 4.3 Libraries, packages and licences

| Library | Use | Licence | Notes |
|---|---|---|---|
| pdf-lib 1.17.1 | Merge, page copy, stamps in `StandardFonts.TimesRoman` (digits only), embed JPG and PNG, write outline objects, set Info and trailer ID | MIT | The latest release, published on 6 November 2021, so nearly five years without a release. No bookmark API, so the app writes the outline objects itself. The engine wraps it, so a swap stays local. |
| pdfjs-dist | Text extraction for checks, page count, outline read-back, image sizes for DPI | Apache-2.0 | Take the newest version at least 14 days old on the install day. On 16 October 2026 the latest was 6.4.299, published on 3 October 2026, which meets the rule from 17 October 2026. Its engines field reads "node >=22.13.0 \|\| >=24", and Electron 44 ships Node 24.21.0. Install with optional dependencies left out (it lists `@napi-rs/canvas` as optional). Use the build that runs in Node without a canvas. |
| sql.js | Fallback local cache only, if `node:sqlite` does not work in Electron's main process | MIT | Not needed if the spike shows `node:sqlite` works, or if plain JSON is fast enough. Its version 1.15.0 was under 14 days old when read, so an earlier version that meets the 14-day rule is chosen. |
| Electron v44.5.1 | App shell | MIT | Ships Chromium's credits file, shown on the licences screen |

Rules for every package:

- Exact versions only, each published at least 14 days before install. `npm install --before=<YYYY-MM-DD>`, with a date at least 14 days before the install day, makes npm resolve every package, transitive ones included, to versions published by that date. `npm view <name> time --json` checks a single package.
- An `.npmrc` in the repository with `ignore-scripts=true` and `save-exact=true`. First install with `npm install --ignore-scripts --omit=optional --before=<date>`. After that, `npm ci --ignore-scripts --omit=optional` from the lockfile.
- After install, `tools/scan-install-scripts` lists every package in `node_modules` whose package.json has `preinstall`, `install` or `postinstall`. Any hit is removed or replaced. A package that needs its install script is not used.
- Before use, check the published package's licence and scripts with `npm view <name>@<version> license scripts`.
- No other runtime dependency without a written reason in the repository. Tests use `node:test`.
- No AGPL or GPL code in the shipped app. Poppler's `pdftoppm` may be used to make fixtures on the build machine only, and is never shipped.

The licence set. A reading of the registry on 16 October 2026 found these licence expressions across the wider spec's packages and their dependencies: MIT, Apache-2.0, pako's "(MIT AND Zlib)", tslib's "0BSD", inherits' and minimalistic-assert's "ISC", sax's "BlueOak-1.0.0" (latest 1.6.1), and jszip's "(MIT OR GPL-3.0-or-later)". That reading included docx, which the cut leaves out, and it did not say which package brings in which dependency. So the shipped set is whatever `npm ls --omit=dev --all` shows after install, and `THIRD_PARTY_NOTICES.txt` and the licences screen (T5.3) are generated from that tree. A package offered under a choice that includes the GPL is taken under its MIT option, and the notice says so.

### 4.4 Code layout

```
engine/          pure JS, runs in plain Node and in Electron main
  profiles/      one file per profile: rule IDs, quotes, limits, source dates
  bundle/        assemble, stamp, outline, index model (the form layouts live in `engine/bundle/index-model.js`), build record
  exhibits/      marks register, dividing sheets, contents table, mark-to-page table
  check/         one module per check, each returns a list of {ruleId, status, detail} lines
  time/          calendar, period arithmetic, approval records
  store/         event files, fold, local cache
app/
  main/          Electron main, net-block.js, protocol, windows, index renderer
  preload/       the small preload API
  renderer/      the UI
fixtures/        generator scripts and manifests, and the hash pin (generated PDFs are not committed)
test/            node:test suites, one per feature, test IDs as in this spec
tools/           electron-pin.json, checksum check, install-script scan, net-watch.ps1 and net-log-check, spike, demo reset
docs/spec.md     this file
THIRD_PARTY_NOTICES.txt
```

The engine has no Electron imports. The index renderer is the only part that needs Electron, and the tests that need it run inside Electron. All others run in plain Node.

### 4.5 First-day spike

Purpose: prove the stack before any feature work.

Fixtures, made by the generator from invented content (section 5): `perf-450` (450 pages) and `perf-600` (600 pages from 30 files, 40 of them image-only pages rasterised at 300 and 400 DPI with Poppler's `pdftoppm`).

Measure on the demo PC, with its usual background work running. Record the PC first: CPU model and cores, RAM, disk type, Windows build and the installed font list (critique gap 6). Later timing tests run on the same PC.

| Step | What it proves | Pass mark (set before the run) |
|---|---|---|
| SP1 | Merge 600 pages from 30 files with pdf-lib | Time recorded |
| SP2 | Stamp all 600 pages at the top right, rotation-aware | Time recorded |
| SP3 | Write 30 outline entries by hand-built objects, read them back with pdf.js `getOutline()`, and open the file in Edge's PDF viewer to see them | All 30 titles and targets correct, in pdf.js and in Edge |
| SP4 | Render a 3-page index with `printToPDF` and insert it | Time recorded |
| SP5 | Re-read every page with pdf.js and find the stamp | 600 of 600 found |
| SP6 | Render the same index HTML twice, in two fresh processes, and compare the copied page objects | Same or not, recorded. Decides the render cache (section 2.1) |
| SP7 | Render the T1.11 description and extract it with pdf.js | Equal or not, recorded, with any reordering of the Tamil vowel sign noted |
| SP8 | Run the glyph probe on a string with one character no installed font covers | The probe stops the build and names the character |
| SP9 | Whole pipeline on `perf-600` | 60 s or less, peak memory 1.5 GB or less, output 1.1 times the inputs' size or less |
| SP10 | Start Electron's main process with `net-block.js` loaded first, then `require('node:sqlite')` | The app starts cleanly. `node:sqlite` works or not, recorded |

If the pipeline misses a pass mark, try one fix within the day (for example building one bundle file at a time). If it still fails, stop and report before any feature work. A maintained fork of pdf-lib may be tried as the one fallback, only after its licence, age and scripts pass section 4.3's rules.

### 4.6 Storage for a firm of one to five PCs

- **Matter folder.** The firm picks a root folder, on its file share or a local disk. A root on the share is opened through a mapped drive letter, since a network (UNC) path is refused (section 4.2, ruled on build issue 21, R3). Each matter gets `<root>/<matter name>/`. The app keeps its data in `<matter>/.court-bundler/` and writes outputs to `<matter>/court-bundler-output/`. Source documents stay where the firm keeps them. The app stores each one's SHA-256 and its path relative to the matter folder, or its file name alone when it sits outside the matter folder.
- **Event files, one writer each.** Every change is a new file `<matter>/.court-bundler/events/<UTC time>_<PC name>_<random 8 hex>.json`, with the UTC time written as `YYYYMMDDTHHMMSSmmmZ` so names sort by time. Each file is written to a temporary name and renamed. No file is ever edited. The state of a matter is the fold of all its events in name order. No locks are needed and no database sits on the share.
- **Clashes.** Where two events set the same field, the later one wins and the app shows both. In the cut the engine holds both values and no screen shows them (next step 13). Where two events assign the same exhibit mark, the app blocks the build until a user resolves it (T2.4).
- **Outputs never overwrite.** Each build writes a new versioned file, for example `Agreed Bundle v3.pdf`, with its build record beside it.
- **Local cache.** Each PC keeps a cache in `%LOCALAPPDATA%\CourtBundler\` to open matters fast. It can be deleted at any time and rebuilt from the events (T5.2). It is plain JSON in the cut (fast enough for T5.2). `node:sqlite` works in Electron's main process (SP10) and may replace it behind the same two calls.
- **Users and roles.** A small set of `users` events per firm root, in `<root>/.court-bundler/users/`: display name and role (`lawyer` or `staff`). The demo trusts the Windows user name. This is a record of who approved, not a security boundary.
- **Calendar rows.** The non-court days a lawyer adds (F4) are events per firm root too, one file a row, in `<root>/.court-bundler/calendar/` (ruled on build issue 9, R2).
- **Backups.** The firm's existing backup of its share covers the app's data, since it is plain files.

### 4.7 How documents stay on the firm's PCs

- The app makes no network request (section 4.2), and T5.1 proves it with the operating system's own connection list and Chromium's net log.
- The developer never receives a matter file. Support works from the diagnostic log, which holds no document text, file names or person names (T5.5), and from reproductions on synthetic fixtures.

## 5. Synthetic data

### 5.1 Rules

- Every fixture is written from public court forms and invented content only, never from any real matter or any real firm's files.
- Party names are plainly fictional, for example "Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd". The deponent is "Test Alpha Kappa", which gives the "TAK" initials the practice directions use in their own examples. The firm's name block reads "Example Firm (synthetic)".
- Each fixture page carries the words "SYNTHETIC TEST DOCUMENT" in its text.
- Fixtures include letters, invoices, emails printed to PDF, photos as images, landscape and rotated pages, image-only scanned pages, a damaged file and an encrypted file.
- The generator is a script in the repository and is deterministic (a fixed seed), so any fixture can be rebuilt from scratch with the same SHA-256. Fixtures over 5 MB are generated at test time into a new temporary folder and never committed.

### 5.2 Fixtures

| Name | What it holds |
|---|---|
| `state-agreed` | 25 documents for the agreed bundle. Document n has ((n − 1) mod 4) + 1 pages, so 61 pages in all. Dates one day apart from 2 March 2026. Odd n "Copy", even n "Original". Documents 21 and 25 are single image-only scans at 300 DPI. No authenticity in dispute. Scope text "Agreed as to authenticity only (synthetic)". |
| `state-disputed` | 8 documents of 2 pages each for the disputed bundle. Documents 1 to 4 are the Claimant's, 5 to 8 the Defendant's. All "Copy". |
| `state-agreed-auth` | 6 one-page documents for the agreed bundle. Documents 3 and 5 marked "authenticity in dispute" by "Defendant". |
| `broken-state` | Two files with their build records. The agreed file is a build of the first 20 documents of `state-agreed` (50 document pages) in which the generator edits the build plan before rendering: no stamp on page 37, the stamp on page 50 drawn at the top left, the bookmark for index entry 20 left out, and one trailing space added to the bookmark title of index entry 7. The disputed file is a build of `state-disputed` with its index pages left out of the plan. The build records list the full index entries, the start page of each entry in the file as written (so the disputed file's entries start where its documents really sit, with no index pages before them), and the SHA-256 of the files as written. For the disputed file, whose index was left out, the record gives the index's first page as 2 and its page count as 0, so the check finds no index pages to read. The plan editing lives in `fixtures/` only and is never reachable from the app. |
| `limits-docs` | 101 one-page PDFs |
| `limits-pages` | One PDF of 10,000 blank pages, each with the synthetic marker |
| `limits-size` | One bundle file of 420 MB, padded with incompressible image pages from the seeded generator |
| `rotation` | A portrait page, a landscape page, a page with `/Rotate 90`, and a page whose CropBox is smaller than its MediaBox |
| `encrypted.pdf`, `damaged.pdf` | A password-protected PDF, and a PDF truncated part way through |
| `unicode` | One document with the T1.11 description |
| `dpi-400` | One A4 page that is a full-page image of 3,307 by 4,677 pixels |
| `aff-state-11` | Body PDF of 14 pages without page numbers, 11 exhibits of 2 pages each, with "Nature of exhibit" "Synthetic exhibit n" and "Reference in affidavit" "para n + 2" |
| `aff-state-10` | As `aff-state-11` with 10 exhibits |
| `aff-state-order` | Body of 14 pages with the mark mentions given in T2.9, 11 exhibits |
| `aff-body-numbered` | The two 4-page bodies of T2.12 |
| `perf-450`, `perf-600` | As section 4.5 |

The bytes of the fixtures that need neither Poppler nor over 50 MB are pinned by `fixtures/hashes.json`: one SHA-256 for each file the generator makes at seed 1, keyed by its path under the output folder. The script `fixtures/hash-pin` checks the file, and writes it with `--write`. A test runs the check and is red when one file's bytes change, or a file is missing or new. A change meant to change the bytes updates the file in the same commit. Only hashes are committed, so generated files are still never committed.

## 6. Demo script

Ten minutes, synthetic data only, on the demo PC, with Wi-Fi on throughout. Before each run, `tools/demo-reset` regenerates the fixtures and empties the demo matter folder. It also empties the firm calendar of the demo's root, `<root>\.court-bundler\calendar\`, so a calendar row added in one run is gone in the next. It does so only when the root holds the same marker file as the demo matter folder, which it writes only in a root it made itself, so it never touches a firm's own root (ruled on build issue 22, F-D). In that root it also records the demo's two synthetic users, "Synthetic Staff One" (`staff`) and "Synthetic Lawyer One" (`lawyer`), when its users folder holds none. Only in that root, it records in the demo matter the inputs each demo fixture is built from, as `field.set` events of the staff user named `input.<kind>.<fixture>`, with each file's path from the matter folder, and moment 4's two services, T4.2's at 17:30 and T4.5's, as `input.deadlines.<name>`. Each moment's screen offers them in a list that fills its form, so no one types 25 descriptions in the demo's minutes. The list is a convenience: the screen still takes the inputs a person gives, shows an empty list when the matter holds none, and refuses a saved path that leaves the matter (ruled on build issue 22, cb-22d's reading). The demo acts as one of them at a time, the staff user until a switch, chosen with the switch of the acting user (section 4.2, ruled on build issue 22, D2 and G2).

| Moment | Minutes | What is shown |
|---|---|---|
| 1. The bundle | 3 | Build `state-agreed` on Form 21 and `state-disputed` on Form 22. Show the cover, the index, the bookmarks named as the index, and the stamps at the top right starting at 1 in each volume. |
| 2. The check report | 2 | Run the check on `broken-state`. Each of the five failures cites its paragraph. Then run it on the good build: nothing fails or warns, and the lawyer-only items say so. |
| 3. The exhibit set | 2 | Build `aff-state-11`: the contents table, the dividing sheets, the "TAK-1" to "TAK-11" bookmarks. Then a second affidavit by the same deponent starts at "TAK-12". |
| 4. The deadline proposer | 2 | Service at 17:30 moves the date (T4.2). A notice period that ends on Christmas Day is flagged `confirm`, with the next working day beside it, and is not moved (T4.5). Acting as the `staff` user, the presenter cannot confirm. After a switch to the `lawyer` user, they can. The demo-mode banner stays on and names the acting user and role. |
| 5. The data panel | 1 | The panel shows where the data lives, the files written with their hashes, the Electron checksum check, and 0 requests blocked by the session's filter and 0 calls stopped in the main process. Then the app window is closed, and the T5.1 harness, which ran beside it for the whole demo, prints `poll: pass` and `net log: pass`: no outbound connection. |

It is rehearsed three times before it is shown. Each rehearsal runs ten minutes or less with no failure.

## 7. Build order

Each ticket is done when its tests pass and every earlier ticket's tests still pass. Tests defined elsewhere in this file are named by ID. The tests that only this section defines are in section 7.1.

| # | Ticket | What is done | Acceptance tests |
|---|---|---|---|
| 1 | Set-up | Electron v44.5.1 (or the day's pick) downloaded by hand, verified and unpacked. `tools/electron-pin.json`. `.npmrc`. Packages installed under section 4.3. `THIRD_PARTY_NOTICES.txt` generated. | T0.1, T0.2, T0.3, T0.4, T0.5 |
| 2 | Spike and fixtures | The spike of section 4.5, its table filled. The fixture generator and every fixture of section 5.2. | SP1 to SP10, T0.6, T0.7 |
| 3 | Event store | Event files, fold, clashes, local cache, users and roles | T0.8, T0.9, T0.10, T2.4, T5.2 |
| 4 | Bundle builder with its index | F1: Form 21 and Form 22 indexes, cover, stamps, bookmarks, build record, byte-identical output | T1.4, T1.4a, T1.7, T1.8, T1.9, T1.10, T1.11, T1.12 |
| 5 | Check report | F3 and its report files | T1.4b, T1.6, T3.1, T3.2, T3.4 |
| 6 | Exhibit set | F2, the marks register and the mark-to-page table | T2.2, T2.3, T2.5, T2.9, T2.10, T2.11, T2.12 |
| 7 | Deadline proposer | F4: calendar, periods, court directions, approvals, the live-use lock | T4.1 to T4.9, T4.11, T4.13 to T4.16, T4.18 to T4.21 |
| 8 | Security settings with the data panel | Section 4.2 and F5 | T5.1, T5.3, T5.4, T5.5, T5.6, T3.5 |
| 9 | Interface polish | One pass over every screen for the demo's five moments: wording, layout, error messages, keyboard use | T6.1 |
| 10 | The install and demo section | Replace "To come." in the "Install, run and demo" section with the steps to set up, run and show the demo. The section was in the README, and build issue 199 moved it to `docs/building.md` | T7.1 |
| 11 | Rehearsal | Three timed rehearsals of section 6, and a review against this spec by a session that wrote none of the code | T8.1, T8.2 |

### 7.1 Tests defined by the build order

| ID | Input | Expected output | Rules checked |
|---|---|---|---|
| T0.1 | The downloaded Electron zip and `SHASUMS256.txt` | `Get-FileHash -Algorithm SHA256` of the zip equals the zip's line in `SHASUMS256.txt`, and `tools/electron-pin.json` holds that hash | Supply chain |
| T0.2 | `tools/scan-install-scripts` run after install | It prints nothing and exits 0 | Supply chain |
| T0.3 | A clean clone, then `npm ci --ignore-scripts --omit=optional` | Exit 0, and `node_modules` matches the lockfile | Supply chain |
| T0.4 | Each package and version in the lockfile, with its publish time from `npm view <name> time --json` | Every publish time is at least 14 days before the install day recorded in the set-up log | Supply chain |
| T0.5 | `npm ls --omit=dev --all --json` and each package's licence field | No licence expression that offers only GPL or AGPL | Licences |
| SP1 to SP10 | Section 4.5 | Each step's pass mark in section 4.5 | Feasibility |
| T0.6 | The fixture generator run twice into two new temporary folders | Every fixture has the same SHA-256 in both | Testability |
| T0.7 | Every fixture PDF, read with pdf.js | Every page's text holds "SYNTHETIC TEST DOCUMENT" | Data safety |
| T0.8 | An event written while a second process lists the events folder every 1 ms | The lister never sees a file with the event's final name before its content is complete | Data safety |
| T0.9 | A matter's events, copied with shuffled file times into a second folder | The fold read in name order equals the original fold | Testability |
| T0.10 | Two events from two PCs that set the same field, one a second after the other | The fold holds the later value, and the engine holds both values with their PCs and times (no screen shows them in the cut, section 1.1) | Data safety |
| T6.1 | `tools/demo-reset`, then the demo script of section 6 run by a person on the demo PC, using only the keyboard | Each of the five moments completes. No error message is shown, and the diagnostic log records no error code. Every step can be done with Tab, arrow keys and Enter. Every check line and deadline row shown carries its rule ID and quote, or says it cites no rule. The person records each step as done or not in the ticket's pull request | Demo readiness |
| T7.1 | A person who has not set up the app, a clean clone on a PC with Node but no `node_modules`, and the building guide (`docs/building.md`) only | The person reaches moment 1 of the demo (the `state-agreed` bundle built). Any step that needed help beyond the guide fails the test, and the guide is fixed and the test run again | Demo readiness |
| T8.1 | Three rehearsals of section 6, each timed with a stopwatch from `tools/demo-reset` finishing to the data panel shown | Each is ten minutes or less. None has an error message, a skipped step or a restart | Demo readiness |
| T8.2 | A review of the built app against this spec by a session that wrote none of the code. It lists each finding with the line of this file it rests on | Every finding is closed by a commit that names it, or by the owner's written ruling recorded on the issue. No finding is left open | Demo readiness |

## 8. What the build team must not do

- Use any real matter, real name or real document.
- Install the `electron` npm package, or run any downloaded code other than the verified Electron binary and the packages installed under section 4.3.
- Add a network call, telemetry, an updater or any AI.
- Put anything in this repository that could identify a firm, a lawyer or any person.
- Publish, deploy, post or contact anyone, except the steps of section 12.6 and each only when the repository's owner says so: at gate 1 or gate 2 for the steps they cover, and before step 6 for step 6, which comes after gate 2. The demo is shown in person, only when the repository's owner says so.

## 9. Next steps

Named, not specified:

1. Supreme Court bundles of documents (profile `SC-EFS`, Form B18), with their cover rule and volume split.
2. Family Justice Courts bundles of documents (profile `FJC-IELS`, the courts' own Form 21).
3. Syariah Court affidavit exhibits (profile `SYC-ESERVICES`), with the run-on numbering, 10 MB files and per-file fees.
4. Exhibit sets for the Supreme Court and Family Justice Courts profiles.
5. The limits-only profiles `STATE-CRIM-ICMS` and `FJC-IFAMS`, and the `GENERIC` profile.
6. The Supreme Court hearing-documents period, the Family Justice Courts trial bundle and authorities periods, and the Syariah Court memorandum of defence period.
7. Volume I of a State Courts bundle, with the last pleading and the case conference orders that PD 73(5) asks for, and an index of all volumes, once a lawyer has said whether a trial bundle still has three volumes.
8. Splitting one bundle into several volumes by a page or size cap.
9. The editable Word index and the calendar (.ics) export.
10. Grouped exhibits, with the front page that State Courts PD 62(8) asks for.
11. Bundles of authorities, appeal records and core bundles.
12. An installer of the project's own and auto-update by hand. The Store package, which Windows installs, and code signing through SignPath are specified in section 12.5.
13. The screens that the cut leaves out (section 1.1): entering a court-directed date (T4.20), recording a consent extension (T4.14), adding a calendar row, lifting the live-use lock (T4.16) with an API call for it, and showing both values of a field clash (T0.10).

## 10. Open facts

Facts this spec needs that its sources do not hold. Each is settled by the step named, and none blocks the start of the build.

1. **State Courts PD 86(4).** Read at source on 25 October 2026: "In the event that any solicitor wishes to file documents which exceed the limits specified in paragraph (1), he should inform the Registrar at least 14 days before the intended filing date. The solicitor will then be asked to attend before the Registrar for directions to be given on how the documents should be filed." It names no split as the cure and says the Registrar gives directions on how the documents are filed, so `ST-LIMIT-NOTICE` quotes it whole and the report's lines on splitting cite PD 86(4). PD 86(1)(c) says "400 mega-bytes" and the Part defines no byte count, so 1 MB stays at 1,000,000 bytes, the stricter reading for a byte count, and its "assumed" label stays. How "at least 14 days before" counts is settled for the app by the safer reading (build issue 167, R1, question 1). O 3 r 3(4), which PD 4 applies, says such a period "ends immediately before that date" (TIME-BEFORE), and whether the 14th day before the filing date is itself in time is still not settled. So the count ends on the day before the 14th day before, flagged `confirm`, and the date to act by is the last working day on or before that day, which the line leads with (build issue 167, R7). A filing on Mon 30 Nov 2026 counts to Sun 15 Nov 2026, so the line says to inform the Registrar by Fri 13 Nov 2026 and gives Sun 15 Nov 2026 after it. That working day comes from the seeded calendar alone, since a check run reads no firm's added rows.
2. **Order 3 of the Rules of Court 2021.** The counting rule. O 3 r 3(7), on a period that ends on a non-court day, is now quoted from the Rules of Court 2021 as copied from Singapore Statutes Online on 25 October 2026 (TIME-NONCOURT, build issue 115). The definition of "non‑court day" is settled by the same copy, and the calendar notice quotes it (build issue 122, open fact 3). Where Order 3 or Order 7 allows two readings, the app takes the safer one (build issue 167, R1): the hearing bundles' date (time rule 5), the consent extension's count, an extended date that is a non-court day and an extension of a court-directed date (time rule 6), the late filing fee's part days (time rule 7), service at exactly 5 pm (time rule 1) and the notice date of PD 86(4) (open fact 1). No lawyer has ruled on any of them. A lawyer reads them before live use (the live-use lock).
3. **The Monday after a Sunday public holiday.** Settled by the read of 25 October 2026. Holidays Act 1998 s 4(2) says "if any day specified in the Schedule falls on a Sunday, the day next following not being itself a public holiday is declared a public holiday in Singapore", and the Rules of Court 2021 define a "non‑court day" as "a Saturday, Sunday or public holiday". So 9 Nov 2026 and 8 Feb 2027 are non-court days and carry no `confirm` flag. A lawyer still reads the definition and confirms the calendar before live use (the live-use lock).
4. **The opening words of State Courts PD 73(4) and 62(3).** Settled by the read of 25 October 2026. PD 88, PD 72(4A)(a) and (6)(e), PD 73(4) and (7)(d) and PD 62(3) each say all pages "(including, where applicable, the cover page, table of contents, separator sheets and exhibit sheets)" are paginated at the top right, so the cover page is stamped. PD 88 is the e-filing paragraph, so ST-PAGE cites it, with PD 73(4) and 73(7)(d) named as saying the same, and quotes it as read again at source on 29 October 2026.
5. **A State Courts page-reference rule for exhibits.** The Supreme Court (PD 80(7)) asks the body to give the exhibit's page numbers. Settled by the read of 25 October 2026: State Courts PD 62(9) says "Where the text of an affidavit makes reference to a documentary exhibit, the page number(s) of the affidavit where the relevant portions of the documentary exhibit can be found should be set out alongside the number of the exhibit in question." It is worded with "should". `ST-EXH-PAGEREF` cites it, as read again at source on 29 October 2026, and the marks table and T2.10 name that rule. The app does not check the body.
6. **Fonts on the demo PC and the firm's PCs.** That Nirmala UI and Microsoft YaHei are installed. The spike records the font list.
7. **Tamil text in Chromium's PDF text layer.** Whether extraction keeps the logical order of a vowel sign drawn before its consonant. The spike settles it (SP7).
8. **Edge's PDF viewer, `printToPDF` repeatability and `node:sqlite`.** The spike settles each (SP3, SP6, SP10).
9. **What counts as a document in a submission.** This spec takes one PDF file as one document. Confirm it against the Electronic Filing Service's own guidance.
10. **Whether PD 74(1) begins with words that let the court direct otherwise.** The quote in the sources starts part way through. T4.20 lets a lawyer enter a directed date either way.
11. **Quotes with no stored copy.** Every quote in section 3 except four was read at source on 15 or 16 October 2026 and checked again at source on 16 October 2026, which found that each holds. The four exceptions are the old O 3 r 3 text, quoted from a judgment, `ST-LIMIT-NOTICE`, whose State Courts text was read once, at source, on 25 October 2026 (open fact 1), and `ST-PAGE` (PD 88) and `ST-EXH-PAGEREF` (PD 62(9)), whose State Courts text was read whole at source on 29 October 2026 (open facts 4 and 5). For some others, the words rest on the wider spec's and the critique's readings, with no raw copy saved from the source: PD 72(1), the opening words of 73(8), 73(4), 73(6), the second and third sentences of 73(7)(a), 73(7)(b), 73(7)(c), 73(8)(d), 62(2), 62(3), 62(4), 62(6) and 86(3), and the opening words of digest paras 12, 13 and 17. Some of these share their words with other paragraphs whose text is stored (73(6) with Supreme Court PD 102(8), 73(7)(b) with PD 72(6)(c)), but the State Courts paragraph itself has no stored copy. Read them, and PD 86(4) again, at source and keep a copy.

## 11. Open rulings

Each item gives the question, the choices and one recommended answer with its reason. This spec is written to the recommended answers.

Hours, pilot time and upkeep are planned outside this repository, so this spec holds none.

1. **Which profile the one exhibit set uses.** Choices: `STATE-CIVIL-EFS`, `SC-EFS`, `FJC-IELS`, `SYC-ESERVICES`. **Recommended: `STATE-CIVIL-EFS` (T2.5).** Reason: it is the court of moments 1 and 2, so one profile serves the whole demo. Its exhibit rules (PD 62(2) to (6)) were read at source and checked twice. The sources give no reason against it.
2. **What Volume I of a State Courts bundle holds** (Forms 21 and 22 are headed "VOLUME II" and "VOLUME III"). Choices: (a) Volume I holds the pleadings and court orders, which the user adds, and the app builds all three volumes with an index of all volumes at the start of Volume I. (b) The app builds Volumes II and III only, each with its own index, headed as the forms head them, and reports the all-volumes rule as `needs a lawyer`. (c) The app builds a Volume I that holds only an index of all volumes. **Recommended: (b).** Reason: (b) follows the forms as written and keeps the cut to the two forms ruled on, and (c) would make a claim the sources do not support. The old PD 73(4), deleted on 28 July 2022, put the last pleading and the case conference orders in Volume I, and PD 73(5) still asks for both in the bundle, so (b) is also the safer reading (build issue 167, R1, question 5): its `needs a lawyer` line says that the app builds no Volume I, no pleading, no order and no index of all volumes, and that these are for the firm to prepare (the note on Volume I in section 3.1). A lawyer's answer adds Volume I later (next step 7).
3. **What the exhibit builder does with a body PDF that already carries page numbers.** Choices: (a) stamp over the existing numbers, (b) refuse any body with numbers, (c) keep top-right numbers that already equal the PDF page number, and refuse any other numbering with a request for a body exported without numbers. **Recommended: (c).** Reason: drawing over the body could hide words the deponent swears to, a correct top-right number already meets PD 62(3), and a body made in Word can be exported again without numbers in a minute.
4. **Which deadline periods ship in the cut.** Choices for each period outside the State Courts civil list: keep or move to next steps. **Recommended:** keep every Rules of Court 2021 period (TIME-SOC, TIME-NOI, TIME-DEF, TIME-OA-AFF), the time tools (TIME-5PM, TIME-SHORT, TIME-EXT, TIME-LATEFEE, TIME-NONCOURT) and ST-TIME-SDH. Move to next steps the Supreme Court hearing-documents period (SC PD 101(1)), the Family Justice Courts trial bundle and authorities periods (FJC PD 18(15) and 18(17)), and the Syariah Court memorandum of defence period. Reason: the Rules of Court 2021 apply to State Courts civil cases, so those periods belong to the cut's court. The other three belong to courts outside the cut, and each carries an override ("Subject to any directions", "Unless otherwise directed") or an unread rule text that would need its own tests.
5. **Whether the `GENERIC` profile stays in the cut.** Choices: keep, leave out. **Recommended: leave out.** Reason: no demo moment uses it, it adds a third index layout, and it makes no rule claims, so it proves nothing the five moments need. It returns with the courts that lack bundle rules (next step 5).
6. **Whether the editable Word index and the calendar (.ics) export stay in the cut.** Choices: keep both, keep one, leave out both. **Recommended: leave out both.** Reason: the critique asked for both to be cut from the demo, no demo moment shows either, and the Word index alone brings the `docx` package and most of the licence tail in section 4.3, jszip's GPL option among it. Both return as next step 9.
7. **How the form files are obtained.** The practice directions link Forms 21 and 22 to github.com addresses that github.com's robots.txt disallows for scripts ("Disallow: /*/raw/"). Choices: (a) read them from raw.githubusercontent.com by script, (b) have the repository's owner save them by hand in a browser, as for Electron. **Recommended: (b), before ticket 4 starts.** Reason: it needs no judgement on a scripted route, and it matches the Electron download. Each saved form's file name, SHA-256, address and date are recorded in the repository, and the layouts in section 2.1 are checked against them. **Status: settled.** The repository's owner saved both forms by hand in a browser on 19 October 2026, as in (b). The layouts in section 2.1 were checked against the saved files on 30 October 2026 and match. The files are not in the repository, so only this record is.

   | File as saved | SHA-256 | Bytes | Address | Saved |
   |---|---|---|---|---|
   | `Form 21.pdf` | `cfc15d18b7aed7b376bb0d81699d373665c794e0978354283a459be6ea925dfe` | 309,270 | `https://github.com/opendocsg/opendoc-state-courts-practice-directions-2021/raw/master/Forms/Appendix%20A1/Form%2021.pdf` | 19 October 2026 |
   | `Form 22.pdf` | `fdf328ac3b90fa46a590fc6ac52bc59f63d4ceeccd60fc5399e88ebee44698a6` | 310,369 | `https://github.com/opendocsg/opendoc-state-courts-practice-directions-2021/raw/master/Forms/Appendix%20A1/Form%2022.pdf` | 19 October 2026 |

   Each address is the link the Appendix A1 section of https://epd2021-statecourts.judiciary.gov.sg/appendices gives for the form, read there on 30 October 2026. No file was fetched from github.com.
8. **Whether the two-writer clash test T2.4 stays in the cut.** Choices: keep, move to next steps. **Recommended: keep.** Reason: the critique suggested cutting it from the demo, but it guards the one rule that stops two finished affidavits sharing an exhibit mark on a firm with several PCs, and with gap 9 closed it is a small deterministic test in the event store ticket.
9. **Whether State Courts bundle files carry a cover page.** Choices: (a) a cover by default, with no rule claim, (b) no cover. **Recommended: (a).** Reason: no State Courts rule requires one for a bundle (PD 72(1)), but a cover carries the case number, title and volume label a reader looks for first, and the user can turn it off. The report makes no cover claim either way.

## 12. Public release

This section states the decisions of build issue 193, the spec issue for releasing Court Bundler 0.1.0 as a public preview. Build issue 193 was settled by the release grilling of build issue 166 on 7 December 2026. The terms *public preview* and *live-use lock* are defined in `GLOSSARY.md`. The brand, its users and its rules are in `PRODUCT.md`, the sources are in `REFERENCES.md`, the fonts are in `docs/fonts.md`, and the decision to start the public repository from one clean commit is `docs/adr/0001-fresh-public-repository.md`.

### 12.1 What the release is

- Version 0.1.0, called a **public preview**. Nothing in the release lifts the live-use lock, and there is no screen for lifting it in this release.
- The plain notice, word for word: "Court Bundler is a free tool, not legal advice. Check every bundle, exhibit set and date before you file. It has no tie to the Singapore courts or the judiciary. The deadline proposer is in demo mode until a lawyer at your firm confirms its rules." It appears on the Matter screen and in the README's first screenful.
- The licence stays Apache 2.0, with `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.txt` unchanged in substance. The copyright line stays "The Court Bundler authors".
- The name stays Court Bundler. The tagline is "free, open-source and offline court bundles for Singapore litigation". The data folders (`.court-bundler`, `%LOCALAPPDATA%\CourtBundler`) are unchanged.

### 12.2 Design

- The product record, the references and the fonts are kept in `PRODUCT.md`, `REFERENCES.md` and `docs/fonts.md`, written in the grilling. Every font is under the SIL Open Font Licence 1.1, shipped inside the app and recorded with its licence before use. No font or asset is loaded over the network.
- **Character:** precision instrument. Geist, near-monochrome greys, one signal colour used only for `fail`, tabular figures, a strict grid, light theme.
- **Layout:** E2, a left rail and a split view. The rail lists Matter, Bundle, Check report, Exhibit set, Deadlines and Data panel, each with one plain line, with Licences at its foot. Each screen is a list on the left and the selected item's detail on the right. The top bar holds the logo's mark, the wordmark, the tagline, the release marker, the acting user and the user switch. The mark is `docs/logo/mark-bar.svg`, 17 by 20 px on whole pixels and 8 px before the wordmark, in ink and white (build issue 206).
- **New Matter screen.** It becomes the first screen, replacing the data panel as the screen the app opens on. It shows the open matter, its folder, its outputs, its profile, the rules' source and date, the saved inputs in the matter, the plain notice, and a summary of "this PC" (requests blocked, calls stopped, Electron hash check).
- **Scope:** the Matter screen, Bundle, Check report, Exhibit set, Deadlines, Data panel and Licences, with each one's empty, working, done and failed states, the check report's statuses, the demo-mode notice and the acting-user switch.
- **Out of the design:** the PDF window (Chromium's viewer), the native folder dialog, the start-up error message box, and the PDFs the app writes (the court's format and fonts).
- The interface keeps every element the screen tests rely on, or changes those tests in the same pull request.
- The prototype contents that were invented (the matter path, the "Check report agreed v1" title, the rail lines and the step titles) are settled in the full design, not copied.
- **Logo:** five directions, drawn in the E2 layout. L1 is the stamped page (a sheet with a numeral at its top right), L2 is the bundle (stacked sheets with one index tab), L3 is a monogram (CB on the grid, one stroke in the signal colour), L4 is the bundle with two sheets whose outlines are the letters C and B, and L5 is L4 with round corners, a third sheet and both ends of the C in sight. Each is shown at 16, 32 and 256 px, as the README header, as the 1280 by 640 social card and in the top bar. No gavel, scales, column or crest. The wordmark is set in Geist. The maintainer picked L5 with no index tab on 9 December 2026, and `PRODUCT.md` records the pick. Its source files were part of the build's prototypes, which are not in this repository, and its public files are in `docs/logo/`.
- The app icon is built from the picked logo into a multi-size Windows icon, `app/main/court-bundler.ico`, with frames of 16, 20, 24, 32, 48, 64 and 256 px. The repository's own code draws and writes it (`tools/build-icon`), with no package, the frames of 16, 20 and 24 px from `docs/logo/mark-16.svg`, `docs/logo/mark-20.svg` and `docs/logo/mark-24.svg` on whole pixels and the others from `docs/logo/icon.svg`, which centres the mark. The app gives the icon to each window with a title bar of its own when it makes it (the app window and the PDF window), so the title bar and the taskbar show the logo. On a dark title bar the logo's white paper reads as a white square, so the tool writes a second file, `app/main/court-bundler-dark.ico`, with the same frames and white and ink exchanged, from the drawings named with `-dark` beside the first ones. A window is made with the dark file where Windows asks its apps for dark colours and with the first file otherwise, and it is given the other file when that changes while it is open (build issue 234). The portable build carries both icon files in `resources/app` for the windows, and it writes the icon of the first file into `Court Bundler.exe`, in place of Electron's own, so File Explorer shows the logo on the file. The exe takes the first file's square frames of 16, 24, 32, 48, 64 and 256 px, chosen by size. Any other frame, such as the one of 20 px, stays in the file for the windows and is not written into the exe, and nothing of the dark file is written into it. The build refuses a first file that lacks one of the six or holds two of one size. The repository's own code writes it (`tools/lib/exe-icon.js`), with no package, and the same Electron zip and the same icon file give the same exe on any machine. So the SHA-256 of the built exe is a second pinned hash, `courtBundlerExeSha256` in `tools/electron-pin.json`, beside the hash of Electron's own `electron.exe`. The build checks `electron.exe` against Electron's hash first, then writes the icon and checks the exe it made against the second hash, and the Electron hash check holds the running `Court Bundler.exe` to that second hash (section 2.5). The maintainer first chose to leave the exe as Electron's own, on 9 December 2026 (build issue 206), and chose the icon in the exe on 10 December 2026, after the release candidate showed Electron's icon on the file in File Explorer (build issue 233).
- The README header and the 1280 by 640 social card are `docs/logo/readme-header.png` (the lockup at 4 times its size, 672 by 128 px, on a clear ground) and `docs/logo/social-card.png`. Each is a raster Chromium drew from the final lockup and card with the app's Geist, so GitHub shows it the same on a PC without that font, and each is a line of `tools/public-gate-allow.txt`, as the icon is. For GitHub's dark theme, `docs/logo/readme-header-dark.png` is the same header with its wordmark in white, which `tools/build-header-dark` writes from `docs/logo/readme-header.png`, and it is a line of that list too. The README's use of the headers is build issue 207's, and the card's upload to the repository's settings waits on the maintainer's word.

### 12.3 Repository files

- **README**, in this order: the header (logo, name, tagline, and badges for licence, latest release and CI), the plain notice, one screenshot of the redesigned check report, "Download for Windows" with `SHA256SUMS.txt`, what it does in three lines, why it is safe in four points each with how to verify it, getting started (the current "For a person with no developer tools" section, kept nearly word for word), its status as a public preview, reporting a problem, then the licence and the maintainer, named `thodyu`.
- **CONTRIBUTING.md:** issues welcome. A pull request follows an issue the maintainer has agreed. Rule changes, new packages and anything touching the network block need explicit approval on the issue first. CI must pass. Contributions come in under Apache 2.0 section 5. The synthetic-data rule. One line: "Build issue numbers refer to the private record of the build before 0.1.0, not to this repository's issues." Issues get a best-effort response.
- **Building guide:** the README's current developer set-up and tool reference, moved and kept accurate.
- **SECURITY.md:** private vulnerability reporting on GitHub, what counts as a security problem, the latest 0.x supported only, no bounty, a best-effort reply within 7 days, never send a client document, and how to check a download against `SHA256SUMS.txt` and its attestation.
- **CODE_OF_CONDUCT.md:** the Contributor Covenant, with reports through GitHub's private channel, not an email address.
- **Issue forms** in GitHub's structured form format: "A bundle or exhibit set is wrong", "A check is wrong or missing" (rule ID and paragraph), "A deadline is wrong" (service date, time and rule ID), and "Something else". Each opens with the required confidentiality tick box and asks for what can be shared. The issue template config turns blank issues off and adds a link to private security reporting.
- **Agent instructions:** rewritten for any contributor. The Windows screen run is "by the maintainer before merge".

### 12.4 Tree review before the clean commit

- Every private issue reference in the tree (in code comments, tests, the build spec and the coding standards, written as a number after a hash sign, in brackets or after words such as "ruled on" and "issue") is rewritten in one mechanical pass to "build issue N".
- The names of the build's machines, private home-folder paths, the maintainer's real name and "the repository is private" wording are removed or rewritten. "A private research notebook" in the build spec stays.
- The prototype folders are kept in the private repository's history and are not in the public tree: build issue 209 deletes them from main, so the tree that goes public is main's own tree. The product record, references and fonts record go public.
- **The public gate,** a new repository tool, runs over a named tree and fails on any of: a gitleaks finding, an email address other than an `example.invalid` one, a Windows user path (but not under the `runner` and `runneradmin` accounts of GitHub's hosted runners), a listed machine name or personal name in a line or in a path, or a PDF, Word, Excel, PowerPoint, image, zip, gzip or 7z file outside an allow-list (the logo and the README screenshot). It prints one line per finding, with each part of a path that matches a listed name masked, and exits non-zero. Its list of names is passed in, not committed, so the names themselves never enter the public tree.

### 12.5 Release build

- A release workflow runs on a `v*` tag, on a GitHub-hosted Windows runner. It fetches the pinned Electron release and checks it against `SHASUMS256.txt` and the committed pin, runs the portable build, writes `SHA256SUMS.txt`, attests the build provenance of the zip and of the Store package, and attaches the zip and the sums to a GitHub release. Every action is pinned by a full commit SHA, as the existing workflows are.
- The Store package (build issue 254) is an unsigned MSIX, for x64 and Windows 11, that `tools/build-msix` packs with the runner's `MakeAppx` from the app folder the portable zip is made from, so that both hold the same `Court Bundler.exe`. Its version is the app's with 1 added to its first part and `.0` at the end (0.2.0 gives 1.2.0.0), because Microsoft's package rules say the first section of a Windows 10 or 11 package version cannot be 0. Its only capability is `runFullTrust`, and its identity values come from repository variables on a tag push, which is refused when one is unset. It is kept as a workflow artefact and is never a release asset.
- No release holds a demo (build issue 251). The portable zip holds the app, Electron and its licence files only: `tools/build-portable` takes the folder that holds Electron's zip and the output folder, and no demo root. It refuses an Electron zip that holds a folder named `Court Bundler demo`, and a call with three folders, the old form with a demo root between the other two, is a usage error that says the demo root is gone. The fixtures and `tools/demo-reset` stay in the repository, for the tests and for a developer.
- The Windows smoke test already runs on a `v*` tag and stays, and it runs the same moments as before: the first screen, a bundle built from a demo matter and the check report on that bundle. It makes the matter outside the zip and outside the checkout with `tools/demo-reset` just before the app starts, which needs Poppler on that runner and in no zip, and gives `tools/smoke-windows` that folder as `--matter`. It refuses an extracted zip that holds a folder named `Court Bundler demo`. The release workflow's `build` job installs no Poppler and resets no demo, and its `smoke` job makes the matter.
- The first release is unsigned. The README keeps its SmartScreen and Smart App Control notes. After approval by SignPath Foundation, the workflow signs `Court Bundler.exe` through SignPath before zipping, and the README carries SignPath's attribution line. Signing changes the exe's bytes, so a signed `Court Bundler.exe` does not have the pinned `courtBundlerExeSha256`, and the Electron hash check, the smoke test and `tools/net-watch.ps1` would each refuse it as the code stands. The ticket that adds signing settles which hash a signed exe is held to (build issue 233 leaves this open).

### 12.6 The new public repository and the order of steps

- This repository is renamed `court-bundler-build`, kept private and archived. A new `thodyu/court-bundler` gets one commit, "Court Bundler 0.1.0", authored with the noreply address.
- **Settings:** the description is the tagline. The topics are singapore, legal-tech, litigation, court-bundle, pdf, offline, electron and windows. The social preview is the logo card. Issues on, Discussions, Wiki and Projects off. Private vulnerability reporting, secret scanning, push protection and Dependabot alerts on, Dependabot version updates off. `main` is protected: changes only through a pull request with CI passing, no force-push and no deletion, and no approving review required.
- **Order:**
  1. In parallel: build issue 167 merged, the repository files, the tree review and the release workflow.
  2. The design line: the logo pick, the full design of every screen and state in E2, the build into the renderer with the Windows screen run, the app icon, and the README rewrite last.
  3. Gate 1: a release candidate from the workflow, tested by the maintainer on Windows, passing only on the maintainer's word.
  4. The public gate on the exact tree.
  5. Gate 2: going public, on the maintainer's word at the time. The rename, the new repository, the push, the settings, the `v0.1.0` tag, the release built and smoke-tested, and one download from the public Releases page.
  6. Apply to SignPath, then share the link.
- **For each release from 0.2.0, after the publish step,** these are the maintainer's steps:
  1. Download the MSIX artefact of the release run, verify its attestation with `gh attestation verify`, and upload it to Partner Center.
  2. **Store gate**, for the first submission: it goes to a private audience of the maintainer alone. Once it is certified, the maintainer installs it from the Store on a Windows 11 PC with Smart App Control on, and records whether Windows showed any warning, whether the app opens, what the data panel's exe row reads and the SHA-256 of the installed `Court Bundler.exe`. The package goes public only when the row reads that the exe matches the pinned hash. When it does not, nothing goes public, and a follow-up changes how a Store install's exe is checked.
