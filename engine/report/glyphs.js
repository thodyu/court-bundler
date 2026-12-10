'use strict';

// The characters of a check report that no installed font covers (ruling F5 on
// the review of build issue 19). The app's renderer finds them with its glyph probe and
// refuses the page, naming each as U+XXXX. For the check report only, each is
// then printed as its code point in square brackets, "[U+E000]", in every text
// the report shows, and one warn line under each file whose name or lines held
// one names the file and the code points. The report goes on, since a check that
// hides every other finding on a file for one character fails at its job. The
// bundle index still refuses, as build issue 17 ruled.

const { countsOf } = require('./run');

const CHECK = 'Characters no installed font covers';

const charOf = (code) => String.fromCodePoint(parseInt(code.slice(2), 16));

// The report with each of codes (U+XXXX) printed as "[U+XXXX]" and its warn
// lines added, each first among its file's lines, and its statuses counted again.
function substituted(report, codes) {
  const byChar = new Map(codes.map((code) => [charOf(code), code]));
  const swap = (s) => Array.from(s, (ch) => (byChar.has(ch) ? `[${byChar.get(ch)}]` : ch)).join('');
  // Every text inside v, each string swapped. A file's path is where it is on
  // disk, and is kept.
  const deep = (v) => {
    if (typeof v === 'string') return swap(v);
    if (Array.isArray(v)) return v.map(deep);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'path' ? x : deep(x)]));
    return v;
  };
  // The codes found in v, in the order given.
  const found = (v) => {
    const text = JSON.stringify(v, (k, x) => (k === 'path' ? undefined : x));
    return codes.filter((code) => text.includes(charOf(code)));
  };
  const files = report.files.map(deep);
  const lines = [];
  const groups = [...report.files.map((f, i) => [i, f]), [null, null]];
  for (const [i, f] of groups) {
    const own = report.lines.filter((l) => l.fileIndex === i);
    const held = found([f && f.name, own]);
    if (held.length) {
      const name = f ? files[i].name : 'The submission';
      const one = held.length === 1;
      lines.push({
        file: f ? files[i].name : null,
        fileIndex: i,
        check: CHECK,
        ruleId: null,
        status: 'warn',
        detail: `${name} holds ${one ? 'a character' : 'characters'} no installed font covers: ${held.join(', ')}. The report prints ${one ? 'it' : 'each'} as its code point in square brackets, as [${held[0]}].`,
        paragraph: null,
        quote: null,
        note: null,
      });
    }
    lines.push(...own.map(deep));
  }
  const counts = countsOf(lines);
  return { ...report, files, lines, counts };
}

module.exports = { substituted, CHECK };
