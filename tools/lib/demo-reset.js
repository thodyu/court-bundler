'use strict';

// The demo reset of spec section 6. Before each run of the demo it empties the
// demo matter folder and makes the demo's fixtures in it again from the seed, each
// in <folder>/<name>/, so the demo builds from documents in the matter folder.
//
// It deletes only inside the folder it is given, and only a folder it made
// itself, which holds its marker file, or an empty one, so a real matter folder
// named by mistake is refused whole. The folder's path takes the checks a folder
// chosen in the app takes (app/main/paths.js): no "..", no UNC or device path. A
// link or junction inside the folder is removed itself and never followed out,
// and the folder itself may not be one.
//
// It also empties the firm calendar of the root beside the folder,
// <root>/.court-bundler/calendar/, so a row added in one run is gone in the next,
// but only when the root is the demo's own: one that holds the same marker file,
// which demo-reset writes only in a root it made itself. A root without it is
// never touched (ruled on build issue 22, F-D). In the demo's own root it also records the
// demo's two synthetic users, a staff user and a lawyer, whom the app's switch of
// the acting user names (ruled on build issue 22, D2), when the root's users folder holds
// nothing yet, so a reset never adds them twice. Only there, it also records the
// inputs each demo fixture is built from in the demo matter, as the staff user's
// field.set events, which the screens offer in their lists.

const fs = require('node:fs');
const path = require('node:path');
const store = require('../../engine/store');
const { checkFolder, insideOf } = require('../../app/main/paths');
const { generate, DEFAULT_SEED } = require('../../fixtures/lib/generate');
const { find } = require('../../fixtures/lib/registry');
const { hasPdftoppm } = require('../../fixtures/lib/scan');

const MARKER = 'court-bundler-demo-matter.txt';
const MARKER_TEXT = 'This folder is the Court Bundler demo matter. tools/demo-reset empties it and makes the demo fixtures in it again before each run. Put nothing else here.\n';
const ROOT_MARKER_TEXT = 'This folder is the Court Bundler demo root. tools/demo-reset empties its firm calendar, .court-bundler\\calendar\\, before each run. Put no real matter here.\n';

// The fixtures section 6 builds: moment 1's two bundles, moment 2's broken one,
// and moment 3's affidavit with a second by the same deponent.
const DEMO_FIXTURES = ['state-agreed', 'state-disputed', 'broken-state', 'aff-state-11', 'aff-state-10'];

const refuse = (message) => Object.assign(new Error(message), { code: 'refused' });

// The folder as a full path, if demo-reset may empty it: one that is not there
// yet, an empty one, or one that holds its marker file. Throws otherwise.
function checkDemoFolder(folder) {
  try {
    checkFolder(folder);
  } catch (error) {
    throw refuse(error.message);
  }
  const full = path.resolve(folder);
  if (path.dirname(full) === full) throw refuse(`${JSON.stringify(folder)} is a drive's root, not a demo matter folder.`);
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat) return full;
  if (stat.isSymbolicLink()) throw refuse(`${JSON.stringify(folder)} is a link or a junction. Give the demo matter folder itself.`);
  if (!stat.isDirectory()) throw refuse(`${JSON.stringify(folder)} is not a folder.`);
  const names = fs.readdirSync(full);
  const marker = fs.lstatSync(path.join(full, MARKER), { throwIfNoEntry: false });
  if (names.length && !(marker && marker.isFile())) {
    throw refuse(`${JSON.stringify(folder)} holds files and no ${MARKER}, so it is not a demo matter folder that demo-reset made. It empties only such a folder, or an empty one.`);
  }
  return full;
}

// The demo's users (ruled on build issue 22, D2). Synthetic, as every name in the demo is.
const DEMO_USERS = [
  { account: 'demo-staff', name: 'Synthetic Staff One', role: 'staff' },
  { account: 'demo-lawyer', name: 'Synthetic Lawyer One', role: 'lawyer' },
];

// The calendar folder of root, if demo-reset is to empty it: root holds the
// marker file. null for a root without it. Throws if the calendar folder, the
// users folder, or the .court-bundler folder above them, is a link, a junction
// or a file.
function demoCalendar(root) {
  const marker = fs.lstatSync(path.join(root, MARKER), { throwIfNoEntry: false });
  if (!(marker && marker.isFile())) return null;
  const parent = path.join(root, '.court-bundler');
  const calendar = path.join(parent, 'calendar');
  for (const p of [parent, calendar, store.usersDir(root)]) {
    const stat = fs.lstatSync(p, { throwIfNoEntry: false });
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw refuse(`${JSON.stringify(p)} is a link or a junction, or not a folder, so nothing was deleted.`);
  }
  return calendar;
}

// Records the demo's users in the demo's own root, if its users folder holds
// nothing, each event as the demo's staff user, so none records the Windows
// account (review of build issue 22, F2).
async function addDemoUsers(root, log) {
  const dir = store.usersDir(root);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) return;
  for (const user of DEMO_USERS) await store.recordUser(root, user, { user: DEMO_USERS[0].account });
  log(`recorded the demo's users in ${dir}`);
}

// The cover's details of a bundle fixture, from its manifest.
const detailsOf = (m) => ({ court: m.matter.court, caseNumber: m.matter.caseNumber, title: m.matter.title, filingParty: 'Claimant', firm: m.matter.firm });
const inFixture = (m, file) => `${m.name}/${file}`;

