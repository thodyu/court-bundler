'use strict';

// The affidavit exhibit set's engine (spec F2). Pure Node, with no Electron import.
//
//   initials.js  the initials rule and its override
//   inputs.js    every check before the build, the body's own page numbers among them
//   register.js  marks taken and recorded through the event store, and the clash block
//   sheets.js    the dividing sheets and the contents table, drawn with pdf-lib
//   outputs.js   the versioned PDF, its build record and the mark-to-page table
//   build.js     the build, in that order
//   refusal.js   what a refused build carries for the screen
//
// The stamp, the outline and the merge are in engine/bundle/, and the checks a
// report reads are in engine/check/, since the bundle builder and the check
// report share them.

const { buildExhibitSet, PROFILE } = require('./build');
const { initialsOf, markInitials } = require('./initials');
const { resolveMark } = require('./register');
const { matterFolder } = require('./outputs');
const { dividerText } = require('./sheets');
const { Refusal } = require('./refusal');
const { deponentKey } = require('../store');

module.exports = { buildExhibitSet, resolveMark, matterFolder, PROFILE, initialsOf, markInitials, deponentKey, dividerText, Refusal };
