'use strict';

// ST-LIMIT-SIZE (spec F3, PD 86(1)(c)): at most 400 MB for a single submission,
// the sum of its files' sizes in bytes, 1 MB taken as 1,000,000 bytes (assumed,
// open fact 1). One line per submission. The detail gives the bytes as well, so a
// size just over the limit never reads as 400.00 MB alone.

const { LIMITS } = require('../profiles/state-civil-efs');
const { count, megabytes } = require('./numbers');

const RULE = 'ST-LIMIT-SIZE';

// bytes: the sum of the submission's file sizes.
function checkSize(bytes, limits = LIMITS) {
  const status = bytes > limits.bytes ? 'fail' : 'pass';
  const unit = `taking 1 MB as ${count(limits.bytesPerMegabyte)} bytes`;
  return [{ ruleId: RULE, status, detail: `${megabytes(bytes, limits.bytesPerMegabyte)} MB (${count(bytes)} bytes), limit ${count(limits.megabytes)} MB, ${unit}.` }];
}

module.exports = { checkSize };
