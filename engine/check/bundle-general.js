'use strict';

// ST-BUNDLE-GENERAL (spec F3, PD 72(6)(d)): the documents arranged chronologically
// or in some logical order. Its parts (a) to (c) are checked as ST-VOL-INDEX,
// ST-BM-COUNT and ST-BM-NAME. The order is always for a lawyer.

const RULE = 'ST-BUNDLE-GENERAL';

function orderLine() {
  return [{ ruleId: RULE, status: 'needs a lawyer', detail: 'Court Bundler proposes chronological order from the dates entered, and the user may reorder. Whether the documents are arranged chronologically or in some logical order is for a lawyer.' }];
}

module.exports = { orderLine };
