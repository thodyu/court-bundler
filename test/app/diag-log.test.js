'use strict';

// The diagnostic log (app/main/diag-log.js, spec T5.5 and section 4.7): counts,
// rule IDs, timings, error codes and the acting user's role only. A line takes
// only parts from fixed
// lists, so a file name or a person's name cannot enter it, and a run of the
// real engines on fixtures leaves none of the fixtures' names in it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDiagLog, lineOf, KNOWN_CODES, RULE_IDS, COUNT_KEYS } = require('../../app/main/diag-log');
const { createApi } = require('../../app/main/api');
const h = require('../bundle/helpers');
const { testRenderer } = require('../bundle/renderer');
const { reportRenderer } = require('../report/renderer');
const { tempDir } = require('../tools/helpers');

const root = path.join(__dirname, '..', '..');
const CALLS = ['buildBundle', 'runCheck'];

test('a line keeps the call, its time, its outcome, known counts, known rule IDs and a known code, and nothing else', () => {
  const line = lineOf({ call: 'buildBundle', ms: 1234.5678, ok: false, code: 'too-large', counts: { pages: 61, checks: 3 }, ruleIds: ['ST-PAGE', 'ST-LIMIT-SIZE'], at: new Date('2026-10-22T01:02:03.004Z') }, CALLS);
  assert.deepEqual(line, { t: '2026-10-22T01:02:03.004Z', call: 'buildBundle', ms: 1234.6, ok: false, code: 'too-large', counts: { pages: 61, checks: 3 }, ruleIds: ['ST-PAGE', 'ST-LIMIT-SIZE'] });
});

test('a name, a path or any text outside the fixed lists never enters a line', () => {
  const at = new Date('2026-10-22T00:00:00.000Z');
  const line = lineOf(
    {
      call: 'Alpha Synthetic Pte Ltd',
      ms: 'C:\\matters\\letter.pdf',
      ok: 'yes',
      code: 'Test Alpha Kappa',
      counts: { pages: 'Test Alpha Kappa', 'C:\\x.pdf': 3, exhibits: -1, checks: 2.5, warnings: 2, files: Number.MAX_SAFE_INTEGER + 2 },
      ruleIds: ['TAK-1', 'ST-PAGE', 'Letter from Alpha Synthetic Pte Ltd', 7, 'st-page'],
      message: 'The file C:\\matters\\letter.pdf is unreadable',
      file: 'letter.pdf',
      at,
    },
    CALLS,
  );
  assert.deepEqual(line, { t: '2026-10-22T00:00:00.000Z', call: 'other', ms: null, ok: false, code: 'other', counts: { warnings: 2 }, ruleIds: ['ST-PAGE'], otherRuleIds: 4 });
});

test("a line keeps the acting user's role, lawyer or staff, and any other text as other (ruled on build issue 22, D2)", () => {
  const role = (r) => lineOf({ call: 'runCheck', ms: 1, ok: true, role: r }, CALLS).role;
  assert.equal(role('lawyer'), 'lawyer');
  assert.equal(role('staff'), 'staff');
  assert.equal(role(undefined), undefined);
  for (const r of ['Synthetic Lawyer One', 'demo-lawyer', 'Lawyer', '', 7, null, { role: 'lawyer' }]) assert.equal(role(r), 'other', String(r));
});

test("a Node error's code is kept, and a code shaped like one but holding a name is not", () => {
  const code = (c) => lineOf({ call: 'runCheck', ms: 1, ok: false, code: c }, CALLS).code;
  for (const c of ['ENOENT', 'EBUSY', 'EACCES', 'ERR_INVALID_ARG_TYPE', 'path', 'argument', 'call', 'matter', 'mark-clash', 'error']) assert.equal(code(c), c);
  for (const c of ['ALPHA', 'EALPHASYNTHETICPTELTD', 'ERR_', 'ERR_ALPHA SYNTHETIC', 'Enoent', 'tak-1', 'letter.pdf', '']) assert.equal(code(c), 'other', c);
});

test('every refusal code the engines throw is on the list of known codes', () => {
  const found = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.js')) for (const m of fs.readFileSync(full, 'utf8').matchAll(/new Refusal\(\s*'([^']+)'/g)) found.add(m[1]);
    }
  };
  walk(path.join(root, 'engine'));
  walk(path.join(root, 'app'));
  assert.ok(found.size > 15, `only ${found.size} codes found`);
  assert.deepEqual([...found].filter((c) => !KNOWN_CODES.includes(c)), []);
});

test("the rule IDs are the profile's and the proposer's, and the counts are named ones", () => {
  const profile = require('../../engine/profiles/state-civil-efs');
  const time = require('../../engine/time');
  assert.deepEqual([...RULE_IDS].sort(), [...new Set([...Object.keys(profile.RULES), ...Object.keys(time.RULES)])].sort());
  for (const k of COUNT_KEYS) assert.match(k, /^[a-z][a-z ]*$/);
});

