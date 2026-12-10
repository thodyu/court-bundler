'use strict';

// The Deadlines screen (build issue 204, spec F4 and 12.2), in a file of its own: what it
// shows, made from what readDeadlines gave, and the screen itself, which draws
// those views and makes the screen's calls. A view shows what the time engine
// returned and adds no rule of its own. The page loads this file as a script
// after views.js, and the tests load it in Node (test/app/deadlines.test.js
// for the views and test/app/deadlines-page.test.js for the screen, which takes
// the document and the preload API as arguments).
//
// Nothing here lifts the live-use lock (ruling 5). The screen makes three
// calls: readDeadlines, recordProposal and the Confirm of a date.

(function deadlines(exports, views) {
  const { plural, text } = views;
  const WHERE = { in: 'in Singapore', out: 'out of Singapore' };

  // The last sentence of the plain notice (spec section 12), which the notice
  // shows until the lock of an open matter is read.
  const IN_DEMO_MODE = 'The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.';

  // The demo-mode notice, which is this screen's own (ruling 2) and is on show
  // whatever else the screen shows. lock: readDeadlines' lock, or null before it
  // is read. acting: the acting user, or null for the Windows user. It gives the
  // lock's banner and its note, and who the app acts as, in the words of
  // views.bannerView.
  function noticeView({ matter, lock, acting }) {
    const read = matter && lock ? lock : null;
    const lifted = Boolean(read && read.lifted);
    return {
      title: 'Demo mode for deadlines',
      banner: lifted ? 'Off: the live-use lock is lifted.' : (read && read.banner) || IN_DEMO_MODE,
      note: read && read.note ? read.note : null,
      acting: views.bannerView({ matter, lock, acting }).acting,
    };
  }

  const sourceText = (s) => (s ? [s.name, s.para ? `para ${s.para}` : null, s.lastUpdated ? `last updated ${s.lastUpdated}` : null].filter(Boolean).join(', ') : '');
  const flags = (list) => (list || []).map((c) => `${c.ruleId}: ${c.reason}`).join('\n');
  // A flag as the check report prints it, "confirm: " first (engine/report/html.js).
  const flagged = (list) => (list || []).map((c) => `confirm: ${c.ruleId}: ${c.reason}`).join('\n');
  const quoted = (q) => (Array.isArray(q) ? q.join('\n') : text(q));
  // The approval record, with the flags the lawyer confirmed, which leave the
  // date's Flag once it is confirmed.
  const confirmedText = (c) => `${c.name} (${c.role}) on ${c.pc} at ${c.at}${c.confirm && c.confirm.length ? `. Confirmed with: ${flags(c.confirm)}` : ''}`;

  // What the trigger was given.
  function entered(p) {
    const i = p.input;
    if (i.served) return `${i.served.date} ${i.served.time}`;
    if (i.hearing) return `Hearing ${i.hearing}`;
    return `From ${i.from}, ${plural(i.days, 'day', 'days')}`;
  }

  // A proposal's caption. A statement of claim's also says where the
  // originating claim was served, or that it was not given (build issue 115, R13).
  function caption(p, i) {
    const where = p.trigger.where ? `, ${WHERE[p.trigger.where] || p.trigger.where}` : '';
    const claim = p.trigger.claimWhere ? `, originating claim served ${WHERE[p.trigger.claimWhere] || p.trigger.claimWhere}` : ', where the originating claim was served is not given';
    return `Proposal ${i}: ${p.trigger.label}${where}${p.trigger.kind === 'statement-of-claim' ? claim : ''}`;
  }

  // The word of a flagged date, and the next working day beside a date on a
  // non-court day. The date itself is shown as the engine gave it, never moved.
  const flagWord = (r) => (r.confirm && r.confirm.length ? 'confirm' : '');
  const nextDay = (r) => (r.nextWorkingDayDisplay ? `Next working day ${r.nextWorkingDayDisplay}` : '');

  // A time rule a date was computed under: its number, title, rule ID or label,
  // its effect on this date, and its words with their source and notes.
  const ruleView = (x) => ({ n: String(x.n), title: x.title, ruleId: text(x.ruleId), label: text(x.label), effect: text(x.effect), quote: quoted(x.quote), source: sourceText(x.source), note: [x.note, x.quoteNote].filter(Boolean).join(' ') });

  // One date of the proposal on show. While a staff user acts, its Action says
  // only a lawyer can confirm, and it has no action, so no call is made (ruled
  // on build issue 32, moment 4). The main process refuses a staff confirm all the same. A
  // date that is confirmed, or that the court directed, has no Action, since
  // the engine refuses to confirm either. After a Confirm the focus goes to the
  // date's heading, since its button is gone.
  function dateView(p, i, r, staff) {
    const id = `deadlines-date-${i}-${r.ruleId}`;
    const open = r.status === 'Proposed';
    const facts = [
      ['Period', r.period],
      ['Rule ID', r.ruleId],
      ['Rule cited', r.ruleCited],
    ];
    if (flagWord(r)) facts.push(['Flag', flagged(r.confirm)]);
    if (r.nextWorkingDayDisplay) facts.push(['Next working day', r.nextWorkingDayDisplay]);
    if (r.confirmedBy) facts.push(['Confirmed by', confirmedText(r.confirmedBy)]);
    if (r.directed) facts.push(['Directed by the court', `Entered by ${r.directed.name}. The default date: ${r.default.display}`]);
    if (r.extension && !r.directed) facts.push(['Extended by consent', `${plural(r.extension.days, 'day', 'days')} by consent, entered by ${r.extension.name} (${r.extension.role}) on ${r.extension.pc} at ${r.extension.at}. The default date: ${r.default.display}`]);
    return {
      id,
      document: r.document,
      date: r.display,
      status: r.status,
      flag: flagWord(r),
      next: nextDay(r),
      facts,
      action: open && !staff ? { id: `confirm-${i}-${r.ruleId}`, label: 'Confirm', call: 'confirmDeadline', arg: { proposal: p.id, row: r.ruleId }, done: `${r.document}: ${r.display} is confirmed.`, focus: id } : null,
      actionNote: open && staff ? 'Only a lawyer can confirm' : null,
      words: { source: sourceText(r.source), quote: quoted(r.quote), note: text(r.quoteNote) },
      rules: r.timeRules.map(ruleView),
      extensionRules: r.extension ? r.extension.timeRules.map(ruleView) : null,
      notes: [...r.issues, ...r.refusedExtensions.map((e) => e.reason)],
    };
  }

  // The proposal on show: its caption, what was entered and the day it counts
  // as served with the time rule's effect and any flag, and each of its dates.
  function detailView(p, i, staff) {
    const service = [['Entered', entered(p)]];
    if (p.service) {
      service.push(['Deemed served', p.service.display]);
      for (const x of p.service.timeRules || []) if (x.effect) service.push([x.title, x.effect]);
      if (p.service.confirm && p.service.confirm.length) service.push(['Flag', flagged(p.service.confirm)]);
    }
    return { id: p.id, caption: caption(p, i), service, dates: p.rows.map((r) => dateView(p, i, r, staff)) };
  }

  // What the screen shows. v: what readDeadlines gave, or null before it is
  // read. matter: the open matter, or null. acting: the acting user, or null.
  // selected: the ID of the proposal chosen in the list. The list holds each
  // proposal the matter holds, in the order they were made, each with its dates.
  // The detail is the chosen proposal's, or the newest one's when none is chosen
  // or the chosen one is gone. state says which of the screen's states this is:
  // 'none' with no matter open, 'unread' before the deadlines are read, 'empty'
  // for a matter with no proposal, and 'list'.
  function screenView(v, { matter = null, acting = null, selected = null } = {}) {
    if (!v) return { state: matter ? 'unread' : 'none', count: '', items: [], detail: null, calendar: null, notes: [] };
    const staff = Boolean(acting && acting.role !== 'lawyer');
    const found = v.proposals.findIndex((p) => p.id === selected);
    const at = found < 0 ? v.proposals.length - 1 : found;
    return {
      state: v.proposals.length ? 'list' : 'empty',
      count: String(v.proposals.length),
      items: v.proposals.map((p, n) => ({
        id: p.id,
        at: `deadlines-item-${n + 1}`,
        name: `Proposal ${n + 1}`,
        title: p.trigger.label,
        entered: `Entered ${entered(p)}`,
        dates: p.rows.map((r) => ({ document: r.document, date: r.display, ruleId: r.ruleId, status: r.status, flag: flagWord(r), next: nextDay(r) })),
        current: n === at,
      })),
      detail: at < 0 ? null : detailView(v.proposals[at], at + 1, staff),
      calendar: ['Calendar', `${v.calendar.from} to ${v.calendar.to}, ${plural(v.calendar.added, 'row', 'rows')} added by the firm`],
      notes: [v.calendar.notice, ...(v.calendar.issues || []), ...v.issues],
    };
  }

  // The failed state: what was not done, and the refusal as the main process
  // gave it.
  const FAILED = { propose: 'No dates were proposed', read: 'The deadlines were not read', confirm: 'The date was not confirmed' };
  function failedView(kind, error) {
    if (!Object.hasOwn(FAILED, kind)) throw new Error(`The Deadlines screen has no failed state named ${kind}.`);
    return { title: FAILED[kind], text: views.refusalText(error) };
  }

  // The form's fields, by the key views.proposalForm gives each, with the part
  // of its id after "deadlines-". A field is in a row with the id of its control
  // and "-field".
  const FIELD_IDS = { servedDate: 'served-date', servedTime: 'served-time', where: 'where', claimWhere: 'claim-where', hearing: 'hearing', from: 'from', days: 'days' };
  const TAKES = {
    'originating-claim': ['servedDate', 'servedTime'],
    'statement-of-claim': ['servedDate', 'servedTime', 'where'],
    'originating-application': ['servedDate', 'servedTime', 'where'],
    'special-date-hearing': ['hearing'],
    period: ['from', 'days'],
  };

  // The fields the form shows for a trigger: the ones views.proposalRequest
  // sends for it, and no other.
  const formFields = (trigger) => (Object.hasOwn(TAKES, trigger) ? [...TAKES[trigger], ...(views.asksClaimWhere(trigger) ? ['claimWhere'] : [])] : []);

  // What to enter in each field a proposal cannot be made without. Where the
  // originating claim was served is not one: it may be left unsaid.
  const ENTER = {
    servedDate: 'Enter the date of service.',
    servedTime: 'Enter the time of service.',
    hearing: 'Enter the hearing day.',
    from: 'Enter the day the period runs from.',
    days: 'Enter the number of days.',
  };

  // The first field of the form, in its order, that its trigger takes and that
  // is left empty, with what to enter, or null when there is none. The screen
  // says so itself and makes no call, since the main process would refuse the
  // request by the name of its argument, which is no word of the form's.
  function missingField(form) {
    const field = formFields(form.trigger).find((key) => Object.hasOwn(ENTER, key) && String(form[key]).trim() === '');
    return field ? { field, text: ENTER[field] } : null;
  }

  // The screen: it draws the views above on the page and makes the screen's
  // calls. document: the page's. cb: the preload API. state: the page's own,
  // with the open matter, its fields, the acting user and the lock, which the
  // screen reads each time it draws and whose lock it sets when it has read the
  // deadlines. status: writes the status line. shell: draws the top bar's
  // acting user and switch again, after the lock is read. $, clear and facts are
  // the page's own helpers, and make is its el, each in one copy (standard 14).
  function screen({ document, cb, state, status, shell, $, el: make, clear, facts }) {
    // What the screen holds between two draws: the matter it last opened for,
    // the deadlines as last read, the chosen proposal, the failed state on show,
    // what the screen is doing and the ids of the list's items.
    const held = { matter: null, value: null, selected: null, failed: null, working: '', items: [] };

    // The page's el, with a class name when one is given.
    function el(tag, words, className) {
      const node = make(tag, words);
      if (className) node.className = className;
      return node;
    }

    function showNotice() {
      const v = noticeView(state);
      $('demo-title').textContent = v.title;
      $('demo-banner').textContent = v.banner;
      $('demo-note').textContent = v.note || '';
      $('demo-note').hidden = !v.note;
      $('demo-acting').textContent = v.acting;
    }

    // A date's status, its flag word and the next working day, as one line,
    // after its rule ID when one is given.
    function marks(d, ruleId) {
      const line = el('span', null, 'marks');
      if (ruleId) line.append(el('span', ruleId, 'rid'));
      // The status's mark is the shell's, which the stylesheet reads from
      // data-status, as on every screen that shows a status.
      const st = el('span', d.status, 'st');
      st.dataset.status = d.status.toLowerCase();
      line.append(st);
      if (d.flag) line.append(el('span', d.flag, 'flag'));
      if (d.next) line.append(el('span', d.next, 'next'));
      return line;
    }

    // The list: one button for each proposal. Tab enters the list once, at the
    // proposal on show, the arrow keys move within it (listKey below) and Enter
    // shows the proposal that holds the focus (build issue 201, ruling 7).
    function showList(v) {
      $('deadlines-count').textContent = v.count;
      const box = $('deadlines-list');
      clear(box);
      for (const item of v.items) {
        const button = el('button');
        button.type = 'button';
        button.id = item.at;
        button.tabIndex = item.current ? 0 : -1;
        if (item.current) button.setAttribute('aria-current', 'true');
        const head = el('span', null, 'item-h');
        head.append(el('span', item.name, 'item-name'), el('span', item.entered, 'item-entered'));
        button.append(head, el('span', item.title, 'item-title'));
        for (const d of item.dates) {
          const row = el('span', null, 'item-date');
          row.append(el('span', d.document, 'doc'), el('span', d.date, 'day'), marks(d, d.ruleId));
          button.append(row);
        }
        button.addEventListener('click', () => choose(item));
        const li = el('li');
        li.append(button);
        box.append(li);
      }
    }

    function showRules(title, rules) {
      const list = el('ol', null, 'rules');
      for (const x of rules) {
        const li = el('li');
        const body = el('div');
        const line = el('p');
        line.append(el('strong', x.title), ' ', el('span', `${[x.ruleId, x.label].filter(Boolean).join(', ')}.`, 'muted'), ' ', el('span', x.effect));
        body.append(line);
        if (x.quote) {
          const words = el('details');
          words.append(el('summary', 'Words and source'), el('p', x.source, 'src'), el('p', x.quote, 'words'));
          if (x.note) words.append(el('p', x.note, 'muted'));
          body.append(words);
        } else if (x.note) {
          body.append(el('p', x.note, 'muted'));
        }
        li.append(el('span', x.n, 'n'), body);
        list.append(li);
      }
      return [el('h5', title), list];
    }

    function showDate(d) {
      const box = el('article', null, 'date');
      const title = el('h4', d.document);
      title.id = d.id;
      title.tabIndex = -1;
      box.setAttribute('aria-labelledby', d.id);
      const day = el('p', null, 'date-day');
      day.append(el('span', d.date, 'day'), marks(d));
      const dl = el('dl', null, 'kv');
      facts(dl, d.facts);
      if (d.action || d.actionNote) {
        const cell = el('dd');
        if (d.action) {
          const button = el('button', d.action.label);
          button.type = 'button';
          button.id = d.action.id;
          button.setAttribute('aria-describedby', d.id);
          button.addEventListener('click', () => confirm(d.action));
          cell.append(button);
        } else {
          cell.append(el('span', d.actionNote, 'act-note'));
        }
        dl.append(el('dt', 'Action'), cell);
      }
      const quote = el('div', null, 'quote');
      quote.append(el('p', d.words.source, 'src'), el('p', d.words.quote, 'words'));
      if (d.words.note) quote.append(el('p', d.words.note, 'muted'));
      box.append(title, day, dl, el('h5', "The rule's words"), quote, ...showRules('Time rules', d.rules));
      if (d.extensionRules) box.append(...showRules('Time rules of the extension', d.extensionRules));
      for (const line of d.notes) box.append(el('p', line, 'result-note'));
      return box;
    }

    function showDetail(v) {
      // The proposal's parts take the place of the ones before in one step. Taken
      // out one by one, a Confirm that holds the focus would go while the box
      // empties, and Chromium lays the page out then, with the work area
      // scrolled back to what is left of it.
      const box = $('deadlines-proposal');
      box.hidden = !v.detail;
      const parts = [];
      if (v.detail) {
        const dl = el('dl', null, 'kv');
        facts(dl, v.detail.service);
        const title = el('h3', v.detail.caption);
        title.id = 'deadlines-caption';
        parts.push(title, dl, ...v.detail.dates.map(showDate));
      }
      box.replaceChildren(...parts);
      const notes = $('deadlines-notes');
      clear(notes);
      for (const line of v.notes) notes.append(el('p', line, 'result-note'));
    }

    // Draws the screen from what it holds and the page's state. The notice is
    // drawn on every state.
    function show() {
      const v = screenView(held.value, { matter: state.matter, acting: state.acting, selected: held.selected });
      showNotice();
      $('deadlines').setAttribute('aria-busy', held.working ? 'true' : 'false');
      $('deadlines-working').textContent = held.working;
      $('deadlines-working').hidden = !held.working;
      $('deadlines-failed').hidden = !held.failed;
      $('deadlines-failed-title').textContent = held.failed ? held.failed.title : '';
      $('deadlines-failed-text').textContent = held.failed ? held.failed.text : '';
      $('deadlines-none').hidden = v.state !== 'none';
      $('deadlines-empty').hidden = v.state !== 'empty';
      // The calendar's line and "Read the deadlines again" are an open matter's.
      $('deadlines-calendar').textContent = v.calendar ? `${v.calendar[0]} ${v.calendar[1]}` : '';
      $('deadlines-foot').hidden = v.state === 'none';
      held.items = v.items.map((item) => item.at);
      showList(v);
      showDetail(v);
      // The list scrolls on its own, under the form, so the item of the
      // proposal on show is brought into its view, by as little as it takes.
      const current = v.items.find((item) => item.current);
      if (current) $(current.at).scrollIntoView({ block: 'nearest' });
      return v;
    }

    // The proposal chosen in the list, shown beside it. Its item keeps the focus.
    function choose(item) {
      held.selected = item.id;
      show();
      $(item.at).focus();
    }

    // A key of the list, pressed on one of its items. It is the list's own at
    // an end too, where it moves nothing, so the work area does not scroll
    // under it.
    function listKey(event) {
      const items = held.items.map($);
      const at = items.indexOf(document.activeElement);
      if (at < 0 || !views.isListKey(event.key)) return;
      event.preventDefault();
      const to = views.listKey(items.length, at, event.key);
      if (to !== null) items[to].focus();
    }

    // The matter's deadlines as the time engine gives them, and its lock. A
    // refusal shows the failed state, with nothing of a reading before it.
    async function read() {
      held.working = 'Reading the deadlines.';
      show();
      const r = await cb.readDeadlines();
      held.working = '';
      if (r.ok) {
        held.value = r.value;
        state.lock = r.value.lock;
      } else {
        held.value = null;
        held.failed = failedView('read', r.error);
        status(views.refusalText(r.error));
      }
      shell();
      show();
      return r.ok;
    }

    // The screen opened from the rail, after a choice of matter, and after a
    // switch of the acting user: with no matter open it only draws.
    function open() {
      held.failed = null;
      // Nothing read for another matter is shown for this one.
      if (held.matter !== state.matter) Object.assign(held, { matter: state.matter, value: null, selected: null });
      if (state.matter) return read();
      shell();
      show();
      return Promise.resolve(true);
    }

    // "Read the deadlines again": as open, and the status line says it is done.
    async function again() {
      if ((await open()) && state.matter) status('The deadlines are read again.');
    }

    function fields() {
      const trigger = $('deadlines-trigger').value;
      const shown = formFields(trigger);
      for (const [key, id] of Object.entries(FIELD_IDS)) $(`deadlines-${id}-field`).hidden = !shown.includes(key);
      $('deadlines-where-label').textContent = views.whereLabel(trigger);
    }

    // The field marked as the one to fill, or none. Its words are the failed
    // state's, which the mark points at.
    function mark(field) {
      for (const [key, id] of Object.entries(FIELD_IDS)) {
        const control = $(`deadlines-${id}`);
        if (key === field) {
          control.setAttribute('aria-invalid', 'true');
          control.setAttribute('aria-describedby', 'deadlines-failed-text');
        } else {
          control.removeAttribute('aria-invalid');
          control.removeAttribute('aria-describedby');
        }
      }
    }

    function fill(form) {
      $('deadlines-trigger').value = form.trigger;
      for (const [key, id] of Object.entries(FIELD_IDS)) $(`deadlines-${id}`).value = form[key];
      mark(null);
      fields();
    }

    const form = () => ({ trigger: $('deadlines-trigger').value, ...Object.fromEntries(Object.entries(FIELD_IDS).map(([key, id]) => [key, $(`deadlines-${id}`).value])) });

    // The saved input chosen in the list, put in the form.
    function fillSaved() {
      const chosen = $('deadlines-saved').value;
      fill(views.proposalForm(Object.hasOwn(state.fields, chosen) ? state.fields[chosen].value : null));
      status('The form holds the saved inputs.');
    }

    // A proposal of the form's trigger. The new proposal is the one on show. A
    // refusal shows the failed state above what the matter already holds.
    async function propose() {
      // A second press while the first is still proposing makes no second proposal.
      if (held.working) return undefined;
      // An open matter's form with a field left empty makes no call: the screen
      // says what to enter, and the field takes the focus. With no matter open
      // the main process says so, which comes before any field.
      const missing = state.matter ? missingField(form()) : null;
      mark(missing ? missing.field : null);
      if (missing) {
        held.failed = { title: FAILED.propose, text: missing.text };
        show();
        $(`deadlines-${FIELD_IDS[missing.field]}`).focus();
        return status(missing.text);
      }
      held.failed = null;
      held.working = 'Proposing the dates.';
      status(held.working);
      show();
      const r = await cb.recordProposal(views.proposalRequest(form()));
      if (!r.ok) {
        held.working = '';
        held.failed = failedView('propose', r.error);
        show();
        return status(views.refusalText(r.error));
      }
      held.selected = r.value.proposal;
      if (await read()) status(views.proposedText(r.value.result.rows.length));
      return undefined;
    }

    // A date's Confirm, then the deadlines read again. The date's heading takes
    // the focus, since a confirmed date has no button to keep it.
    async function confirm(action) {
      held.failed = null;
      const r = await cb[action.call](action.arg);
      if (!r.ok) held.failed = failedView('confirm', r.error);
      const done = await read();
      if (!r.ok) {
        // The reading cleared nothing of the refusal, which is still on show.
        return status(views.refusalText(r.error));
      }
      if (done) {
        $(action.focus).focus();
        status(action.done);
      }
      return undefined;
    }

    for (const [value, label] of views.TRIGGERS) {
      const option = el('option', label);
      option.value = value;
      $('deadlines-trigger').append(option);
    }
    $('deadlines-trigger').addEventListener('change', fields);
    $('deadlines-fill').addEventListener('click', fillSaved);
    $('deadlines-propose').addEventListener('click', propose);
    $('deadlines-read').addEventListener('click', again);
    $('deadlines-list').addEventListener('keydown', listKey);
    fill(views.proposalForm(null));
    show();

    return { open, show };
  }

  Object.assign(exports, { noticeView, screenView, failedView, formFields, missingField, FIELD_IDS, screen });
})(typeof module === 'object' && module.exports ? module.exports : (window.cbDeadlines = {}), typeof module === 'object' && module.exports ? require('./views') : window.cbViews);
