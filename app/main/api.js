'use strict';

// The main side of the preload API (spec section 4.2): the renderer reaches the
// engines only through these calls. Each call names its argument's shape
// (args.js), and every argument is checked here before any engine sees it, its
// paths by the path guard (paths.js). The matter folder, the output folder, the
// cache folder and who writes an event are set here, never by the renderer.
//
//   chooseMatter       the matter folder, chosen in a dialog
//   chooseFiles        PDFs chosen in a dialog, which may then be outside the matter
//   openMatter         the matter's folded state, through the local cache
//   recordMatterEvent  a field, a mark or a mark's resolution, as an event
//   openUsers          the firm's users, the user at this PC and the acting user
//   switchUser         the demo's acting user, by a user ID from openUsers' list
//   buildBundle        engine/bundle/, the bundle of documents
//   proposeOrder       engine/bundle/, the index order it proposes for the
//                      documents, as their ids with their sections (ruled on
//                      build issue 30, R1 and S1)
//   buildExhibitSet    engine/exhibits/, an affidavit exhibit set
//   runCheck           engine/report/, the pre-filing check report
//   readDeadlines      engine/time/, the matter's deadlines and the firm's calendar
//   recordProposal, confirmDeadline, directDeadline, recordExtension
//                      engine/time/, each recorded as an event
//   addCalendarRow     engine/time/, a non-court day a lawyer adds, recorded as
//                      an event in the firm's calendar folder
//   showBuild          the PDF window (pdf-window.js), showing a file built in
//                      this run, by the ID its build, exhibit set or check gave
//   panelFacts         the data panel (panel.js), which the Matter screen's
//                      summary of this PC reads too. Only the Matter screen
//                      opened from the rail may ask for the kept file hashes,
//                      with { reuseHashes: true } (ruling 18 of build issue 201)
//   licences           the licences screen (licences.js)
//   profile            engine/profiles/, the one profile of the cut: its ID, the
//                      court and filing system it is for, and the pages its rules
//                      were read from with their dates, for the Matter screen
//                      (build issue 201, ruling 6)
//
// A call resolves with { ok: true, value } or { ok: false, error }, where error
// holds the refusal's name, code, message and rule ID and its other plain parts,
// so a screen can show it as the engine gave it. Each call writes one line to the
// diagnostic log (diag-log.js).
//
// The demo's acting user (ruled on build issue 22, D2). The main process holds it, one of the
// firm's users that openUsers gives, and the page names it only through
// switchUser, by its ID in that list. No other call takes a user. Each call that
// records an event records it as the acting user, by the account the firm
// recorded for them, as the event store records any user, and the diagnostic log
// takes only the role. A matter opened in demo mode, in a root whose users hold
// the demo's staff user (demo-reset records them), acts as that user until a
// switch, so no event in the demo matter records the Windows user (ruled on build issue 22,
// G2). With no user acting, an event records the Windows user.
// The switch exists only in demo mode: while the matter's live-use lock is on.
// Once it is lifted, the switch is refused, and a user chosen before is dropped
// at the next call that records an event, which is refused.

const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { Refusal } = require('../../engine/exhibits/refusal');
const { checkPath, checkFolder, chosenSet, OUTPUT } = require('./paths');
const { createDiagLog } = require('./diag-log');
const { createBuilt } = require('./pdf-window');

const noPdfWindow = async () => {
  throw new Error('there is no PDF window here');
};
const a = require('./args');

