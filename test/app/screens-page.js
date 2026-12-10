'use strict';

// The scripts the screens' run (screens-main.js) gives the app's page to read
// the shell and the Matter screen of build issue 201, the Check report screen
// of build issue 202 and the Deadlines screen of build issue 204: what the
// shell shows, what the Matter screen shows, who the top bar says acts, what
// the Check report screen shows, what the Deadlines screen shows, each text
// with its colour and what lies behind it, each colour in use, the fonts
// loaded, and the signal tokens. Each is an expression that needs only the
// page, so screens-page.test.js compiles each on any PC, and
// screens-electron.test.js judges what they gave in the pinned Electron.

// The shell: the top bar's words, the screens on show, and the rail's items,
// its current item and the items Tab reaches. A screen is on show when the page
// drew it, whatever its hidden attribute says, since a stylesheet can show a
// hidden one.
const SHELL = `(() => {
  const text = (id) => document.getElementById(id).textContent;
  const rail = [...document.querySelectorAll('#rail button')];
  return {
    title: document.title,
    heading: document.querySelector('h1').textContent,
    tagline: text('tagline'),
    marker: text('release-marker'),
    notice: text('plain-notice'),
    noticeShown: document.getElementById('plain-notice').getClientRects().length > 0,
    screens: [...document.querySelectorAll('main > section')].filter((s) => s.getClientRects().length > 0).map((s) => s.id),
    rail: rail.map((b) => b.id),
    current: rail.filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.id),
    stops: rail.filter((b) => b.tabIndex >= 0).map((b) => b.id),
    focus: document.activeElement === document.body ? null : document.activeElement.id,
  };
})()`;

// The Matter screen: which of its parts show, and what each says.
const MATTER = `(() => {
  const text = (id) => document.getElementById(id).textContent;
  const hidden = (id) => document.getElementById(id).hidden;
  const pairs = (id) => [...document.getElementById(id).querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]);
  return {
    emptyShown: !hidden('matter-empty'),
    openShown: !hidden('matter-open'),
    detailShown: !hidden('matter-detail'),
    noInputsShown: !hidden('matter-open') && !hidden('matter-no-inputs'),
    empty: [text('matter-empty-title'), text('matter-empty-how'), text('matter-empty-safe')],
    noInputs: text('matter-no-inputs'),
    title: text('matter-name'),
    folderName: text('matter-folder-name'),
    folder: text('matter-folder'),
    inputsCount: text('matter-inputs-count'),
    inputs: [...document.getElementById('matter-inputs').children].map((li) => ({ name: li.children[0].textContent, kind: li.children[1].textContent })),
    where: pairs('matter-where'),
    rules: pairs('matter-rules'),
    pc: pairs('matter-pc'),
  };
})()`;

// The Matter screen once it has read the profile and this PC. After the read at start the status line is
// then empty (SETTLED). After a choice of matter it says the matter is open (build issue 219), so a wait that follows
// a choice joins FACTS_READ with the words it expects.
const FACTS_READ = "document.getElementById('matter-rules').children.length > 0 && document.getElementById('matter-pc').children.length > 0";
const SETTLED = `${FACTS_READ} && document.getElementById('status').textContent === ''`;

// Every text on show, for the contrast of ruling 7: its computed colour, size
// and weight, the computed background of each element from its own outwards,
// and what the judge does not model, so the test fails on it and does not pass
// it over: a background image behind it and an opacity under 1. A list's text
// is its chosen option's. A disabled control is marked, since WCAG 1.4.3 leaves
// an inactive control out.
const TEXTS = `(() => {
  const out = [];
  const chain = (e, read) => { const all = []; for (let p = e; p; p = p.parentElement) all.push(read(getComputedStyle(p))); return all; };
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
  const add = (e, text) => {
    const s = getComputedStyle(e);
    out.push({
      text: text.trim().slice(0, 60),
      where: e.id || e.tagName.toLowerCase(),
      color: s.color,
      backgrounds: chain(e, (c) => c.backgroundColor),
      images: chain(e, (c) => c.backgroundImage).filter((i) => i !== 'none'),
      opacity: chain(e, (c) => Number(c.opacity)).reduce((a, b) => a * b, 1),
      size: parseFloat(s.fontSize),
      weight: Number(s.fontWeight),
      disabled: e.matches(':disabled, :disabled *'),
    });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const e = n.parentElement;
    if (n.textContent.trim() && e.tagName !== 'OPTION' && shown(e)) add(e, n.textContent);
  }
  for (const e of document.querySelectorAll('select')) {
    if (shown(e) && e.selectedOptions.length && e.selectedOptions[0].textContent.trim()) add(e, e.selectedOptions[0].textContent);
  }
  return out;
})()`;

