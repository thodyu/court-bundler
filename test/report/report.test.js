'use strict';

// The report files (spec F3): a PDF and an HTML file in
// <matter>/court-bundler-output/reports/, named "Check report <first file name>
// v<n>", written through writeVersioned so a second run takes v2. The PDF is
// printed by the renderer passed in. The HTML escapes every entered or found text,
// runs no script and has the index page's policy. Nothing is written but the
// report, and no source is opened for writing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const r = require('./helpers');
const { watchFs } = require('../bundle/watch-fs');
const { NO_RULE, STYLESHEET, POLICY } = require('../../engine/report/html');

const reports = (matter) => path.join(matter, 'court-bundler-output', 'reports');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('the same submission twice gives v1 and v2, the same lines in the same order, each a PDF and an HTML file', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 2);
  const matter = r.newMatter(t);
  const renderer = r.reportRenderer();
  const one = await r.run({ matter, files, check: 'bundle', filingDate: '2026-11-30' }, { renderer });
  const two = await r.run({ matter, files, check: 'bundle', filingDate: '2026-11-30' }, { renderer });
  assert.equal(one.name, 'Check report p-001');
  assert.deepEqual(one.outputs, { pdf: path.join(reports(matter), 'Check report p-001 v1.pdf'), html: path.join(reports(matter), 'Check report p-001 v1.html') });
  assert.deepEqual(two.outputs, { pdf: path.join(reports(matter), 'Check report p-001 v2.pdf'), html: path.join(reports(matter), 'Check report p-001 v2.html') });
  assert.deepEqual(one.lines, two.lines);
  assert.deepEqual(r.listTree(matter), ['v1.html', 'v1.pdf', 'v2.html', 'v2.pdf'].map((v) => `court-bundler-output/reports/Check report p-001 ${v}`));
  assert.equal(fs.readFileSync(one.outputs.html, 'utf8'), fs.readFileSync(two.outputs.html, 'utf8'));
  // The renderer printed the report's HTML, given its model.
  assert.equal(renderer.calls.length, 2);
  assert.equal(renderer.calls[0].kind, 'report');
  assert.equal(renderer.calls[0].html, fs.readFileSync(one.outputs.html, 'utf8'));
  const pdf = await PDFDocument.load(fs.readFileSync(one.outputs.pdf));
  assert.ok(pdf.getPageCount() >= 1);
});

test('a first file whose name checkName refuses is refused before anything is checked, printed or written', async (t) => {
  const dir = r.tempDir(t);
  const [one] = await r.onePagers(dir, 1);
  for (const name of ['Synthetic letter .pdf', `${'L'.repeat(110)}.pdf`]) {
    const file = path.join(dir, name);
    fs.copyFileSync(one, file);
    const matter = r.newMatter(t);
    const renderer = r.reportRenderer();
    await assert.rejects(r.run({ matter, files: [file, one], check: 'bundle' }, { renderer }), (e) => {
      assert.equal(e.name, 'Refusal');
      assert.equal(e.code, 'name');
      assert.match(e.message, /^The output name "Check report L*(Synthetic letter )?" cannot be a file name\./);
      return true;
    });
    assert.deepEqual(renderer.calls, []);
    assert.deepEqual(r.listTree(matter), []);
  }
});

test('the HTML escapes every entered and found text, runs no script, and has the index page\'s policy', async (t) => {
  const dir = r.tempDir(t);
  const [one] = await r.onePagers(dir, 1);
  const description = 'Letter <b>bold</b> & "quoted" \'single\' (synthetic)';
  const matter = r.newMatter(t);
  const inputs = r.plainInputs([one]);
  inputs.documents[0].description = description;
  const built = (await r.h.build(matter, inputs)).files.pdf;
  // The file without its record, under a name with an ampersand, so the bookmark
  // titles found are listed in the report as found.
  const file = r.copyAs(built, dir, 'A & B <synthetic>.pdf'.replace(/[<>]/g, ''), { record: false });
  const report = await r.run({ matter, files: [file], check: 'bundle' });
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  assert.ok(html.includes('Letter &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; &#39;single&#39; (synthetic)'));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('A &amp; B synthetic.pdf'));
  assert.doesNotMatch(html, /<script|\son[a-z]+=|style=|javascript:/i);
  // Each line's rule ID, paragraph, quote and detail is in the HTML.
  for (const l of report.lines) {
    for (const part of [l.ruleId || NO_RULE, l.paragraph, l.quote, l.detail].filter(Boolean)) {
      const escaped = part.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      assert.ok(html.includes(escaped), `the HTML lacks ${part}`);
    }
  }
});

