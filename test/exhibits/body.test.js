'use strict';

// A body PDF that already carries page numbers (spec F2, T2.12, open ruling 3),
// and the inputs refused before the build. A refusal writes nothing: no output,
// no event and no cache.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const exhibits = require('../../engine/exhibits');
const check = require('../../engine/check');
const { drawAt, MM } = require('../../engine/bundle/frame');
const { fixture, manifest, newMatter, inputsOf, build, withPdf, textOf, topNumbers, pagesOf, listTree, tempDir, drawnBody, range } = require('./helpers');

const isRefusal = (code, more = () => true) => (e) => e instanceof exhibits.Refusal && e.code === code && more(e);

async function refusedWritesNothing(t, where, inputs, matches) {
  const before = listTree(where.root);
  await assert.rejects(build(where, inputs), matches);
  assert.deepEqual(listTree(where.root), before, 'nothing is written');
}

test('T2.12 (a): a body numbered at the bottom centre is refused before the build, naming pages 1 to 4, and nothing is written', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const m = manifest('aff-body-numbered');
  const where = newMatter(t);
  await refusedWritesNothing(
    t,
    where,
    inputsOf(dir, m, { bodyFile: path.join(dir, m.bodies[0].file) }),
    isRefusal('body-numbered', (e) => {
      assert.equal(e.ruleId, 'ST-EXH-PAGE');
      assert.deepEqual(e.pages, [1, 2, 3, 4]);
      assert.match(e.message, /pages 1 to 4/);
      assert.match(e.message, /without page numbers/);
      return true;
    }),
  );
  assert.deepEqual(fs.readdirSync(where.matter), []);
});

test('T2.12 (b): a body numbered 1 to 4 at the top right is built, keeps its own numbers with no second stamp, and the stamp check passes on every page', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const m = manifest('aff-body-numbered');
  const result = await build(newMatter(t), inputsOf(dir, m, { bodyFile: path.join(dir, m.bodies[1].file) }));
  // 4 body pages, a contents table for 11 exhibits, and 11 sheets and 11 pages.
  assert.equal(result.pageCount, 4 + 1 + 22);
  const record = JSON.parse(fs.readFileSync(result.files.record, 'utf8'));
  assert.deepEqual(record.body.ownNumbers, [1, 2, 3, 4]);
  await withPdf(result.files.pdf, async (doc) => {
    for (let n = 1; n <= 4; n++) assert.deepEqual(await topNumbers(doc, n), [String(n)], `body page ${n} has one number`);
    assert.deepEqual(await check.checkStamps(doc, { ruleId: 'ST-EXH-PAGE', first: 1 }), [
      { ruleId: 'ST-EXH-PAGE', status: 'pass', detail: 'Every page from 1 to 27 is numbered at the top right.' },
    ]);
  });
  // One-page exhibits: the exhibit pages field is the one page (reading R1).
  const rows = fs.readFileSync(result.files.marksTxt, 'utf8').trimEnd().split('\n');
  assert.deepEqual(
    rows,
    range(1, 11).map((n) => `TAK-${n}\t${6 + 2 * (n - 1)}\t${7 + 2 * (n - 1)}`),
  );
});

test('a body whose top-right numbers do not match their pages is refused, naming those pages', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const m = manifest('aff-body-numbered');
  const swapped = await pagesOf(path.join(dir, m.bodies[1].file), [2, 1, 3, 4], path.join(tempDir(t), 'swapped.pdf'));
  const where = newMatter(t);
  await refusedWritesNothing(
    t,
    where,
    inputsOf(dir, m, { bodyFile: swapped }),
    isRefusal('body-numbered', (e) => {
      assert.deepEqual(e.pages, [1, 2]);
      assert.match(e.message, /pages 1 and 2/);
      return true;
    }),
  );
});

test('a body with a correct top-right number on one page and a bottom number on another is refused, naming only the second', async (t) => {
  const dir = fixture(t, 'aff-body-numbered');
  const m = manifest('aff-body-numbered');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const [body, n] of [
    [m.bodies[1].file, 1],
    [m.bodies[0].file, 2],
  ]) {
    const src = await PDFDocument.load(fs.readFileSync(path.join(dir, body)), { updateMetadata: false });
    const [page] = await pdf.copyPages(src, [n - 1]);
    pdf.addPage(page);
  }
  const mixed = path.join(tempDir(t), 'mixed.pdf');
  fs.writeFileSync(mixed, await pdf.save());
  await refusedWritesNothing(
    t,
    newMatter(t),
    inputsOf(dir, m, { bodyFile: mixed }),
    isRefusal('body-numbered', (e) => e.pages.join() === '2' && /page 2\b/.test(e.message) && /bottom/.test(e.message)),
  );
});

test('a body whose numbers equal their pages but sit at the top left is refused, since the stamp goes at the top right', async (t) => {
  const body = await drawnBody(t, (page, n, { f, font }) => drawAt(page, f, String(n), 10 * MM, 8 * MM + font.heightAtSize(12, { descender: false }), font, 12));
  const dir = fixture(t, 'aff-body-numbered');
  await refusedWritesNothing(
    t,
    newMatter(t),
    inputsOf(dir, manifest('aff-body-numbered'), { bodyFile: body }),
    isRefusal('body-numbered', (e) => e.pages.join() === '1,2,3,4' && /at the top left on pages 1 to 4/.test(e.message)),
  );
});

