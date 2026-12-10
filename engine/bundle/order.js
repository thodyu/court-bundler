'use strict';

// The order of a bundle's documents (spec F1, PD 72(6)(d) and 73(7)(c)). The app
// proposes chronological order from the dates entered, equal dates keeping the
// order entered, and the user may reorder. The index then takes each form's
// sections in turn, each in that order: Form 21 the documents whose authenticity
// is not in dispute, then those whose authenticity is, when any is. Form 22 the
// Claimant's documents, then the Defendant's. Serial numbers run on across them.

const { Refusal } = require('../exhibits/refusal');
const { SECTIONS } = require('./index-model');

// A document's id: its own, or its place in the list from 1.
const idOf = (d, i) => (d.id === undefined || d.id === null ? String(i + 1) : String(d.id));

// Chronological by the dates entered (YYYY-MM-DD). Array sort is stable, so equal
// dates keep the order entered.
function proposedOrder(documents) {
  return documents.map((d, i) => ({ ...d, id: idOf(d, i) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function sectionOf(bundle, d, anyDisputed) {
  if (bundle === 'disputed') return SECTIONS.disputed[d.party === 'Claimant' ? 0 : 1];
  if (!anyDisputed) return null;
  return SECTIONS.agreed[d.authenticityDisputedBy ? 1 : 0];
}

// The documents in index order, each with its serial number and section. order:
// the user's reorder, every id once, or none for the proposed order.
function indexOrder({ bundle, documents, order }) {
  let ordered;
  if (order === undefined || order === null) ordered = proposedOrder(documents);
  else {
    const byId = new Map(documents.map((d, i) => [idOf(d, i), { ...d, id: idOf(d, i) }]));
    const ids = Array.isArray(order) ? order.map(String) : [];
    if (ids.length !== byId.size || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) {
      throw new Refusal('input', `The new order must name each of the ${byId.size} documents once, by its id.`);
    }
    ordered = ids.map((id) => byId.get(id));
  }
  const anyDisputed = documents.some((d) => d.authenticityDisputedBy);
  const placed = ordered.map((d) => ({ ...d, section: sectionOf(bundle, d, anyDisputed) }));
  const sections = bundle === 'disputed' || anyDisputed ? SECTIONS[bundle] : [null];
  return sections.flatMap((s) => placed.filter((d) => d.section === s)).map((d, i) => ({ ...d, no: i + 1 }));
}

module.exports = { proposedOrder, indexOrder, idOf };
