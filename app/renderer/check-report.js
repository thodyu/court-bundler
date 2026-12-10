'use strict';

// The Check report screen (build issue 202, spec 12.2), in layout E2. The first half makes
// what the screen shows of a report as plain data, as views.js does for the
// other screens: the counts that lead, the lines as a list in groups by status,
// the lines only a lawyer can judge grouped as questions, and the detail of
// each line. It shows what runCheck gave and adds no rule of its own. The
// second half, screen(), writes that data to the page as text, never as markup,
// with the page's own helpers given to it (app.js), and keeps the screen's four
// states: no check run yet, a check running, a report, and a check that did not
// run. The page loads this file as a script after views.js, and the tests load
// it in Node (test/app/check-report.test.js and test/app/check-page.test.js).

(function checkReport(exports, views) {
  const { fileName, plural, text } = views;

  // The statuses, in the order the counts lead with (spec 12.2), which is the
  // engine's own order (engine/report/run.js).
  const STATUSES = ['fail', 'warn', 'needs a lawyer', 'needs a person', 'not triggered', 'pass'];
  const LAWYER = 'needs a lawyer';
  // Where a line cites no rule, in the words the report prints there
  // (engine/report/html.js).
  const NO_RULE = "No court rule. Court Bundler's own check.";
  // The file of a line of the whole submission, as the report heads those lines.
  const SUBMISSION = 'The submission';
  // The most characters of a finding that head a line. A longer one is shown in
  // full in the detail, under the check. This is the screen's own measure, and
  // no rule's.
  const TITLE_MAX = 80;

  // What the statuses that need something done say of n lines, for the words
  // under the counts. Each is the status's own words.
  const SAYS = [
    ['fail', 'fails', 'fail'],
    ['warn', 'warns', 'warn'],
    ['needs a lawyer', 'needs a lawyer', 'need a lawyer'],
    ['needs a person', 'needs a person', 'need a person'],
  ];

  // The kinds of check, in the words the form's own list names them by
  // (index.html, #check-kind).
  const KINDS = { bundle: 'Bundle check', affidavit: 'Affidavit check' };

  const lines = (n) => plural(n, 'line', 'lines');
  const countOf = (counts, status) => (counts && Object.hasOwn(counts, status) ? counts[status] : 0);

  // The six statuses, then any other status the engine counted or gave a line,
  // so nothing it gave is left out.
  const statusesOf = (r) => [...new Set([...STATUSES, ...Object.keys(r.counts || {}), ...r.lines.map((l) => text(l.status))])];

  function verdict(counts) {
    const said = SAYS.filter(([status]) => countOf(counts, status) > 0).map(([status, one, many]) => {
      const n = countOf(counts, status);
      return `${lines(n)} ${n === 1 ? one : many}.`;
    });
    return [...(countOf(counts, 'fail') > 0 ? [] : ['No line fails.']), ...said].join(' ');
  }

  // The files a list item is of: one by its name, two by both, more by their count.
  const filesText = (files) => (files.length === 1 ? files[0] : files.length === 2 ? `${files[0]} and ${files[1]}` : plural(files.length, 'file', 'files'));

  // What a report is a check of: the kind of check, its files, and the filing
  // date when one was given. A kind this screen does not know is named as the
  // engine named it.
  function subjectOf(r) {
    const kind = Object.hasOwn(KINDS, r.check) ? KINDS[r.check] : text(r.check);
    return `${kind} of ${filesText(r.files.map((f) => text(f.name)))}${r.filingDate ? `, intended filing date ${r.filingDate}` : ''}`;
  }

  // The option a failed limit offers (ST-LIMIT-NOTICE), with its plan as a table.
  function optionOf(option) {
    if (!option) return null;
    return {
      heading: text(option.heading),
      plan: option.plan ? { columns: ['Submission', 'Files', 'Size (bytes)'], rows: option.plan.map((s, i) => [String(i + 1), s.files.join(', '), String(s.bytes)]) } : null,
      lines: option.lines.map(text),
    };
  }

  // One item of the list, from the lines it stands for: one line, or the lines
  // of one question to a lawyer, which differ only in their file. Its title is
  // what was found, or the check where that is what is asked (a question) or
  // where what was found is too long to head a line. Its detail then holds
  // what the title does not say: what was found, and the facts as [key, term,
  // value], the check first.
  function itemOf(status, group) {
    const [l] = group;
    const question = status === LAWYER;
    const [found, check] = [text(l.detail), text(l.check)];
    const title = question || (found.length > TITLE_MAX && check) ? check || found : found || check;
    const files = group.map((x) => text(x.file) || SUBMISSION);
    const ruleId = text(l.ruleId);
    const paragraph = text(l.paragraph);
    const facts = [
      ...(question || !check || check === title ? [] : [['check', 'Check', check]]),
      ['file', files.length === 1 ? 'File' : 'Files', files.join('\n')],
      ['rule', 'Rule ID', ruleId || NO_RULE],
      ...(paragraph ? [['paragraph', 'Paragraph', paragraph]] : []),
      // The flag as the check report prints it, "confirm: " first (engine/report/html.js).
      ...(l.confirm ? [['flag', 'Flag', `confirm: ${l.confirm}`]] : []),
    ];
    return {
      status,
      title,
      ruleId,
      where: [filesText(files), paragraph].filter(Boolean).join(', '),
      lines: group,
      // What was found, where the title is the check and so does not say it.
      detail: { found: found === title ? '' : found, facts, quote: text(l.quote), note: text(l.note), option: optionOf(l.option) },
    };
  }

  // The lines of one status as the list's items, in the order the engine gave
  // them. The lines only a lawyer can judge are grouped as questions: lines
  // that say the same of different files are one item. Every other line is an
  // item of its own.
  function itemsOf(status, group) {
    if (status !== LAWYER) return group.map((l) => itemOf(status, [l]));
    const asked = new Map();
    for (const l of group) {
      const same = JSON.stringify([l.check, l.ruleId, l.paragraph, l.detail, l.quote, l.note, l.confirm, l.option]);
      if (!asked.has(same)) asked.set(same, []);
      asked.get(same).push(l);
    }
    return [...asked.values()].map((same) => itemOf(status, same));
  }

  // What runCheck gave, for the screen: the report's PDF by its ID and name,
  // what it is a check of, the count of each status, the words under the
  // counts, the lines in groups by
  // status with each group's count, the same items as one list, and the
  // report's own facts with the files checked.
  function reportView(r) {
    const groups = statusesOf(r)
      .map((status) => ({ status, lines: r.lines.filter((l) => text(l.status) === status) }))
      .filter((g) => g.lines.length)
      .map((g) => {
        const items = itemsOf(g.status, g.lines);
        items.forEach((item, i) => Object.assign(item, { place: `${g.status === LAWYER ? 'Question' : 'Line'} ${i + 1} of ${items.length}` }));
        return { status: g.status, count: g.status === LAWYER ? `${lines(g.lines.length)}, ${plural(items.length, 'question', 'questions')}` : lines(g.lines.length), items };
      });
    return {
      build: r.build,
      name: fileName(r.outputs.pdf),
      subject: subjectOf(r),
      counts: statusesOf(r).map((status) => ({ status, count: countOf(r.counts, status) })),
      verdict: verdict(r.counts),
      groups,
      items: groups.flatMap((g) => g.items),
      about: {
        facts: [
          ['Report', r.outputs.pdf],
          ['Report as HTML', r.outputs.html],
          ['Profile', r.profile],
          ['Check', r.check],
          ['Intended filing date', r.filingDate || 'None given'],
          ['Rules read from', r.sources.map((p) => `${p.name}, last updated ${p.lastUpdated}`).join('\n')],
        ],
        files: {
          caption: 'Files checked',
          columns: ['File', 'Path', 'Pages', 'Size (bytes)', 'SHA-256', 'Build record'],
          rows: r.files.map((f) => [f.name, text(f.path), text(f.pageCount), text(f.bytes), text(f.sha256), text(f.record)]),
        },
      },
    };
  }

  // The words of the working state, of a run with no file, of a second press
  // while a check runs, and of a report whose form has changed since.
  const workingText = (n) => `Court Bundler is reading ${plural(n, 'file', 'files')}. The report shows here when the check is done.`;
  const noFilesText = 'There is no file to check. Add the PDFs of the submission with "Add files", or press "Use the bundles built in this run", then run the check.';
  const runningText = 'A check is running. Its report shows when it is done.';
  const staleText = 'The form has changed since this check was run. Run the check again for a report of what the form holds now.';

  // The screen's states: only one of them is on show.
  const STATES = ['empty', 'working', 'failed', 'report'];

  // The screen on the page. document is the page's, and $, el, clear and table
  // are app.js's own helpers: an element by its id, a new element with its
  // text, an element emptied, and a table of text cells. listKey is
  // views.listKey. It starts in the empty state, as index.html does.
  //
  // The lines are one list that Tab enters once, at the selected line (build issue 201,
  // ruling 7): the arrow keys, Home and End move the focus within it, and the
  // line that takes the focus is selected, so its detail shows beside the list.
  // A press on a line selects it too. Tab from the list reaches the detail.
  //
  // What is on show is of the form its check read. app.js tells the screen
  // the form as it stands, as one text, each time the form changes (form()).
  // A report whose form has changed since says so, and a reason a check did
  // not run goes, since it may no longer be true of the form.
  function screen({ document, $, el, clear, table, listKey }) {
    let running = false;
    let items = [];
    let buttons = [];
    let state = 'empty';
    // The form as it stands, and the form that what is on show is of.
    let now = null;
    let ran = null;

    function show(to) {
      state = to;
      for (const s of STATES) $(`check-${s}`).hidden = s !== state;
      // The button that runs a check says so while one runs. It is not
      // disabled, so it keeps the focus, and a press then starts no second run.
      if (running) $('check-run').setAttribute('aria-disabled', 'true');
      else $('check-run').removeAttribute('aria-disabled');
    }

    function mark() {
      const changed = ran !== null && now !== ran;
      if (state === 'failed' && changed) show('empty');
      $('check-stale').hidden = !changed;
    }

    // A status as the screen writes it: its own words, with the shell's mark
    // for that status before them, which the stylesheet reads from data-status.
    function tag(status) {
      const span = el('span', status);
      span.className = 'st';
      span.dataset.status = status;
      return span;
    }

    function showDetail(item) {
      const { detail } = item;
      $('check-detail').dataset.status = item.status;
      $('check-detail-status').dataset.status = item.status;
      $('check-side').scrollTop = 0;
      $('check-detail-title').textContent = item.title;
      $('check-detail-status').textContent = item.status;
      $('check-detail-place').textContent = item.place;
      $('check-detail-found').textContent = detail.found;
      $('check-detail-found').hidden = !detail.found;
      const facts = $('check-detail-facts');
      clear(facts);
      for (const [key, term, value] of detail.facts) {
        const dd = el('dd', value);
        dd.dataset.fact = key;
        facts.append(el('dt', term), dd);
      }
      $('check-detail-rule').hidden = !detail.quote && !detail.note;
      $('check-detail-quote').textContent = detail.quote;
      $('check-detail-quote').hidden = !detail.quote;
      $('check-detail-note').textContent = detail.note;
      $('check-detail-note').hidden = !detail.note;
      const option = $('check-detail-option');
      clear(option);
      option.hidden = !detail.option;
      if (detail.option) {
        option.append(el('h4', detail.option.heading));
        if (detail.option.plan) option.append(table(detail.option.plan.columns, detail.option.plan.rows));
        for (const line of detail.option.lines) option.append(el('p', line));
      }
    }

    // The line at a place of the list becomes the selected one: the one marked
    // current, the one Tab reaches, and the one whose detail shows.
    function select(at) {
      buttons.forEach((button, i) => {
        button.tabIndex = i === at ? 0 : -1;
        if (i === at) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      });
      showDetail(items[at]);
    }

    function key(event) {
      const to = listKey(buttons.length, buttons.indexOf(document.activeElement), event.key);
      if (to === null) return;
      event.preventDefault();
      select(to);
      buttons[to].focus();
    }

    function showCounts(counts) {
      const list = $('check-counts');
      clear(list);
      for (const c of counts) {
        const li = el('li');
        li.dataset.status = c.status;
        li.dataset.count = String(c.count);
        const n = el('span', c.count);
        n.className = 'n';
        // A count's status carries the count too, so a count of no fail is
        // not drawn as a fail.
        const st = tag(c.status);
        st.dataset.count = String(c.count);
        li.append(st, n);
        list.append(li);
      }
    }

    function showLines(groups) {
      const box = $('check-lines');
      clear(box);
      buttons = [];
      groups.forEach((group, g) => {
        const heading = el('h3');
        heading.id = `check-group-${g}`;
        heading.className = 'group-h';
        heading.dataset.status = group.status;
        heading.append(tag(group.status), el('span', group.count));
        const list = el('ul');
        for (const item of group.items) {
          const at = buttons.length;
          const button = el('button');
          button.type = 'button';
          button.id = `check-line-${at}`;
          button.className = 'line';
          button.dataset.status = item.status;
          button.setAttribute('aria-controls', 'check-detail');
          button.setAttribute('aria-describedby', heading.id);
          for (const [name, value] of [['t', item.title], ['rid', item.ruleId], ['s', item.where]]) {
            const span = el('span', value);
            span.className = name;
            button.append(span);
          }
          button.addEventListener('click', () => select(at));
          const li = el('li');
          li.append(button);
          list.append(li);
          buttons.push(button);
        }
        box.append(heading, list);
      });
    }

    function showAbout(about) {
      const facts = $('check-facts');
      clear(facts);
      for (const [term, value] of about.facts) facts.append(el('dt', term), el('dd', value));
      const files = $('check-checked');
      clear(files);
      files.append(el('h4', about.files.caption), table(about.files.columns, about.files.rows));
    }

    $('check-lines').addEventListener('keydown', key);
    $('check-stale').textContent = staleText;

    return {
      // Whether a check is running, so a second press starts no second run.
      running: () => running,
      // The form as it stands, as one text.
      form(held) {
        now = held;
        mark();
      },
      // A check of n files has started, of the form as it stands. The working
      // state takes the place of what was on show before.
      working(n) {
        running = true;
        ran = now;
        $('check-working-what').textContent = workingText(n);
        show('working');
      },
      // The check did not run, for the reason given, and no report is shown.
      // A check refused before it started is of the form as it stands.
      failed(why) {
        if (!running) ran = now;
        running = false;
        $('check-failed-why').textContent = why;
        show('failed');
      },
      // The report runCheck gave, its first line selected. Gives its view.
      done(report) {
        running = false;
        const view = reportView(report);
        items = view.items;
        showCounts(view.counts);
        $('check-subject').textContent = view.subject;
        $('check-verdict').textContent = view.verdict;
        $('check-name').textContent = view.name;
        showLines(view.groups);
        $('check-detail').hidden = !items.length;
        if (items.length) select(0);
        showAbout(view.about);
        show('report');
        // A new report starts at the top of its list and of its detail, as the
        // counts above them lead it. The two panes scroll on their own and a
        // browser keeps a pane's offset across a report that took its place,
        // so the offset is taken off once the report is on show.
        $('check-list').scrollTop = 0;
        $('check-side').scrollTop = 0;
        // The form may have changed while the check ran.
        mark();
        return view;
      },
    };
  }

  Object.assign(exports, { STATUSES, NO_RULE, TITLE_MAX, reportView, workingText, noFilesText, runningText, staleText, screen });
})(typeof module === 'object' && module.exports ? module.exports : (window.cbCheckReport = {}), typeof module === 'object' && module.exports ? require('./views') : window.cbViews);
