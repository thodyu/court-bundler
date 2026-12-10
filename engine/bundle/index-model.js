'use strict';

// What the cover and the index print (spec F1), as plain data a renderer draws.
// The index follows Form 21 (agreed) or Form 22 (disputed) as the spec gives them.
// The forms are saved and the layouts were checked against them (open ruling 7):
// the heading lines, then for Form 21 the scope line, then the four columns, with
// the rows in sections. The scope line and Form 21's sections are the spec's design
// choice and are not on the form. The "With effect from" line belongs to the form
// file and is not printed.

const FORMS = {
  agreed: { label: 'Form 21', volume: 'VOLUME II', heading: 'INDEX TO AGREED BUNDLE OF DOCUMENTS', name: 'AGREED BUNDLE OF DOCUMENTS' },
  disputed: { label: 'Form 22', volume: 'VOLUME III', heading: 'INDEX TO DISPUTED BUNDLE OF DOCUMENTS', name: 'DISPUTED BUNDLE OF DOCUMENTS' },
};

const COLUMNS = ['No. (To be numbered serially)', 'Description', 'Original/Copy', 'Page'];

// The sections of each form, in order. Form 21 has its two only when a document's
// authenticity is in dispute (PD 73(7)(c)). Form 22 always has both.
const SECTIONS = {
  agreed: ['Documents of which authenticity is not in dispute', 'Documents of which authenticity is in dispute'],
  disputed: ["Claimant's Documents", "Defendant's Documents"],
};

const DISPUTED_BY = 'Authenticity disputed by: ';

const COURT = 'IN THE STATE COURTS OF THE REPUBLIC OF SINGAPORE';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "1 September 2026" from "2026-09-01".
function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// The index of a bundle. entries: in index order, each { no, description,
// originalCopy, section, authenticityDisputedBy }. pages: the "Page" value of
// each entry, in the same order. Returns { form, scope, sections }, each section
// { heading, rows }, a heading of null for a Form 21 with nothing in dispute.
function indexModel(shape, entries, pages) {
  const row = (e) => ({
    no: e.no,
    description: e.description,
    originalCopy: e.originalCopy,
    page: pages[entries.indexOf(e)],
    ...(e.authenticityDisputedBy ? { disputedBy: e.authenticityDisputedBy } : {}),
  });
  const headings = shape.bundle === 'disputed' || entries.some((e) => e.section) ? SECTIONS[shape.bundle] : [null];
  return {
    form: FORMS[shape.bundle],
    columns: COLUMNS,
    ...(shape.bundle === 'agreed' ? { scope: shape.scope } : {}),
    sections: headings.map((heading) => ({ heading, rows: entries.filter((e) => (e.section || null) === heading).map(row) })),
  };
}

// The cover of a bundle, from the matter settings, the bundle and its date.
function coverModel(shape) {
  const d = shape.details;
  const form = FORMS[shape.bundle];
  return {
    court: d.court || COURT,
    caseNumber: d.caseNumber,
    title: d.title,
    name: form.name,
    volume: form.volume,
    filingParty: d.filingParty,
    date: longDate(shape.bundleDate),
    firm: d.firm,
  };
}

module.exports = { FORMS, COLUMNS, SECTIONS, DISPUTED_BY, COURT, indexModel, coverModel, longDate };
