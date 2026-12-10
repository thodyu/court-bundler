'use strict';

// tools/demo-reset (spec section 6): before each run of the demo it empties the
// demo matter folder and makes the demo's fixtures in it again from the seed. It
// deletes only inside the folder it is given, and only a folder it made itself
// (one that holds its marker file) or an empty one. A link or junction inside the
// folder is removed, never followed out. It also empties the firm calendar of
// the root beside the folder, but only a root marked as the demo's own (ruled on
// build issue 22, F-D).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { tempDir, writeFile, runTool } = require('./helpers');
const { hasPdftoppm } = require('../../fixtures/lib/scan');
const { generate } = require('../../fixtures/lib/generate');
const { MARKER, DEMO_FIXTURES, checkDemoFolder, removeInside } = require('../../tools/lib/demo-reset');
const store = require('../../engine/store');
const { at, PC_A } = require('../store/helpers');
const { readManifest: manifest } = require('../../fixtures/lib/manifest');

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Every file under dir, as forward-slash paths from dir with their SHA-256. The
// matter's .court-bundler folder is left out, since an event's name holds its time.
function hashes(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory() && e.name === '.court-bundler') continue;
      if (e.isDirectory()) walk(full);
      else out[path.relative(dir, full).split(path.sep).join('/')] = sha(full);
    }
  };
  walk(dir);
  return out;
}

const reset = (folder, ...args) => runTool('demo-reset', [folder, ...args]);

// A junction, or the test is skipped where none can be made.
function junction(t, target, link) {
  try {
    fs.symlinkSync(target, link, 'junction');
    return true;
  } catch (error) {
    t.skip(`cannot make a junction here: ${error.code}`);
    return false;
  }
}

test("the demo's fixtures are the ones section 6 builds: the two bundles, the broken one and the two affidavits of one deponent", () => {
  assert.deepEqual(DEMO_FIXTURES, ['state-agreed', 'state-disputed', 'broken-state', 'aff-state-11', 'aff-state-10']);
});

test('demo-reset makes a new demo matter folder, then empties it of everything but its marker and makes the fixtures again, the bytes the generator gives', (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'root', 'Demo Matter');
  let r = reset(matter, '--seed', '1', 'state-disputed', 'aff-state-11');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.statSync(path.join(matter, MARKER)).isFile());
  assert.deepEqual(fs.readdirSync(matter).sort(), [MARKER, '.court-bundler', 'aff-state-11', 'state-disputed'].sort());
  const first = hashes(matter);

  // What a demo run leaves: events, a build, a nested folder, a read-only file.
  writeFile(path.join(matter, '.court-bundler', 'events', '20261019T020000000Z_PC-A_00000000.json'), '{}');
  writeFile(path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf'), '%PDF-1.7 synthetic');
  writeFile(path.join(matter, 'a', 'b', 'c', 'note.txt'), 'synthetic');
  writeFile(path.join(matter, 'state-disputed', 'extra.pdf'), 'synthetic');
  fs.chmodSync(path.join(matter, 'a', 'b', 'c', 'note.txt'), 0o444);

  r = reset(matter, '--seed', '1', 'state-disputed', 'aff-state-11');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(hashes(matter), first);
  // The same seed in a fresh folder gives the same bytes.
  const fresh = path.join(dir, 'fresh');
  r = runTool(path.join('..', 'fixtures', 'generate'), ['--seed', '1', '--out', fresh, 'state-disputed', 'aff-state-11']);
  assert.equal(r.status, 0, r.stderr);
  const { [MARKER]: marker, ...fixtures } = first;
  assert.ok(marker);
  assert.deepEqual(fixtures, hashes(fresh));
  // demo-reset made the root, so it marked it as the demo's own, and put nothing
  // else in it but the demo's users.
  assert.deepEqual(fs.readdirSync(path.join(dir, 'root')).sort(), [MARKER, '.court-bundler', 'Demo Matter'].sort());
  assert.deepEqual(fs.readdirSync(path.join(dir, 'root', '.court-bundler')), ['users']);
});

