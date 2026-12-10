'use strict';

// ST-LIMIT-DOCS (spec F3, PD 86(1)(a)): at most 99 documents in a single
// submission, a document being one PDF file in it (open fact 9). One line per
// submission.

const { LIMITS } = require('../profiles/state-civil-efs');
const { count } = require('./numbers');

const RULE = 'ST-LIMIT-DOCS';

// documents: the number of files in the submission.
function checkDocumentCount(documents, limits = LIMITS) {
  const status = documents > limits.documents ? 'fail' : 'pass';
  return [{ ruleId: RULE, status, detail: `${count(documents, 'document')}, limit ${count(limits.documents)}.` }];
}

module.exports = { checkDocumentCount };
