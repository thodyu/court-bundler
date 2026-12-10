'use strict';

// ST-RELEVANCE (spec F3, PD 73(6)): only documents relevant or necessary for the
// trial. No check in the cut: always for a lawyer.

const RULE = 'ST-RELEVANCE';

function relevanceLine() {
  return [{ ruleId: RULE, status: 'needs a lawyer', detail: 'Whether each document is relevant or necessary for the trial is for a lawyer.' }];
}

module.exports = { relevanceLine };