const DOCUMENT = a.object(
  { id: a.int({ min: 1, max: 100000 }), file: a.filePath, description: a.text(), date: a.text({ max: 40 }), originalCopy: a.text({ max: 40 }), party: a.text({ max: 40 }), authenticityDisputedBy: a.text({ max: 200 }) },
  { optional: ['id', 'date', 'originalCopy', 'party', 'authenticityDisputedBy'] },
);
const BUNDLE = a.object(
  {
    bundle: a.oneOf(['agreed', 'disputed']),
    settings: a.object({ cover: a.bool }, { optional: ['cover'] }),
    details: a.object({ court: a.text(), caseNumber: a.text(), title: a.text(), filingParty: a.text(), firm: a.text() }, { optional: ['court', 'caseNumber', 'title', 'filingParty', 'firm'] }),
    bundleDate: a.day,
    scope: a.text(),
    documents: a.list(DOCUMENT, { min: 1, max: 5000 }),
    order: a.list(a.int({ min: 1, max: 100000 }), { max: 5000 }),
    name: a.text({ max: 200 }),
  },
  { optional: ['settings', 'details', 'bundleDate', 'scope', 'order', 'name'] },
);
// What the bundle engine's index order reads: the bundle, and each document's
// id, date, party and authenticity mark.
const ORDER = a.object({
  bundle: a.oneOf(['agreed', 'disputed']),
  documents: a.list(a.object({ id: a.int({ min: 1, max: 100000 }), date: a.text({ max: 40 }), party: a.text({ max: 40 }), authenticityDisputedBy: a.text({ max: 200 }) }, { optional: ['date', 'party', 'authenticityDisputedBy'] }), { max: 5000 }),
});
const EXHIBIT_SET = a.object(
  {
    affidavit: a.text({ max: 200 }),
    deponent: a.text({ max: 200 }),
    initials: a.text({ max: 20 }),
    oath: a.oneOf(['sworn', 'affirmed']),
    date: a.nullable(a.day),
    body: a.object({ file: a.filePath, pageCount: a.int({ min: 1, max: 100000 }) }, { optional: ['file', 'pageCount'] }),
    exhibits: a.list(a.object({ file: a.filePath, nature: a.text(), reference: a.text() }, { optional: ['nature', 'reference'] }), { min: 1, max: 5000 }),
    settings: a.object({ contents: a.bool, sgd: a.bool }, { optional: ['contents', 'sgd'] }),
    name: a.text({ max: 200 }),
  },
  { optional: ['initials', 'date', 'settings', 'name'] },
);
const CHECK = a.object({ files: a.list(a.filePath, { min: 1, max: 100 }), check: a.oneOf(['bundle', 'affidavit']), filingDate: a.nullable(a.day) }, { optional: ['filingDate'] });

const MARK = a.text({ max: 40 });
const EVENT = a.object({
  event: a.tagged('type', {
    'field.set': a.object({ type: a.oneOf(['field.set']), field: a.text({ max: 200 }), value: a.json() }),
    'mark.assign': a.object({ type: a.oneOf(['mark.assign']), deponent: a.text({ max: 200 }), exhibit: a.text({ max: 2000 }), mark: MARK }),
    'mark.resolve': a.object({ type: a.oneOf(['mark.resolve']), deponent: a.text({ max: 200 }), mark: MARK, keep: a.text({ max: 2000 }), moves: a.list(a.object({ exhibit: a.text({ max: 2000 }), mark: MARK }), { min: 1, max: 5000 }) }),
  }),
});

const SERVED = a.object({ date: a.day, time: a.text({ max: 10 }) });
const WHERE = a.oneOf(['in', 'out']);
const PROPOSAL = a.object({
  input: a.tagged('trigger', {
    'originating-claim': a.object({ trigger: a.text(), served: SERVED }),
    // claimWhere: where the originating claim was served, which the notice follows (build issue 115, R5).
    'statement-of-claim': a.object({ trigger: a.text(), served: SERVED, where: WHERE, claimWhere: WHERE }, { optional: ['claimWhere'] }),
    'originating-application': a.object({ trigger: a.text(), served: SERVED, where: WHERE }),
    'special-date-hearing': a.object({ trigger: a.text(), hearing: a.day }),
    period: a.object({ trigger: a.text(), from: a.day, days: a.int({ min: 1, max: 3650 }) }),
  }),
});
const REF = { proposal: a.text({ max: 200 }), row: a.text({ max: 60 }) };
const ROW = a.object(REF);
const DIRECTED = a.object({ ...REF, date: a.day });
const EXTENSION = a.object({ ...REF, days: a.int({ min: 1, max: 14 }) });
const CALENDAR_ROW = a.object({ date: a.day, holiday: a.text({ max: 200 }), source: a.text() });
const USER_ID = a.object({ id: a.text({ max: 200 }) });
// panelFacts: nothing, or { reuseHashes }, which the Matter screen sets when it
// is opened from the rail (ruling 18 of build issue 201). Left out, it is false.
const FACTS_ARG = a.object({ reuseHashes: a.bool }, { optional: ['reuseHashes'] });
const FACTS = (v, where, ctx) => {
  const { reuseHashes = false } = v === undefined || v === null ? {} : FACTS_ARG(v, where, ctx);
  return { reuseHashes };
};
const BUILD = a.object({ build: a.text({ max: 40 }) });

