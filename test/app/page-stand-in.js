'use strict';

// A stand-in for the app's page, for tests in Node of what only the page's
// script does after load (app-page.test.js, check-page.test.js,
// deadlines-page.test.js, working-page.test.js and top-bar.test.js). The script
// (app/renderer/app.js) runs against a document that holds the ids of
// index.html and, of its words, the release marker's alone, and a preload API
// that answers each call and writes down what it was asked.
//
// The stand-in does not draw, lay out or move focus as Chromium does, so what
// it cannot tell, such as contrast, what Tab reaches and whether the focus
// shows, stays with the Windows run (screens-electron.test.js).

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const views = require('../../app/renderer/views');
const working = require('../../app/renderer/working-screens');
const checkReport = require('../../app/renderer/check-report');
const deadlines = require('../../app/renderer/deadlines');
const { CALL_NAMES } = require('../../app/main/api');

const renderer = path.join(__dirname, '..', '..', 'app', 'renderer');
const SOURCE = fs.readFileSync(path.join(renderer, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
const IDS = new Set([...HTML.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
// The ids index.html gives the attribute hidden, and those it gives disabled,
// so the stand-in starts as the page does.
const TAGS = [...HTML.matchAll(/<[a-z][a-z0-9]*\b[^>]*\bid="([^"]+)"[^>]*>/g)];
const START = {
  hidden: new Set(TAGS.filter((m) => /\shidden(?=[\s>])/.test(m[0])).map((m) => m[1])),
  disabled: new Set(TAGS.filter((m) => /\sdisabled(?=[\s>])/.test(m[0])).map((m) => m[1])),
};

// The release marker's own words, which the script adds the version to. It is
// the one element whose words the stand-in starts with.
const MARKER = /<p id="release-marker">([^<]*)<\/p>/.exec(HTML)[1];

class Element {
  constructor(page, id, tag) {
    this.page = page;
    this.id = id;
    this.tag = tag;
    this.hidden = START.hidden.has(id);
    this.children = [];
    this.dataset = {};
    this.listeners = {};
    this.attributes = {};
    this.tabIndex = -1;
    this.scrollTop = 0;
    // Where the element lies in the one it is measured from. The stand-in lays
    // nothing out, so each element says its id, and a test can tell which
    // element a scroll was taken from.
    this.offsetTop = `the top of #${id}`;
    this.className = '';
    this.value = '';
    this.disabled = START.disabled.has(id);
    this.selected = false;
    this.text = id === 'release-marker' ? MARKER : '';
  }

  get textContent() {
    return this.text;
  }

  set textContent(value) {
    this.text = String(value);
    if (this.id === 'status') this.page.said.push({ text: this.text, shown: this.page.shown() });
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get lastChild() {
    return this.children.at(-1) || null;
  }

  get options() {
    return this.children;
  }

  get rows() {
    return this.children;
  }

  // A table's head, as the script reaches it once it has appended one.
  get tHead() {
    return this.children.find((node) => node.tag === 'thead') || null;
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  // Chromium lays the page out when the element that holds the focus is taken
  // out of it, and the work area's scroll is then cut to what is left of the
  // page. The stand-in lays nothing out, so it counts each such removal.
  removeChild(node) {
    if (under(node).includes(this.page.document.activeElement)) this.page.focusTakenOut += 1;
    this.children.splice(this.children.indexOf(node), 1);
  }

  // The children given take the place of the ones before, in one step.
  replaceChildren(...nodes) {
    this.children = [...nodes];
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }

  focus() {
    this.page.document.activeElement = this;
  }

  // The stand-in scrolls nothing, so it writes down each element asked to be
  // scrolled into view, with how.
  scrollIntoView(options) {
    this.page.scrolledIntoView.push({ id: this.id, options });
  }

  // The first element under this one that holds a data-key, which is the one
  // selector the script asks for (a row's control, in readRows).
  querySelector(selector) {
    const key = /^\[data-key="([^"]+)"\]$/.exec(selector);
    if (!key) throw new Error(`the stand-in does not read the selector ${selector}`);
    return under(this).find((node) => node !== this && node.dataset.key === key[1]) || null;
  }
}

// The elements under a node, itself first, in document order. A node the
// script gave text to, such as the text between two buttons, is not an element.
const under = (node) => (node instanceof Element ? [node, ...node.children.flatMap(under)] : []);

// What the page script reads and writes of the world, as a page of index.html.
// answers: what each preload call gives, by name, as a function of the page.
function boot(answers) {
  const page = { said: [], calls: [], asked: [], elements: new Map(), ids: IDS, focusTakenOut: 0, scrolledIntoView: [] };
  page.shown = () => views.SCREENS.filter((s) => !page.element(s).hidden);
  // An id is one of index.html's, or one the script gave to an element it made.
  const made = [];
  page.element = (id) => {
    const own = made.findLast((node) => node.id === id && page.attached(node));
    if (own) return own;
    if (!IDS.has(id)) throw new Error(`the script asked for #${id}, which index.html does not hold`);
    if (!page.elements.has(id)) page.elements.set(id, new Element(page, id, null));
    return page.elements.get(id);
  };
  // Whether an element the script made is under an element of index.html now.
  page.attached = (node) => [...page.elements.values()].some((root) => under(root).includes(node));
  page.document = {
    activeElement: null,
    getElementById: page.element,
    createElement: (tag) => {
      made.push(new Element(page, null, tag));
      return made.at(-1);
    },
  };
  // The page starts as index.html does, the Matter screen on show and the rest
  // hidden: each element takes its hidden and its disabled from index.html.
  const courtBundler = Object.fromEntries(
    CALL_NAMES.map((name) => [
      name,
      async (...args) => {
        page.calls.push(name);
        page.asked.push([name, ...args]);
        return answers[name] ? answers[name](page, ...args) : { ok: false, error: { name: 'Refusal', code: 'unexpected', message: `the test gave no answer for ${name}`, ruleId: null } };
      },
    ]),
  );
  page.window = { courtBundler, cbViews: views, cbWorking: working, cbCheckReport: checkReport, cbDeadlines: deadlines };
  vm.runInNewContext(SOURCE, { window: page.window, document: page.document, console });
  page.press = (id) => Promise.all((page.element(id).listeners.click || []).map((l) => l({ target: page.element(id) })));
  // A key pressed while the element with the id `on` has the focus, given to
  // each keydown listener of the element with the id `at`, as a key event
  // bubbles to it. Gives whether a listener prevented the key's own action.
  page.key = (at, on, key) => {
    page.element(on).focus();
    const event = { key, target: page.element(on), prevented: false, preventDefault() { this.prevented = true; } };
    for (const l of page.element(at).listeners.keydown || []) l(event);
    return event.prevented;
  };
  // The page's promises run to their end: each call answers on a later turn.
  page.settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  page.count = (name) => page.calls.filter((c) => c === name).length;
  // What each call of one name was given, in order, as lists of its arguments.
  page.given = (name) => page.asked.filter(([n]) => n === name).map(([, ...args]) => args);
  // A list of facts of the page, as { term: value }.
  page.facts = (id) => {
    const nodes = page.element(id).children;
    return Object.fromEntries(Array.from({ length: nodes.length / 2 }, (_, i) => [nodes[2 * i].text, nodes[2 * i + 1].text]));
  };
  // The elements the script put under the element with an id, itself first, in
  // document order. The stand-in holds no tree of index.html's own elements.
  page.under = (id) => under(page.element(id));
  // The text a person reads under the element with an id: each element's own
  // text, in document order, of the elements that are not hidden.
  page.text = (id) => {
    const read = (node) => (!(node instanceof Element) || node.hidden ? [] : [node.text, ...node.children.flatMap(read)]);
    return read(page.element(id)).filter(Boolean);
  };
  return page;
}

module.exports = { boot, IDS, Element };