test("with the demo's own root, demo-reset records the demo's two synthetic users, a staff user and a lawyer, once, and a root not its own gets none", async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'Demo Root');
  const matter = path.join(root, 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  const users = async (r) => Object.values((await store.readUsers(r)).users).map((u) => [u.account, u.name, u.role]);
  const demo = [
    ['demo-staff', 'Synthetic Staff One', 'staff'],
    ['demo-lawyer', 'Synthetic Lawyer One', 'lawyer'],
  ];
  assert.deepEqual((await users(root)).sort(), [...demo].sort());
  const files = fs.readdirSync(store.usersDir(root));
  assert.equal(files.length, 2);
  // Each user.set event records the demo's staff user as its writer, never the
  // Windows account.
  for (const f of files) {
    const event = JSON.parse(fs.readFileSync(path.join(store.usersDir(root), f), 'utf8'));
    assert.equal(event.user, 'demo-staff', f);
    assert.notEqual(event.user.toLowerCase(), os.userInfo().username.toLowerCase(), f);
  }
  // A second reset keeps them and adds none.
  assert.equal(reset(matter, 'damaged').status, 0);
  assert.deepEqual(fs.readdirSync(store.usersDir(root)), files);
  // A root that was there before is not the demo's, so its users are not touched.
  const firm = path.join(dir, 'Firm Root');
  fs.mkdirSync(firm);
  assert.equal(reset(path.join(firm, 'Demo Matter'), 'damaged').status, 0);
  assert.equal(fs.existsSync(path.join(firm, '.court-bundler')), false);
  // A demo root whose users folder holds a user of its own gets no more.
  const other = path.join(dir, 'Other Root');
  assert.equal(reset(path.join(other, 'Demo Matter'), 'damaged').status, 0);
  for (const f of fs.readdirSync(store.usersDir(other))) fs.unlinkSync(path.join(store.usersDir(other), f));
  await store.recordUser(other, { account: 'test-user', name: 'Test User Omega', role: 'staff' }, PC_A);
  assert.equal(reset(path.join(other, 'Demo Matter'), 'damaged').status, 0);
  assert.deepEqual(await users(other), [['test-user', 'Test User Omega', 'staff']]);
});

// The names of the inputs demo-reset recorded for the fixtures it made, by name,
// without the deadline screen's, which every reset records.
const fixtureInputs = (fields) => Object.keys(fields).filter((k) => !k.startsWith('input.deadlines.')).sort();

// The cover's details demo-reset records for a bundle fixture.
const DETAILS = (m) => ({ court: m.matter.court, caseNumber: m.matter.caseNumber, title: m.matter.title, filingParty: 'Claimant', firm: m.matter.firm });

test("in the demo's own root, demo-reset records each demo fixture's build inputs in the demo matter as field.set events of the demo's staff user, once, each path a file in the matter", async (t) => {
  const matter = path.join(tempDir(t), 'Demo Root', 'Demo Matter');
  assert.equal(reset(matter, 'state-disputed', 'damaged').status, 0);
  const m = manifest('state-disputed');
  const { fields } = await store.readMatter(matter);
  // damaged is not a demo fixture, so it has no inputs.
  assert.deepEqual(fixtureInputs(fields), ['input.bundle.state-disputed']);
  const field = fields['input.bundle.state-disputed'];
  assert.equal(field.user, 'demo-staff');
  assert.deepEqual(field.value, {
    bundle: 'disputed',
    details: DETAILS(m),
    bundleDate: '2026-09-01',
    documents: m.documents.map((d) => ({ file: `state-disputed/${d.file}`, description: d.description, date: d.date, originalCopy: d.originalCopy, party: d.party })),
  });
  for (const d of field.value.documents) assert.ok(fs.statSync(path.join(matter, ...d.file.split('/'))).isFile(), d.file);
  // A second reset empties the events with the rest, and records them once again.
  assert.equal(reset(matter, 'state-disputed').status, 0);
  assert.equal(fs.readdirSync(path.join(matter, '.court-bundler', 'events')).length, 3);
});