test('the notice, its confirm flag and the option\'s plan are in the HTML', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 100);
  const report = await r.run({ matter: r.newMatter(t), files, check: 'bundle', filingDate: '2026-11-30' });
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  const notice = report.lines.find((l) => l.ruleId === 'ST-LIMIT-NOTICE');
  for (const text of [notice.detail, notice.option.heading, ...notice.option.lines]) assert.ok(html.includes(text.replace(/'/g, '&#39;').replace(/"/g, '&quot;')), text);
  assert.ok(html.includes(`confirm: ${notice.confirm.replace(/"/g, '&quot;')}`));
  assert.ok(html.includes('p-100.pdf'));
});

test('no source is opened for writing, and nothing is written but the report', async (t) => {
  const dir = r.h.fixture(t, 'broken-state');
  const files = ['agreed.pdf', 'disputed.pdf'].map((f) => path.join(dir, f));
  const watched = [...files, ...files.map((f) => `${f}.build.json`)];
  const before = watched.map(sha256);
  const matter = r.newMatter(t);
  const calls = watchFs(t);
  const report = await r.run({ matter, files, check: 'bundle' });
  const lower = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const written = calls.filter((c) => c.write).map((c) => lower(c.file));
  assert.deepEqual([...new Set(written)].sort(), [report.outputs.html, report.outputs.pdf].map(lower).sort());
  assert.deepEqual(watched.map(sha256), before);
  for (const f of files) assert.ok(calls.some((c) => lower(c.file) === lower(f)), `no read of ${f} was seen`);
});

test('a check is refused, before anything is written, for a missing matter, no files, an unknown check, a bad date or an unreadable file', async (t) => {
  const dir = r.tempDir(t);
  const [one] = await r.onePagers(dir, 1);
  const matter = r.newMatter(t);
  const cases = [
    [{ matter: path.join(dir, 'none'), files: [one], check: 'bundle' }, 'matter', `The matter folder ${path.join(dir, 'none')} does not exist. Choose the matter folder again.`],
    [{ matter, files: [], check: 'bundle' }, 'input', 'Choose at least one PDF to check.'],
    [{ matter, files: [one], check: 'exhibits' }, 'input', 'Choose a bundle check or an affidavit check, not "exhibits".'],
    [{ matter, files: [one], check: 'bundle', filingDate: '2026-02-30' }, 'input', 'The intended filing date "2026-02-30" is not a date. Enter it as YYYY-MM-DD, or leave it out.'],
    [{ matter, files: [one, one], check: 'bundle' }, 'input', 'p-001.pdf is chosen twice. Choose each file once.'],
    [{ matter, files: [path.join(dir, 'gone.pdf')], check: 'bundle' }, 'unreadable', 'gone.pdf cannot be read (ENOENT)'],
  ];
  for (const [input, code, message] of cases) {
    await assert.rejects(r.run(input), { name: 'Refusal', code, message });
  }
  fs.writeFileSync(path.join(dir, 'not.pdf'), 'not a PDF (synthetic)');
  await assert.rejects(r.run({ matter, files: [one, path.join(dir, 'not.pdf')], check: 'bundle' }), { code: 'unreadable', message: 'not.pdf cannot be read as a PDF', file: path.join(dir, 'not.pdf') });
  assert.deepEqual(r.listTree(matter), []);
});

test('the damaged fixture is refused, naming the file, and the encrypted one is named as password-protected in one line for a person', async (t) => {
  const damaged = path.join(r.h.fixture(t, 'damaged'), 'damaged.pdf');
  await assert.rejects(r.check({ matter: r.newMatter(t), files: [damaged], check: 'bundle' }), { code: 'unreadable', message: 'damaged.pdf cannot be read as a PDF', file: damaged });
  const encrypted = path.join(r.h.fixture(t, 'encrypted'), 'encrypted.pdf');
  const report = await r.check({ matter: r.newMatter(t), files: [encrypted], check: 'bundle' });
  assert.deepEqual(
    report.lines.filter((l) => l.fileIndex === 0).map((l) => [l.status, l.detail]),
    [['needs a person', 'Not read: encrypted.pdf is password-protected, so its checks were not run. Remove the password and check it again.']],
  );
});

test('a stream bomb in a submitted file is refused, naming the file', async (t) => {
  const zlib = require('node:zlib');
  const { PDFName } = require('pdf-lib');
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([595.28, 841.89]);
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(zlib.deflateSync(Buffer.alloc(257 * 2 ** 20, 0x20)), { Filter: 'FlateDecode' })));
  const file = path.join(r.tempDir(t), 'bomb.pdf');
  fs.writeFileSync(file, await pdf.save());
  const matter = r.newMatter(t);
  await assert.rejects(r.run({ matter, files: [file], check: 'bundle' }), { code: 'too-large', message: /^bomb\.pdf has a stream \(object \d+\) that decodes to more than 268,435,456 bytes\. Court Bundler stopped rather than read it\.$/, file });
  assert.deepEqual(r.listTree(matter), []);
});