// A build's result with its PDF's ID for the PDF window (ruled on build issue 22, D1), or
// null when its PDF is not in the matter's output folder, so the page can name
// the build and never a path.
function withBuild(s, value, pdfOf) {
  let build = null;
  try {
    build = s.built.add(pdfOf(value), s.matter);
  } catch (error) {
    if (error.code !== 'not-built') throw error;
  }
  return { ...value, build };
}

// The acting user as the page is given it: the ID, the name and the role.
const actingOf = (id, entry) => ({ id, name: entry.name, role: entry.role });

// The demo's staff user, by its ID in the firm's users, which demo-reset records.
const DEMO_STAFF = 'demo-staff';

// The acting user, read once a matter is open and none is set yet (s.acting
// undefined): the demo's staff user in demo mode, when the firm's users hold
// them, and otherwise no one (null). openUsers and each call that records an
// event read it first. The read pending is kept in s.actingRead, so a second
// call waits for the first's, and a read that fails is tried again by the next
// call (review of build issue 22, F1). A read that ends after a switch or another matter's
// open leaves the user as it is.
async function actingNow(s) {
  if (s.acting !== undefined) return;
  if (!s.actingRead) {
    const read = defaultActing(s).then(
      (acting) => {
        if (s.actingRead === read && s.acting === undefined) s.acting = acting;
      },
      (error) => {
        if (s.actingRead === read) s.actingRead = null;
        throw error;
      },
    );
    s.actingRead = read;
  }
  await s.actingRead;
}

async function defaultActing(s) {
  const { lock } = await s.engines.readDeadlines(s.matter, { root: s.where().root });
  if (lock && lock.lifted) return null;
  const { users } = (await s.engines.openUsers(path.dirname(s.matter), { cacheDir: s.cacheDir })).state;
  return Object.hasOwn(users, DEMO_STAFF) ? { id: DEMO_STAFF, account: users[DEMO_STAFF].account, role: users[DEMO_STAFF].role } : null;
}

// Refuses the call outside demo mode, dropping the acting user.
async function demoMode(s) {
  const { lock } = await s.engines.readDeadlines(s.matter, { root: s.where().root });
  if (lock && lock.lifted) {
    s.acting = null;
    throw new Refusal('demo-mode', "The live-use lock is lifted for this matter, so the demo's switch of the acting user is off, and each event records the Windows user.");
  }
}

const ruleIdsOf = (lines) => (Array.isArray(lines) ? lines.map((l) => l && l.ruleId) : []);
const len = (x) => (Array.isArray(x) ? x.length : undefined);

