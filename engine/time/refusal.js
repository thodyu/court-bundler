'use strict';

// A computation or a record the proposer refuses, with a code a screen can act on
// and, where a rule is the reason, the rule ID, its quote with the source the quote
// comes from, and the time rule of F4.

class Refusal extends Error {
  constructor(code, message, { ruleId = null, quote = null, source = null, timeRule = null } = {}) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
    this.ruleId = ruleId;
    this.quote = quote;
    this.source = source;
    this.timeRule = timeRule;
  }
}

module.exports = { Refusal };
