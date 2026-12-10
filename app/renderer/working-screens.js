'use strict';

// The Bundle, Exhibit set, Data panel and Licences screens (build issue 203, spec 12.2), in
// layout E2: each is a list with the opened item's detail beside it. The first
// half makes what each screen shows as plain data, as views.js does: the forms a
// bundle or an exhibit set starts from, the words of each state of a build, the
// data panel's files with the facts of this PC, and every package and font with
// its licence. A view shows what its call gave and adds no rule of its own. The
// second half writes that data to the page as text, never as markup, with the
// page's own helpers given to it (app.js), and keeps each screen's states. The
// page loads this file as a script after views.js, and the tests load it in
// Node (test/app/working-screens.test.js and test/app/working-page.test.js).
//
// Every list here works as the rail does (build issue 201, ruling 7): Tab enters it once,
// the arrow keys, Home and End move the focus within it, and Enter opens the
// item that holds the focus, as a press of its button. On the Bundle and
// Exhibit set screens "Fill the form" opens the item the keys last reached, so
// the demo's step, choose a saved input and press "Fill the form", holds as
// docs/building.md words it.

(function workingScreens(exports, views) {
  const { fileName, plural } = views;
  const text = (v) => (v === undefined || v === null ? '' : String(v));
  const count = (list) => (Array.isArray(list) ? list.length : 0);

  // ---- The forms a bundle or an exhibit set starts from ----

  // What a saved input says of itself under its name, from its own value: the
  // bundle and how many documents, or the deponent and how many exhibits.
  const SAVED_LINE = {
    bundle: (v) => `${v.bundle === 'disputed' ? 'Disputed bundle' : 'Agreed bundle'}, ${plural(count(v.documents), 'document', 'documents')}`,
    exhibits: (v) => [text(v.deponent), plural(count(v.exhibits), 'exhibit', 'exhibits')].filter(Boolean).join(', '),
  };

  // The list of a Bundle or Exhibit set screen (kind: 'bundle' or 'exhibits'):
  // the matter's saved inputs of that kind, as views.savedInputs gives them,
  // each with its line, their count, and the line that says why there is none.
  // matter: the open matter folder, or null. fields: openMatter's.
  function savedList({ matter, fields }, kind) {
    const items = matter
      ? views.savedInputs(fields, kind).map((s) => ({ field: s.field, name: s.name, line: SAVED_LINE[kind](s.value && typeof s.value === 'object' ? s.value : {}) }))
      : [];
    const none = matter ? 'This matter holds no saved inputs. Fill the form by hand.' : 'No matter is open. Choose a matter folder on the Matter screen, and its saved inputs are listed here.';
    return { items, count: matter ? String(items.length) : '', note: items.length ? '' : none };
  }

  // The words of a build's states, for each kind. working(n) takes how many
  // documents or exhibits the form holds. running is said on a second press
  // while a build runs, which starts no second build. empties is what "Fill
  // the form" does from the item that is no saved input. unsaved(name) is the
  // line that shows in the form before it is filled from the saved input of
  // that name, or emptied for null, while it holds changes no build has used
  // (ruling 12).
  const unsaved = (built, fresh) => (name) => `The form holds changes that no ${built} was built from. ${name === null ? `${fresh} empties the form` : `Filling the form from ${name} replaces what it holds`}, and the changes are lost.`;
  const BUILD = {
    bundle: {
      fresh: 'New bundle',
      empties: 'Empties the form, for a new bundle.',
      working: (n) => `Court Bundler is reading ${plural(n, 'document', 'documents')} and writing the bundle. Its index and its checks show here when it is done.`,
      running: 'A bundle is being built. Its index and its checks show when it is done.',
      unsaved: unsaved('bundle', 'A new bundle'),
    },
    exhibits: {
      fresh: 'New exhibit set',
      empties: 'Empties the form, for a new exhibit set.',
      working: (n) => `Court Bundler is reading ${plural(n, 'exhibit', 'exhibits')} and writing the set. Its marks and its checks show here when it is done.`,
      running: 'An exhibit set is being built. Its marks and its checks show when it is done.',
      unsaved: unsaved('exhibit set', 'A new exhibit set'),
    },
  };

  // ---- The data panel ----

  // A whole number with a comma between each three digits, as Windows shows a
  // file's size.
  const grouped = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const bytes = (n) => `${grouped(n)} ${n === 1 ? 'byte' : 'bytes'}`;

  // A file of the matter, given from the matter folder with forward slashes, as
  // its full path, with the separator the matter's path uses.
  function fullPath(matter, file) {
    const sep = /\//.test(matter) && !/\\/.test(matter) ? '/' : '\\';
    return [String(matter).replace(/[\\/]+$/, ''), ...String(file).split('/')].join(sep);
  }

  // The data panel (moment 5, spec F5), from panelFacts: views.panelView's
  // facts of this PC, and each file the app wrote as an item of the list, with
  // its time, size and SHA-256 on the item and, in its detail, its full path.
  function panelList(f) {
    const v = views.panelView(f);
    const matter = f.where.matter;
    const items = f.files.map((x) => ({
      file: text(x.file),
      modified: text(x.modified),
      size: bytes(x.size),
      sha256: text(x.sha256),
      name: fileName(x.file),
      facts: [
        ['File', matter ? fullPath(matter, x.file) : text(x.file)],
        ['Written', text(x.modified)],
        ['Size', bytes(x.size)],
        ['SHA-256', text(x.sha256)],
      ],
    }));
    const none = matter ? 'The app has written no file for this matter yet.' : 'No matter is open, so there is no file to list. Choose a matter folder on the Matter screen.';
    return { where: v.where, electron: v.electron, blockedCount: v.blockedCount, blocked: v.blocked, mainBlockedCount: v.mainBlockedCount, mainBlocked: v.mainBlocked, filesCount: v.filesCount, items, note: items.length ? '' : none };
  }

  // What the data panel says while it reads: with a matter open it reads every
  // file of the matter in full for its hash (ruling 3).
  const panelWorkingText = (matter) => (matter ? 'Reading this PC and the matter. Every file the app wrote is read in full for its SHA-256.' : 'Reading this PC.');

  // ---- The licences ----

  // Where Electron's own licence is not beside electron.exe.
  const NO_ELECTRON_LICENCE = "Electron's LICENSE was not found beside electron.exe. Unpack the pinned Electron again with tools/check-electron to restore it.";
  const CREDITS_NOTE = "Chromium's credits list every open-source part of Chromium with its licence. The page is long, so it opens here only when you ask for it.";
  const NO_CREDITS = "Chromium's credits file, LICENSES.chromium.html, was not found beside electron.exe. Unpack the pinned Electron again with tools/check-electron to restore it.";

  // The licences screen (spec F5, T5.3), from the licences call: every package
  // and every font as an item of the list, with its licence beside its name,
  // then Electron and Chromium. An item's detail is its note, its lines and the
  // text of each licence file. The Chromium item's detail offers its credits
  // page, by its address, or says the file is missing. Each group has its count
  // and the entries the licence rules refused. listed says whether the call
  // gave a package or a font, shipped or refused.
  function licenceList(screen) {
    const packages = screen.packages.map((p) => ({
      name: `${p.name} ${p.version}`,
      licence: text(p.licence),
      lines: [...(p.note ? [text(p.note)] : []), ...(p.texts.length ? [] : ['No licence file in the package.'])],
      texts: p.texts,
      credits: null,
    }));
    const fonts = screen.fonts.map((f) => ({ name: text(f.name), licence: text(f.licence), lines: [`Files: ${f.files.join(', ')}`], texts: f.texts, credits: null }));
    const { licence, credits } = screen.electron;
    const runtime = [
      { name: 'Electron', licence: licence ? licence.file : 'Not found', lines: licence ? [] : [NO_ELECTRON_LICENCE], texts: licence ? [licence] : [], credits: null },
      { name: 'Chromium', licence: 'Credits', lines: [credits ? CREDITS_NOTE : NO_CREDITS], texts: [], credits: credits ? credits.url : '' },
    ];
    // Each group's count in its heading is its number alone, as every list's is.
    const groups = [
      { key: 'packages', heading: 'Packages', count: String(packages.length), items: packages, failures: screen.failures.map((f) => `${f.name} ${f.version}: ${f.reason}`) },
      { key: 'fonts', heading: 'Fonts', count: String(fonts.length), items: fonts, failures: screen.fontFailures.map((f) => `${f.name}: ${f.reason}`) },
      { key: 'runtime', heading: 'Electron and Chromium', count: String(runtime.length), items: runtime, failures: [] },
    ];
    const listed = packages.length + fonts.length + screen.failures.length + screen.fontFailures.length > 0;
    return { groups, items: groups.flatMap((g) => g.items), listed };
  }

  // ---- The page ----

  // A list that Tab enters once, as the rail is. box: the element that holds
  // its buttons, which hears their keys. set(buttons) gives it its buttons, in
  // order. stop(at) makes one the item Tab reaches. mark(at) makes one the
  // opened item: the one marked current, and the one Tab reaches. moved(at),
  // when given, hears each move of the focus by a key. A press of a button is
  // its own listener's.
  function rovingList({ document, listKey }, box, moved) {
    let buttons = [];
    const stop = (at) => {
      buttons.forEach((button, i) => {
        button.tabIndex = i === at ? 0 : -1;
      });
    };
    box.addEventListener('keydown', (event) => {
      const to = listKey(buttons.length, buttons.indexOf(document.activeElement), event.key);
      if (to === null) return;
      event.preventDefault();
      buttons[to].focus();
      if (moved) moved(to);
    });
    return {
      set(list) {
        buttons = list;
      },
      stop,
      mark(at) {
        stop(at);
        buttons.forEach((button, i) => {
          if (i === at) button.setAttribute('aria-current', 'true');
          else button.removeAttribute('aria-current');
        });
      },
    };
  }

  // An item of a list: a button that holds a span for each [class, text].
  function itemButton(el, id, spans) {
    const button = el('button');
    button.type = 'button';
    button.id = id;
    button.className = 'pick';
    button.tabIndex = -1;
    for (const [name, value] of spans) {
      const span = el('span', value);
      span.className = name;
      button.append(span);
    }
    return button;
  }

  function listItem(el, button) {
    const li = el('li');
    li.append(button);
    return li;
  }

  // A list of terms with their values, written into a <dl>. A value that is a
  // SHA-256 is marked, and the stylesheet sets it a size smaller, so its 64
  // characters keep to one line beside the list. A row may carry a status as
  // its third part, which its value then carries for the stylesheet to read.
  function writeFacts({ el, clear }, dl, rows) {
    clear(dl);
    for (const [term, value, status] of rows) {
      const dd = el('dd', value);
      if (/SHA-256/.test(term)) dd.className = 'hash';
      if (status) dd.dataset.status = status;
      dl.append(el('dt', term), dd);
    }
  }

  // The tally of the checks a build ran, from the tables of its view: how many
  // lines have each status, the fails first, and how many fail.
  function checkTally(view) {
    const counts = new Map([['fail', 0]]);
    for (const t of view.tables) {
      if (t.columns[0] !== 'Status') continue;
      for (const row of t.rows) counts.set(row[0], (counts.get(row[0]) || 0) + 1);
    }
    const fails = counts.get('fail');
    const parts = [...counts].filter(([, n]) => n > 0).map(([status, n]) => `${n} ${status}`);
    return { text: parts.length ? parts.join(', ') : 'None run', fails };
  }

  // One of a screen's states on show, by the ids <screen>-<state>, and the rest hidden.
  const showState = ($, screen, states, state) => {
    for (const s of states) $(`${screen}-${s}`).hidden = s !== state;
  };

  // A Bundle or Exhibit set screen on the page (kind: 'bundle' or 'exhibits',
  // which is the screen's id too). Its list holds the screen's own "New" button
  // of index.html, then the matter's saved inputs. open(field, pressed) is the
  // page's: it fills the form from the saved input of that field, or empties it
  // for null, and gives false when the saved input cannot be used, so the item
  // is not opened. pressed says a person opened the item, and it is not the
  // matter that changed. "Fill the form" opens the item the arrow keys last
  // reached, or the opened one again, which puts back what it holds. The line
  // by the button says which. The build's states are empty, working, failed
  // and built, and only one is on show. A state that a press of "Build" brings
  // is scrolled to, under the buttons that build, since the form above it is long.
  //
  // formNow() is the page's: the form as it stands, as a string. While the form
  // differs from what it was last filled with, emptied to or built from, a
  // press of an item, of "New" or of "Fill the form" first shows a line in the
  // form (ruling 12), which says what will be lost, with "Keep the form", which
  // leaves the form as it is, and "Discard the changes", which goes on. The
  // focus goes to "Keep the form", and back to what was pressed after either.
  // A build that starts takes the line away, since it uses the form. "Remove"
  // on a row is the page's, and goes on at once.
  const BUILD_STATES = ['empty', 'working', 'failed', 'built'];
  function buildScreen(page, kind, open, formNow) {
    const { $, el, clear } = page;
    const words = BUILD[kind];
    const fresh = $(`${kind}-new`);
    const warning = $(`${kind}-unsaved`);
    let buttons = [fresh];
    let fields = [null];
    let matter;
    let current = null;
    let picked = 0;
    let running = false;
    // How many times the matter has changed. A build keeps the count it began
    // at, so the screen can tell that its result is for a matter no longer open.
    let changes = 0;
    // The form as it was last filled, emptied or built from, and as it was
    // when the build that runs began. pending: the press the line waits on, as
    // { at, from }, from the control that was pressed.
    let used = null;
    let building = null;
    let pending = null;

    // The item "Fill the form" opens: the one the keys last reached, which is
    // the one Tab comes back to, or the one last opened.
    function pick(at) {
      picked = at;
      roving.stop(at);
      $(`${kind}-fill-what`).textContent = at === 0 ? words.empties : `Fills the form from ${buttons[at].dataset.name}.`;
    }
    const roving = rovingList(page, $(`${kind}-picks`), pick);

    function mark(at) {
      current = fields[at];
      roving.mark(at);
      pick(at);
      $(`${kind}-name`).textContent = at === 0 ? words.fresh : buttons[at].dataset.name;
    }

    function hideLine() {
      pending = null;
      warning.hidden = true;
    }

    // A press of an item fills the form from it. What was built before was
    // built from the form before, so it goes, unless a build is still running.
    function go(at) {
      hideLine();
      if (open(fields[at], true) === false) return;
      mark(at);
      used = formNow();
      if (!running) showState($, kind, BUILD_STATES, 'empty');
    }

    // A press, from the control pressed: at once, or after the line when the
    // form holds changes no build has used. While a build runs the page
    // refuses the press and says why, so no line is shown.
    function press(at, from) {
      if (running || formNow() === used) {
        go(at);
        return;
      }
      pending = { at, from };
      $(`${kind}-unsaved-what`).textContent = words.unsaved(at === 0 ? null : buttons[at].dataset.name);
      warning.hidden = false;
      $(`${kind}-unsaved-keep`).focus();
    }

    const back = (from) => {
      if (from) from.focus();
    };
    fresh.addEventListener('click', () => press(0, fresh));
    $(`${kind}-fill`).addEventListener('click', () => press(picked, $(`${kind}-fill`)));
    $(`${kind}-unsaved-keep`).addEventListener('click', () => {
      const from = pending && pending.from;
      hideLine();
      back(from);
    });
    $(`${kind}-unsaved-go`).addEventListener('click', () => {
      if (!pending) return;
      const { at, from } = pending;
      go(at);
      back(from);
    });

    // The detail alone is scrolled, to where its buttons that build are (the
    // stylesheet makes the detail what their offset is measured from).
    function showBuild(state) {
      showState($, kind, BUILD_STATES, state);
      $(`${kind}-detail`).scrollTop = $(`${kind}-run`).offsetTop;
    }

    return {
      // The list for the matter as it is now. A change of matter empties the
      // form and opens the new one, since the form held the files of the
      // matter before. With the same matter the form stays as it is, and so
      // does the opened item while the matter still holds its saved input. A
      // build that runs through a change of matter keeps its working state until
      // it ends, and then shows nothing of its result (dropped).
      refresh(state) {
        const view = savedList(state, kind);
        const list = $(`${kind}-saved`);
        clear(list);
        buttons = [fresh];
        fields = [null];
        view.items.forEach((item, i) => {
          const button = itemButton(el, `${kind}-saved-${i}`, [['t', item.name], ['s', item.line]]);
          button.dataset.name = item.name;
          const at = buttons.length;
          button.addEventListener('click', () => press(at, button));
          list.append(listItem(el, button));
          buttons.push(button);
          fields.push(item.field);
        });
        $(`${kind}-saved-count`).textContent = view.count;
        $(`${kind}-saved-note`).textContent = view.note;
        $(`${kind}-saved-note`).hidden = !view.note;
        roving.set(buttons);
        const changed = matter !== state.matter;
        matter = state.matter;
        if (changed) {
          changes += 1;
          hideLine();
          open(null, false);
          mark(0);
          used = formNow();
          if (!running) showState($, kind, BUILD_STATES, 'empty');
        } else {
          mark(Math.max(0, fields.indexOf(current)));
        }
        return view;
      },
      // Whether a build is running, so a second press starts no second build.
      running: () => running,
      runningText: words.running,
      // A build of n documents or exhibits has started. Gives the ticket the
      // screen takes back to tell whether the matter is still the one the build
      // began on (stale).
      working(n) {
        running = true;
        building = formNow();
        hideLine();
        $(`${kind}-working-what`).textContent = words.working(n);
        showBuild('working');
        return changes;
      },
      // Whether the matter has changed since the build with this ticket began.
      stale: (ticket) => ticket !== changes,
      // The build with a stale ticket has ended. Its result, or its refusal, is
      // for a matter that is no longer open, so none of it is shown, and the
      // screen is the open matter's empty one, which the change of matter left
      // to the end of the build.
      dropped() {
        running = false;
        showState($, kind, BUILD_STATES, 'empty');
      },
      // The build was refused, for the reason given, and nothing is shown as built.
      failed(why) {
        running = false;
        $(`${kind}-failed-why`).textContent = why;
        showBuild('failed');
      },
      // What the build gave, as its view (views.bundleView or views.exhibitView):
      // the tally of its checks, marked a fail while a line fails, then its
      // facts, then each table under its caption. A table of check lines, whose
      // first column is the status, marks each row with its status. Gives the
      // tally.
      built(view) {
        running = false;
        used = building;
        const tally = checkTally(view);
        const box = $(`${kind}-built`);
        clear(box);
        const dl = el('dl');
        dl.className = 'kv';
        writeFacts(page, dl, [['Checks', tally.text, ...(tally.fails ? ['fail'] : [])], ...view.facts]);
        box.append(dl);
        for (const t of view.tables) box.append(el('h4', t.caption), resultTable(el, t));
        for (const line of view.notes) {
          const p = el('p', line);
          p.className = 'result-note';
          box.append(p);
        }
        showBuild('built');
        return tally;
      },
    };
  }

  // A table of a build's result, every cell text. In a table of check lines a
  // row carries its status, which the stylesheet reads for a fail.
  function resultTable(el, t) {
    const table = el('table');
    const head = el('tr');
    for (const c of t.columns) {
      const th = el('th', c);
      th.scope = 'col';
      head.append(th);
    }
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    const checks = t.columns[0] === 'Status';
    for (const row of t.rows) {
      const tr = el('tr');
      if (checks) tr.dataset.status = row[0];
      row.forEach((cell, i) => {
        const td = el('td');
        if (checks && i === 0) {
          // The word takes its status from its row, which is the line's own:
          // the shell's .st reads the row's data-status (style.css).
          const st = el('span', cell);
          st.className = 'st';
          td.append(st);
        } else {
          td.textContent = cell;
        }
        tr.append(td);
      });
      body.append(tr);
    }
    table.append(thead, body);
    return table;
  }

  // The data panel on the page. Its states are working (the first read), failed
  // and done, which shows the list of files beside the facts of this PC. A read
  // that follows another keeps what was read on show, marked busy, until the new
  // facts come.
  const READ_STATES = ['working', 'failed', 'done'];
  function panelScreen(page) {
    const { $, el, clear } = page;
    const roving = rovingList(page, $('files'));
    let read = false;
    let opened = null;

    function showFile(item) {
      $('panel-file').hidden = !item;
      if (!item) return;
      $('panel-file-name').textContent = item.name;
      writeFacts(page, $('panel-file-facts'), item.facts);
    }

    const lines = (ul, items) => {
      clear(ul);
      for (const item of items) ul.append(el('li', item));
      ul.hidden = !items.length;
    };

    return {
      working(matter) {
        $('panel-working-what').textContent = panelWorkingText(matter);
        $('panel-done').setAttribute('aria-busy', 'true');
        if (!read) showState($, 'panel', READ_STATES, 'working');
      },
      failed(why) {
        read = false;
        $('panel-failed-why').textContent = why;
        showState($, 'panel', READ_STATES, 'failed');
      },
      // The facts panelFacts gave. Gives its view.
      done(facts) {
        read = true;
        const view = panelList(facts);
        writeFacts(page, $('where'), view.where);
        writeFacts(page, $('electron'), view.electron);
        $('blocked-count').textContent = view.blockedCount;
        lines($('blocked'), view.blocked);
        $('main-blocked-count').textContent = view.mainBlockedCount;
        lines($('main-blocked'), view.mainBlocked);
        $('files-count').textContent = view.filesCount;
        const list = $('files');
        clear(list);
        const open = (at) => {
          opened = view.items[at].file;
          roving.mark(at);
          showFile(view.items[at]);
        };
        const buttons = view.items.map((item, at) => {
          const button = itemButton(el, `file-${at}`, [['t', item.file], ['r', item.size], ['s', item.modified], ['h', item.sha256]]);
          button.setAttribute('aria-controls', 'panel-detail');
          button.addEventListener('click', () => {
            open(at);
            $('panel-detail').scrollTop = 0;
          });
          list.append(listItem(el, button));
          return button;
        });
        roving.set(buttons);
        // The file that was open stays open when the new facts still hold it.
        // No other file is opened by a read: the detail then starts with the
        // facts of this PC, and Tab reaches the first file.
        const at = view.items.findIndex((item) => item.file === opened);
        if (at >= 0) {
          open(at);
        } else {
          opened = null;
          roving.stop(0);
          showFile(null);
        }
        $('files-note').textContent = view.note;
        $('files-note').hidden = !view.note;
        $('panel-done').removeAttribute('aria-busy');
        showState($, 'panel', READ_STATES, 'done');
        return view;
      },
    };
  }

  // The licences screen on the page. Its states are working (the licences are
  // being read), failed, empty (the call listed no package and no font) and
  // done, which shows the list beside the opened item's detail.
  const LICENCE_STATES = ['working', 'failed', 'empty', 'done'];
  function licencesScreen(page) {
    const { $, el, clear } = page;
    const roving = rovingList(page, $('licences-list'));

    function showItem(item) {
      $('licences-name').textContent = item.name;
      $('licences-licence').textContent = item.licence;
      const box = $('licences-texts');
      clear(box);
      for (const line of item.lines) box.append(el('p', line));
      for (const t of item.texts) box.append(el('h4', t.file), el('pre', t.text));
      // The credits page is asked for again for each item, so it is closed.
      $('licences-credits').hidden = item.credits === null;
      $('show-credits').disabled = !item.credits;
      $('show-credits').dataset.url = item.credits || '';
      $('credits').hidden = true;
      $('licences-detail').scrollTop = 0;
    }

    return {
      working() {
        showState($, 'licences', LICENCE_STATES, 'working');
      },
      failed(why) {
        $('licences-failed-why').textContent = why;
        showState($, 'licences', LICENCE_STATES, 'failed');
      },
      // What the licences call gave, the first item opened. Gives its view.
      done(screen) {
        const view = licenceList(screen);
        const buttons = [];
        for (const group of view.groups) {
          $(`${group.key}-count`).textContent = group.count;
          const list = $(group.key);
          clear(list);
          for (const item of group.items) {
            const at = buttons.length;
            const button = itemButton(el, `licence-${at}`, [['t', item.name], ['r', item.licence]]);
            button.setAttribute('aria-controls', 'licences-detail');
            button.addEventListener('click', () => {
              roving.mark(at);
              showItem(item);
            });
            list.append(listItem(el, button));
            buttons.push(button);
          }
          const failures = $(`${group.key}-failures`);
          clear(failures);
          for (const line of group.failures) failures.append(el('li', line));
          failures.hidden = !group.failures.length;
        }
        roving.set(buttons);
        if (!view.listed) {
          showState($, 'licences', LICENCE_STATES, 'empty');
          return view;
        }
        roving.mark(0);
        showItem(view.items[0]);
        showState($, 'licences', LICENCE_STATES, 'done');
        return view;
      },
    };
  }

  Object.assign(exports, { savedList, BUILD, checkTally, bytes, fullPath, panelList, panelWorkingText, licenceList, NO_ELECTRON_LICENCE, CREDITS_NOTE, NO_CREDITS, rovingList, buildScreen, panelScreen, licencesScreen });
})(typeof module === 'object' && module.exports ? module.exports : (window.cbWorking = {}), typeof module === 'object' && module.exports ? require('./views') : window.cbViews);