test('a renderer that gives no PDF stops the report, and nothing is written', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 1);
  const matter = r.newMatter(t);
  const renderer = { render: async () => Buffer.from('<html>not a PDF</html>') };
  await assert.rejects(r.run({ matter, files, check: 'bundle' }, { renderer }), /the renderer gave no PDF/);
  await assert.rejects(r.report.runCheck({ matter, files, check: 'bundle' }, {}), TypeError);
  assert.deepEqual(r.listTree(matter), []);
});

test('R-d: the saved HTML reads styled on its own: one style element, allowed by its SHA-256 in the policy, no link and no unsafe-inline', async (t) => {
  const files = await r.onePagers(r.tempDir(t), 1);
  const renderer = r.reportRenderer();
  const report = await r.run({ matter: r.newMatter(t), files, check: 'bundle' }, { renderer });
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  assert.doesNotMatch(html, /<link|report\.css|bundle\.css|unsafe-inline/);
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  assert.deepEqual(styles, [STYLESHEET]);
  const hash = crypto.createHash('sha256').update(styles[0], 'utf8').digest('base64');
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1];
  assert.equal(policy, `default-src 'none'; style-src 'sha256-${hash}'`);
  assert.equal(POLICY, policy);
  // The page printed is the page saved, held under the same policy.
  assert.equal(renderer.calls[0].html, html);
  assert.equal(renderer.calls[0].policy, policy);
});

test("R-c: a line that cites no rule says so where the rule would be", async (t) => {
  const dir = r.tempDir(t);
  const [one] = await r.onePagers(dir, 1);
  const matter = r.newMatter(t);
  const built = (await r.h.build(matter, r.plainInputs([one]))).files.pdf;
  const file = r.copyAs(built, dir, 'changed.pdf');
  fs.appendFileSync(file, '\n% a line added after the build (synthetic)\n');
  const report = await r.run({ matter, files: [file], check: 'bundle' });
  assert.equal(report.lines[0].ruleId, null);
  assert.equal(NO_RULE, "No court rule. Court Bundler's own check.");
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  assert.ok(html.includes('<td class="rule">No court rule. Court Bundler&#39;s own check.</td><td class="check">Build record</td>'));
});

