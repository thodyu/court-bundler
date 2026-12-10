'use strict';

// T1.8 and T1.10 (spec F1, data safety): no source file is opened for writing or
// changed by a build, and a password-protected or unreadable file is refused when
// added, before any build, with nothing written.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const h = require('./helpers');
const { watchFs } = require('./watch-fs');

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const lower = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

// The SHA-256 of every source before and after, and every fs call that names a
// source with a flag or a call that can write.
async function guarded(t, files, run) {
  const before = files.map(sha256);
  const calls = watchFs(t);
  const result = await run();
  const sources = new Set(files.map((f) => lower(path.resolve(f))));
  const onSources = calls.filter((c) => sources.has(lower(c.file)));
  assert.deepEqual(
    files.map(sha256),
    before,
  );
  return { result, onSources };
}

const buildsOf = [
  ['state-disputed', false],
  ['state-agreed-auth', false],
  ['rotation', false],
  ['state-agreed', h.fixtureSkip('state-agreed')],
];

for (const [name, skip] of buildsOf) {
  test(`T1.8 ${name}: every source keeps its SHA-256, each is read, and none is opened for writing`, { skip }, async (t) => {
    const dir = h.fixture(t, name);
    const m = h.manifest(name);
    const inputs = m.bundle ? h.inputsOf(dir, m) : h.plainInputs(m.documents.map((d) => path.join(dir, d.file)));
    const files = inputs.documents.map((d) => d.file);
    const { onSources } = await guarded(t, files, () => h.build(h.newMatter(t), inputs));
    assert.deepEqual(
      onSources.filter((c) => c.write),
      [],
    );
    // The wrapper saw the build read each source, so it was in place.
    for (const f of files) assert.ok(onSources.some((c) => lower(c.file) === lower(path.resolve(f))), `no read of ${f} was seen`);
  });
}

test('T1.8 the watch sees a write to a source, so a builder that wrote one would fail', async (t) => {
  const [file] = await h.onePagers(h.tempDir(t), 1);
  const copy = `${file}.copy`;
  fs.copyFileSync(file, copy);
  const calls = watchFs(t);
  await fsp.writeFile(file, fs.readFileSync(copy));
  const handle = await fsp.open(file, 'r+');
  await handle.close();
  fs.closeSync(fs.openSync(file, fs.constants.O_RDWR));
  fs.renameSync(copy, file);
  const seen = calls.filter((c) => lower(c.file) === lower(path.resolve(file)) && c.write).map((c) => c.name);
  assert.deepEqual(seen, ['writeFile', 'open', 'openSync', 'renameSync']);
});

for (const [fixture, message] of [
  ['encrypted', 'encrypted.pdf is password-protected'],
  ['damaged', 'damaged.pdf cannot be read as a PDF'],
]) {
  test(`T1.10 ${fixture}.pdf is refused when added, naming the file, and nothing is written`, async (t) => {
    const dir = h.fixture(t, fixture);
    const file = path.join(dir, `${fixture}.pdf`);
    const before = h.listTree(dir);
    await assert.rejects(h.bundle.addDocument(file), (e) => {
      assert.equal(e.name, 'Refusal');
      assert.equal(e.code, 'unreadable');
      assert.equal(e.message, message);
      assert.equal(e.file, file);
      return true;
    });
    assert.deepEqual(h.listTree(dir), before);
  });

  test(`T1.10 a build given ${fixture}.pdf is refused before anything is drawn: no output, no build record, no event`, async (t) => {
    const dir = h.fixture(t, fixture);
    const files = await h.onePagers(h.tempDir(t), 2);
    const inputs = h.plainInputs([files[0], path.join(dir, `${fixture}.pdf`), files[1]]);
    const matter = h.newMatter(t);
    const { testRenderer } = require('./renderer');
    const renderer = testRenderer();
    await assert.rejects(h.build(matter, inputs, { renderer }), { code: 'unreadable', message });
    assert.deepEqual(renderer.calls, []);
    assert.deepEqual(h.listTree(matter), []);
    assert.equal(fs.existsSync(path.join(matter, '.court-bundler', 'events')), false);
  });
}

test('T1.10 a file that cannot be read at all is refused with its name and the reason', async (t) => {
  const missing = path.join(h.tempDir(t), 'gone.pdf');
  await assert.rejects(h.bundle.addDocument(missing), { code: 'unreadable', message: 'gone.pdf cannot be read (ENOENT)' });
});
