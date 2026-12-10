'use strict';

// Profile STATE-CIVIL-EFS (spec section 1.2): the State Courts civil list, filing
// through the Electronic Filing Service. Its rule IDs, each with its paragraph and
// the quoted words of spec section 3.1, the limits of PD 86(1), and the dates of
// the pages the rules were read from, so a later change can be spotted. The check
// report cites each line from here.
//
// Each rule holds its paragraph as a check line cites it, its source and its quote
// as the rules table gives them (word for word, the source's own punctuation kept,
// and "eg" without the table's italics), and a note where the table's "What the
// app does" says how the report shows the rule. Its page is the one of SOURCES
// it was read from: every rule of section 3.1 is a State Courts Practice
// Direction or one of its forms.

const { STATE_COURTS_PD, DIGEST } = require('../time/sources');

const ID = 'STATE-CIVIL-EFS';
// The court and the filing system the profile is for, as spec section 1.2 names them.
const NAME = 'State Courts civil list, Electronic Filing Service';

// The pages the rules were read from, each { name, address, lastUpdated }, the
// address without its scheme (spec T5.4).
const SOURCES = [STATE_COURTS_PD, DIGEST];

// PD 86(1). One megabyte is taken as 1,000,000 bytes, the stricter reading for a
// byte count, since the Part defines none (open fact 1).
const LIMITS = { documents: 99, pages: 9999, megabytes: 400, bytesPerMegabyte: 1e6 };
LIMITS.bytes = LIMITS.megabytes * LIMITS.bytesPerMegabyte;

// The days before the intended filing date by which the Registrar is told
// (PD 86(4)). The app counts calendar days to the day before the 14th, the
// safer reading, and gives the last working day on or before it (open fact 1,
// build issue 167, R1 and R7).
const NOTICE_DAYS = 14;

// PD 88, the e-filing paragraph, as ST-PAGE quotes it: its first sentence of two.
const PD88_WORDS = '"All pages (including, where applicable, the cover page, table of contents, separator sheets and exhibit sheets) of a document must be paginated such that the printed page numbers correspond to the page numbers in the soft copy Portable Document Format (PDF) version of the document that is filed through the Electronic Filing Service, the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively."';
// PD 73(4), as ST-EXH-PAGE quotes it for PD 62(3).
const PAGE_WORDS = '"the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively."';
const VOLUMES_WORDS = '"(a) Index pages must be prepared. For documents that involve multiple volumes, a table of contents for all volumes must be placed at the beginning of Volume I, and each volume must contain its own table of contents."';
const LIMIT_WORDS = '"(a) the total number of documents in a single submission must not exceed 99; (b) the total number of pages in a single document must not exceed 9,999; and (c) the size of a single submission must not exceed 400 mega-bytes."';
const FORM_WORDS = '"An index of contents of each bundle in the manner and form set out in Form 21 or 22 of Appendix A1 of these Practice Directions must also be prepared. Bookmarks should be created in the Portable Document Format (PDF) file for each such reference in the index. There should be as many bookmarks in the PDF file as there are references in the index to documents in that PDF file."';