// The inputs each demo fixture is built from, as its screen takes them, by kind,
// each file's path from the matter folder with forward slashes.
const DEMO_INPUTS = {
  bundle: (m) => ({
    bundle: m.bundle,
    ...(m.scope ? { scope: m.scope } : {}),
    details: detailsOf(m),
    bundleDate: '2026-09-01',
    documents: m.documents.map((d) => ({
      file: inFixture(m, d.file),
      description: d.description,
      date: d.date,
      originalCopy: d.originalCopy,
      ...(d.party ? { party: d.party } : {}),
      ...(d.authenticityDisputedBy ? { authenticityDisputedBy: d.authenticityDisputedBy } : {}),
    })),
  }),
  check: (m) => ({ check: 'bundle', files: m.files.map((f) => inFixture(m, f.file)) }),
  exhibits: (m) => ({
    affidavit: m.name,
    deponent: m.deponent,
    oath: m.oath,
    date: m.date,
    body: { file: inFixture(m, m.body.file) },
    exhibits: m.exhibits.map((e) => ({ file: inFixture(m, e.file), nature: e.nature, reference: e.reference })),
  }),
};
const KIND_OF = { 'state-agreed': 'bundle', 'state-disputed': 'bundle', 'broken-state': 'check', 'aff-state-11': 'exhibits', 'aff-state-10': 'exhibits' };

// The deadline screen's two services of moment 4 (spec section 6): T4.2's at
// 17:30, and T4.5's, whose notice period ends on Christmas Day.
const DEMO_DEADLINES = [
  ['T4.2 statement of claim served in Singapore at 17:30', { trigger: 'statement-of-claim', served: { date: '2026-11-02', time: '17:30' }, where: 'in', claimWhere: 'in' }],
  ['T4.5 statement of claim served in Singapore on Fri 11 Dec 2026', { trigger: 'statement-of-claim', served: { date: '2026-12-11', time: '10:00' }, where: 'in', claimWhere: 'in' }],
];

// Records each demo fixture's inputs in the demo matter as a field.set event
// named input.<kind>.<fixture>, as the demo's staff user, so a screen offers them
// in its list and no one types 25 descriptions in the demo's minutes (ruled on
// build issue 22, the reading of cb-22d), and the deadline screen's two services as
// input.deadlines.<name>. The list only fills the screen's form.
async function recordInputs(matter, fixtures, log) {
  const as = { user: DEMO_USERS[0].account };
  for (const [name, value] of DEMO_DEADLINES) await store.recordMatterEvent(matter, { type: 'field.set', field: `input.deadlines.${name}`, value }, as);
  for (const f of fixtures) {
    const kind = KIND_OF[f.name];
    if (!kind) continue;
    await store.recordMatterEvent(matter, { type: 'field.set', field: `input.${kind}.${f.name}`, value: DEMO_INPUTS[kind](f.manifest) }, as);
    log(`recorded the inputs of ${f.name} in ${matter}`);
  }
}

// Deletes p, which must lie inside folder. A folder is emptied first, and a link
// or junction is removed itself, never followed.
function removeInside(folder, p) {
  if (!insideOf(folder, p)) throw new Error(`demo-reset will not delete ${JSON.stringify(p)}, which is not inside ${JSON.stringify(folder)}.`);
  const stat = fs.lstatSync(p);
  if (stat.isDirectory() && !stat.isSymbolicLink()) {
    for (const name of fs.readdirSync(p)) removeInside(folder, path.join(p, name));
    fs.rmdirSync(p);
    return;
  }
  fs.unlinkSync(p);
}

// Empties the demo matter folder, but its marker, and the demo root's calendar,
// and makes the fixtures in the folder.
async function demoReset({ folder, seed = DEFAULT_SEED, names = DEMO_FIXTURES, log = () => {} }) {
  const full = checkDemoFolder(folder);
  const root = path.dirname(full);
  const newRoot = !fs.existsSync(root);
  const calendar = newRoot ? null : demoCalendar(root);
  const fixtures = names.map(find);
  const needs = fixtures.filter((f) => f.poppler).map((f) => f.name);
  if (needs.length && !hasPdftoppm()) throw refuse(`${needs.join(', ')} needs Poppler's pdftoppm on the PATH, so the folder was left as it was.`);
  fs.mkdirSync(full, { recursive: true });
  if (newRoot) fs.writeFileSync(path.join(root, MARKER), ROOT_MARKER_TEXT);
  for (const name of fs.readdirSync(full)) if (name !== MARKER) removeInside(full, path.join(full, name));
  fs.writeFileSync(path.join(full, MARKER), MARKER_TEXT);
  log(`emptied ${full}`);
  if (calendar && fs.existsSync(calendar)) {
    for (const name of fs.readdirSync(calendar)) removeInside(calendar, path.join(calendar, name));
    log(`emptied ${calendar}`);
  }
  const own = newRoot || calendar !== null;
  if (own) await addDemoUsers(root, log);
  await generate({ seed, out: full, names: fixtures.map((f) => f.name), log });
  if (own) await recordInputs(full, fixtures, log);
}

module.exports = { MARKER, DEMO_FIXTURES, DEMO_USERS, checkDemoFolder, removeInside, demoReset };