// Each call: its argument's shape, whether it needs an open matter, whether it
// records an event as the acting user, what it does with the state s and the
// checked argument, and what the diagnostic log takes from its result. s.as()
// gives the store's options for the acting user: { user } or none.
const CALLS = {
  chooseMatter: {
    shape: a.nothing,
    run: async (s) => {
      const folder = await s.dialog.chooseFolder();
      if (!folder) return { matter: null };
      s.matter = checkFolder(folder);
      // Files chosen, the user acting and the files built for the matter before
      // are not this one's.
      s.chosen = chosenSet();
      s.acting = undefined;
      s.actingRead = null;
      s.built.clear();
      return { matter: s.matter };
    },
  },
  chooseFiles: {
    shape: a.nothing,
    run: async (s) => {
      const files = (await s.dialog.chooseFiles()) || [];
      for (const f of files) checkFolder(f, 'file');
      for (const f of files) s.chosen.add(f);
      return { files };
    },
    counts: (r) => ({ files: r.files.length }),
  },
  openMatter: { shape: a.nothing, matter: true, run: (s) => s.engines.openMatter(s.matter, { cacheDir: s.cacheDir }) },
  recordMatterEvent: { shape: EVENT, matter: true, acting: true, run: async (s, { event }) => ({ file: await s.engines.recordMatterEvent(s.matter, event, { cacheDir: s.cacheDir, ...s.as() }) }) },
  openUsers: {
    shape: a.nothing,
    matter: true,
    run: async (s) => {
      await actingNow(s);
      const opened = await s.engines.openUsers(path.dirname(s.matter), { cacheDir: s.cacheDir });
      const { users } = opened.state;
      const acting = s.acting && Object.hasOwn(users, s.acting.id) ? actingOf(s.acting.id, users[s.acting.id]) : null;
      return { ...opened, current: s.engines.currentUser(opened.state), acting };
    },
  },
  switchUser: {
    shape: USER_ID,
    matter: true,
    run: async (s, { id }) => {
      await demoMode(s);
      const { users } = (await s.engines.openUsers(path.dirname(s.matter), { cacheDir: s.cacheDir })).state;
      if (!Object.hasOwn(users, id)) throw new Refusal('unknown-user', `${JSON.stringify(id)} is not one of the firm's users, so the acting user stays as it was. Choose a user from the list.`);
      s.acting = { id, account: users[id].account, role: users[id].role };
      return { acting: actingOf(id, users[id]) };
    },
  },
  buildBundle: {
    shape: BUNDLE,
    matter: true,
    run: async (s, input) => withBuild(s, await s.engines.buildBundle({ ...input, matter: s.matter, outputDir: path.join(s.matter, OUTPUT) }, { renderer: s.renderer }), (r) => r.files.pdf),
    counts: (r) => ({ pages: r.pageCount, checks: len(r.checks), warnings: len(r.warnings) }),
    ruleIds: (r) => ruleIdsOf(r.warnings),
  },
  // Reads no file and records nothing, so it needs no matter. Each id goes back
  // as the number buildBundle's order takes, with its section's heading as the
  // engine names it, or null (ruled on build issue 30, S1).
  proposeOrder: {
    shape: ORDER,
    run: async (s, input) => ({ order: (await s.engines.indexOrder(input)).map((d) => ({ id: Number(d.id), section: d.section })) }),
  },
  buildExhibitSet: {
    shape: EXHIBIT_SET,
    matter: true,
    acting: true,
    run: async (s, input) => withBuild(s, await s.engines.buildExhibitSet({ ...input, matter: s.matter, cacheDir: s.cacheDir, outputDir: path.join(s.matter, OUTPUT), ...s.as() }), (r) => r.files.pdf),
    counts: (r) => ({ pages: r.pageCount, exhibits: len(r.marks), checks: len(r.checks), warnings: len(r.warnings) }),
    ruleIds: (r) => ruleIdsOf(r.warnings),
  },
  runCheck: {
    shape: CHECK,
    matter: true,
    run: async (s, input) => withBuild(s, await s.engines.runCheck({ ...input, matter: s.matter }, { renderer: s.renderer }), (r) => r.outputs.pdf),
    counts: (r) => ({ lines: len(r.lines), ...(r.counts || {}) }),
    ruleIds: (r) => ruleIdsOf(Array.isArray(r.lines) ? r.lines.filter((l) => l && l.status !== 'pass') : []),
  },
  showBuild: {
    shape: BUILD,
    matter: true,
    run: async (s, { build }) => {
      const entry = s.built.entry(build);
      if (!entry) throw new Refusal('not-built', `Court Bundler built no such file in this run for this matter, so ${JSON.stringify(build)} is not shown. Build it again to show it.`);
      await s.showPdf(build, entry.name);
      return { build, name: entry.name };
    },
  },
  readDeadlines: { shape: a.nothing, matter: true, run: (s) => s.engines.readDeadlines(s.matter, { root: s.where().root }), counts: (r) => ({ proposals: len(r.proposals) }) },
  recordProposal: { shape: PROPOSAL, matter: true, acting: true, run: (s, { input }) => s.engines.recordProposal(s.where(), input, s.as()), counts: (r) => ({ rows: len(r.result && r.result.rows) }) },
  confirmDeadline: { shape: ROW, matter: true, acting: true, run: async (s, ref) => ({ file: await s.engines.confirmDeadline(s.where(), ref, s.as()) }) },
  directDeadline: { shape: DIRECTED, matter: true, acting: true, run: async (s, { date, ...ref }) => ({ file: await s.engines.directDeadline(s.where(), ref, date, s.as()) }) },
  recordExtension: { shape: EXTENSION, matter: true, acting: true, run: async (s, { days, ...ref }) => ({ file: await s.engines.recordExtension(s.where(), ref, days, s.as()) }) },
  addCalendarRow: { shape: CALENDAR_ROW, matter: true, acting: true, run: async (s, row) => ({ file: await s.engines.addCalendarRow(s.where(), row, s.as()) }) },
  panelFacts: { shape: FACTS, run: (s, { reuseHashes }) => s.panel({ matter: s.matter, reuseHashes }) },
  licences: { shape: a.nothing, run: (s) => s.licences() },
  // Reads no file and records nothing, so it needs no matter (build issue 201, ruling 6).
  profile: { shape: a.nothing, run: async (s) => s.engines.profile() },
};

