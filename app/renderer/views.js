'use strict';

// What each screen of the app's page shows, made from what a preload call gave:
// plain data that app.js writes as text, never as markup. A view shows what its
// engine returned and adds no rule of its own. The page loads this file as a
// script, and the tests load it in Node (test/app/views.test.js and
// test/app/screens.test.js). The Check report screen's form is made here, and
// what it shows of a run by its own file, check-report.js (build issue 202).
//
// A screen's result view is { build, facts, tables }. build is the PDF's ID for
// the PDF window, or null. facts are [term, value] pairs. tables are each
// { caption, columns, rows }, with every cell text.

(function views(exports) {
  // The lock's banner, which the demo-mode notice of the Deadlines screen shows
  // (spec F4, build issue 204), and who the app acts as (ruled on build issue 22, D2).
  // lock: readDeadlines' lock, or null with no matter open. acting: openUsers' or
  // switchUser's acting user, or null, when events record the Windows user.
  function bannerView({ matter, lock, acting }) {
    if (!matter) return { banner: null, acting: 'Open a matter folder to choose who the app acts as.' };
    if (lock && lock.lifted) return { banner: null, acting: 'The live-use lock is lifted, so the app acts as the Windows user.' };
    return {
      banner: lock ? lock.banner : null,
      acting: acting ? `Acting as ${acting.name} (${acting.role}).` : 'Acting as the Windows user: choose a user to propose or confirm a date.',
    };
  }

  // Who the app acts as, for the top bar, which every screen shows (build issue 204, ruling
  // 2): the acting user and role, or the Windows user. With no matter open no
  // event is recorded, so it says nothing. What a user is chosen for is the
  // deadlines' own, and the notice of the Deadlines screen says it.
  function actingText({ matter, lock, acting }) {
    if (!matter) return '';
    return acting && !(lock && lock.lifted) ? bannerView({ matter, lock, acting }).acting : 'Acting as the Windows user.';
  }

  // The firm's users, as openUsers folds them, for the switch: each by name with
  // their role, the acting one selected. When none of them is acting, the list
  // starts with the Windows user, selected, so it shows no user as acting who
  // is not (build issue 204, ruling 2). That option cannot be chosen, since no call
  // switches to the Windows user.
  function userOptions(users, acting) {
    const options = Object.entries(users)
      .map(([id, u]) => ({ value: id, text: `${u.name} (${u.role})`, selected: Boolean(acting && acting.id === id) }))
      .sort((x, y) => (x.text < y.text ? -1 : x.text > y.text ? 1 : 0));
    if (options.some((o) => o.selected)) return options;
    return [{ value: '', text: 'The Windows user', selected: true, disabled: true }, ...options];
  }

  // The message of a refused call, as the main process gives it.
  const refusalText = (error) => `${error.message}${error.ruleId ? ` (${error.ruleId})` : ''}`;

  // The inputs a screen offers in its list: the matter's fields, as openMatter
  // folds them, named input.<kind>.<name>, by name. demo-reset records them in
  // the demo matter. The list only fills the screen's form.
  function savedInputs(fields, kind) {
    const prefix = `input.${kind}.`;
    return Object.keys(fields || {})
      .filter((k) => k.startsWith(prefix))
      .sort()
      .map((k) => ({ field: k, name: k.slice(prefix.length), value: fields[k].value }));
  }

  // A saved input's file, given from the matter folder, as a full path in it. A
  // path that leaves the matter (a "." or ".." part, a drive, a UNC or rooted
  // path, an empty part) is refused here, before any call. The main process
  // checks every path again. The parts are joined with the separator the
  // matter's path uses: a backslash, unless it has only slashes, as a POSIX
  // path in the tests on Linux has.
  function inMatter(matter, file) {
    const parts = typeof file === 'string' ? file.split(/[\\/]/) : [];
    if (!parts.length || parts.some((p) => p === '' || p === '.' || p === '..' || p.includes(':'))) {
      throw new Error(`The saved input names ${JSON.stringify(file)}, which is not a path in the matter folder, so it is not used. Add the file with Add files instead.`);
    }
    const sep = /\//.test(matter) && !/\\/.test(matter) ? '/' : '\\';
    return [String(matter).replace(/[\\/]+$/, ''), ...parts].join(sep);
  }

  const fileName = (p) => String(p).split(/[\\/]/).pop();
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const text = (v) => (v === undefined || v === null ? '' : String(v));
  const pages = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;
  // An object without its empty parts, so the engine is sent only what was given.
  const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined));

  // A table of check lines as the engine gave them, each with its rule's
  // paragraph, quote and note.
  function checkTable(lines, caption) {
    return {
      caption,
      columns: ['Status', 'Rule ID', 'Paragraph', 'Detail', 'Quote', 'Note'],
      rows: lines.map((l) => [text(l.status), text(l.ruleId), text(l.paragraph), text(l.detail), text(l.quote), text(l.note)]),
    };
  }

  // The bundle screen (moment 1, spec F1). Its form holds the bundle, the cover
  // setting, the scope, the bundle date, the cover's details and a row per
  // document, each file a full path. A field of one bundle kind names it, and
  // the form shows it on that kind only (ruling 12).
  const DETAILS = [
    ['court', 'Court'],
    ['caseNumber', 'Case number'],
    ['title', 'Title of the action'],
    ['filingParty', 'Filing party'],
    ['firm', 'Firm'],
  ];
  const BUNDLE_DOCUMENT = [
    { key: 'description', label: 'Description', type: 'text' },
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'originalCopy', label: 'Original/Copy', type: 'select', options: ['', 'Original', 'Copy'] },
    { key: 'party', label: 'Party', type: 'select', options: ['', 'Claimant', 'Defendant'], kind: 'disputed' },
    { key: 'authenticityDisputedBy', label: 'Authenticity disputed by', type: 'text', kind: 'agreed' },
  ];
  const blankDocument = (file) => ({ file, ...Object.fromEntries(BUNDLE_DOCUMENT.map((f) => [f.key, ''])) });

  // The form from a saved bundle's inputs, or an empty one for null.
  function bundleForm(saved, matter) {
    const s = saved || {};
    const d = s.details || {};
    return {
      bundle: s.bundle || 'agreed',
      cover: !(s.settings && s.settings.cover === false),
      scope: text(s.scope),
      bundleDate: text(s.bundleDate),
      details: Object.fromEntries(DETAILS.map(([k]) => [k, text(d[k])])),
      documents: (s.documents || []).map((doc) => ({ ...blankDocument(inMatter(matter, doc.file)), ...Object.fromEntries(BUNDLE_DOCUMENT.map((f) => [f.key, text(doc[f.key])])) })),
    };
  }

  // The bundle screen's Order list (ruled on build issue 30, R1, R2 and S1). The page names
  // each document by its place in the form, from 1, in both calls. The order is
  // the one proposeOrder gives: the bundle engine's index order, each id with
  // its section's heading as the engine names it, or null.
  //
  // A row is sent the fields of its bundle's kind only. The form keeps a value
  // typed in the other kind's column, hidden, and the engine refuses a document
  // of an agreed bundle that has a party and one of a disputed bundle that has an
  // authenticity mark (review-220, R1).
  const ofKind = (kind, d) => Object.fromEntries(Object.entries(d).filter(([key]) => !BUNDLE_DOCUMENT.some((f) => f.key === key && f.kind && f.kind !== kind)));
  const placed = (form, pick) => form.documents.map((d, i) => ({ id: i + 1, ...given(pick(ofKind(form.bundle, d))) }));

  // buildBundle's argument from the form and the order the Order list shows,
  // whose ids are always sent, so the index follows the screen (R3).
  function bundleRequest(form, order) {
    return {
      bundle: form.bundle,
      settings: { cover: form.cover },
      ...given({ scope: form.scope, bundleDate: form.bundleDate }),
      details: given(form.details),
      documents: placed(form, (d) => d),
      order: order.map((r) => r.id),
    };
  }

  // proposeOrder's argument: what the engine's index order reads.
  const orderRequest = (form) => ({ bundle: form.bundle, documents: placed(form, (d) => ({ date: d.date, party: d.party, authenticityDisputedBy: d.authenticityDisputedBy })) });

  // Why the row at i of the order cannot move by -1 (up) or 1 (down), or null
  // when it can: it is first or last, or the next row is under another heading.
  function blocked(order, i, by) {
    const { id, section } = order[i];
    const next = order[i + by];
    if (!next) return by < 0 ? `Document ${id} is first, so it cannot move up.` : `Document ${id} is last, so it cannot move down.`;
    if (next.section !== section) return by < 0 ? `Document ${id} is the first of ${section}, so it cannot move up.` : `Document ${id} is the last of ${section}, so it cannot move down.`;
    return null;
  }

  // The list as shown: the rows under each heading in turn, each row with the
  // document's number and description, and why it cannot move up or down.
  function orderView(form, order) {
    const sections = [];
    order.forEach((r, i) => {
      if (!sections.length || sections[sections.length - 1].heading !== r.section) sections.push({ heading: r.section, rows: [] });
      const description = text((form.documents[r.id - 1] || {}).description);
      sections[sections.length - 1].rows.push({ id: r.id, text: description ? `Document ${r.id}: ${description}` : `Document ${r.id}`, up: blocked(order, i, -1), down: blocked(order, i, 1) });
    });
    return sections;
  }

  // The order after a move of one document up (by -1) or down (by 1), and the
  // status that says where it went, or why it did not move.
  function moveOrder(order, id, by) {
    const i = order.findIndex((r) => r.id === id);
    const why = blocked(order, i, by);
    if (why) return { order, status: why };
    const moved = order.slice();
    [moved[i], moved[i + by]] = [moved[i + by], moved[i]];
    return { order: moved, status: `Document ${id} is now ${i + by + 1} of ${order.length}.` };
  }

  // The status once a change to the bundle, its documents, their dates, parties
  // or authenticity marks has asked the engine again.
  const reproposedText = 'The order was proposed again.';

  // The bundle screen's order, as the latest proposal gave it and the moves
  // changed it, and the proposals and the build in sequence (review-30, F1).
  // propose and build are the preload's proposeOrder and buildBundle. Only the
  // latest proposal's answer is taken, so an answer that comes late never
  // replaces a newer order, and a refused proposal leaves no order.
  function bundleOrder({ propose, build }) {
    let latest = null;
    const ids = (order) => order.map((r) => r.id);
    const kept = {
      order: [],
      // The order as the engine last gave it, which a move changes in `order`.
      proposed: [],
      // Whether Move up and Move down have put the documents in another order
      // than the engine gave, which the form holds as a change (review-220, R2).
      moved: () => JSON.stringify(ids(kept.order)) !== JSON.stringify(ids(kept.proposed)),
      // No order, as the form has when it is filled and before the engine answers.
      empty() {
        kept.order = [];
        kept.proposed = [];
      },
      // Asks for the order of the form's documents. Gives the answer, or null
      // when a newer proposal was asked for before it came.
      ask(form) {
        const asked = propose(orderRequest(form));
        const answer = (async () => {
          const r = await asked;
          if (latest !== answer) return null;
          kept.order = r.ok ? r.value.order : [];
          kept.proposed = kept.order;
          return r;
        })();
        latest = answer;
        return answer;
      },
      // Builds once no newer proposal is pending, which may be asked for while
      // an earlier one is waited on, from the form as readForm reads it then.
      async build(readForm) {
        let ordering;
        do {
          ordering = latest;
          await ordering;
        } while (ordering !== latest);
        return build(bundleRequest(readForm(), kept.order));
      },
    };
    return kept;
  }

  // What buildBundle gave: the file, its cover and index as the build record
  // holds them, and the checks the build ran.
  function bundleView(r) {
    const rec = r.record;
    const facts = [
      ['File', fileName(r.files.pdf)],
      ['Form', r.form],
      ['Pages', String(r.pageCount)],
      ['Cover page', rec.settings.cover ? 'On, page 1' : 'Off'],
      ['Index', `From page ${rec.index.firstPage}, ${pages(rec.index.pageCount)}`],
      ...DETAILS.filter(([k]) => rec.details[k]).map(([k, term]) => [term, rec.details[k]]),
      ['Bundle date', text(rec.bundleDate)],
      ...(rec.scope ? [['Scope of agreement', rec.scope]] : []),
    ];
    const index = {
      caption: 'Index',
      columns: ['No.', 'Description', 'Original/Copy', 'Page', 'Party', 'Authenticity disputed by'],
      rows: rec.entries.map((e) => [String(e.no), e.description, text(e.originalCopy), String(e.startPage), text(e.party), text(e.authenticityDisputedBy)]),
    };
    return { build: r.build, facts, tables: [index, checkTable(r.checks, 'Checks run on the file as built')], notes: [] };
  }

  // The files the check screen takes from this run's builds: each bundle kind's
  // last build, in the order the kinds were first built. built: [{ kind, bundle,
  // pdf }], in build order. An exhibit set is not a bundle, so it is left out.
  function builtBundles(built) {
    const last = new Map();
    for (const b of built) if (b.kind === 'bundle') last.set(b.bundle, b.pdf);
    return [...last.values()];
  }

  // The status once the check screen's form holds those files.
  const builtText = (files) => (files.length ? `The form holds the last build of each bundle in this run, ${plural(files.length, 'file', 'files')}.` : 'No bundle has been built in this run. Build one on the Bundle screen first.');

  // The check report screen (moment 2, spec F3). Its form holds the kind of
  // check, the intended filing date and the files of the submission, in order.
  function checkForm(saved, matter) {
    const s = saved || {};
    return { check: s.check || 'bundle', filingDate: text(s.filingDate), files: (s.files || []).map((f) => inMatter(matter, f)) };
  }

  // runCheck's argument from the form.
  const checkRequest = (form) => ({ check: form.check, files: form.files, ...given({ filingDate: form.filingDate }) });

  // What runCheck gave is shown by the screen's own file, check-report.js (build issue 202).

  // The exhibit set screen (moment 3, spec F2). Its form holds the affidavit's
  // name in the matter, the deponent, an initials override, sworn or affirmed,
  // the date, the body as a PDF or a page count, the two settings, and a row per
  // exhibit in the order the affidavit refers to them.
  const EXHIBIT = [
    { key: 'nature', label: 'Nature of exhibit', type: 'text' },
    { key: 'reference', label: 'Reference in affidavit', type: 'text' },
  ];
  const blankExhibit = (file) => ({ file, nature: '', reference: '' });

  function exhibitForm(saved, matter) {
    const s = saved || {};
    const body = s.body || {};
    return {
      affidavit: text(s.affidavit),
      deponent: text(s.deponent),
      initials: text(s.initials),
      oath: s.oath || 'sworn',
      date: text(s.date),
      bodyFile: body.file ? inMatter(matter, body.file) : '',
      bodyPages: text(body.pageCount),
      contents: Boolean(s.settings && s.settings.contents),
      sgd: Boolean(s.settings && s.settings.sgd),
      exhibits: (s.exhibits || []).map((e) => ({ file: inMatter(matter, e.file), nature: text(e.nature), reference: text(e.reference) })),
    };
  }

  // buildExhibitSet's argument from the form: the body PDF when one is given,
  // or else the page count entered.
  function exhibitRequest(form) {
    return {
      affidavit: form.affidavit,
      deponent: form.deponent,
      ...given({ initials: form.initials }),
      oath: form.oath,
      ...given({ date: form.date }),
      body: form.bodyFile ? { file: form.bodyFile } : given({ pageCount: form.bodyPages === '' ? '' : Number(form.bodyPages) }),
      exhibits: form.exhibits.map(given),
      settings: { contents: form.contents, sgd: form.sgd },
    };
  }

  // What buildExhibitSet gave: the files, the contents table, each mark with its
  // pages, the next mark the register gives for the deponent, and the checks.
  function exhibitView(r) {
    const rec = r.record;
    const facts = [
      ['File', fileName(r.files.pdf)],
      ['Mark-to-page table', fileName(r.files.marksTxt)],
      ['Pages', String(r.pageCount)],
      ['Deponent', rec.deponent],
      ['Initials', rec.initials],
      ['Sworn or affirmed', rec.oath],
      ['Date', rec.date || 'None entered'],
      ['Contents table', r.contents ? `From page ${r.contents.firstPage}, ${pages(r.contents.pageCount)}` : 'None'],
      [`Next mark for ${rec.deponent}`, r.next],
    ];
    const marks = {
      caption: 'Exhibits',
      columns: ['Mark', 'Dividing sheet', 'Exhibit pages', 'Nature of exhibit', 'Reference in affidavit'],
      rows: r.marks.map((m, i) => [m.mark, String(m.dividerPage), `${m.firstPage} to ${m.lastPage}`, text(rec.exhibits[i].nature), text(rec.exhibits[i].reference)]),
    };
    return { build: r.build, facts, tables: [marks, checkTable(r.checks, 'Checks run on the set as built')], notes: [] };
  }

  // The form of the Deadlines screen (moment 4, spec F4), whose views are in
  // deadlines.js. It holds the trigger and what that trigger takes: the time of
  // service and where, the hearing day, or a period entered by hand. The
  // statement of claim also takes where the originating claim was served (build
  // issue 115, R5).
  const TRIGGERS = [
    ['originating-claim', 'Originating claim served, generally endorsed'],
    ['statement-of-claim', 'Statement of claim served'],
    ['originating-application', 'Originating application and supporting affidavit served'],
    ['special-date-hearing', 'State Courts contested special date hearing'],
    ['period', 'A period of days entered by hand'],
  ];

  function proposalForm(saved) {
    const s = saved || {};
    const served = s.served || {};
    // A saved input with no claimWhere leaves its choice unchosen (build issue 115, R13).
    return { trigger: s.trigger || 'statement-of-claim', servedDate: text(served.date), servedTime: text(served.time), where: s.where || 'in', claimWhere: s.claimWhere || '', hearing: text(s.hearing), from: text(s.from), days: text(s.days) };
  }

  // Whether the form shows the choice of where the originating claim was served.
  const asksClaimWhere = (trigger) => trigger === 'statement-of-claim';

  // The label of the choice `where`, which names the trigger it belongs to
  // (build issue 115, R14). A trigger that takes no `where` keeps the page's own label, the
  // statement of claim's.
  const whereLabel = (trigger) => (trigger === 'originating-application' ? 'Originating application served' : 'Statement of claim served');

  // recordProposal's argument from the form: what its trigger takes.
  function proposalRequest(f) {
    const served = { date: f.servedDate, time: f.servedTime };
    const parts = {
      'originating-claim': () => ({ served }),
      // An unchosen claimWhere is not sent, so the engine flags the notice for it.
      'statement-of-claim': () => ({ served, where: f.where, ...(f.claimWhere === '' ? {} : { claimWhere: f.claimWhere }) }),
      'originating-application': () => ({ served, where: f.where }),
      'special-date-hearing': () => ({ hearing: f.hearing }),
      period: () => ({ from: f.from, days: f.days === '' ? '' : Number(f.days) }),
    };
    return { input: { trigger: f.trigger, ...(Object.hasOwn(parts, f.trigger) ? parts[f.trigger]() : {}) } };
  }

  // The status once a proposal is recorded.
  const proposedText = (n) => `Proposed ${plural(n, 'date', 'dates')}.`;

  // What panelFacts counted, in the words the data panel and the Matter screen
  // both show: the requests the session's filter blocked, the calls the main
  // process stopped, and the Electron checksum check with its reason.
  const blockedText = (f) => `${plural(f.blocked.count, 'request', 'requests')} blocked by the session's filter`;
  const stoppedText = (f) => `${plural(f.mainBlocked.count, 'call', 'calls')} stopped in the main process`;
  const checksumText = (check) => (check.reason ? `${check.result}: ${check.reason}` : check.result);

  // The licences screen's packages and fonts are made by working-screens.js (build issue 203).

  // The screens, in the order of the rail. The first is the one the app opens on.
  const SCREENS = ['matter', 'bundle', 'check', 'exhibits', 'deadlines', 'panel', 'licences'];

  // A list that Tab enters once (build issue 201, ruling 7), such as the rail: the place
  // the focus moves to from the item at `at` of `count` on a key, or null when
  // the key moves nothing. The arrow keys move one item and stop at the ends,
  // and Home and End go to them. Enter and Tab are the item's own and the
  // page's, so they are not taken here.
  function listKey(count, at, key) {
    if (!Number.isInteger(at) || at < 0 || at >= count) return null;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1 };
    if (!Object.hasOwn(to, key)) return null;
    const next = to[key];
    return next === at || next < 0 || next >= count ? null : next;
  }

  // Whether a key is one such a list moves the focus on, whatever it moves
  // now: from the middle of three items each of them moves it. A list that
  // scrolls takes such a key at its ends too, so it does not scroll under the
  // focus (build issues 204 and 220).
  const isListKey = (key) => listKey(3, 1, key) !== null;

  // The Matter screen (build issue 201, spec 12.2), the screen the app opens on. matter:
  // the open matter folder, or null. fields: openMatter's. facts: panelFacts',
  // or null before it is read. profile: the profile call's, or null. It shows
  // the matter by its folder's name, the saved inputs every other screen
  // offers, each with the screen it fills, where the matter's data lives, the
  // profile and the pages its rules were read from, and this PC's counts. A
  // row whose source is not read yet, or was read for another matter, is left
  // out, so no row shows a value the main process did not give for it.
  const INPUT_KINDS = [
    ['bundle', 'Bundle'],
    ['check', 'Check report'],
    ['exhibits', 'Exhibit set'],
    ['deadlines', 'Deadlines'],
  ];
  function matterView({ matter, fields, facts, profile }) {
    const open = Boolean(matter);
    const inputs = open ? INPUT_KINDS.flatMap(([kind, label]) => savedInputs(fields, kind).map((s) => ({ name: s.name, kind: label }))) : [];
    const where = open ? [['Matter folder', String(matter)]] : [];
    if (open && facts && facts.where.matter === matter && facts.where.output) {
      const folder = `${fileName(facts.where.output)}/`;
      const written = facts.files.filter((x) => x.file.startsWith(folder)).length;
      where.push(['Output folder', facts.where.output], ['Outputs written', written ? plural(written, 'file', 'files') : 'None yet']);
    }
    return {
      open,
      title: open ? fileName(String(matter).replace(/[\\/]+$/, '')) : '',
      folder: open ? String(matter) : '',
      inputs,
      inputsCount: open ? String(inputs.length) : '',
      where,
      rules: profile
        ? [
            ['Profile', `${profile.name} (${profile.id})`],
            ['Rules read from', profile.sources.map((s) => (s.lastUpdated ? `${s.name}, last updated ${s.lastUpdated}` : s.name)).join('\n')],
          ]
        : [],
      pc: facts
        ? [
            ['Requests blocked', blockedText(facts)],
            ['Calls stopped', stoppedText(facts)],
            ['Electron', `${facts.versions.electron}, ${checksumText(facts.electronCheck)}`],
          ]
        : [],
    };
  }

  // The label of the data panel's row for the running exe: its own file name, fileName of check.file (the text
  // after the last slash or backslash), in the case it was given (build issue 237, rulings 1 and 5). app/main/exe-pin.js
  // reads a name with path.win32.basename for the hash an exe is held to, but this page loads as a script with
  // no require, so it cannot load that file. test/app/views.test.js holds the two readings to each other for
  // the paths a running exe has. They differ for a path that ends in a separator, which basename reads as the
  // folder's name and this reads as no name (the label stays electron.exe), and for a drive with no slash after
  // it, such as C:name.exe, which basename reads as name.exe. process.execPath gives neither. With no file
  // there is no name either, and the label stays electron.exe.
  const NO_FILE_LABEL = 'electron.exe';
  const exeLabel = (file) => fileName(text(file)) || NO_FILE_LABEL;

  // The data panel (moment 5, spec F5), from panelFacts: where the data lives,
  // the Electron checksum check, the requests the session's filter blocked and
  // the calls the main process stopped, apart, and how many files the app
  // wrote. The files themselves are the list of working-screens.js (build issue 203). The
  // row of a checksum check that does not match carries 'fail' as a third part.
  function panelView(f) {
    const none = (v, say = 'None') => (v === undefined || v === null || v === '' ? say : String(v));
    const check = f.electronCheck;
    return {
      where: [
        ['Matter folder', none(f.where.matter, 'No matter open')],
        ['Output folder', none(f.where.output, 'No matter open')],
        ['Local cache', none(f.where.cache)],
        ['Diagnostic log', none(f.where.logs)],
        ["Electron's own data", none(f.where.electron)],
      ],
      electron: [
        ['App version', none(f.versions.app)],
        ['Electron version', none(f.versions.electron)],
        [exeLabel(check.file), none(check.file)],
        ['Checksum check', checksumText(check), ...(check.pinned && check.actual === check.pinned ? [] : ['fail'])],
        ['Pinned SHA-256', none(check.pinned)],
        ['SHA-256 now', none(check.actual)],
      ],
      blockedCount: `${blockedText(f)}.`,
      blocked: f.blocked.requests.map((r) => `${r.time} ${r.url}`),
      mainBlockedCount: `${stoppedText(f)}.`,
      mainBlocked: f.mainBlocked.calls.map((c) => `${c.name} ${c.target}`),
      // A list's count in its heading is its number alone, as on every screen.
      filesCount: String(f.files.length),
    };
  }

  Object.assign(exports, {
    panelView,
    matterView,
    listKey,
    isListKey,
    SCREENS,
    TRIGGERS,
    proposalForm,
    asksClaimWhere,
    whereLabel,
    proposalRequest,
    proposedText,
    EXHIBIT,
    blankExhibit,
    exhibitForm,
    exhibitRequest,
    exhibitView,
    bannerView,
    actingText,
    userOptions,
    plural,
    text,
    refusalText,
    savedInputs,
    inMatter,
    checkTable,
    BUNDLE_DOCUMENT,
    DETAILS,
    blankDocument,
    bundleForm,
    bundleRequest,
    orderRequest,
    orderView,
    moveOrder,
    reproposedText,
    bundleOrder,
    bundleView,
    builtBundles,
    builtText,
    checkForm,
    checkRequest,
    fileName,
    plural,
    text,
  });
})(typeof module === 'object' && module.exports ? module.exports : (window.cbViews = {}));