// Every colour in use on an element on show, and on its ::before and ::after:
// each distinct value of each property that can hold a colour, with the first
// element that has it, and how many elements were read. The values of a fail's
// own elements are apart, in fail, since the signal colour is theirs alone
// (build issue 202, case 4), and values holds those of every other element. A fail's own
// elements are what says fail on the Check report: a status tag whose word is
// "fail", and in the counts the cell of fail and the number in it, when that
// number is not 0. A line's text, a heading and the detail around a tag are
// not a fail's own.
const COLOURS = `(() => {
  const props = ['color', 'backgroundColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'outlineColor', 'textDecorationColor', 'caretColor', 'boxShadow', 'backgroundImage', 'fill', 'stroke'];
  const ofFail = (e) => {
    const cell = e.closest('#check-counts li');
    if (cell) return cell.dataset.status === 'fail' && cell.dataset.count !== '0' && (e === cell || e.parentElement === cell);
    return e.classList.contains('st') && e.textContent === 'fail';
  };
  const seen = { values: new Map(), fail: new Map() };
  let elements = 0;
  for (const e of document.querySelectorAll('body, body *')) {
    if (!e.getClientRects().length) continue;
    elements += 1;
    const into = ofFail(e) ? seen.fail : seen.values;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(e, pseudo);
      for (const p of props) {
        const value = p + ': ' + s[p];
        if (!into.has(value)) into.set(value, (e.id || e.tagName.toLowerCase()) + (pseudo || ''));
      }
    }
  }
  const list = (map) => [...map].map(([value, where]) => ({ value, where }));
  return { elements, values: list(seen.values), fail: list(seen.fail) };
})()`;

// The Check report screen (build issue 202): which of its four states the page drew, what
// each says, and of a report the counts that lead, the lines in their groups,
// the selected line and the one Tab reaches, the detail and whether it lies
// beside the list, and the report's own facts with the files checked.
const CHECK = `(() => {
  const text = (id) => document.getElementById(id).textContent;
  const shown = (id) => document.getElementById(id).getClientRects().length > 0;
  const box = (id) => document.getElementById(id).getBoundingClientRect();
  const pairs = (id) => [...document.getElementById(id).querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]);
  const cells = (tr) => [...tr.children].map((c) => c.textContent);
  const lines = [...document.getElementById('check-lines').querySelectorAll('button')];
  const [counts, list, detail] = [box('check-counts'), box('check-lines'), box('check-detail')];
  return {
    states: ['check-empty', 'check-working', 'check-failed', 'check-report'].filter(shown),
    empty: [text('check-empty-title'), text('check-empty-how'), text('check-empty-safe')],
    working: [text('check-working-title'), text('check-working-what')],
    failed: [text('check-failed-title'), text('check-failed-why')],
    noFiles: shown('check-no-files'),
    files: [...document.getElementById('check-files').rows].map((tr) => tr.cells[1].textContent),
    canShow: !document.getElementById('check-show').disabled,
    busy: document.getElementById('check-run').getAttribute('aria-disabled') === 'true',
    stale: shown('check-stale') ? text('check-stale') : '',
    subject: text('check-subject'),
    counts: [...document.getElementById('check-counts').children].map((li) => [li.children[0].textContent, li.children[1].textContent]),
    countsLead: counts.height > 0 && counts.bottom <= list.top + 1 && counts.bottom <= detail.top + 1,
    verdict: text('check-verdict'),
    name: text('check-name'),
    groups: [...document.getElementById('check-lines').querySelectorAll('h3')].map((h) => ({ status: h.dataset.status, said: cells(h), lines: [...h.nextElementSibling.querySelectorAll('button')].map(cells) })),
    lines: lines.map((b) => b.id),
    current: lines.filter((b) => b.getAttribute('aria-current') === 'true').map((b) => b.id),
    stops: lines.filter((b) => b.tabIndex >= 0).map((b) => b.id),
    detail: {
      title: text('check-detail-title'),
      status: text('check-detail-status'),
      place: text('check-detail-place'),
      found: shown('check-detail-found') ? text('check-detail-found') : '',
      facts: [...document.getElementById('check-detail-facts').querySelectorAll('dd')].map((dd) => [dd.dataset.fact, dd.previousElementSibling.textContent, dd.textContent]),
      quote: shown('check-detail-quote') ? text('check-detail-quote') : '',
      note: shown('check-detail-note') ? text('check-detail-note') : '',
      beside: detail.width > 0 && detail.left >= list.right - 1 && detail.top < list.bottom && detail.bottom > list.top,
    },
    about: {
      facts: pairs('check-facts'),
      files: [...document.getElementById('check-checked').querySelectorAll('table')].map((t) => ({ caption: t.previousElementSibling.textContent, columns: cells(t.tHead.rows[0]), rows: [...t.tBodies[0].rows].map(cells) })),
    },
    status: text('status'),
  };
})()`;