for (const form of ['Page 3 of 14', '- 3 -']) {
  test(`a body numbered "${form}" at the bottom centre is refused`, async (t) => {
    const body = await drawnBody(t, (page, n, { f, font }) => {
      const text = form.replace('3', String(n));
      drawAt(page, f, text, (f.width - font.widthOfTextAtSize(text, 12)) / 2, f.height - 15 * MM, font, 12);
    });
    const dir = fixture(t, 'aff-body-numbered');
    await refusedWritesNothing(t, newMatter(t), inputsOf(dir, manifest('aff-body-numbered'), { bodyFile: body }), isRefusal('body-numbered', (e) => e.pages.join() === '1,2,3,4'));
  });
}

test('text is taken in NFC, and line breaks and tabs pasted into it fold to one space, before the character check', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const inputs = inputsOf(dir, manifest('aff-state-10'));
  // "José" typed as e and a combining acute accent, as a Mac may paste it.
  inputs.deponent = 'Test Jose\u0301 Kappa';
  inputs.exhibits[0].nature = 'Synthetic exhibit 1,\r\nfrom the\tClaimant';
  inputs.exhibits[0].reference = 'para\n3';
  inputs.exhibits[1].nature = 'Synthetic exhibit 2, the cafe\u0301 receipt';
  const result = await build(newMatter(t), inputs, { settings: { contents: true } });
  assert.equal(result.record.deponent, 'Test Jos\u00E9 Kappa');
  assert.equal(result.record.exhibits[0].nature, 'Synthetic exhibit 1, from the Claimant');
  assert.equal(result.record.exhibits[0].reference, 'para 3');
  assert.equal(result.record.exhibits[1].nature, 'Synthetic exhibit 2, the caf\u00E9 receipt');
  await withPdf(result.files.pdf, async (doc) => {
    assert.ok((await textOf(doc, 15)).includes('para 3 Synthetic exhibit 1, from the Claimant'));
    assert.match(await textOf(doc, 16), /the affidavit of Test Jos\u00E9 Kappa and affirmed/);
  });
});

test('a control character is refused with its name in words, never printed raw', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const inputs = inputsOf(dir, manifest('aff-state-10'));
  inputs.exhibits[1].nature = 'Synthetic\u0007 exhibit 2';
  await refusedWritesNothing(
    t,
    newMatter(t),
    inputs,
    isRefusal('character', (e) => /holds a control character \(U\+0007\)/.test(e.message) && !e.message.includes('\u0007') && /exhibit 2/.test(e.message)),
  );
  // A line separator is a line break too, and folds with the spaces beside it.
  inputs.exhibits[1].nature = 'Synthetic exhibit 2';
  inputs.exhibits[2].reference = 'para \u2028 5';
  const result = await build(newMatter(t), inputs);
  assert.equal(result.record.exhibits[2].reference, 'para 5');
});

test('a character the font cannot draw is refused before the build, naming the character', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const where = newMatter(t);
  await refusedWritesNothing(
    t,
    where,
    { ...inputsOf(dir, m), deponent: 'Test 测试 Kappa', initials: 'TK' },
    isRefusal('character', (e) => {
      assert.match(e.message, /"测" \(U\+6D4B\)/);
      assert.match(e.message, /deponent/);
      return true;
    }),
  );
  const inputs = inputsOf(dir, m);
  inputs.exhibits[3].nature = 'Synthetic exhibit \u0BA4';
  await refusedWritesNothing(t, where, inputs, isRefusal('character', (e) => /U\+0BA4/.test(e.message) && /exhibit 4/.test(e.message)));
});

test('a password-protected or damaged exhibit is refused before the build, naming the file', async (t) => {
  const enc = fixture(t, 'encrypted');
  const dam = fixture(t, 'damaged');
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const where = newMatter(t);
  const encFile = path.join(enc, fs.readdirSync(enc)[0]);
  const damFile = path.join(dam, fs.readdirSync(dam)[0]);

  const a = inputsOf(dir, m);
  a.exhibits[2].file = encFile;
  await refusedWritesNothing(t, where, a, isRefusal('unreadable', (e) => e.message === `${path.basename(encFile)} is password-protected`));
  const b = inputsOf(dir, m);
  b.exhibits[2].file = damFile;
  await refusedWritesNothing(t, where, b, isRefusal('unreadable', (e) => e.message === `${path.basename(damFile)} cannot be read as a PDF`));
});

test('inputs the set cannot be built from are refused: no deponent, a wrong oath, a date that is not a date, no exhibit', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const m = manifest('aff-state-10');
  const where = newMatter(t);
  const base = inputsOf(dir, m);
  for (const bad of [
    { deponent: ' ' },
    { oath: 'declared' },
    { date: '2026-02-30' },
    { exhibits: [] },
    { body: { pageCount: 0 } },
    { body: { pageCount: 1.5 } },
    { exhibits: [{ ...base.exhibits[0], nature: '' }] },
  ]) {
    await refusedWritesNothing(t, where, { ...base, ...bad }, isRefusal('input'));
  }
  // With no output name, a blank deponent is refused for the name, not the file.
  await refusedWritesNothing(t, where, { ...base, deponent: ' ', name: undefined }, isRefusal('input', (e) => e.message === 'Enter the name of the deponent.'));
  // An output name a file cannot take is refused before anything is written.
  await refusedWritesNothing(t, where, { ...base, name: 'Exhibits: draft' }, isRefusal('name'));
});

test('with no output name the file is named for the deponent, spaces tidied', async (t) => {
  const dir = fixture(t, 'aff-state-10');
  const result = await build(newMatter(t), { ...inputsOf(dir, manifest('aff-state-10')), deponent: ' Test  Alpha Kappa ', name: undefined });
  assert.equal(path.basename(result.files.pdf), 'Exhibits of Test Alpha Kappa v1.pdf');
});
