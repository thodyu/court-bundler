'use strict';

// The initials rule (spec F2): the first letter of each word of the deponent's
// name as entered, upper case ("Test Alpha Kappa" gives "TAK"). The user may
// override them. The register stays keyed by the name, trimmed and case-folded,
// whatever the initials.

const { Refusal } = require('./refusal');

// Text as a person enters it, pasted from Word or a Mac perhaps: in NFC, so an
// accent typed as a letter and a combining mark is one character, with each run
// of spaces that holds a tab or a line break as one space, and trimmed.
const BREAKS = /[ \t\n\v\f\r\u0085\u2028\u2029]*[\t\n\v\f\r\u0085\u2028\u2029][ \t\n\v\f\r\u0085\u2028\u2029]*/g;
const cleanText = (text) => (typeof text === 'string' ? text.normalize('NFC').replace(BREAKS, ' ').trim() : '');

// The name as the sheets print it: in NFC, trimmed, with each run of spaces as one.
const cleanName = (name) => (typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/g, ' ') : '');

// A word's first letter, with any marks that sit on it (a Tamil vowel sign, for
// one), so a letter is never cut from its sign.
const firstLetter = (word) => (word.match(/\p{L}\p{M}*/u) || [''])[0];

const initialsOf = (name) =>
  cleanName(name)
    .split(' ')
    .map(firstLetter)
    .join('')
    .toUpperCase();

// The initials the marks use: the override in upper case, or the rule's.
function markInitials(name, override) {
  if (!cleanName(name)) throw new Refusal('input', 'Enter the name of the deponent.');
  if (override === undefined || override === null) {
    const initials = initialsOf(name);
    if (!initials) throw new Refusal('initials', `The name "${cleanName(name)}" has no letter to take initials from. Enter the initials.`);
    return initials;
  }
  const initials = typeof override === 'string' ? override.normalize('NFC').toUpperCase() : '';
  if (!/^(\p{L}\p{M}*)+$/u.test(initials)) {
    throw new Refusal('initials', `The initials ${JSON.stringify(override)} must be letters only, with no space, dash or full stop, as in "TAK".`);
  }
  return initials;
}

module.exports = { cleanText, cleanName, initialsOf, markInitials };
