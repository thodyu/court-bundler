'use strict';

// The checks of F3, one module per check. Each returns a list of check lines,
// each { ruleId, status, detail } (and the page of a stamp line, the pages of an
// ST-DPI line, and the notice's flag, date and option), which the check report
// (engine/report/) cites and shows in its own order. Pure Node, with no
// Electron import. pdf.js opens documents in pdf.js only.
//
//   stamps.js       ST-PAGE and ST-EXH-PAGE, one line per failing page
//   exh-toc.js      ST-EXH-TOC, the contents table before the first exhibit
//   exh-divider.js  ST-EXH-DIVIDER, a dividing sheet with its mark per exhibit
//   exh-bm.js       ST-EXH-BM, one bookmark per exhibit titled with its mark
//   exh-order.js    ST-EXH-ORDER, a text search of the body for the marks
//   exh-run.js      ST-EXH-RUN, the marks run on in the register
//   bm-count.js     ST-BM-COUNT, one bookmark per index reference
//   bm-name.js      ST-BM-NAME, each bookmark named as its index reference
//   vol-index.js    ST-VOL-INDEX, each bundle file has its own index
//   index-form.js   ST-INDEX-FORM, the index on Form 21 or 22
//   orig-copy.js    ST-ORIG-COPY, each index row says original or copy
//   auth-sections.js ST-AUTH-SECTIONS, the scope of agreement stated
//   limit-docs.js   ST-LIMIT-DOCS, documents per submission
//   limit-pages.js  ST-LIMIT-PAGES, pages per document
//   limit-size.js   ST-LIMIT-SIZE, the size of a submission
//   limit-notice.js ST-LIMIT-NOTICE, the notice to the Registrar and the option
//   dpi.js          ST-DPI, the scan resolution
//   relevance.js    ST-RELEVANCE, always for a lawyer
//   bundle-general.js ST-BUNDLE-GENERAL, the order of documents, for a lawyer
//
// index-pages.js reads a bundle's index for the three index checks, and
// decode-cap.js refuses a file with a stream, or a page's content, that decodes
// past the cap.

const { checkStamps } = require('./stamps');
const { checkContents } = require('./exh-toc');
const { checkDividers } = require('./exh-divider');
const { checkBookmarks } = require('./exh-bm');
const { checkOrder } = require('./exh-order');
const { checkRun } = require('./exh-run');
const { checkBookmarkCount } = require('./bm-count');
const { checkBookmarkNames } = require('./bm-name');
const { checkOwnIndex, allVolumesLine } = require('./vol-index');
const { checkIndexForm } = require('./index-form');
const { checkOriginalCopy } = require('./orig-copy');
const { checkScope } = require('./auth-sections');
const { checkDocumentCount } = require('./limit-docs');
const { checkPageCount } = require('./limit-pages');
const { checkSize } = require('./limit-size');
const { checkNotice } = require('./limit-notice');
const { checkDpi } = require('./dpi');
const { relevanceLine } = require('./relevance');
const { orderLine } = require('./bundle-general');

module.exports = {
  checkStamps,
  checkContents,
  checkDividers,
  checkBookmarks,
  checkOrder,
  checkRun,
  checkBookmarkCount,
  checkBookmarkNames,
  checkOwnIndex,
  allVolumesLine,
  checkIndexForm,
  checkOriginalCopy,
  checkScope,
  checkDocumentCount,
  checkPageCount,
  checkSize,
  checkNotice,
  checkDpi,
  relevanceLine,
  orderLine,
};