test('the log appends one JSON line per record to diagnostic.log in its folder', (t) => {
  const dir = path.join(tempDir(t), 'logs');
  const log = createDiagLog(dir, { calls: CALLS });
  log.record({ call: 'buildBundle', ms: 5, ok: true, counts: { pages: 2 } });
  log.record({ call: 'runCheck', ms: 7, ok: false, code: 'input' });
  const lines = fs.readFileSync(path.join(dir, 'diagnostic.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => [l.call, l.ok, l.code, l.counts]),
    [
      ['buildBundle', true, undefined, { pages: 2 }],
      ['runCheck', false, 'input', undefined],
    ],
  );
  assert.equal(log.file, path.join(dir, 'diagnostic.log'));
});

test('a log that cannot be written never stops a call', (t) => {
  const dir = tempDir(t);
  const blocker = path.join(dir, 'logs');
  fs.writeFileSync(blocker, 'a file where the folder should be');
  const log = createDiagLog(blocker, { calls: CALLS });
  assert.doesNotThrow(() => log.record({ call: 'runCheck', ms: 1, ok: true }));
});

// The plain-Node test renderers in place of printToPDF: the check report's for a
// report, the bundle's for the rest, as the app's one renderer takes both.
function bothRenderer() {
  const [bundle, report] = [testRenderer(), reportRenderer()];
  return { render: (job) => (job.kind === 'report' ? report : bundle).render(job) };
}

// Every name a fixture holds: its files, descriptions, parties, deponent, matter.
function namesOf(m) {
  const out = [m.matter.title, m.matter.claimant, m.matter.defendant, m.matter.firm, m.matter.caseNumber, m.deponent, m.body && m.body.file];
  for (const d of [...(m.documents || []), ...(m.exhibits || [])]) out.push(d.file, d.description, d.party, d.nature, d.reference, d.authenticityDisputedBy);
  return out.filter((s) => typeof s === 'string' && s.trim() !== '');
}

test('T5.5: after a bundle, an exhibit set and a check run on fixtures, the log holds none of their names', { skip: h.fixtureSkip('state-disputed') || h.fixtureSkip('aff-state-11') }, async (t) => {
  const disputed = h.fixture(t, 'state-disputed');
  const aff = h.fixture(t, 'aff-state-11');
  const md = h.manifest('state-disputed');
  const ma = h.manifest('aff-state-11');
  // Under a folder named as in the issue's worktree (build issue 176), whose word "pages" is
  // one of the log's count names, so a word of the path above the matter folder's
  // name taken as a leak fails this test on every run.
  const matter = path.join(tempDir(t), 'held-across-pages', 'Matter 1');
  fs.mkdirSync(matter, { recursive: true });
  const logsDir = path.join(path.dirname(matter), 'logs');
  const chosen = [];
  const api = createApi({
    dialog: { chooseFolder: async () => matter, chooseFiles: async () => chosen.splice(0) },
    renderer: bothRenderer(),
    cacheDir: path.join(path.dirname(matter), 'cache'),
    logsDir,
    panel: async () => ({}),
    licences: async () => [],
  });
  assert.equal((await api.call('chooseMatter')).ok, true);
  const inputs = h.inputsOf(disputed, md);
  chosen.push(...inputs.documents.map((d) => d.file));
  await api.call('chooseFiles');
  const built = await api.call('buildBundle', inputs);
  assert.equal(built.ok, true, JSON.stringify(built.error));
  chosen.push(path.join(aff, ma.body.file), ...ma.exhibits.map((e) => path.join(aff, e.file)));
  await api.call('chooseFiles');
  const set = await api.call('buildExhibitSet', {
    affidavit: 'First affidavit',
    deponent: ma.deponent,
    oath: ma.oath,
    date: ma.date,
    body: { file: path.join(aff, ma.body.file) },
    exhibits: ma.exhibits.map((e) => ({ file: path.join(aff, e.file), nature: e.nature, reference: e.reference })),
  });
  assert.equal(set.ok, true, JSON.stringify(set.error));
  const checked = await api.call('runCheck', { files: [built.value.files.pdf], check: 'bundle' });
  assert.equal(checked.ok, true, JSON.stringify(checked.error));
  // A refusal too: a file chosen twice.
  assert.equal((await api.call('runCheck', { files: [built.value.files.pdf, built.value.files.pdf], check: 'bundle' })).error.code, 'input');

  const text = fs.readFileSync(path.join(logsDir, 'diagnostic.log'), 'utf8');
  const lines = text.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => l.call),
    ['chooseMatter', 'chooseFiles', 'buildBundle', 'chooseFiles', 'buildExhibitSet', 'runCheck', 'runCheck'],
  );
  assert.ok(lines.find((l) => l.call === 'runCheck').ruleIds.length > 0, 'the check run logged no rule ID');
  const names = [...namesOf(md), ...namesOf(ma), path.basename(matter), 'TAK-'];
  for (const n of [matter, ...names]) assert.ok(!text.toLowerCase().includes(n.toLowerCase()), `the log holds ${JSON.stringify(n)}`);
  // Each word of four letters or more from those names, too, among the log's
  // values and the names of its counts. The words of the matter folder's path
  // above its own name are left out: they name where the run was made, not the
  // matter, and may hold a word the log uses (the matter folder is made under
  // "held-across-pages" above, as in a worktree of that name). A leak of the
  // matter folder's name is still caught: its whole path and its base name are
  // checked as text, and each word of its base name is checked here.
  const words = new Set(names.flatMap((n) => n.split(/[^A-Za-z]+/)).filter((w) => w.length > 3).map((w) => w.toLowerCase()));
  const values = lines.flatMap((l) => [...Object.values(l).filter((v) => typeof v === 'string'), ...Object.keys(l.counts || {}), ...(l.ruleIds || [])]);
  const logWords = new Set(values.join(' ').toLowerCase().split(/[^a-z]+/));
  assert.deepEqual([...words].filter((w) => logWords.has(w)), []);
});
