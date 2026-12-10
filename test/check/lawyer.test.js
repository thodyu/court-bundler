'use strict';

// The lines of F3 that have no check in the cut and are always for a lawyer:
// ST-VOL-INDEX (all volumes), ST-RELEVANCE, ST-AUTH-SECTIONS (content) and
// ST-BUNDLE-GENERAL (order).

const test = require('node:test');
const assert = require('node:assert/strict');
const { relevanceLine } = require('../../engine/check/relevance');
const { orderLine } = require('../../engine/check/bundle-general');
const { allVolumesLine } = require('../../engine/check/vol-index');
const { checkScope } = require('../../engine/check/auth-sections');

test('relevance and the order of documents are always for a lawyer', () => {
  assert.deepEqual(relevanceLine(), [{ ruleId: 'ST-RELEVANCE', status: 'needs a lawyer', detail: 'Whether each document is relevant or necessary for the trial is for a lawyer.' }]);
  assert.deepEqual(orderLine(), [{ ruleId: 'ST-BUNDLE-GENERAL', status: 'needs a lawyer', detail: 'Court Bundler proposes chronological order from the dates entered, and the user may reorder. Whether the documents are arranged chronologically or in some logical order is for a lawyer.' }]);
});

// Build issue 167, R1, question 5, and R9: the old paragraph that set out Volumes I,
// II and III is gone, and the forms and PD 72(6)(a) still name the volumes. The
// line says only what the app builds: two volumes under the forms' numbers. It
// quotes what the bundle must also hold, leaves the rest to the firm, and says
// that a lawyer decides.
test('the all-volumes line says what Court Bundler builds and no more, quotes PD 73(5) on what the bundle must also hold, and leaves Volume I to the firm, for a lawyer', () => {
  assert.deepEqual(allVolumesLine(), [
    {
      ruleId: 'ST-VOL-INDEX',
      status: 'needs a lawyer',
      detail:
        'Court Bundler builds Volume II (Form 21) and Volume III (Form 22), each with its own index, as the forms are headed. It builds no Volume I and no index of all volumes. ' +
        'PD 73(5) asks that the bundle also hold "the last pleading (which incorporates all the previous pleadings)" and "the orders of the Court given at the case conferences which are relevant for the trial", and asks for the documents "separating them into sections for documents of which authenticity is not in dispute and documents of which authenticity is in dispute". Court Bundler adds no pleading and no order, and keeps the documents in dispute in Volume III. ' +
        'The State Courts Guide to Preparing Trial Documents also says a party "may prepare your own bundle of documents" for a document the other party does not agree to include, and Court Bundler builds no such bundle. ' +
        'The old paragraph (4) of PD 73, which set out Volumes I, II and III, was deleted with effect from 28 July 2022, and the forms and PD 72(6)(a) still name the volumes. So Court Bundler takes the safer reading in how it numbers the two volumes it builds: it keeps the forms\' numbers, II and III, which Forms 21 and 22 still carry and which leave the number I for a first volume. A Volume I with the last pleading and those orders, and the index of all volumes at its start, is for the firm to prepare. Whether it is needed is for a lawyer.',
    },
  ]);
});

// Review F6 of build issue 167: the app builds no Volume I, so neither the line nor the spec's
// note says that it keeps the three-volume layout or that what it builds meets both readings.
test('the all-volumes line and the note on Volume I in the spec claim no layout and no reading that the two built volumes do not meet', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const spec = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'spec.md'), 'utf8');
  const note = spec.split('\n').find((line) => line.startsWith('Note on Volume I:'));
  assert.ok(note, 'section 3.1 has a note on Volume I');
  for (const [name, words] of [['the line', allVolumesLine()[0].detail], ['the note', note]]) {
    assert.doesNotMatch(words, /keeps (that|the) layout|meets both readings|keeps the (three )?volumes/, name);
    assert.match(words, /no Volume I/, name);
  }
  assert.match(note, /It builds Volumes II and III only, under the forms' numbers/);
});

test('the all-volumes line quotes PD 73(5) in the words section 3 of the spec holds, and names the volumes the profile and the forms name', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const profile = require('../../engine/profiles/state-civil-efs');
  const spec = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'spec.md'), 'utf8');
  const section3 = spec.slice(spec.indexOf('## 3. The rules table'), spec.indexOf('## 4. The architecture'));
  const quoted = allVolumesLine()[0].detail.match(/"[^"]+"/g);
  assert.equal(quoted.length, 4);
  const note = section3.split('\n').find((line) => line.startsWith('Note on Volume I:'));
  assert.ok(note, 'section 3.1 has a note on Volume I');
  for (const q of quoted) assert.ok(note.includes(q.slice(1, -1)), q);
  // PD 72(6)(a), which the line cites, names Volume I, and the builder heads its two forms Volume II and Volume III.
  assert.match(profile.rule('ST-VOL-INDEX').quote, /at the beginning of Volume I,/);
  assert.equal(profile.rule('ST-VOL-INDEX').paragraph, 'PD 72(6)(a)');
  const { FORMS } = require('../../engine/bundle/index-model');
  assert.deepEqual([FORMS.agreed.label, FORMS.agreed.volume, FORMS.disputed.label, FORMS.disputed.volume], ['Form 21', 'VOLUME II', 'Form 22', 'VOLUME III']);
});

test('the index of all volumes and the content of the scope are always for a lawyer', () => {
  assert.equal(allVolumesLine()[0].status, 'needs a lawyer');
  for (const record of [null, { bundle: 'agreed', scope: 'Agreed (synthetic)' }, { bundle: 'agreed', scope: '' }]) {
    const lines = checkScope(record);
    assert.deepEqual(lines[lines.length - 1], { ruleId: 'ST-AUTH-SECTIONS', status: 'needs a lawyer', detail: 'Whether the scope of agreement and the sections of authenticity are right is for a lawyer.' });
  }
});