// [rule IDs, paragraph, source, quote, note]
const ROWS = [
  [
    ['ST-BUNDLE-GENERAL'],
    'PD 72(6)(a) to (d)',
    'PD 72(6)(a) to (d)',
    `${VOLUMES_WORDS} "(b) Bookmarks should be created in a PDF file for each such reference in the index. There should be as many bookmarks in that PDF file as there are references in the index to documents in that PDF file." "(c) The name given to each bookmark should be the same as the corresponding reference in the index." "(d) The various documents in the bundle should be arranged chronologically or in some logical order."`,
  ],
  [['ST-PAGE'], 'PD 88', 'PD 88 (partial quote), with PD 73(4) and 73(7)(d), which say the same', PD88_WORDS],
  [['ST-RELEVANCE'], 'PD 73(6)', 'PD 73(6)', '"Only documents which are relevant or necessary for the trial may be included in the bundles."'],
  [['ST-INDEX-FORM', 'ST-BM-COUNT'], 'PD 73(7)(a), with 72(6)(b)', 'PD 73(7)(a), with 72(6)(b)', FORM_WORDS],
  [['ST-BM-NAME'], 'PD 73(7)(b), with 72(6)(c)', 'PD 73(7)(b), with 72(6)(c)', '"The name given to each bookmark should be the same as the corresponding reference in the index."'],
  [
    ['ST-AUTH-SECTIONS'],
    'PD 73(7)(c)',
    'PD 73(7)(c) (partial quote, the gap marked ...)',
    '"The scope to which the agreement extends must be stated in the index sheet of the bundle of agreed documents." ... "to separate the documents into sections for documents of which authenticity is not in dispute and documents of which authenticity is in dispute and to indicate in the index sheet the documents of which authenticity is in dispute and by whom. Apart from the above, the various PDF documents should be arranged chronologically or in some logical order."',
  ],
  [['ST-VOL-INDEX'], 'PD 72(6)(a)', 'PD 72(6)(a)', VOLUMES_WORDS],
  [
    ['ST-ORIG-COPY'],
    'Forms 21 and 22, column "Original/Copy"',
    'Forms 21 and 22, column "Original/Copy"',
    'No e-filing rule. PD 73(8)(d) asks for it on hard copies: "Where originals and copies of documents are included in 1 bundle, it should be stated in the index which documents are originals and which are copies."',
    'The report cites the forms.',
  ],
  [['ST-TIME-SDH'], 'PD 74(1)', 'PD 74(1) (partial quote)', '"any bundles to be relied on at a contested special date hearing shall be filed and served no later than 1 working day in advance of the hearing"'],
  [
    ['ST-EXH-TOC'],
    'PD 62(2)(a)',
    'PD 62(2)(a) (partial quote)',
    '"When there are more than 10 different documentary exhibits in an affidavit, there shall be" ... "(a) a table of contents of the documentary exhibits inserted before the first of such exhibits enumerating every exhibit in the affidavit"',
  ],
  [['ST-EXH-ORDER'], 'PD 62(2)(b)', 'PD 62(2)(b)', '"(b) exhibits shall be set out in the sequence in which references are made to them in the affidavit."'],
  [['ST-EXH-PAGE'], 'PD 62(3)', 'PD 62(3)', `The same words as PD 73(4): ${PAGE_WORDS}`],
  [
    ['ST-EXH-DIVIDER'],
    'PD 62(4)',
    'PD 62(4)',
    '"The exhibits in an affidavit shall be prefaced by a dividing sheet, marked, typed or stamped clearly with an exhibit mark as follows:" then "“This is the exhibit marked [letter of the alphabet or a number] referred to in the affidavit of [name of the deponent] and sworn/affirmed before me this [date on which the affidavit is sworn or affirmed]." then "Before me," then "SGD" then "A Commissioner for Oaths”"',
  ],
  [
    ['ST-EXH-BM'],
    'PD 62(5)',
    'PD 62(5)',
    '"Each exhibit in the affidavit must be separately bookmarked in the PDF document that is filed. The names of the bookmarks should follow the initials of the deponent of the affidavit, eg, “TAK-1”, “TAK-2”."',
  ],
  [['ST-EXH-RUN'], 'PD 62(6)', 'PD 62(6)', '"the numbering of the exhibits in all subsequent affidavits shall run consecutively throughout, and not begin again with each affidavit."'],
  [
    ['ST-EXH-PAGEREF'],
    'PD 62(9)',
    'PD 62(9)',
    '"Where the text of an affidavit makes reference to a documentary exhibit, the page number(s) of the affidavit where the relevant portions of the documentary exhibit can be found should be set out alongside the number of the exhibit in question."',
  ],
  [['ST-LIMIT-DOCS', 'ST-LIMIT-PAGES', 'ST-LIMIT-SIZE'], 'PD 86(1)', 'PD 86(1)', LIMIT_WORDS],
  [
    ['ST-LIMIT-NOTICE'],
    'PD 86(4)',
    'PD 86(4)',
    '"In the event that any solicitor wishes to file documents which exceed the limits specified in paragraph (1), he should inform the Registrar at least 14 days before the intended filing date. The solicitor will then be asked to attend before the Registrar for directions to be given on how the documents should be filed."',
  ],
  [['ST-DPI'], 'PD 86(3)', 'PD 86(3)', '"The resolution for scanning, unless otherwise directed by the Court, must be no more than 300 DPI."'],
];

const RULES = Object.freeze(
  Object.fromEntries(ROWS.flatMap(([ids, paragraph, source, quote, note = null]) => ids.map((id) => [id, Object.freeze({ ruleId: id, paragraph, source, quote, note, page: STATE_COURTS_PD })]))),
);

function rule(id) {
  if (!Object.hasOwn(RULES, id)) throw new Error(`profile ${ID} has no rule ${id}`);
  return RULES[id];
}

// A check line with the rule it cites: its paragraph, quote and note, each null
// for a line that cites no rule. The check report, the bundle build and the
// exhibit set's build cite their lines here, so a screen shows them as given.
function cite(line) {
  const r = line.ruleId ? rule(line.ruleId) : null;
  return { ...line, paragraph: r ? r.paragraph : null, quote: r ? r.quote : null, note: r ? r.note : null };
}

// The profile as a screen names it: its ID, the court and filing system it is
// for, and the pages its rules were read from with their dates, each a copy.
const facts = () => ({ id: ID, name: NAME, sources: SOURCES.map(({ name, address, lastUpdated }) => ({ name, address, lastUpdated })) });

module.exports = { ID, NAME, SOURCES, LIMITS: Object.freeze(LIMITS), NOTICE_DAYS, RULES, rule, cite, facts };