// Who the top bar says acts (build issue 204, ruling 2): its line, the list of users with
// the one it shows as its choice, whether the list and the switch are on, and
// each element of the top bar that has an id, in the page's order.
const ACTING = `(() => {
  const line = document.getElementById('acting');
  const list = document.getElementById('acting-user');
  return {
    acting: line.textContent,
    actingShown: line.getClientRects().length > 0,
    users: [...list.options].map((o) => ({ text: o.textContent, selected: o.selected, disabled: o.disabled })),
    listOn: !list.disabled,
    canSwitch: !document.getElementById('switch-user').disabled,
    topBar: [...document.querySelectorAll('header [id]')].map((e) => e.id),
  };
})()`;

// The Deadlines screen (build issue 204): which of its states the page drew, what the
// working and the failed state say, the demo-mode notice with the screen that
// holds it and whether it lies under the screen's title, the form's trigger
// and the fields on show, the list of proposals with the one marked as on show
// and the one Tab reaches, the calendar's line, the proposal on show with its
// service and each date (its marks, its facts with the Action, its controls,
// the rule's words, its time rules and its notes), every button of the detail,
// whether the detail lies beside the list, the screen's notes and the status
// line.
const DEADLINES = `(() => {
  const text = (id) => document.getElementById(id).textContent;
  const shown = (id) => document.getElementById(id).getClientRects().length > 0;
  const box = (id) => document.getElementById(id).getBoundingClientRect();
  const words = (root, selector) => [...root.querySelectorAll(selector)].map((e) => e.textContent);
  const pairs = (dl) => [...dl.children].filter((c) => c.tagName === 'DT').map((dt) => [dt.textContent, dt.nextElementSibling.textContent]);
  const rules = (ol) => ({ title: ol.previousElementSibling.textContent, rules: [...ol.children].map((li) => ({ n: li.firstElementChild.textContent, texts: words(li, 'p'), summary: words(li, 'summary') })) });
  const date = (a) => ({
    id: a.querySelector('h4').id,
    labelled: a.getAttribute('aria-labelledby'),
    document: a.querySelector('h4').textContent,
    date: a.querySelector('.date-day .day').textContent,
    marks: words(a, '.date-day .marks > span'),
    facts: pairs(a.querySelector('dl')),
    controls: [...a.querySelectorAll('button, input, select, textarea, a[href]')].map((c) => c.id),
    words: words(a, '.quote p'),
    rules: [...a.querySelectorAll('ol.rules')].map(rules),
    notes: words(a, ':scope > p.result-note'),
  });
  const item = (b) => ({
    at: b.id,
    current: b.getAttribute('aria-current') === 'true',
    stop: b.tabIndex >= 0,
    name: b.querySelector('.item-name').textContent,
    entered: b.querySelector('.item-entered').textContent,
    title: b.querySelector('.item-title').textContent,
    dates: [...b.querySelectorAll('.item-date')].map((row) => ({ document: row.querySelector('.doc').textContent, date: row.querySelector('.day').textContent, marks: words(row, '.marks > span') })),
  });
  const proposal = document.getElementById('deadlines-proposal');
  const [title, notice, list, detail] = [box('deadlines-title'), box('demo'), box('deadlines-list'), box('deadlines-detail')];
  return {
    states: ['deadlines-working', 'deadlines-failed', 'deadlines-none', 'deadlines-empty', 'deadlines-proposal'].filter(shown),
    busy: document.getElementById('deadlines').getAttribute('aria-busy'),
    working: text('deadlines-working'),
    failed: [text('deadlines-failed-title'), text('deadlines-failed-text')],
    notice: {
      shown: shown('demo'),
      within: document.getElementById('demo').closest('main > section').id,
      underTitle: notice.height > 0 && notice.top >= title.bottom - 1 && notice.bottom <= list.top + 1 && notice.bottom <= detail.top + 1,
      title: text('demo-title'),
      banner: text('demo-banner'),
      note: shown('demo-note') ? text('demo-note') : null,
      acting: text('demo-acting'),
    },
    trigger: document.getElementById('deadlines-trigger').value,
    fields: [...document.getElementById('deadlines-form').querySelectorAll('p[id]')].filter((p) => p.getClientRects().length > 0).map((p) => p.id),
    marked: [...document.getElementById('deadlines-form').querySelectorAll('[aria-invalid="true"]')].map((e) => [e.id, e.getAttribute('aria-describedby')]),
    count: text('deadlines-count'),
    items: [...document.getElementById('deadlines-list').querySelectorAll('button')].map(item),
    calendar: shown('deadlines-foot') ? text('deadlines-calendar') : null,
    detail: shown('deadlines-proposal') ? { caption: proposal.querySelector('h3').textContent, service: pairs(proposal.querySelector('dl')), dates: [...proposal.querySelectorAll('article')].map(date) } : null,
    buttons: [...document.getElementById('deadlines-detail').querySelectorAll('button')].map((b) => [b.id, b.textContent]),
    beside: detail.width > 0 && detail.left >= list.right - 1 && detail.top < list.bottom && detail.bottom > list.top,
    notes: words(document.getElementById('deadlines-notes'), 'p'),
    status: text('status'),
  };
})()`;

