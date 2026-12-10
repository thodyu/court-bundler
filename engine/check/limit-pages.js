'use strict';

// ST-LIMIT-PAGES (spec F3, PD 86(1)(b)): at most 9,999 pages in a single document.
// One line per file.

const { LIMITS } = require('../profiles/state-civil-efs');
const { count } = require('./numbers');

const RULE = 'ST-LIMIT-PAGES';

function checkPageCount(pages, limits = LIMITS) {
  const status = pages > limits.pages ? 'fail' : 'pass';
  return [{ ruleId: RULE, status, detail: `${count(pages, 'page')}, limit ${count(limits.pages)}.` }];
}

module.exports = { checkPageCount };