test('F3: two files with one name each keep their own lines, under their own heading, named by their folder in the matter or in full outside it', async (t) => {
  const matter = r.newMatter(t);
  const [one] = await r.onePagers(r.tempDir(t), 1);
  const built = (await r.h.build(matter, r.plainInputs([one]))).files.pdf;
  for (const sub of ['a', 'b']) fs.mkdirSync(path.join(matter, sub));
  const a = r.copyAs(built, path.join(matter, 'a'), 'Bundle.pdf');
  // Not built by Court Bundler, so it carries no page stamps and fails.
  const b = r.copyAs(one, path.join(matter, 'b'), 'Bundle.pdf');
  const outside = r.copyAs(built, r.tempDir(t), 'Bundle.pdf');
  const report = await r.run({ matter, files: [a, b, outside], check: 'bundle' });
  assert.deepEqual(
    report.files.map((f) => f.name),
    [path.join('a', 'Bundle.pdf'), path.join('b', 'Bundle.pdf'), outside],
  );
  for (const l of report.lines) assert.equal(l.file, l.fileIndex === null ? null : report.files[l.fileIndex].name);
  const fails = report.lines.filter((l) => l.status === 'fail');
  assert.ok(fails.length > 0);
  assert.deepEqual([...new Set(fails.map((l) => l.fileIndex))], [1]);
  // The lines come grouped by file, in the order given, then the submission's.
  const order = report.lines.map((l) => (l.fileIndex === null ? 3 : l.fileIndex));
  assert.deepEqual(order, [...order].sort((x, y) => x - y));
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  const sections = html.split('<h2>').slice(2);
  assert.deepEqual(
    sections.map((s) => s.slice(0, s.indexOf('</h2>'))),
    [path.join('a', 'Bundle.pdf'), path.join('b', 'Bundle.pdf'), outside, 'The submission'].map((n) => n.replace(/&/g, '&amp;')),
  );
  sections.forEach((s, i) => {
    const rows = (s.match(/<tbody class="line /g) || []).length;
    assert.equal(rows, report.lines.filter((l) => (i === 3 ? l.fileIndex === null : l.fileIndex === i)).length, `section ${i}`);
    assert.equal(s.includes('<tbody class="line fail">'), i === 1, `section ${i}`);
  });
  // The test renderer prints each file's lines under the file's name too.
  const printed = r.reportRenderer();
  await r.run({ matter, files: [a, b], check: 'bundle' }, { renderer: printed });
  assert.deepEqual(printed.calls[0].model.files.map((f) => f.name), [path.join('a', 'Bundle.pdf'), path.join('b', 'Bundle.pdf')]);
  const texts = printed.printed[0];
  const at = (heading) => texts.indexOf(heading);
  const failsAt = texts.map((s, i) => (s.startsWith('fail ') ? i : -1)).filter((i) => i >= 0);
  assert.ok(failsAt.length > 0);
  for (const i of failsAt) assert.ok(i > at(path.join('b', 'Bundle.pdf')) && i < at('The submission'), texts[i]);
  assert.ok(at(path.join('a', 'Bundle.pdf')) < at(path.join('b', 'Bundle.pdf')));
});

test('F5: a found character no installed font covers is printed as its code point in square brackets, with one warn naming the file, and the report goes on', async (t) => {
  const dir = r.tempDir(t);
  const [plain] = await r.onePagers(dir, 1);
  const glyph = await r.bookmarked(dir, 'private-use.pdf', 'Item \uE000 synthetic \uE001 and \uE000');
  const matter = r.newMatter(t);
  const renderer = r.reportRenderer({ uncovered: ['\uE000', '\uE001'] });
  const report = await r.run({ matter, files: [plain, glyph], check: 'bundle' }, { renderer });
  // The first print was refused, and the second printed the report with each
  // character as its code point.
  assert.equal(renderer.calls.length, 2);
  const html = fs.readFileSync(report.outputs.html, 'utf8');
  assert.equal(renderer.calls[1].html, html);
  assert.ok(!/[\uE000\uE001]/.test(html));
  assert.ok(html.includes('Item [U+E000] synthetic [U+E001] and [U+E000]'));
  const warns = report.lines.filter((l) => l.check === 'Characters no installed font covers');
  assert.deepEqual(
    warns.map((l) => [l.file, l.fileIndex, l.ruleId, l.status, l.detail]),
    [['private-use.pdf', 1, null, 'warn', 'private-use.pdf holds characters no installed font covers: U+E000, U+E001. The report prints each as its code point in square brackets, as [U+E000].']],
  );
  // The warn comes first under the file's heading, and the lines returned are
  // the lines printed, counted.
  assert.equal(report.lines.find((l) => l.fileIndex === 1), warns[0]);
  assert.deepEqual(renderer.calls[1].model.lines, report.lines);
  assert.equal(report.counts.warn, report.lines.filter((l) => l.status === 'warn').length);
  assert.ok(!JSON.stringify(report.lines).match(/[\uE000\uE001]/));
  assert.ok(html.includes('<h2>private-use.pdf</h2>\n<table>'));
  assert.deepEqual(r.listTree(matter), ['html', 'pdf'].map((x) => `court-bundler-output/reports/Check report p-001 v1.${x}`));
});

test('F5: a character in a file name is printed as its code point too, and a second refusal stops the report with nothing written', async (t) => {
  const dir = r.tempDir(t);
  const [one] = await r.onePagers(dir, 1);
  const named = r.copyAs(one, dir, 'Letter \uE000.pdf');
  const report = await r.run({ matter: r.newMatter(t), files: [named], check: 'bundle' }, { renderer: r.reportRenderer({ uncovered: ['\uE000'] }) });
  assert.equal(report.files[0].name, 'Letter [U+E000].pdf');
  assert.equal(report.files[0].path, named);
  assert.deepEqual(
    report.lines.filter((l) => l.check === 'Characters no installed font covers').map((l) => l.detail),
    ['Letter [U+E000].pdf holds a character no installed font covers: U+E000. The report prints it as its code point in square brackets, as [U+E000].'],
  );
  // A renderer that refuses the page whatever it holds.
  const matter = r.newMatter(t);
  const { missingGlyphs } = require('../../app/main/index-renderer');
  const stubborn = { render: async () => { throw missingGlyphs('report', ['U+E000']); } };
  await assert.rejects(r.run({ matter, files: [named], check: 'bundle' }, { renderer: stubborn }), { code: 'character' });
  assert.deepEqual(r.listTree(matter), []);
});

test('F6 (V10): on Windows one file chosen twice under paths that differ in case only is refused', { skip: process.platform !== 'win32' && 'paths differ in case only on Windows, where they name one file' }, async (t) => {
  const [one] = await r.onePagers(r.tempDir(t), 1);
  const matter = r.newMatter(t);
  await assert.rejects(r.check({ matter, files: [one, one.toUpperCase()], check: 'bundle' }), { code: 'input', message: 'P-001.PDF is chosen twice. Choose each file once.' });
});

test('F6 (V01 to V05): a file name is escaped at each place the report shows it: the title, the heading, the files table, its own heading and the plan', () => {
  const { reportHtml } = require('../../engine/report/html');
  const name = "A&B's <letter>.pdf";
  const safe = 'A&amp;B&#39;s &lt;letter&gt;.pdf';
  const html = reportHtml({
    title: 'Check report',
    check: 'bundle',
    profile: 'STATE-CIVIL-EFS',
    appVersion: '0.0.0',
    filingDate: null,
    sources: [],
    counts: { warn: 1 },
    files: [{ name, path: name, bytes: 10, pageCount: 1, sha256: 'a'.repeat(64), record: 'none' }],
    lines: [{ file: null, fileIndex: null, check: 'Notice to the Registrar', ruleId: null, status: 'warn', detail: 'Synthetic.', option: { heading: 'An option', plan: [{ files: [name], bytes: 10 }], lines: [] } }],
  });
  assert.ok(!html.includes(name.slice(0, 5)));
  for (const site of [`<title>Check report: ${safe}</title>`, `<h1>Check report: ${safe}</h1>`, `<tr><td>${safe}</td>`, `<h2>${safe}</h2>`, `10 bytes: ${safe}</li>`]) assert.ok(html.includes(site), site);
});