// The fonts the page declares, once each has loaded or failed.
const FONTS = "document.fonts.ready.then(() => [...document.fonts].map((f) => ({ family: f.family.replace(/[\"']/g, ''), status: f.status })))";

// The tokens the signal check and its own sanity check name.
const TOKENS = `(() => {
  const s = getComputedStyle(document.documentElement);
  const token = (name) => s.getPropertyValue(name).trim();
  return { signal: token('--signal'), wash: token('--signal-wash'), ink: token('--ink'), ground: token('--surface-ground'), panel: token('--surface-panel') };
})()`;

// The logo's mark in the top bar (build issue 206, ruling 1): whether it is drawn, its box in CSS px and the wordmark's,
// whether a screen reader is told of it, the fill each of its paths is drawn in, and the page's zoom, so that the run
// can read its pixels.
const MARK = `(() => {
  const mark = document.getElementById('logo-mark');
  const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  return {
    shown: mark.getClientRects().length > 0,
    inTop: mark.parentElement.classList.contains('brand') && mark.parentElement.parentElement.classList.contains('top') && mark.nextElementSibling === document.querySelector('h1'),
    box: box(mark),
    heading: box(document.querySelector('h1')),
    hidden: mark.getAttribute('aria-hidden'),
    fills: [...mark.querySelectorAll('path')].map((p) => [p.getAttribute('class'), getComputedStyle(p).fill, getComputedStyle(p).stroke]),
    scale: window.devicePixelRatio,
  };
})()`;

// Every status marker on show in the open screen (build issue 220, ruling 4), for
// screens-judge.js's markerProblems: its data-status, its word, whether it is
// the count of no fail (the one count drawn grey), whether it is a fact whose
// value fails (a value of a list of facts with a status, whose word is the
// fact's, review-220 F7), and how its mark is drawn (the ::before's size,
// fill, ring and corners).
const MARKERS = `(() => {
  const open = document.querySelector('main > section:not([hidden])');
  return [...open.querySelectorAll('.st, dd[data-status]')].filter((e) => e.getClientRects().length > 0).map((e) => {
    const s = getComputedStyle(e, '::before');
    // A status word has its own data-status, or the row it lies in (a build's check lines).
    const own = e.dataset.status ? e : e.closest('tr[data-status]');
    return { status: own ? own.dataset.status : null, text: e.textContent.trim(), none: e.dataset.status === 'fail' && e.dataset.count === '0', fact: e.tagName === 'DD', mark: [s.width, s.height, s.backgroundColor, s.boxShadow, s.borderRadius].join(' / ') };
  });
})()`;

// The heading of each state on show in the open screen (build issue 220, ruling 4:
// one look of a state on every screen, and review-220 F1), for
// screens-judge.js's stateHeadProblems: the state's id, the heading's text,
// and its drawn size, weight, case and colour.
const STATE_HEADS = `(() => {
  const open = document.querySelector('main > section:not([hidden])');
  return [...open.querySelectorAll('.state :is(h3, h4)')].filter((e) => e.getClientRects().length > 0).map((e) => {
    const s = getComputedStyle(e);
    return { where: e.closest('.state').id, text: e.textContent.trim().slice(0, 60), size: parseFloat(s.fontSize), weight: Number(s.fontWeight), transform: s.textTransform, color: s.color };
  });
})()`;

module.exports = { SHELL, MATTER, FACTS_READ, SETTLED, TEXTS, COLOURS, ACTING, CHECK, DEADLINES, FONTS, TOKENS, MARKERS, STATE_HEADS, MARK };
