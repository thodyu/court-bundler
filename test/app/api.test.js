'use strict';

// The preload API's main side (app/main/api.js), in plain Node with stand-in
// engines and dialogs: an unknown call is refused, every argument is checked, and
// a path from the renderer outside the matter folder, with "..", a UNC path or a
// device name is refused before the engine sees it. A call that passes reaches its
// engine with the matter folder, the output folder and the cache folder the main
// process sets, and each call writes one line to the diagnostic log.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApi, CALL_NAMES } = require('../../app/main/api');
const { Refusal } = require('../../engine/exhibits/refusal');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-api-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// The firm's users as openUsers folds them, keyed by account. Synthetic.
const USERS = {
  'demo-staff': { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' },
  'demo-lawyer': { account: 'Demo-Lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' },
};

// Stand-in engines that record each call and give back a fixed result.
function fakeEngines() {
  const seen = [];
  const rec =
    (name, value = {}) =>
    async (...args) => {
      seen.push({ name, args });
      return typeof value === 'function' ? value(...args) : value;
    };
  return {
    seen,
    engines: {
      buildBundle: rec('buildBundle', { files: { pdf: 'x.pdf' }, pageCount: 61, checks: [{ ruleId: 'ST-PAGE', status: 'pass' }], warnings: [] }),
      buildExhibitSet: rec('buildExhibitSet', { files: {}, pageCount: 40, marks: [{ mark: 'TAK-1' }], checks: [], warnings: [{ ruleId: 'ST-EXH-ORDER', status: 'warn' }] }),
      runCheck: rec('runCheck', { lines: [{ ruleId: 'ST-LIMIT-DOCS', status: 'fail' }], counts: { fail: 1, pass: 0 }, outputs: {} }),
      openMatter: rec('openMatter', { state: { fields: {} }, cache: 'missing' }),
      recordMatterEvent: rec('recordMatterEvent', 'event-file.json'),
      openUsers: rec('openUsers', { state: { users: USERS }, cache: 'missing' }),
      currentUser: (state) => (seen.push({ name: 'currentUser', args: [state] }), null),
      readDeadlines: rec('readDeadlines', { proposals: [], lock: { lifted: false } }),
      recordProposal: rec('recordProposal', { proposal: 'p.json', result: { rows: [] } }),
      confirmDeadline: rec('confirmDeadline', 'c.json'),
      directDeadline: rec('directDeadline', 'd.json'),
      recordExtension: rec('recordExtension', 'e.json'),
      addCalendarRow: rec('addCalendarRow', 'r.json'),
      profile: () => (seen.push({ name: 'profile', args: [] }), { id: 'SYNTHETIC-PROFILE', name: 'A synthetic court, a synthetic filing system', sources: [{ name: 'Synthetic Practice Directions', address: 'pd.example.invalid', lastUpdated: '1 Jan 2026' }] }),
      // The bundle engine's index order is not async. This one gives the
      // documents last first, by the ids the engine gives, the first under a
      // heading and the rest under none.
      indexOrder: (input) => (seen.push({ name: 'indexOrder', args: [input] }), input.documents.map((d, i) => ({ ...d, id: String(d.id === undefined ? i + 1 : d.id), section: i === input.documents.length - 1 ? 'A heading' : null })).reverse()),
    },
  };
}

// An API on a matter folder, with dialogs that give what the test sets.
function setUp(t, { engines, built } = {}) {
  const dir = tempDir(t);
  const matter = path.join(dir, 'root', 'Matter 1');
  fs.mkdirSync(matter, { recursive: true });
  const inside = path.join(matter, 'letter.pdf');
  fs.writeFileSync(inside, '%PDF-1.7 synthetic');
  const outside = path.join(dir, 'outside.pdf');
  fs.writeFileSync(outside, '%PDF-1.7 synthetic');
  const fake = fakeEngines();
  const dialog = { folder: matter, files: [] };
  const logsDir = path.join(dir, 'logs');
  const api = createApi({
    engines: engines || fake.engines,
    dialog: { chooseFolder: async () => dialog.folder, chooseFiles: async () => dialog.files },
    renderer: { render: async () => Buffer.from('') },
    cacheDir: path.join(dir, 'cache'),
    logsDir,
    panel: async () => ({}),
    licences: async () => [],
    ...(built ? { built } : {}),
  });
  const log = () => (fs.existsSync(path.join(logsDir, 'diagnostic.log')) ? fs.readFileSync(path.join(logsDir, 'diagnostic.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { api, matter, inside, outside, dialog, seen: fake.seen, log, dir };
}

const bundleInput = (file) => ({ bundle: 'agreed', bundleDate: '2026-09-01', scope: 'Agreed as to authenticity only (synthetic)', details: { title: 'Alpha Synthetic Pte Ltd v Beta Synthetic Pte Ltd' }, documents: [{ file, description: 'Letter (synthetic)', date: '2026-03-02', originalCopy: 'Copy' }] });
const CALENDAR_ROW = { date: '2026-11-10', holiday: 'Synthetic court closure', source: 'Test notice 1 (synthetic)' };
const exhibitInput = (file) => ({ affidavit: 'First affidavit', deponent: 'Test Alpha Kappa', oath: 'affirmed', date: '2026-11-02', body: { file }, exhibits: [{ file, nature: 'Letter', reference: 'para 4' }] });

// Each call that carries a path, with the path put in each place it can go.
const PATH_CALLS = [
  ['buildBundle', (p) => bundleInput(p)],
  ['buildExhibitSet', (p) => exhibitInput(p)],
  ['buildExhibitSet', (p, ok) => ({ ...exhibitInput(ok), exhibits: [{ file: p, nature: 'Letter', reference: 'para 4' }] })],
  ['runCheck', (p) => ({ files: [p], check: 'bundle' })],
];

test('the API names the calls of spec 4.2 and no others', () => {
  assert.deepEqual([...CALL_NAMES].sort(), ['addCalendarRow', 'buildBundle', 'buildExhibitSet', 'chooseFiles', 'chooseMatter', 'confirmDeadline', 'directDeadline', 'licences', 'openMatter', 'openUsers', 'panelFacts', 'profile', 'proposeOrder', 'readDeadlines', 'recordExtension', 'recordMatterEvent', 'recordProposal', 'runCheck', 'showBuild', 'switchUser'].sort());
});

// The Matter screen, opened from the rail, may ask for the kept hashes (ruling
// 18). The data panel's Refresh asks with no argument and never gets them.
test('panelFacts takes nothing or { reuseHashes } as true or false, tells the panel which it was, and refuses any other part', async (t) => {
  const asked = [];
  const dir = tempDir(t);
  const api = createApi({ dialog: { chooseFolder: async () => null, chooseFiles: async () => [] }, renderer: { render: async () => Buffer.from('') }, cacheDir: path.join(dir, 'cache'), logsDir: path.join(dir, 'logs'), panel: async (asking) => (asked.push(asking), {}), licences: async () => [] });
  for (const arg of [undefined, null, {}, { reuseHashes: false }]) assert.equal((await api.call('panelFacts', arg)).ok, true, JSON.stringify(arg));
  assert.deepEqual(asked, Array(4).fill({ matter: null, reuseHashes: false }));
  asked.length = 0;
  assert.equal((await api.call('panelFacts', { reuseHashes: true })).ok, true);
  assert.deepEqual(asked, [{ matter: null, reuseHashes: true }]);
  asked.length = 0;
  for (const [arg, pattern] of [
    [{ reuseHashes: 'yes' }, /reuseHashes must be true or false/],
    [{ reuseHashes: 1 }, /reuseHashes must be true or false/],
    [{ pinPath: 'C:\\x' }, /has a part "pinPath"/],
    [{ reuseHashes: true, matter: 'C:\\x' }, /has a part "matter"/],
    ['reuse', /must be an object/],
    [[true], /must be an object/],
  ]) {
    const r = await api.call('panelFacts', arg);
    assert.equal(r.ok, false, JSON.stringify(arg));
    assert.match(r.error.message, pattern);
  }
  assert.deepEqual(asked, []);
});

// The Matter screen's profile (build issue 201, ruling 6): a read-only call. It gives what
// the engine holds, takes nothing, needs no matter, and reaches no other engine.
test('profile gives the profile as its engine holds it, takes no argument, needs no matter and reaches no other engine', async (t) => {
  const { api, seen, log } = setUp(t);
  const r = await api.call('profile');
  assert.deepEqual(r, { ok: true, value: { id: 'SYNTHETIC-PROFILE', name: 'A synthetic court, a synthetic filing system', sources: [{ name: 'Synthetic Practice Directions', address: 'pd.example.invalid', lastUpdated: '1 Jan 2026' }] } });
  assert.deepEqual(seen, [{ name: 'profile', args: [] }]);
  for (const arg of [{ matter: 'C:\\x' }, { id: 'STATE-CIVIL-EFS' }, 'STATE-CIVIL-EFS', ['STATE-CIVIL-EFS']]) {
    const refused = await api.call('profile', arg);
    assert.equal(refused.ok, false, JSON.stringify(arg));
    assert.match(refused.error.message, /takes nothing/);
  }
  assert.equal(seen.length, 1);
  assert.deepEqual(log().map((l) => [l.call, l.ok]), [['profile', true], ...Array(4).fill(['profile', false])]);
});

test("with the app's own engines, profile names STATE-CIVIL-EFS, the State Courts civil list and the two pages its rules were read from with their dates, and it writes nothing in the open matter", async (t) => {
  const dir = tempDir(t);
  const matter = path.join(dir, 'root', 'Matter 1');
  fs.mkdirSync(matter, { recursive: true });
  const api = createApi({ dialog: { chooseFolder: async () => matter, chooseFiles: async () => [] }, renderer: { render: async () => Buffer.from('') }, cacheDir: path.join(dir, 'cache'), logsDir: path.join(dir, 'logs'), panel: async () => ({}), licences: async () => [] });
  const expected = {
    id: 'STATE-CIVIL-EFS',
    name: 'State Courts civil list, Electronic Filing Service',
    sources: [
      { name: 'State Courts Practice Directions 2021', address: 'epd2021-statecourts.judiciary.gov.sg', lastUpdated: '15 July 2026' },
      { name: 'Digest 1 of the Rules of Court 2021, Judiciary', address: 'www.judiciary.gov.sg/civil/new-rules-of-court-2021/digest-1', lastUpdated: '25 June 2026' },
    ],
  };
  // Before a matter is open, and after: the same, and the matter folder stays empty.
  assert.deepEqual(await api.call('profile'), { ok: true, value: expected });
  assert.equal((await api.call('chooseMatter')).ok, true);
  assert.deepEqual(await api.call('profile'), { ok: true, value: expected });
  assert.deepEqual(fs.readdirSync(matter), []);
  assert.equal(fs.existsSync(path.join(dir, 'cache')), false);
  // Every read the Matter screen makes of the open matter leaves its folder as it
  // was (ruling 6), so the screen can say that choosing a folder changes nothing in it.
  for (const name of ['openMatter', 'openUsers', 'readDeadlines', 'panelFacts', 'profile']) assert.equal((await api.call(name)).ok, true, name);
  assert.deepEqual(fs.readdirSync(matter), []);
  // What the call gives is a copy: a change to it does not reach the engine's own table.
  const got = (await api.call('profile')).value;
  got.sources[0].lastUpdated = 'changed';
  got.sources.pop();
  assert.deepEqual(await api.call('profile'), { ok: true, value: expected });
});

// The bundle screen's order (ruled on build issue 30, R1 and S1): proposeOrder runs the
// bundle engine's own index order on the form's documents and gives their ids in
// that order, each with its section's heading as the engine names it, or none.
// It reads no file and records nothing, so it needs no matter.
test("proposeOrder gives the ids of the documents in the bundle engine's index order, each with its section's heading, and needs no matter", async (t) => {
  const { api, seen } = setUp(t);
  const input = { bundle: 'disputed', documents: [{ id: 1, date: '2026-03-02', party: 'Claimant' }, { id: 7, date: '2026-01-05', party: 'Defendant' }, { id: 3, authenticityDisputedBy: 'Defendant' }] };
  assert.deepEqual(await api.call('proposeOrder', input), {
    ok: true,
    value: {
      order: [
        { id: 3, section: 'A heading' },
        { id: 7, section: null },
        { id: 1, section: null },
      ],
    },
  });
  assert.deepEqual(seen, [{ name: 'indexOrder', args: [input] }]);
  assert.deepEqual(await api.call('proposeOrder', { bundle: 'agreed', documents: [] }), { ok: true, value: { order: [] } });
});

test("proposeOrder's argument is checked: the bundle and each document's id, date, party and authenticity mark only, so no path, no description and no order reach the engine", async (t) => {
  const { api, inside, seen } = setUp(t);
  const one = (d) => ({ bundle: 'agreed', documents: [{ id: 1, ...d }] });
  for (const [arg, pattern] of [
    [undefined, /must be an object/],
    [[{ date: '2026-03-02' }], /must be an object/],
    [{ documents: [] }, /bundle is missing/],
    [{ bundle: 'agreed' }, /documents is missing/],
    [{ bundle: 'other', documents: [] }, /bundle must be one of "agreed", "disputed"/],
    [{ bundle: 'agreed', documents: 'all' }, /documents must be a list of 0 to 5000 items/],
    [{ bundle: 'agreed', documents: Array.from({ length: 5001 }, (_, i) => ({ id: i + 1 })) }, /documents must be a list of 0 to 5000 items, and it has 5001/],
    [one({ file: inside }), /documents\[0\] has a part "file" this call does not take/],
    [one({ description: 'Letter' }), /has a part "description"/],
    [one({ originalCopy: 'Copy' }), /has a part "originalCopy"/],
    [{ bundle: 'agreed', documents: [{ date: '2026-03-02' }] }, /documents\[0\]\.id is missing/],
    [one({ id: 0 }), /documents\[0\]\.id must be a whole number from 1 to 100000, not 0/],
    [one({ id: '2' }), /documents\[0\]\.id must be a whole number/],
    [one({ date: 20260302 }), /documents\[0\]\.date must be text/],
    [one({ date: 'x'.repeat(41) }), /date must be text of up to 40 characters/],
    [one({ party: 'x'.repeat(41) }), /party must be text of up to 40 characters/],
    [one({ authenticityDisputedBy: 7 }), /authenticityDisputedBy must be text/],
    [{ bundle: 'agreed', documents: [], order: [1] }, /has a part "order" this call does not take/],
  ]) {
    const r = await api.call('proposeOrder', arg);
    assert.equal(r.ok, false, JSON.stringify(arg));
    assert.equal(r.error.code, 'argument', `${JSON.stringify(arg)}: ${r.error.message}`);
    assert.match(r.error.message, pattern);
  }
  assert.deepEqual(seen, []);
});

test('an unknown call name is refused and reaches no engine', async (t) => {
  const { api, seen } = setUp(t);
  await api.call('chooseMatter');
  for (const name of ['deleteMatter', 'constructor', '__proto__', 'toString', 'hasOwnProperty', '', 7, null, undefined, 'buildbundle']) {
    const r = await api.call(name, {});
    assert.equal(r.ok, false, String(name));
    assert.equal(r.error.code, 'call', String(name));
    assert.match(r.error.message, /^There is no call /);
  }
  assert.deepEqual(seen, []);
});

test('a path outside the matter folder, with "..", a UNC path or a device name is refused before the engine sees it', async (t) => {
  const { api, matter, inside, outside, seen } = setUp(t);
  await api.call('chooseMatter');
  const bad = [
    [outside, /is not in the matter folder and was not chosen/],
    [path.join(matter, 'sub') + `${path.sep}..${path.sep}letter.pdf`, /"\.\."/],
    ['\\\\server\\share\\Matter 1\\letter.pdf', /UNC/],
    [path.join(matter, 'CON'), /names a device/],
    [path.join(matter, 'lpt1.pdf'), /names a device/],
  ];
  for (const [name, make] of PATH_CALLS) {
    for (const [p, pattern] of bad) {
      const r = await api.call(name, make(p, inside));
      assert.equal(r.ok, false, `${name} ${p}`);
      assert.equal(r.error.code, 'path', `${name} ${p}: ${r.error.message}`);
      assert.match(r.error.message, pattern);
    }
  }
  assert.deepEqual(seen, [], 'an engine saw a refused path');
  // The same calls with the path in the matter folder reach the engine.
  for (const [name, make] of PATH_CALLS) assert.equal((await api.call(name, make(inside, inside))).ok, true, name);
  // A call that records an event reads the lock and the users first, for the
  // acting user (ruled on build issue 22, G2).
  assert.equal(seen.filter((s) => !['readDeadlines', 'openUsers'].includes(s.name)).length, PATH_CALLS.length);
});

test('a file chosen in the dialog is taken from outside the matter folder, and only that file', async (t) => {
  const { api, outside, dialog, seen, dir } = setUp(t);
  await api.call('chooseMatter');
  dialog.files = [outside];
  const chosen = await api.call('chooseFiles');
  assert.deepEqual(chosen, { ok: true, value: { files: [outside] } });
  assert.equal((await api.call('runCheck', { files: [outside], check: 'bundle' })).ok, true);
  const other = path.join(dir, 'other.pdf');
  fs.writeFileSync(other, 'x');
  assert.equal((await api.call('runCheck', { files: [other], check: 'bundle' })).error.code, 'path');
  assert.deepEqual(seen[0].args[0].files, [outside]);
});

test('a UNC or device file from the dialog is refused, and is not taken as chosen', async (t) => {
  const { api, dialog, seen } = setUp(t);
  await api.call('chooseMatter');
  for (const [file, pattern] of [
    ['\\\\server\\share\\letter.pdf', /Choose the file through a drive letter/],
    ['C:\\docs\\CON', /names a device/],
  ]) {
    dialog.files = [file];
    const r = await api.call('chooseFiles');
    assert.equal(r.ok, false, file);
    assert.equal(r.error.code, 'path');
    assert.match(r.error.message, pattern);
    assert.equal((await api.call('runCheck', { files: [file], check: 'bundle' })).error.code, 'path');
  }
  assert.deepEqual(seen, []);
});

test('opening another matter forgets the files chosen for the one before', async (t) => {
  const { api, outside, dialog, dir, seen } = setUp(t);
  await api.call('chooseMatter');
  dialog.files = [outside];
  await api.call('chooseFiles');
  const other = path.join(dir, 'root', 'Matter 2');
  fs.mkdirSync(other);
  dialog.folder = other;
  assert.equal((await api.call('chooseMatter')).value.matter, other);
  assert.equal((await api.call('runCheck', { files: [outside], check: 'bundle' })).error.code, 'path');
  // A dialog closed without a choice keeps the matter and its files.
  dialog.files = [outside];
  await api.call('chooseFiles');
  dialog.folder = null;
  await api.call('chooseMatter');
  assert.equal((await api.call('runCheck', { files: [outside], check: 'bundle' })).ok, true);
  assert.equal(seen.length, 1);
});

test('a dialog that is closed gives no files and no matter, and a UNC folder from the dialog is refused', async (t) => {
  const { api, dialog, seen } = setUp(t);
  dialog.folder = null;
  assert.deepEqual(await api.call('chooseMatter'), { ok: true, value: { matter: null } });
  dialog.files = null;
  assert.deepEqual(await api.call('chooseFiles'), { ok: true, value: { files: [] } });
  dialog.folder = '\\\\server\\share\\Matter 1';
  const r = await api.call('chooseMatter');
  assert.equal(r.error.code, 'path');
  assert.match(r.error.message, /drive letter/);
  assert.equal((await api.call('openMatter')).error.code, 'matter');
  assert.deepEqual(seen, []);
});

test('with no matter open, a call that needs one is refused before any engine', async (t) => {
  const { api, seen } = setUp(t);
  for (const [name, arg] of [
    ['openMatter'],
    ['openUsers'],
    ['readDeadlines'],
    ['recordMatterEvent', { event: { type: 'field.set', field: 'title', value: 'x' } }],
    ['buildBundle', bundleInput('C:\\x.pdf')],
    ['confirmDeadline', { proposal: 'p.json', row: 'TIME-SOC' }],
    ['addCalendarRow', CALENDAR_ROW],
    ['switchUser', { id: 'demo-lawyer' }],
  ]) {
    const r = await api.call(name, arg);
    assert.equal(r.error.code, 'matter', name);
    assert.equal(r.error.message, 'No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.');
  }
  assert.deepEqual(seen, []);
});

test('an argument with a part the call does not take, or of the wrong kind, is refused before any engine', async (t) => {
  const { api, inside, seen } = setUp(t);
  await api.call('chooseMatter');
  const cases = [
    ['buildBundle', { ...bundleInput(inside), matter: 'C:\\elsewhere' }, /has a part "matter" this call does not take/],
    ['buildBundle', { ...bundleInput(inside), outputDir: 'C:\\elsewhere' }, /has a part "outputDir"/],
    ['buildExhibitSet', { ...exhibitInput(inside), cacheDir: 'C:\\elsewhere' }, /has a part "cacheDir"/],
    ['buildExhibitSet', { ...exhibitInput(inside), user: 'someone' }, /has a part "user"/],
    ['runCheck', { files: [inside], check: 'bundle', matter: 'C:\\x' }, /has a part "matter"/],
    ['buildBundle', { ...bundleInput(inside), bundle: 'other' }, /bundle must be one of "agreed", "disputed"/],
    ['buildBundle', { ...bundleInput(inside), documents: 'all' }, /documents must be a list/],
    ['buildBundle', { ...bundleInput(inside), documents: [{ file: inside, description: 7 }] }, /documents\[0\]\.description must be text/],
    ['runCheck', { files: [], check: 'bundle' }, /files must be a list of 1 to/],
    ['runCheck', { files: [inside], check: 'bundle', filingDate: '1 May 2026' }, /filingDate must be a date as YYYY-MM-DD/],
    ['recordMatterEvent', { event: { type: 'user.set', account: 'x', name: 'y', role: 'lawyer' } }, /event\.type must be one of "field\.set", "mark\.assign", "mark\.resolve"/],
    ['recordMatterEvent', { event: { type: 'deadline.confirm', role: 'lawyer' } }, /event\.type must be one of/],
    ['recordMatterEvent', { event: { type: 'field.set', field: 'title', value: 'x', pc: 'OTHER-PC' } }, /has a part "pc"/],
    ['recordExtension', { proposal: 'p.json', row: 'TIME-SOC', days: 1.5 }, /days must be a whole number/],
    ['recordProposal', { input: { trigger: 'period', from: '2026-01-05', days: 7, calendar: [] } }, /has a part "calendar"/],
    ['recordProposal', { input: { trigger: 'made-up' } }, /input\.trigger must be one of/],
    // Build issue 115, R5: claimWhere is the statement of claim's, "in" or "out".
    ['recordProposal', { input: { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'out', claimWhere: 'abroad' } }, /input\.claimWhere must be one of "in", "out"/],
    ['recordProposal', { input: { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'out', claimWhere: null } }, /input\.claimWhere must be one of "in", "out"/],
    ['recordProposal', { input: { trigger: 'originating-application', served: { date: '2026-11-02', time: '10:00' }, where: 'out', claimWhere: 'in' } }, /has a part "claimWhere"/],
    // The calendar folder is the matter's root's, set here, so no path is taken.
    ['addCalendarRow', { ...CALENDAR_ROW, root: 'C:\\elsewhere' }, /has a part "root" this call does not take/],
    ['addCalendarRow', { ...CALENDAR_ROW, matter: 'C:\\elsewhere' }, /has a part "matter"/],
    ['addCalendarRow', { ...CALENDAR_ROW, user: 'someone' }, /has a part "user"/],
    ['addCalendarRow', { ...CALENDAR_ROW, date: '10 Nov 2026' }, /date must be a date as YYYY-MM-DD/],
    ['addCalendarRow', { ...CALENDAR_ROW, holiday: 7 }, /holiday must be text/],
    ['addCalendarRow', { ...CALENDAR_ROW, holiday: 'x'.repeat(201) }, /holiday must be text of up to 200/],
    ['addCalendarRow', { ...CALENDAR_ROW, source: 'x'.repeat(2001) }, /source must be text of up to 2000/],
    ['addCalendarRow', { date: '2026-11-10', holiday: 'x' }, /source is missing/],
    ['addCalendarRow', [CALENDAR_ROW], /must be an object/],
    ['openMatter', { matter: 'C:\\x' }, /takes nothing/],
    ['panelFacts', { pinPath: 'C:\\x' }, /has a part "pinPath" this call does not take/],
    ['buildBundle', 'not an object', /must be an object/],
    ['buildBundle', [bundleInput(inside)], /must be an object/],
  ];
  for (const [name, arg, pattern] of cases) {
    const r = await api.call(name, arg);
    assert.equal(r.ok, false, `${name}: ${JSON.stringify(arg)}`);
    assert.equal(r.error.code, 'argument', `${name}: ${r.error.message}`);
    assert.match(r.error.message, pattern);
  }
  assert.deepEqual(seen, []);
});

test('each call reaches its engine with the folders the main process sets', async (t) => {
  const { api, matter, inside, seen } = setUp(t);
  assert.deepEqual(await api.call('chooseMatter'), { ok: true, value: { matter } });
  const output = path.join(matter, 'court-bundler-output');
  const where = { matter, root: path.dirname(matter) };
  const r = await api.call('buildBundle', bundleInput(inside));
  assert.equal(r.ok, true);
  assert.equal(r.value.pageCount, 61);
  await api.call('buildExhibitSet', exhibitInput(inside));
  await api.call('runCheck', { files: [inside], check: 'affidavit', filingDate: '2026-11-03' });
  await api.call('openMatter');
  await api.call('recordMatterEvent', { event: { type: 'mark.assign', deponent: 'Test Alpha Kappa', exhibit: 'x', mark: 'TAK-1' } });
  await api.call('openUsers');
  await api.call('readDeadlines');
  await api.call('recordProposal', { input: { trigger: 'originating-claim', served: { date: '2026-10-05', time: '17:30' } } });
  await api.call('confirmDeadline', { proposal: 'p.json', row: 'TIME-SOC' });
  await api.call('directDeadline', { proposal: 'p.json', row: 'TIME-SOC', date: '2026-11-20' });
  await api.call('recordExtension', { proposal: 'p.json', row: 'TIME-SOC', days: 7 });
  assert.deepEqual(await api.call('addCalendarRow', CALENDAR_ROW), { ok: true, value: { file: 'r.json' } });
  const by = (name) => seen.find((s) => s.name === name).args;
  const cacheDir = by('openMatter')[1].cacheDir;
  assert.ok(cacheDir.endsWith('cache'));
  assert.deepEqual(by('buildBundle')[0], { ...bundleInput(inside), matter, outputDir: output });
  assert.equal(typeof by('buildBundle')[1].renderer.render, 'function');
  assert.deepEqual(by('buildExhibitSet')[0], { ...exhibitInput(inside), matter, cacheDir, outputDir: output, user: 'demo-staff' });
  assert.deepEqual(by('runCheck')[0], { files: [inside], check: 'affidavit', filingDate: '2026-11-03', matter });
  assert.deepEqual(by('openMatter'), [matter, { cacheDir }]);
  assert.deepEqual(by('recordMatterEvent'), [matter, { type: 'mark.assign', deponent: 'Test Alpha Kappa', exhibit: 'x', mark: 'TAK-1' }, { cacheDir, user: 'demo-staff' }]);
  assert.deepEqual(by('openUsers'), [path.dirname(matter), { cacheDir }]);
  assert.deepEqual(by('readDeadlines'), [matter, { root: path.dirname(matter) }]);
  // With no switch, in demo mode with the demo's users, each records as the
  // demo's staff user (ruled on build issue 22, G2).
  const as = { user: 'demo-staff' };
  assert.deepEqual(by('recordProposal'), [where, { trigger: 'originating-claim', served: { date: '2026-10-05', time: '17:30' } }, as]);
  // The statement of claim's claimWhere reaches the engine as given, and may be left out.
  for (const input of [
    { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'out', claimWhere: 'in' },
    { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '10:00' }, where: 'out' },
  ]) {
    assert.equal((await api.call('recordProposal', { input })).ok, true, JSON.stringify(input));
    assert.deepEqual(seen.filter((s) => s.name === 'recordProposal').pop().args, [where, input, as]);
  }
  assert.deepEqual(by('confirmDeadline'), [where, { proposal: 'p.json', row: 'TIME-SOC' }, as]);
  assert.deepEqual(by('directDeadline'), [where, { proposal: 'p.json', row: 'TIME-SOC' }, '2026-11-20', as]);
  assert.deepEqual(by('recordExtension'), [where, { proposal: 'p.json', row: 'TIME-SOC' }, 7, as]);
  assert.deepEqual(by('addCalendarRow'), [where, CALENDAR_ROW, as]);
});

test("an engine's refusal comes back with its code, message and rule ID, and nothing else of the error", async (t) => {
  const refusing = fakeEngines();
  refusing.engines.runCheck = async () => {
    const e = new Refusal('too-large', 'A page decodes past the cap (synthetic).', { ruleId: 'ST-LIMIT-SIZE', pages: [3] });
    e.secret = () => 'not cloneable';
    throw e;
  };
  refusing.engines.openMatter = async () => {
    throw Object.assign(new Error('EBUSY: resource busy (synthetic)'), { code: 'EBUSY' });
  };
  const { api, inside } = setUp(t, { engines: refusing.engines });
  await api.call('chooseMatter');
  const r = await api.call('runCheck', { files: [inside], check: 'bundle' });
  assert.deepEqual(r, { ok: false, error: { name: 'Refusal', code: 'too-large', message: 'A page decodes past the cap (synthetic).', ruleId: 'ST-LIMIT-SIZE', pages: [3] } });
  assert.deepEqual(await api.call('openMatter'), { ok: false, error: { name: 'Error', code: 'EBUSY', message: 'EBUSY: resource busy (synthetic)', ruleId: null } });
});

test('each call writes one line to the diagnostic log: its name, time, outcome, counts and rule IDs, with no path or name', async (t) => {
  const { api, inside, outside, log, matter } = setUp(t);
  await api.call('chooseMatter');
  await api.call('buildBundle', bundleInput(inside));
  await api.call('buildExhibitSet', exhibitInput(inside));
  await api.call('runCheck', { files: [outside], check: 'bundle' });
  await api.call('nonsense');
  const lines = log();
  assert.deepEqual(
    lines.map((l) => [l.call, l.ok, l.code]),
    [
      ['chooseMatter', true, undefined],
      ['buildBundle', true, undefined],
      ['buildExhibitSet', true, undefined],
      ['runCheck', false, 'path'],
      ['unknown', false, 'call'],
    ],
  );
  for (const l of lines) assert.equal(typeof l.ms, 'number');
  assert.deepEqual(lines[1].counts, { pages: 61, checks: 1, warnings: 0 });
  assert.deepEqual(lines[2].counts, { pages: 40, exhibits: 1, checks: 0, warnings: 1 });
  assert.deepEqual(lines[2].ruleIds, ['ST-EXH-ORDER']);
  const text = JSON.stringify(lines);
  for (const s of [matter, path.basename(matter), 'letter', 'outside', 'Alpha', 'Kappa', 'TAK-1', 'Matter 1']) assert.ok(!text.includes(s), `the log holds ${s}`);
});

test("a calendar row's text reaches the diagnostic log neither when it is saved nor when it is refused", async (t) => {
  const refusing = fakeEngines();
  const { engines } = refusing;
  let n = 0;
  engines.addCalendarRow = async (where, row) => {
    n += 1;
    if (n === 2) throw new Refusal('role', `Only a lawyer can add a non-court day: ${row.holiday} from ${row.source}.`);
    return 'r.json';
  };
  const { api, log } = setUp(t, { engines });
  await api.call('chooseMatter');
  assert.equal((await api.call('addCalendarRow', CALENDAR_ROW)).ok, true);
  const r = await api.call('addCalendarRow', CALENDAR_ROW);
  assert.match(r.error.message, /Synthetic court closure/);
  await api.call('addCalendarRow', { ...CALENDAR_ROW, root: 'C:\\elsewhere' });
  const lines = log();
  assert.deepEqual(
    lines.map((l) => [l.call, l.ok, l.code]),
    [
      ['chooseMatter', true, undefined],
      ['addCalendarRow', true, undefined],
      ['addCalendarRow', false, 'role'],
      ['addCalendarRow', false, 'argument'],
    ],
  );
  const text = JSON.stringify(lines);
  for (const s of ['Synthetic', 'closure', 'notice', '2026-11-10', 'elsewhere', 'r.json']) assert.ok(!text.includes(s), `the log holds ${s}`);
});

// The demo's acting user (ruled on build issue 22, D2): the main process holds it, the page
// asks for a switch with switchUser and a user ID from openUsers' list, and no
// other call takes a user.

// A valid argument of each call, to which a test adds a part of its own.
const VALID = (inside) => ({
  chooseMatter: undefined,
  chooseFiles: undefined,
  openMatter: undefined,
  recordMatterEvent: { event: { type: 'field.set', field: 'title', value: 'x' } },
  openUsers: undefined,
  switchUser: { id: 'demo-lawyer' },
  buildBundle: bundleInput(inside),
  proposeOrder: { bundle: 'agreed', documents: [{ id: 1, date: '2026-03-02' }] },
  buildExhibitSet: exhibitInput(inside),
  runCheck: { files: [inside], check: 'bundle' },
  showBuild: { build: 'b1' },
  readDeadlines: undefined,
  recordProposal: { input: { trigger: 'period', from: '2026-12-10', days: 3 } },
  confirmDeadline: { proposal: 'p.json', row: 'TIME-SHORT' },
  directDeadline: { proposal: 'p.json', row: 'TIME-SHORT', date: '2026-12-14' },
  recordExtension: { proposal: 'p.json', row: 'TIME-SHORT', days: 7 },
  addCalendarRow: CALENDAR_ROW,
  panelFacts: undefined,
  licences: undefined,
  profile: undefined,
});

test('switchUser refuses a malformed user ID as an argument and an unknown one by name, and the acting user stays as it was', async (t) => {
  const { api, seen } = setUp(t);
  await api.call('chooseMatter');
  for (const [arg, pattern] of [
    [undefined, /must be an object/],
    [null, /must be an object/],
    ['demo-lawyer', /must be an object/],
    [['demo-lawyer'], /must be an object/],
    [{}, /id is missing/],
    [{ id: 7 }, /id must be text/],
    [{ id: ['demo-lawyer'] }, /id must be text/],
    [{ id: { account: 'demo-lawyer' } }, /id must be text/],
    [{ id: 'x'.repeat(201) }, /id must be text of up to 200/],
    [{ id: 'demo-lawyer', role: 'lawyer' }, /has a part "role" this call does not take/],
    [{ id: 'demo-lawyer', user: 'demo-staff' }, /has a part "user"/],
  ]) {
    const r = await api.call('switchUser', arg);
    assert.equal(r.ok, false, JSON.stringify(arg));
    assert.equal(r.error.code, 'argument', `${JSON.stringify(arg)}: ${r.error.message}`);
    assert.match(r.error.message, pattern);
  }
  // Each of these is text, but no user's ID. A name, an account in another case
  // or with a space, and a key every object has, are not IDs.
  for (const id of ['nobody', '', 'Synthetic Lawyer One', 'Demo-Lawyer', 'demo-lawyer ', '__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const r = await api.call('switchUser', { id });
    assert.equal(r.ok, false, id);
    assert.equal(r.error.code, 'unknown-user', `${id}: ${r.error.message}`);
    assert.match(r.error.message, /is not one of the firm's users, so the acting user stays as it was\. Choose a user from the list\.$/);
  }
  // The refusals leave the default, the demo's staff user (ruled on build issue 22, G2).
  assert.deepEqual((await api.call('openUsers')).value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  assert.equal(api.state.acting.id, 'demo-staff');
  assert.deepEqual(await api.call('switchUser', { id: 'demo-staff' }), { ok: true, value: { acting: { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' } } });
  assert.equal((await api.call('switchUser', { id: 'nobody' })).error.code, 'unknown-user');
  assert.deepEqual((await api.call('openUsers')).value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  // No event was written for a switch, and no call but the reads reached an engine.
  assert.deepEqual([...new Set(seen.map((s) => s.name))].sort(), ['currentUser', 'openUsers', 'readDeadlines']);
});

test('no call but switchUser takes a user: a part named user, at the top or inside an event, is refused before any engine', async (t) => {
  const { api, inside, seen } = setUp(t);
  await api.call('chooseMatter');
  for (const [name, arg] of Object.entries(VALID(inside))) {
    const r = await api.call(name, { ...(arg || {}), user: 'demo-staff' });
    assert.equal(r.ok, false, name);
    assert.equal(r.error.code, 'argument', `${name}: ${r.error.message}`);
    assert.match(r.error.message, /has a part "user" this call does not take|takes nothing/, name);
  }
  for (const [name, arg] of [
    ['recordMatterEvent', { event: { type: 'field.set', field: 'title', value: 'x', user: 'demo-staff' } }],
    ['recordMatterEvent', { event: { type: 'mark.assign', deponent: 'Test Alpha Kappa', exhibit: 'x', mark: 'TAK-1', user: 'demo-staff' } }],
    ['recordProposal', { input: { trigger: 'period', from: '2026-12-10', days: 3, user: 'demo-staff' } }],
  ]) {
    const r = await api.call(name, arg);
    assert.equal(r.error.code, 'argument', `${name}: ${r.error.message}`);
    assert.match(r.error.message, /has a part "user"/);
  }
  assert.deepEqual(seen, []);
  // The list above names every call.
  assert.deepEqual(Object.keys(VALID(inside)).sort(), [...CALL_NAMES].sort());
});

test('once a user is chosen, every call that records an event records it as that user, by the account the firm recorded', async (t) => {
  const { api, matter, inside, seen } = setUp(t);
  await api.call('chooseMatter');
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  const v = VALID(inside);
  for (const name of ['recordMatterEvent', 'buildExhibitSet', 'recordProposal', 'confirmDeadline', 'directDeadline', 'recordExtension', 'addCalendarRow']) {
    const r = await api.call(name, v[name]);
    assert.equal(r.ok, true, `${name}: ${JSON.stringify(r.error)}`);
  }
  const by = (name) => seen.find((s) => s.name === name).args;
  const where = { matter, root: path.dirname(matter) };
  const as = { user: 'Demo-Lawyer' };
  assert.deepEqual(by('recordMatterEvent')[2], { cacheDir: by('recordMatterEvent')[2].cacheDir, ...as });
  assert.equal(by('buildExhibitSet')[0].user, 'Demo-Lawyer');
  assert.deepEqual(by('recordProposal'), [where, v.recordProposal.input, as]);
  assert.deepEqual(by('confirmDeadline'), [where, v.confirmDeadline, as]);
  assert.deepEqual(by('directDeadline'), [where, { proposal: 'p.json', row: 'TIME-SHORT' }, '2026-12-14', as]);
  assert.deepEqual(by('recordExtension'), [where, { proposal: 'p.json', row: 'TIME-SHORT' }, 7, as]);
  assert.deepEqual(by('addCalendarRow'), [where, CALENDAR_ROW, as]);
});

test('the switch exists only in demo mode: with the live-use lock lifted it is refused, and a user chosen before acts no more', async (t) => {
  const { engines, seen } = fakeEngines();
  let lifted = false;
  engines.readDeadlines = async () => ({ proposals: [], lock: { lifted } });
  const { api, inside } = setUp(t, { engines });
  await api.call('chooseMatter');
  assert.equal((await api.call('switchUser', { id: 'demo-staff' })).ok, true);
  lifted = true;
  // A call that records an event is refused, the switch dropped, and nothing
  // recorded under the user chosen in demo mode.
  const r = await api.call('recordProposal', VALID(inside).recordProposal);
  assert.equal(r.error.code, 'demo-mode', r.error.message);
  assert.match(r.error.message, /live-use lock is lifted/);
  assert.equal(api.state.acting, null);
  assert.equal(seen.filter((s) => s.name === 'recordProposal').length, 0);
  const again = await api.call('switchUser', { id: 'demo-lawyer' });
  assert.equal(again.error.code, 'demo-mode');
  assert.equal(api.state.acting, null);
  // With no switch, a call records as the Windows user, as outside the demo.
  assert.equal((await api.call('recordProposal', VALID(inside).recordProposal)).ok, true);
  assert.deepEqual(seen.find((s) => s.name === 'recordProposal').args[2], {});
});

test("opening another matter forgets the user chosen, and acts as its default: the demo's staff user in demo mode, and no one with the lock lifted (ruled on build issue 22, G2)", async (t) => {
  const { engines } = fakeEngines();
  let lifted = false;
  engines.readDeadlines = async () => ({ proposals: [], lock: { lifted } });
  const { api, dialog, dir } = setUp(t, { engines });
  await api.call('chooseMatter');
  await api.call('switchUser', { id: 'demo-lawyer' });
  const other = path.join(dir, 'other root', 'Matter 2');
  fs.mkdirSync(other, { recursive: true });
  dialog.folder = other;
  await api.call('chooseMatter');
  assert.deepEqual((await api.call('openUsers')).value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  // Outside demo mode nothing changes: no user acts, and an event records the Windows user.
  lifted = true;
  await api.call('chooseMatter');
  assert.equal((await api.call('openUsers')).value.acting, null);
  assert.equal(api.state.acting, null);
});

// The user an event recorded, from the options its engine call was given.
const eventUser = (seen) => seen.filter((s) => s.name === 'recordMatterEvent').map((s) => s.args[2].user);
const EVENT_ARG = { event: { type: 'field.set', field: 'title', value: 'x' } };

test("two calls made at once while the acting user is read both act as the demo's staff user: the second waits for the first's read (review of build issue 22, F1)", async (t) => {
  const { engines, seen } = fakeEngines();
  const readDeadlines = engines.readDeadlines;
  engines.readDeadlines = async (...args) => {
    await new Promise((r) => setTimeout(r, 30));
    return readDeadlines(...args);
  };
  const { api } = setUp(t, { engines });
  await api.call('chooseMatter');
  const [users, event] = await Promise.all([api.call('openUsers'), api.call('recordMatterEvent', EVENT_ARG)]);
  assert.equal(users.ok, true, JSON.stringify(users.error));
  assert.equal(event.ok, true, JSON.stringify(event.error));
  assert.deepEqual(users.value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
  // The store records the Windows account for an event given no user.
  assert.deepEqual(eventUser(seen), ['demo-staff']);
});

test('a first read of the acting user that fails is tried again by the next call, which acts as the demo staff user (review of build issue 22, F1)', async (t) => {
  const { engines, seen } = fakeEngines();
  const openUsers = engines.openUsers;
  let fail = true;
  engines.openUsers = async (...args) => {
    if (fail) {
      fail = false;
      throw Object.assign(new Error('ENOTDIR: not a directory (synthetic)'), { code: 'ENOTDIR' });
    }
    return openUsers(...args);
  };
  const { api } = setUp(t, { engines });
  await api.call('chooseMatter');
  const first = await api.call('recordMatterEvent', EVENT_ARG);
  assert.equal(first.ok, false);
  assert.equal(first.error.code, 'ENOTDIR');
  assert.deepEqual(eventUser(seen), [], 'the failed call recorded an event');
  assert.equal((await api.call('recordMatterEvent', EVENT_ARG)).ok, true);
  assert.deepEqual(eventUser(seen), ['demo-staff']);
  assert.deepEqual((await api.call('openUsers')).value.acting, { id: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' });
});

test('a switch made while the default user is still being read stays the acting user once the read ends (review of build issue 22, F1)', async (t) => {
  const { engines, seen } = fakeEngines();
  const readDeadlines = engines.readDeadlines;
  let release;
  let first = true;
  engines.readDeadlines = async (...args) => {
    if (first) {
      first = false;
      await new Promise((r) => {
        release = r;
      });
    }
    return readDeadlines(...args);
  };
  const { api } = setUp(t, { engines });
  await api.call('chooseMatter');
  const pending = api.call('recordMatterEvent', EVENT_ARG);
  assert.equal((await api.call('switchUser', { id: 'demo-lawyer' })).ok, true);
  release();
  assert.equal((await pending).ok, true);
  assert.deepEqual((await api.call('openUsers')).value.acting, { id: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' });
  assert.deepEqual(eventUser(seen), ['Demo-Lawyer']);
});

test("a read of the acting user that ends after another matter is opened leaves that matter's user as its own: none, in a root with no demo staff user (re-check of build issue 22, R1)", async (t) => {
  const { engines, seen } = fakeEngines();
  const { api, dialog, dir } = setUp(t, { engines });
  const other = path.join(dir, 'other root', 'Matter 2');
  fs.mkdirSync(other, { recursive: true });
  // The first matter's read of the firm's users is held, so it ends with its
  // demo staff user after the other matter is open.
  const openUsers = engines.openUsers;
  let release;
  let reached;
  const held = new Promise((r) => {
    reached = r;
  });
  let first = true;
  engines.openUsers = async (root, ...rest) => {
    if (root === path.dirname(other)) return { state: { users: { 'demo-lawyer': USERS['demo-lawyer'] } }, cache: 'missing' };
    if (first) {
      first = false;
      await new Promise((r) => {
        release = r;
        reached();
      });
    }
    return openUsers(root, ...rest);
  };
  await api.call('chooseMatter');
  const pending = api.call('recordMatterEvent', EVENT_ARG);
  await held;
  dialog.folder = other;
  await api.call('chooseMatter');
  release();
  await pending;
  // The next event in the other matter records the Windows user, given no user.
  assert.equal((await api.call('recordMatterEvent', EVENT_ARG)).ok, true);
  assert.equal(eventUser(seen).at(-1), undefined);
  assert.equal(api.state.acting, null);
  assert.equal((await api.call('openUsers')).value.acting, null);
});

test("a build whose PDF the registry refuses for a reason other than not-built fails, and the error reaches the page (review of build issue 22, thin test)", async (t) => {
  const built = { add: () => { throw Object.assign(new Error('EACCES: permission denied (synthetic)'), { code: 'EACCES' }); }, clear: () => {}, entry: () => null, bytes: () => null };
  const { api, inside } = setUp(t, { built });
  await api.call('chooseMatter');
  const r = await api.call('buildBundle', bundleInput(inside));
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'EACCES');
  // A not-built refusal still gives the build with no ID.
  const notBuilt = { ...built, add: () => { throw new Refusal('not-built', 'synthetic'); } };
  const other = setUp(t, { built: notBuilt });
  await other.api.call('chooseMatter');
  const ok = await other.api.call('buildBundle', bundleInput(other.inside));
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.equal(ok.value.build, null);
});

test("the diagnostic log records the acting user's role and never a name or account", async (t) => {
  const { api, log, inside } = setUp(t);
  await api.call('chooseMatter');
  await api.call('recordProposal', VALID(inside).recordProposal);
  await api.call('switchUser', { id: 'demo-staff' });
  await api.call('recordProposal', VALID(inside).recordProposal);
  await api.call('switchUser', { id: 'demo-lawyer' });
  await api.call('confirmDeadline', VALID(inside).confirmDeadline);
  await api.call('switchUser', { id: 'nobody' });
  const lines = log();
  assert.deepEqual(
    lines.map((l) => [l.call, l.ok, l.code, l.role]),
    [
      ['chooseMatter', true, undefined, undefined],
      // Before a switch, the demo's staff user (ruled on build issue 22, G2).
      ['recordProposal', true, undefined, 'staff'],
      ['switchUser', true, undefined, 'staff'],
      ['recordProposal', true, undefined, 'staff'],
      ['switchUser', true, undefined, 'lawyer'],
      ['confirmDeadline', true, undefined, 'lawyer'],
      ['switchUser', false, 'unknown-user', 'lawyer'],
    ],
  );
  const text = JSON.stringify(lines);
  for (const s of ['Synthetic', 'Staff One', 'Lawyer One', 'demo-staff', 'demo-lawyer', 'Demo-Lawyer', 'nobody']) assert.ok(!text.includes(s), `the log holds ${s}`);
});