const CALL_NAMES = Object.freeze(Object.keys(CALLS));

function defaultEngines() {
  const bundle = require('../../engine/bundle');
  const exhibits = require('../../engine/exhibits');
  const report = require('../../engine/report');
  const store = require('../../engine/store');
  const time = require('../../engine/time');
  return {
    buildBundle: bundle.buildBundle,
    indexOrder: bundle.indexOrder,
    buildExhibitSet: exhibits.buildExhibitSet,
    runCheck: report.runCheck,
    openMatter: store.openMatter,
    recordMatterEvent: store.recordMatterEvent,
    openUsers: store.openUsers,
    currentUser: store.currentUser,
    readDeadlines: time.readDeadlines,
    recordProposal: time.recordProposal,
    confirmDeadline: time.confirmDeadline,
    directDeadline: time.directDeadline,
    recordExtension: time.recordExtension,
    addCalendarRow: time.addRow,
    profile: require('../../engine/profiles/state-civil-efs').facts,
  };
}

// The parts of an error a screen is given: its name, code, message and rule ID,
// and its other own parts that are plain data.
function plainError(error) {
  const e = error instanceof Error ? error : new Error(String(error));
  const out = { name: e.name, code: typeof e.code === 'string' ? e.code : 'error', message: e.message, ruleId: e.ruleId || null };
  if (e instanceof Refusal || e.name === 'Refusal') {
    for (const [k, v] of Object.entries(e)) {
      if (k in out) continue;
      try {
        const copy = JSON.stringify(v);
        if (copy !== undefined) out[k] = JSON.parse(copy);
      } catch {
        // not plain data
      }
    }
  }
  return out;
}

// deps: { engines, dialog: { chooseFolder, chooseFiles }, renderer, cacheDir,
// logsDir, panel({ matter, reuseHashes }), licences(), built (pdf-window.js's createBuilt,
// which protocol.js serves from), showPdf(id, name) (opens the PDF window) }.
function createApi({ engines = defaultEngines(), dialog, renderer, cacheDir, logsDir, panel, licences, built = createBuilt(), showPdf = noPdfWindow }) {
  const s = {
    engines,
    dialog,
    renderer,
    cacheDir,
    panel,
    licences,
    built,
    showPdf,
    matter: null,
    chosen: chosenSet(),
    // The demo's acting user: { id, account, role }, or null.
    acting: null,
    // The read of the acting user's default while it is pending, or done.
    actingRead: null,
    where: () => ({ matter: s.matter, root: path.dirname(s.matter) }),
    as: () => (s.acting ? { user: s.acting.account } : {}),
  };
  const log = createDiagLog(logsDir, { calls: CALL_NAMES });
  const ctx = { checkPath: (p) => checkPath(p, { matter: s.matter, chosen: s.chosen }) };

  async function call(name, arg) {
    const started = performance.now();
    const known = typeof name === 'string' && Object.hasOwn(CALLS, name);
    const spec = known ? CALLS[name] : null;
    let result;
    try {
      if (!known) throw new Refusal('call', `There is no call ${JSON.stringify(String(name))}.`);
      if (spec.matter && !s.matter) throw new Refusal('matter', 'No matter folder is open. Choose one with "Choose matter folder" on the Matter screen first.');
      const checked = spec.shape(arg, 'The argument', ctx);
      if (spec.acting) await actingNow(s);
      if (spec.acting && s.acting) await demoMode(s);
      const value = await spec.run(s, checked);
      result = { ok: true, value };
      const ms = performance.now() - started;
      log.record({ call: name, ms, ok: true, counts: spec.counts && spec.counts(value), ruleIds: spec.ruleIds && spec.ruleIds(value), role: s.acting ? s.acting.role : undefined });
    } catch (error) {
      result = { ok: false, error: plainError(error) };
      log.record({ call: known ? name : 'unknown', ms: performance.now() - started, ok: false, code: result.error.code, role: s.acting ? s.acting.role : undefined });
    }
    return result;
  }

  return { call, state: s };
}

module.exports = { createApi, CALL_NAMES, plainError };