test("demo-reset records broken-state's two files as the check screen's saved submission, a bundle check", async (t) => {
  const matter = path.join(tempDir(t), 'Demo Root', 'Demo Matter');
  assert.equal(reset(matter, 'broken-state').status, 0);
  const { fields } = await store.readMatter(matter);
  assert.deepEqual(fixtureInputs(fields), ['input.check.broken-state']);
  assert.deepEqual(fields['input.check.broken-state'].value, { check: 'bundle', files: ['broken-state/agreed.pdf', 'broken-state/disputed.pdf'] });
  for (const f of fields['input.check.broken-state'].value.files) assert.ok(fs.statSync(path.join(matter, ...f.split('/'))).isFile(), f);
});

test("demo-reset records each affidavit fixture's inputs as the exhibit screen's saved inputs, its body PDF and exhibits in the matter", async (t) => {
  const matter = path.join(tempDir(t), 'Demo Root', 'Demo Matter');
  assert.equal(reset(matter, 'aff-state-11', 'aff-state-10').status, 0);
  const { fields } = await store.readMatter(matter);
  assert.deepEqual(fixtureInputs(fields), ['input.exhibits.aff-state-10', 'input.exhibits.aff-state-11']);
  for (const name of ['aff-state-11', 'aff-state-10']) {
    const m = manifest(name);
    const { value } = fields[`input.exhibits.${name}`];
    assert.deepEqual(value, {
      affidavit: name,
      deponent: 'Test Alpha Kappa',
      oath: 'affirmed',
      date: m.date,
      body: { file: `${name}/body.pdf` },
      exhibits: m.exhibits.map((e) => ({ file: `${name}/${e.file}`, nature: e.nature, reference: e.reference })),
    });
    for (const f of [value.body.file, ...value.exhibits.map((e) => e.file)]) assert.ok(fs.statSync(path.join(matter, ...f.split('/'))).isFile(), f);
  }
});

test("in the demo's own root, demo-reset records the deadline screen's two services of moment 4, whatever fixtures it makes", async (t) => {
  const matter = path.join(tempDir(t), 'Demo Root', 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  const { fields } = await store.readMatter(matter);
  assert.deepEqual(Object.keys(fields).sort(), ['input.deadlines.T4.2 statement of claim served in Singapore at 17:30', 'input.deadlines.T4.5 statement of claim served in Singapore on Fri 11 Dec 2026']);
  assert.deepEqual(fields['input.deadlines.T4.2 statement of claim served in Singapore at 17:30'].value, { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'in', claimWhere: 'in' });
  assert.deepEqual(fields['input.deadlines.T4.5 statement of claim served in Singapore on Fri 11 Dec 2026'].value, { trigger: 'statement-of-claim', served: { date: '2026-12-11', time: '10:00' }, where: 'in', claimWhere: 'in' });
  for (const f of Object.values(fields)) assert.equal(f.user, 'demo-staff');
});

test("in a root that is not marked as the demo's, demo-reset records no inputs and no event, and still makes the fixtures", (t) => {
  const firm = path.join(tempDir(t), 'Firm Root');
  fs.mkdirSync(firm);
  const matter = path.join(firm, 'Demo Matter');
  assert.equal(reset(matter, 'state-disputed').status, 0);
  assert.equal(fs.existsSync(path.join(matter, '.court-bundler')), false);
  assert.ok(fs.statSync(path.join(matter, 'state-disputed', 'doc-01.pdf')).isFile());
});

// A calendar row a lawyer adds, written as the app writes it.
const ROW = { role: 'lawyer', name: 'Test Lawyer A', date: '2026-12-28', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)' };
const addRow = (root, n) => store.recordCalendarRow(root, { ...ROW, date: `2026-12-${20 + n}` }, { ...PC_A, now: at(n) });
const calendarDir = (root) => path.join(root, '.court-bundler', 'calendar');

test("with the demo's own root, a calendar row added before a reset is gone after it, and the calendar folder kept", async (t) => {
  const root = path.join(tempDir(t), 'Demo Root');
  const matter = path.join(root, 'Demo Matter');
  let r = reset(matter, 'damaged');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.statSync(path.join(root, MARKER)).isFile());
  await addRow(root, 1);
  await addRow(root, 2);
  assert.equal((await store.readCalendar(root)).rows.length, 2);
  r = reset(matter, 'damaged');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual((await store.readCalendar(root)).rows, []);
  assert.deepEqual(fs.readdirSync(calendarDir(root)), []);
  assert.match(r.stdout, /emptied .*calendar/);
  // The root's other files stay.
  assert.deepEqual(fs.readdirSync(root).sort(), [MARKER, '.court-bundler', 'Demo Matter'].sort());
});

