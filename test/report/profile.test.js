'use strict';

// The profile STATE-CIVIL-EFS (spec section 4.4): every rule of the rules table
// in spec section 3.1, each with its source and its quote word for word, so a
// check line cites what the table says.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profile = require('../../engine/profiles/state-civil-efs');

// The rows of the table in section 3.1, as [rule IDs, source, quote].
function tableRows() {
  const spec = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'spec.md'), 'utf8');
  const section = spec.slice(spec.indexOf('### 3.1 State Courts'), spec.indexOf('### 3.2'));
  return section
    .split('\n')
    .filter((l) => /^\| ST-/.test(l))
    .map((l) => {
      const cells = l.slice(2, -2).split(' | ');
      return [cells[0].split(', '), cells[1], cells[2].replace('*eg*', 'eg')];
    });
}

test('every rule of the table in spec section 3.1 is in the profile with its source and its quote word for word', () => {
  const rows = tableRows();
  assert.equal(rows.length, 19);
  const ids = rows.flatMap(([id]) => id);
  assert.deepEqual(Object.keys(profile.RULES).sort(), [...ids].sort());
  for (const [list, source, quote] of rows) {
    for (const id of list) {
      assert.equal(profile.rule(id).source, source, id);
      assert.equal(profile.rule(id).quote, quote, id);
      assert.equal(profile.rule(id).ruleId, id);
    }
  }
});

test('each rule cites its paragraph, the notice rule quotes PD 86(4) whole with no note, and an unknown rule is an error', () => {
  assert.equal(profile.ID, 'STATE-CIVIL-EFS');
  assert.equal(profile.rule('ST-DPI').paragraph, 'PD 86(3)');
  assert.equal(profile.rule('ST-PAGE').paragraph, 'PD 88');
  assert.equal(profile.rule('ST-LIMIT-SIZE').paragraph, 'PD 86(1)');
  assert.equal(profile.rule('ST-LIMIT-NOTICE').paragraph, 'PD 86(4)');
  assert.equal(profile.rule('ST-LIMIT-NOTICE').source, 'PD 86(4)');
  assert.equal(
    profile.rule('ST-LIMIT-NOTICE').quote,
    '"In the event that any solicitor wishes to file documents which exceed the limits specified in paragraph (1), he should inform the Registrar at least 14 days before the intended filing date. The solicitor will then be asked to attend before the Registrar for directions to be given on how the documents should be filed."',
  );
  assert.equal(profile.rule('ST-LIMIT-NOTICE').note, null);
  assert.equal(profile.rule('ST-ORIG-COPY').paragraph, 'Forms 21 and 22, column "Original/Copy"');
  assert.throws(() => profile.rule('ST-NONE'), /no rule ST-NONE/);
  assert.throws(() => profile.rule('toString'), /no rule toString/);
});

// Build issue 60, rulings R2 and R3: ST-PAGE and ST-EXH-PAGEREF quote PD 88 and PD
// 62(9) as read at source on 29 October 2026, and ST-EXH-PAGE keeps its words.
test('ST-PAGE cites PD 88, the e-filing paragraph, with its words, and names PD 73(4) and 73(7)(d) as saying the same', () => {
  const r = profile.rule('ST-PAGE');
  assert.equal(r.paragraph, 'PD 88');
  assert.equal(r.source, 'PD 88 (partial quote), with PD 73(4) and 73(7)(d), which say the same');
  assert.equal(
    r.quote,
    '"All pages (including, where applicable, the cover page, table of contents, separator sheets and exhibit sheets) of a document must be paginated such that the printed page numbers correspond to the page numbers in the soft copy Portable Document Format (PDF) version of the document that is filed through the Electronic Filing Service, the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively."',
  );
  assert.equal(r.note, null);
});

test('ST-EXH-PAGE keeps PD 62(3) and the words it shares with PD 73(4)', () => {
  const r = profile.rule('ST-EXH-PAGE');
  assert.deepEqual(
    [r.paragraph, r.source, r.quote],
    [
      'PD 62(3)',
      'PD 62(3)',
      'The same words as PD 73(4): "the page number must be inserted at the top right-hand corner of the page, and, where there are multiple volumes, each separate volume must start at page 1, and every page in that volume must be numbered consecutively."',
    ],
  );
});

test('ST-EXH-PAGEREF cites PD 62(9) with its words, and has no note', () => {
  const r = profile.rule('ST-EXH-PAGEREF');
  assert.equal(r.ruleId, 'ST-EXH-PAGEREF');
  assert.equal(r.paragraph, 'PD 62(9)');
  assert.equal(r.source, 'PD 62(9)');
  assert.equal(
    r.quote,
    '"Where the text of an affidavit makes reference to a documentary exhibit, the page number(s) of the affidavit where the relevant portions of the documentary exhibit can be found should be set out alongside the number of the exhibit in question."',
  );
  assert.equal(r.note, null);
});

test('the limits are those of PD 86(1), with 1 MB taken as 1,000,000 bytes (open fact 1), and the notice is 14 days', () => {
  assert.deepEqual({ ...profile.LIMITS }, { documents: 99, pages: 9999, megabytes: 400, bytesPerMegabyte: 1e6, bytes: 400e6 });
  assert.equal(profile.NOTICE_DAYS, 14);
  assert.deepEqual(
    profile.SOURCES.map((s) => s.lastUpdated),
    ['15 July 2026', '25 June 2026'],
  );
});

// Spec T5.4: the app's own source, engine/ and app/, holds no web address with its
// scheme and no network call or import outside app/main/net-block.js, so the
// profile keeps its sources' addresses without one.
test('T5.4: engine/ and app/ hold no web address with a scheme and no network call outside net-block.js', () => {
  const root = path.join(__dirname, '..', '..');
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.js') && full !== path.join(root, 'app', 'main', 'net-block.js')) {
        const text = fs.readFileSync(full, 'utf8');
        if (/https?:|net\.request|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|openExternal|require\('(node:)?(http|https|net|tls|dgram|dns)'\)/.test(text)) hits.push(path.relative(root, full));
      }
    }
  };
  walk(path.join(root, 'engine'));
  walk(path.join(root, 'app'));
  assert.deepEqual(hits, []);
  for (const s of profile.SOURCES) assert.doesNotMatch(s.address, /:\/\//);
});
