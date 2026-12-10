'use strict';

// ST-VOL-INDEX (spec F3, PD 72(6)(a)): each bundle file has its own index. The
// form heading ("INDEX TO AGREED BUNDLE OF DOCUMENTS" or "INDEX TO DISPUTED
// BUNDLE OF DOCUMENTS") is sought on the pages the build record gives for the
// index, or without one in pages 1 to 3. The rule's other part, an index of all
// volumes at the start of Volume I, has no check in the cut (open ruling 2) and
// is always for a lawyer.
//
// What a State Courts trial bundle's volumes are is not settled (build issue 167, R1,
// question 5). The old paragraph (4) of PD 73, which put the last pleading and
// the case conference orders in Volume I, the agreed documents in Volume II and
// the disputed ones in Volume III, was deleted with effect from 28 July 2022.
// Forms 21 and 22 are still headed Volume II and Volume III, PD 72(6)(a) still
// puts the index of all volumes at the start of Volume I, and PD 73(5) still
// asks for the last pleading and the orders in the bundle. The app builds two
// volumes only. The one reading it takes is in their numbers: it keeps II and
// III, which the forms still carry and which leave the number I for a first
// volume, where numbering them I and II would fit only a bundle with no Volume
// I. It builds no Volume I, so the line claims no layout for the whole bundle:
// it says what the app builds and what is left for the firm (R9).

const indexPages = require('./index-pages');
const { pageList } = require('./exhibit-record');

const RULE = 'ST-VOL-INDEX';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

async function checkOwnIndex(doc, record) {
  const index = await indexPages.readIndex(doc, record);
  if (!index.found) return [line('fail', record ? 'No index found at the index pages.' : 'No index found in pages 1 to 3.')];
  return [line('pass', `Its own index is on ${pageList(index.pages)}.`)];
}

// The quoted words are PD 73(5)'s and the State Courts Guide to Preparing Trial
// Documents', as the note on Volume I in section 3.1 of the spec holds them.
const ALL_VOLUMES = [
  'Court Bundler builds Volume II (Form 21) and Volume III (Form 22), each with its own index, as the forms are headed. It builds no Volume I and no index of all volumes.',
  'PD 73(5) asks that the bundle also hold "the last pleading (which incorporates all the previous pleadings)" and "the orders of the Court given at the case conferences which are relevant for the trial", and asks for the documents "separating them into sections for documents of which authenticity is not in dispute and documents of which authenticity is in dispute". Court Bundler adds no pleading and no order, and keeps the documents in dispute in Volume III.',
  'The State Courts Guide to Preparing Trial Documents also says a party "may prepare your own bundle of documents" for a document the other party does not agree to include, and Court Bundler builds no such bundle.',
  'The old paragraph (4) of PD 73, which set out Volumes I, II and III, was deleted with effect from 28 July 2022, and the forms and PD 72(6)(a) still name the volumes. So Court Bundler takes the safer reading in how it numbers the two volumes it builds: it keeps the forms\' numbers, II and III, which Forms 21 and 22 still carry and which leave the number I for a first volume. A Volume I with the last pleading and those orders, and the index of all volumes at its start, is for the firm to prepare. Whether it is needed is for a lawyer.',
].join(' ');

function allVolumesLine() {
  return [line('needs a lawyer', ALL_VOLUMES)];
}

module.exports = { checkOwnIndex, allVolumesLine };