test('with a root that is not marked as the demo\'s, the calendar folder and its rows are left as they were', async (t) => {
  const root = path.join(tempDir(t), 'Firm Root');
  fs.mkdirSync(root);
  await addRow(root, 1);
  writeFile(path.join(calendarDir(root), 'note.txt'), 'synthetic');
  const before = hashes(root);
  const r = reset(path.join(root, 'Demo Matter'), 'damaged');
  assert.equal(r.status, 0, r.stderr);
  // The root was there before, so it is not marked, and its calendar is kept.
  assert.equal(fs.existsSync(path.join(root, MARKER)), false);
  const { [`Demo Matter/${MARKER}`]: _, ...after } = Object.fromEntries(Object.entries(hashes(root)).filter(([k]) => !k.startsWith('Demo Matter/damaged/')));
  assert.deepEqual(after, before);
  assert.equal((await store.readCalendar(root)).rows.length, 1);
  // A marker that is a folder, not the file demo-reset writes, does not count.
  fs.mkdirSync(path.join(root, MARKER));
  assert.equal(reset(path.join(root, 'Demo Matter'), 'damaged').status, 0);
  assert.equal((await store.readCalendar(root)).rows.length, 1);
});

test("a calendar folder of the demo's root that is a link or a junction is refused before anything is deleted, and its target kept", async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'Demo Root');
  const matter = path.join(root, 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  const target = path.join(dir, 'elsewhere');
  writeFile(path.join(target, 'keep.json'), '{}');
  fs.mkdirSync(path.join(root, '.court-bundler'), { recursive: true });
  if (!junction(t, target, calendarDir(root))) return;
  const r = reset(matter, 'damaged');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /calendar.* is a link or a junction/);
  assert.deepEqual(fs.readdirSync(target), ['keep.json']);
  assert.ok(fs.existsSync(path.join(matter, 'damaged')));
});

test("a users folder of the demo's root that is a link or a junction is refused before anything is deleted or written, and its target kept", async (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'Demo Root');
  const matter = path.join(root, 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  fs.rmSync(store.usersDir(root), { recursive: true });
  const target = path.join(dir, 'elsewhere');
  fs.mkdirSync(target);
  if (!junction(t, target, store.usersDir(root))) return;
  const r = reset(matter, 'damaged');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /users.* is a link or a junction/);
  assert.deepEqual(fs.readdirSync(target), []);
  assert.ok(fs.existsSync(path.join(matter, 'damaged')));
});

test('an empty folder is taken as a new demo matter folder', (t) => {
  const matter = path.join(tempDir(t), 'Demo Matter');
  fs.mkdirSync(matter);
  const r = reset(matter, 'damaged');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(matter).sort(), [MARKER, 'damaged'].sort());
});

