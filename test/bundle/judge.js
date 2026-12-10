'use strict';

// The pass marks of the Electron rows, apart from Electron, so each has a test of
// a value that fails it in plain Node (judge.test.js).

const { tamilReorders } = require('../../tools/lib/spike/checks');

// T1.12: 60 s or less, and the main process's peak memory 1.5 GB or less (10^9
// bytes). Assumed targets of the spec. Returns what fails, in words.
const LIMITS = { ms: 60000, rss: 1.5e9 };
function judgePerf({ ms, peakRss }) {
  const fails = [];
  if (!(ms <= LIMITS.ms)) fails.push(`took ${(ms / 1000).toFixed(1)} s, over 60 s`);
  if (!(peakRss <= LIMITS.rss)) fails.push(`peak memory ${(peakRss / 1e9).toFixed(2)} GB, over 1.5 GB`);
  return fails;
}

// T1.11's extraction clause: whether the text of the printed index page holds the
// description exactly ("equal"), or holds it but for Tamil vowel signs given
// before their consonants, which a person then checks on a printed page (open
// fact 7), or neither ("differs").
function judgeExtraction(description, text) {
  const want = description.normalize('NFC');
  if (text.includes(want)) return { verdict: 'equal' };
  for (let at = text.indexOf(want[0]); at >= 0; at = text.indexOf(want[0], at + 1)) {
    const reorders = tamilReorders(want, text.slice(at, at + want.length));
    if (reorders && reorders.length) return { verdict: 'person check', reorders };
  }
  return { verdict: 'differs' };
}

module.exports = { judgePerf, judgeExtraction, LIMITS };