test('a folder that is not a demo matter folder is refused, and nothing in it or beside it is deleted', (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Real Matter');
  writeFile(path.join(matter, 'letter.pdf'), '%PDF-1.7 synthetic');
  const file = path.join(dir, 'file.pdf');
  writeFile(file, 'synthetic');
  const cases = [
    [matter, /holds files and no court-bundler-demo-matter\.txt/],
    [file, /is not a folder/],
    [`${matter}${path.sep}..${path.sep}Real Matter`, /"\.\."/],
    ['Demo Matter', /not a full path/],
    ['\\\\server\\share\\Demo Matter', /UNC/],
    [path.join(dir, 'CON'), /names a device/],
  ];
  for (const [folder, pattern] of cases) {
    const r = reset(folder, 'damaged');
    assert.equal(r.status, 1, `${folder}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, pattern, folder);
  }
  // A marker that is a folder, not the file demo-reset writes, does not count.
  fs.mkdirSync(path.join(matter, MARKER));
  assert.match(reset(matter, 'damaged').stderr, /holds files and no court-bundler-demo-matter\.txt/);
  assert.deepEqual(fs.readdirSync(matter).sort(), [MARKER, 'letter.pdf'].sort());
  assert.ok(fs.existsSync(file));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Real Matter', 'file.pdf'].sort());
});

test("a drive's root and a usage error are refused before anything is read", () => {
  assert.throws(() => checkDemoFolder(path.parse(process.cwd()).root), /a drive's root/);
  const r = runTool('demo-reset', []);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: demo-reset <demo matter folder>/);
  const seed = runTool('demo-reset', ['C:\\x', '--seed', 'one']);
  assert.equal(seed.status, 2);
  assert.match(seed.stderr, /--seed needs a whole number, not "one"/);
  assert.equal(runTool('demo-reset', ['C:\\x', '--force']).status, 2);
});

test('a demo matter folder that is itself a link or a junction is refused, and its target kept', (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, 'target');
  writeFile(path.join(target, MARKER), 'x');
  writeFile(path.join(target, 'letter.pdf'), 'synthetic');
  const link = path.join(dir, 'Demo Matter');
  if (!junction(t, target, link)) return;
  const r = reset(link, 'damaged');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is a link or a junction/);
  assert.deepEqual(fs.readdirSync(target).sort(), [MARKER, 'letter.pdf'].sort());
});

test('a junction inside the demo matter folder is removed and not followed out, at any depth', (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  const outside = path.join(dir, 'outside');
  writeFile(path.join(outside, 'keep.pdf'), 'synthetic');
  writeFile(path.join(outside, 'sub', 'keep2.pdf'), 'synthetic');
  if (!junction(t, outside, path.join(matter, 'linked'))) return;
  fs.mkdirSync(path.join(matter, 'deeper', 'still'), { recursive: true });
  junction(t, outside, path.join(matter, 'deeper', 'still', 'linked'));
  const r = reset(matter, 'damaged');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(matter).sort(), [MARKER, 'damaged'].sort());
  assert.deepEqual(hashes(outside), { 'keep.pdf': sha(path.join(outside, 'keep.pdf')), 'sub/keep2.pdf': sha(path.join(outside, 'sub', 'keep2.pdf')) });
});

test('the delete step refuses a path outside the demo matter folder, and the folder itself', (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Matter');
  fs.mkdirSync(matter);
  const outside = path.join(dir, 'outside.pdf');
  writeFile(outside, 'synthetic');
  for (const p of [outside, matter, dir, `${matter} 2`, `${matter}${path.sep}..${path.sep}outside.pdf`]) {
    assert.throws(() => removeInside(matter, p), /will not delete/, p);
  }
  assert.ok(fs.existsSync(outside));
  assert.ok(fs.existsSync(matter));
});

test('a fixture that needs Poppler, with no pdftoppm on the PATH, is refused before the folder is emptied', (t) => {
  const matter = path.join(tempDir(t), 'Demo Matter');
  assert.equal(reset(matter, 'damaged').status, 0);
  writeFile(path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf'), '%PDF-1.7 synthetic');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const r = runTool('demo-reset', [matter, 'state-agreed'], { env: { ...env, PATH: path.dirname(process.execPath) } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /state-agreed needs Poppler's pdftoppm on the PATH/);
  assert.ok(fs.existsSync(path.join(matter, 'court-bundler-output', 'Agreed Bundle v1.pdf')));
  assert.ok(fs.existsSync(path.join(matter, 'damaged')));
});

test('the whole demo set, by hand where Poppler is on the PATH', { skip: process.env.CI ? 'needs Poppler, which CI does not install. Run by hand on the build machine' : hasPdftoppm() ? false : "needs Poppler's pdftoppm on the PATH" }, async (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'Demo Matter');
  const r = reset(matter);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(matter).sort(), [MARKER, ...DEMO_FIXTURES].sort());
  const fresh = path.join(dir, 'fresh');
  await generate({ out: fresh, names: DEMO_FIXTURES });
  const { [MARKER]: _, ...fixtures } = hashes(matter);
  assert.deepEqual(fixtures, hashes(fresh));
});
