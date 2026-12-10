'use strict';

// The design tokens of the interface (build issue 201, rulings 3, 4, 5 and 7), read as
// text from app/renderer/tokens.css, the one file that holds them, and from the
// stylesheets that use them: style.css, the shell's, and each screen's own
// (build issue 202, ruling 5). The colours are the greys, the solid of the primary button
// and the one signal colour, which is kept for `fail`. Each text colour meets
// WCAG 2.2 AA on each background it may sit on, no stylesheet names a colour,
// size of type or family of its own, the font stack covers Chinese and Tamil,
// and the one font file is loaded from inside the app. The
// rendered page's own contrast is read in the Electron screen run
// (screens-electron.test.js), with the same judge (contrast.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const contrast = require('./contrast');
const { withoutComments, selectors, specificity, compare, parse } = require('./css-read');
const { uiFiles } = require('../../app/main/protocol');

const RENDERER = path.join(__dirname, '..', '..', 'app', 'renderer');
const read = (name) => fs.readFileSync(path.join(RENDERER, name), 'utf8');
// The stylesheets that use the tokens: every .css file of the renderer but
// tokens.css, the shell's first. A screen's own stylesheet is held to the same
// rules as the shell's by being here.
const SHEETS = ['style.css', ...fs.readdirSync(RENDERER).filter((name) => name.endsWith('.css') && !['tokens.css', 'style.css'].includes(name)).sort()];

// Every custom property of a stylesheet, as [name, value].
const properties = (css) => [...withoutComments(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)[;}]/g)].map((m) => [m[1], m[2].trim()]);
// Every rule of a stylesheet, as { selector, body, at }, a rule inside an
// at-rule among them. A sheet with anything the reader cannot judge fails.
const sheet = (css) => {
  const { rules: all, refused } = parse(css);
  assert.deepEqual(refused, [], 'what the reader of the stylesheets cannot judge');
  return all;
};
// The same, as { selector, body }.
const rules = (css) => sheet(css).map(({ selector, body }) => ({ selector, body }));
// Every declaration of a stylesheet, as [property, value].
const declarations = (css) => rules(css).flatMap((r) => r.body.split(';').map((d) => d.split(':')).filter((d) => d.length > 1).map(([p, ...v]) => [p.trim(), v.join(':').trim()]));

// What a colour token is for, by its name. A colour token of any other name fails.
const FAMILIES = [
  ['surface', /^--surface-[a-z0-9-]+$/],
  ['ink', /^--ink(-[a-z0-9]+)?$/],
  ['line', /^--line(-[a-z0-9]+)?$/],
  ['control', /^--line-control$/],
  ['solid', /^--solid(-hover)?$/],
  ['onSolid', /^--on-solid$/],
  ['signal', /^--signal$/],
  ['signalWash', /^--signal-wash$/],
  ['focus', /^--focus$/],
];
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
// The colours CSS knows by name (CSS Color 4). "transparent" is no colour, so a rule may say it.
const NAMED = new Set(
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' '),
);
// Whether a value holds a colour: in a form of its own, or by name as a whole word outside a token's name and a quoted text.
const holdsColour = (value) =>
  COLOUR.test(value) ||
  value
    .replace(/var\(--[a-z0-9-]+\)|"[^"]*"|'[^']*'/gi, ' ')
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((word) => NAMED.has(word));

function colourTokens(css) {
  const out = Object.fromEntries(FAMILIES.map(([family]) => [family, []]));
  const problems = [];
  for (const [name, value] of properties(css)) {
    if (!holdsColour(value)) continue;
    if (!/^#[0-9a-f]{6}$/i.test(value)) {
      problems.push(`${name} is ${value}, not a colour written as #rrggbb`);
      continue;
    }
    const families = FAMILIES.filter(([, pattern]) => pattern.test(name)).map(([family]) => family);
    if (!families.length) problems.push(`${name} is a colour whose name says nothing of what it is for`);
    for (const family of families) out[family].push([name, value]);
  }
  return { ...out, problems };
}

// Every pair of a text colour on a background it may sit on, and each non-text
// colour that must be seen against its surface, with the ratio it needs.
function pairs(t) {
  const out = [];
  const each = (texts, grounds, need) => texts.forEach((text) => grounds.forEach((ground) => out.push({ text, ground, need })));
  // A fail's own words are in the signal colour, and the text beside them on its wash is ink.
  each(t.ink, [...t.surface, ...t.signalWash], 4.5);
  each(t.signal, [...t.surface, ...t.signalWash], 4.5);
  each(t.onSolid, t.solid, 4.5);
  // A form control's boundary and the focus ring (WCAG 1.4.11): 3 to 1.
  each([...t.control, ...t.focus], t.surface, 3);
  return out;
}

const failures = (t) =>
  pairs(t)
    .map((p) => ({ ...p, ratio: contrast.ratio(contrast.parse(p.text[1]), contrast.parse(p.ground[1])) }))
    .filter((p) => p.ratio < p.need)
    .map((p) => `${p.text[0]} on ${p.ground[0]} is ${p.ratio.toFixed(2)} to 1, under the ${p.need} to 1 it needs`);

test('the judge gives the ratios WCAG gives: 21 for black on white, 4.54 for #767676 on white, which passes, and 4.48 for #777777, which does not', () => {
  const on = (text, ground) => contrast.ratio(contrast.parse(text), contrast.parse(ground));
  assert.equal(on('#000000', '#ffffff'), 21);
  assert.equal(on('#fff', '#000'), 21);
  assert.equal(on('#767676', '#ffffff').toFixed(2), '4.54');
  assert.equal(on('#777777', '#ffffff').toFixed(2), '4.48');
  assert.equal(on('rgb(118, 118, 118)', 'rgb(255 255 255)').toFixed(2), '4.54');
  assert.equal(on('#ffffff', '#ffffff'), 1);
});

test('the judge lays a text that is not opaque over its background, and each background over the one behind it, the white canvas last', () => {
  // Black at half strength on white is the grey 127.5, 127.5, 127.5.
  assert.deepEqual(contrast.over(contrast.parse('rgba(0, 0, 0, 0.5)'), contrast.parse('#ffffff')), { r: 127.5, g: 127.5, b: 127.5, a: 1 });
  assert.deepEqual(contrast.parse('rgb(0 0 0 / 50%)'), { r: 0, g: 0, b: 0, a: 0.5 });
  // No background at all is the white canvas, and a clear one changes nothing.
  assert.deepEqual(contrast.behind([]), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(contrast.behind(['rgba(0, 0, 0, 0)', 'rgb(10, 20, 30)', 'rgba(0, 0, 0, 0)']), { r: 10, g: 20, b: 30, a: 1 });
  // The nearest background is first: half black over an opaque red, and the white behind the red is not seen.
  assert.deepEqual(contrast.behind(['rgba(0, 0, 0, 0.5)', 'rgb(200, 0, 0)', 'rgb(255, 255, 255)']), { r: 100, g: 0, b: 0, a: 1 });
  const reading = { text: 'x', color: 'rgba(0, 0, 0, 0.5)', backgrounds: ['rgba(0, 0, 0, 0)'], size: 13, weight: 400 };
  // That grey's luminance is 0.2140, so (1 + 0.05) / (0.2140 + 0.05) is 3.98.
  assert.equal(contrast.judge(reading).ratio.toFixed(2), '3.98');
  assert.deepEqual([contrast.judge(reading).needed, contrast.judge(reading).ok], [4.5, false]);
});

test('large text needs 3 to 1 and any other text 4.5 to 1: 24 px, or 18.66 px when bold', () => {
  assert.deepEqual(
    [[13, 400], [23.9, 400], [24, 400], [18.66, 700], [18.66, 600], [18.5, 700], [30, 700]].map(([size, weight]) => contrast.needed(size, weight)),
    [4.5, 4.5, 3, 3, 4.5, 4.5, 3],
  );
  const grey = { text: 'x', color: '#777777', backgrounds: ['#ffffff'], weight: 400 };
  assert.equal(contrast.judge({ ...grey, size: 13 }).ok, false);
  assert.equal(contrast.judge({ ...grey, size: 24 }).ok, true);
});

test('a colour the judge cannot read, and a reading with no size, throw and are not passed over', () => {
  for (const bad of ['red', 'transparent', 'hsl(0 0% 0%)', 'color(srgb 0 0 0)', '#12345', 'rgb(300, 0, 0)', 'rgba(0, 0, 0, 2)', '', undefined]) assert.throws(() => contrast.parse(bad), /is not a colour this check reads/, String(bad));
  assert.throws(() => contrast.judge({ text: 'x', color: '#000000', backgrounds: [], size: 0, weight: 400 }), /gives no ratio/);
  assert.throws(() => contrast.judge({ text: 'x', color: '#000000', backgrounds: ['none'], size: 13, weight: 400 }), /is not a colour/);
});

// The Electron screen run reads each colour in use on the shell and the Matter
// screen, and this says which of those values name the signal colour (edge case 6).
test('a computed value names a colour when one of its rgb() parts is that colour and is not clear: alone, in a shadow or in a gradient', () => {
  const signal = contrast.parse('#c2410c');
  for (const value of ['color: rgb(194, 65, 12)', 'backgroundColor: rgba(194, 65, 12, 0.5)', 'boxShadow: rgb(194, 65, 12) 2px 0px 0px 0px inset', 'backgroundImage: linear-gradient(rgb(255, 255, 255), rgb(194 65 12 / 40%))', 'boxShadow: rgb(11, 11, 12) 0px 0px 0px 1px, rgb(194, 65, 12) 0px 0px 4px 0px']) {
    assert.equal(contrast.names(value, signal), true, value);
  }
  for (const value of ['color: rgb(194, 65, 13)', 'color: rgb(11, 11, 12)', 'backgroundColor: rgba(194, 65, 12, 0)', 'boxShadow: none', 'backgroundImage: none', 'fill: rgb(0, 0, 0)', '']) {
    assert.equal(contrast.names(value, signal), false, value);
  }
  // A colour in a form the judge does not read is not passed over as no use.
  assert.throws(() => contrast.names('color: color(srgb 0.76 0.25 0.05)', signal), /is not a colour this check reads/);
  assert.throws(() => contrast.names('backgroundColor: oklch(0.6 0.2 40)', signal), /is not a colour this check reads/);
});

test('every colour token is written as #rrggbb and its name says what it is for, and a colour of any other name or form is a problem', () => {
  const t = colourTokens(read('tokens.css'));
  assert.deepEqual(t.problems, []);
  for (const family of ['surface', 'ink', 'line', 'control', 'solid', 'onSolid', 'signal', 'signalWash', 'focus']) assert.ok(t[family].length > 0, `tokens.css holds no ${family} colour`);
  assert.equal(t.signal.length, 1, 'one signal colour');
  const odd = colourTokens(':root { --accent: #ff0000; --ink: rgb(0, 0, 0); --ink-2: #000; --ink-3: black; --surface-a: #ffffff; --space-1: 4px; }');
  assert.deepEqual(odd.problems, ['--accent is a colour whose name says nothing of what it is for', '--ink is rgb(0, 0, 0), not a colour written as #rrggbb', '--ink-2 is #000, not a colour written as #rrggbb', '--ink-3 is black, not a colour written as #rrggbb']);
  assert.deepEqual(odd.surface, [['--surface-a', '#ffffff']]);
});

test('each text colour token meets 4.5 to 1 on each surface token, the signal on its wash too, the solid button its own text, and a control boundary and the focus ring 3 to 1', () => {
  const t = colourTokens(read('tokens.css'));
  assert.ok(pairs(t).length >= t.ink.length * t.surface.length + t.surface.length * 3 + 2, `${pairs(t).length} pairs`);
  assert.deepEqual(failures(t), []);
});

test('the pair check fails on a text colour that is too light on one surface or on the wash, by name', () => {
  const css = ':root { --surface-a: #ffffff; --surface-b: #f1f1f3; --signal-wash: #fff3ed; --ink: #000000; --ink-3: #777777; --line-control: #cfcfd4; }';
  assert.deepEqual(failures(colourTokens(css)), [
    '--ink-3 on --surface-a is 4.48 to 1, under the 4.5 to 1 it needs',
    '--ink-3 on --surface-b is 3.97 to 1, under the 4.5 to 1 it needs',
    // #fff3ed has a luminance of 0.9147 and #777777 of 0.1845: 0.9647 / 0.2345.
    '--ink-3 on --signal-wash is 4.11 to 1, under the 4.5 to 1 it needs',
    '--line-control on --surface-a is 1.55 to 1, under the 3 to 1 it needs',
    '--line-control on --surface-b is 1.38 to 1, under the 3 to 1 it needs',
  ]);
});

// What a stylesheet may not hold of its own: a colour, a size of type or a family.
function ownValues(css) {
  const out = [];
  for (const [property, value] of declarations(css)) {
    if (property.startsWith('--')) continue;
    if (holdsColour(value)) out.push(`${property}: ${value} names a colour`);
    if (['font-size', 'font-family'].includes(property) && !/^(var\(--[a-z0-9-]+\)|inherit)$/.test(value)) out.push(`${property}: ${value} is not a token`);
    if (property === 'font' && value !== 'inherit') out.push(`font: ${value} is not a token`);
  }
  return out;
}

test('no stylesheet names a colour, a size of type or a family of its own: each comes from a token', () => {
  for (const sheet of SHEETS) assert.deepEqual(ownValues(read(sheet)), [], sheet);
  assert.ok(declarations(read('style.css')).some(([p, v]) => p === 'font-size' && v.startsWith('var(--text-')), 'style.css sets no size of type from a token');
  assert.deepEqual(ownValues('a { color: #123456; background: rgb(0 0 0); border: 1px solid White; outline-color: rebeccapurple; font-size: 13px; font-family: Arial; font: 12px x; border: 1px solid var(--line); font-size: var(--text-sm); font: inherit; background: transparent; white-space: nowrap; color: var(--ink); fill: var(--tan-line); content: "red tape"; }'), [
    'color: #123456 names a colour',
    'background: rgb(0 0 0) names a colour',
    'border: 1px solid White names a colour',
    'outline-color: rebeccapurple names a colour',
    'font-size: 13px is not a token',
    'font-family: Arial is not a token',
    'font: 12px x is not a token',
  ]);
  // The page holds no style of its own either.
  assert.doesNotMatch(read('index.html'), /<style|\sstyle=/i);
});

// Under reduced motion nothing moves (build issue 220, the audit of ruling 7): each rule
// that animates has a rule of the same selector that stops it in a
// prefers-reduced-motion block, and a state that is working still shows it.
test('every animation of every stylesheet stops under reduced motion', () => {
  const REDUCE = /^@media\s*\(prefers-reduced-motion:\s*reduce\)$/;
  const animated = [];
  const stopped = new Set();
  for (const name of SHEETS) {
    for (const r of sheet(read(name))) {
      if (r.at.some((a) => a.startsWith('@keyframes'))) continue;
      const reduced = r.at.some((a) => REDUCE.test(a));
      if (reduced && /animation(?:-name)?\s*:\s*none/.test(r.body)) selectors(r.selector).forEach((s) => stopped.add(s));
      if (!reduced && /animation(?:-name)?\s*:\s*(?!none)/.test(r.body)) animated.push(...selectors(r.selector).map((s) => `${name}: ${s}`));
    }
  }
  assert.ok(animated.length >= 1, 'the working state animates, so the guard reads something');
  assert.deepEqual(animated.filter((a) => !stopped.has(a.slice(a.indexOf(': ') + 2))), [], 'animations that go on under reduced motion');
});

// Every rule of the stylesheets, in the order the page loads them, each with
// its sheet.
const cascade = () => SHEETS.flatMap((sheet) => rules(read(sheet)).map((r) => ({ ...r, sheet })));
// Whether the declarations of a rule's body set a property, and to what: the
// last of its declarations, as the browser takes it.
const setting = (body, property) => {
  const found = body.split(';').map((d) => d.split(':')).findLast(([p]) => p.trim() === property);
  return found ? found.slice(1).join(':').trim() : null;
};

// A declaration that comes later in a rule's body takes the place of an earlier
// one, as the browser reads it, so the setting is the last one (review-220, R3).
test('the setting of a property in a rule is its last declaration, and null when the rule sets none', () => {
  assert.equal(setting('outline-offset: -2px; outline-offset: 2px;', 'outline-offset'), '2px');
  assert.equal(setting('outline-offset: 2px; color: red; outline-offset: -2px', 'outline-offset'), '-2px');
  assert.equal(setting('outline-offset: -2px', 'outline-offset'), '-2px');
  assert.equal(setting('color: red;', 'outline-offset'), null);
  assert.equal(setting('', 'outline-offset'), null);
});

// Each selector of the cascade that a later or a more specific rule would lose
// to the rule of `winner`: [{ sheet, selector }] of those that would win over it
// instead, by a specificity above the winner's, or an equal one after it.
function outranking(list, winner, of) {
  const at = list.indexOf(winner);
  const own = specificity(of);
  const out = [];
  list.forEach((r, i) => {
    if (r === winner) return;
    for (const s of selectors(r.selector)) {
      const by = compare(specificity(s), own);
      if (by > 0 || (by === 0 && i > at)) out.push(`${r.sheet}: ${s}`);
    }
  });
  return out;
}

// A pane that takes the focus scrolls inside a screen that fills the work
// area, so a ring drawn outside it is cut off where the pane meets the work
// area's edge (build issue 220, the audit). Each kind of pane the page lets Tab
// stop on draws its ring inside its own box: the shell's rule that insets it
// is there, and no rule of any stylesheet that sets the ring's offset to 0 or
// more outranks it (review-220, F5). A rule that insets the ring further may.
test('each list and detail that Tab stops on draws its focus ring inside its own box, and no rule that draws a ring outside outranks the rule that insets it', () => {
  const html = read('index.html');
  const kinds = new Set([...html.matchAll(/<div\b[^>]*\bclass="(list|detail)"[^>]*\btabindex="0"|<div\b[^>]*\btabindex="0"[^>]*\bclass="(list|detail)"/g)].map((m) => m[1] || m[2]));
  assert.deepEqual([...kinds].sort(), ['detail', 'list'], 'the page has a list and a detail that Tab stops on');
  const all = cascade();
  const PANE = '.panes > :is(.list, .detail):focus-visible';
  const inset = all.find((r) => r.sheet === 'style.css' && selectors(r.selector).includes(PANE) && /^-/.test(setting(r.body, 'outline-offset') || ''));
  assert.ok(inset, `style.css has no ${PANE} { outline-offset: -2px }`);
  const outside = all.filter((r) => r !== inset && setting(r.body, 'outline-offset') !== null && !/^-/.test(setting(r.body, 'outline-offset')));
  assert.ok(outside.length >= 1, "the shell's ring of a control is drawn outside it, so the guard reads one");
  assert.deepEqual(outranking([...outside, inset].sort((a, b) => all.indexOf(a) - all.indexOf(b)), inset, PANE), [], 'rules that draw the ring outside and outrank the inset ring of a pane');
  assert.deepEqual(all.filter((r) => /!important/.test(setting(r.body, 'outline-offset') || '')).map((r) => r.selector), [], 'a ring offset set !important outranks every other');
});

// Each state of a screen has a heading in the shell's one look (build issue 220,
// ruling 4). A rule of style.css that sets the type of an h3 or an h4 by its
// tag, such as a detail's label-style headings, would draw a state's heading
// in its own look if it outranked the state's rule (review-220, F1). The rules
// of a screen's own stylesheet are scoped to an element of that screen, and the
// Windows run reads each state heading's drawn size, weight and case.
test("the shell's rule for a state's heading outranks every rule of style.css that sets an h3's or h4's type by its tag", () => {
  const style = rules(read('style.css')).map((r) => ({ ...r, sheet: 'style.css' }));
  const STATE = '.state :is(h3, h4)';
  const state = style.find((r) => r.selector === STATE);
  assert.ok(state, `style.css has no ${STATE}`);
  const TYPE = ['font', 'font-size', 'font-weight', 'color', 'text-transform', 'letter-spacing'];
  // The last compound of a selector, which is what it styles, names h3 or h4 as a
  // tag, and no pseudo-element.
  const heading = (s) => {
    const last = s.split(/\s*[\s>+~]\s*(?![^(]*\))/).at(-1);
    return /(?:^|[(,\s])h[34](?![\w-])/.test(last) && !last.includes('::');
  };
  const typed = style.filter((r) => r === state || (TYPE.some((p) => setting(r.body, p) !== null) && selectors(r.selector).some(heading)));
  assert.ok(typed.length >= 4, typed.map((r) => r.selector).join(' | '));
  const headingOnly = typed.map((r) => ({ ...r, selector: selectors(r.selector).filter((s) => r === state || heading(s)).join(', ') }));
  assert.deepEqual(outranking(headingOnly, headingOnly[typed.indexOf(state)], STATE), [], `rules that outrank ${STATE}`);
});

// A fact whose value is a fail, the tally of a build's checks or a checksum
// check that does not match, is a status as a check line's is, so it carries
// the same mark (build issue 220, ruling 4, and review-220, F7).
test('a fact that fails is drawn with the same mark as a status that fails', () => {
  const style = rules(read('style.css'));
  const drawing = (s) => style.filter((r) => selectors(r.selector).includes(s));
  const marks = [...drawing('.st::before'), ...drawing('.st[data-status="fail"]::before')];
  assert.ok(marks.length >= 2, 'style.css draws no mark of a status, or none of a fail');
  for (const r of marks) assert.ok(selectors(r.selector).includes('dd[data-status="fail"]::before'), `${r.selector} does not draw a fact that fails`);
});

// Every screen is a flex box (build issue 220), and a display set on a screen would show
// it while it is hidden. One rule keeps every hidden element hidden.
test('a hidden element stays hidden whatever display a rule gives it, which every screen needs', () => {
  const style = rules(read('style.css'));
  const keeps = (list) => list.some((r) => r.selector === '[hidden]' && /display:\s*none\s*!important/.test(r.body));
  assert.equal(keeps(style), true, 'style.css has no [hidden] { display: none !important }');
  assert.ok(style.some((r) => r.selector === 'main > section' && /display:\s*flex/.test(r.body)), 'no screen sets a display, so the rule would guard nothing');
  assert.equal(keeps(rules('[hidden] { display: none; } #matter { display: flex; }')), false);
});

test("the page loads the tokens first, then the shell's stylesheet, then each screen's own, which is every stylesheet of the renderer, and the tokens hold a scale of type and of spacing", () => {
  const links = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  // A stylesheet in the folder that the page does not link, or one linked in
  // another form, would be one these tests do not read.
  assert.deepEqual(links, ['tokens.css', ...SHEETS]);
  assert.ok(SHEETS.includes('check-report.css'), 'the Check report screen has no stylesheet of its own');
  assert.ok(SHEETS.includes('working-screens.css'), 'the Bundle, Exhibit set, Data panel and Licences screens have no stylesheet of their own');
  assert.ok(SHEETS.includes('deadlines.css'), 'the Deadlines screen has no stylesheet of its own');
  assert.equal([...read('index.html').matchAll(/<link\b[^>]*stylesheet/g)].length, links.length, 'a stylesheet is linked in another form');
  const names = properties(read('tokens.css')).map(([name]) => name);
  assert.ok(names.filter((n) => n.startsWith('--text-')).length >= 4, 'a scale of type');
  assert.ok(names.filter((n) => n.startsWith('--space-')).length >= 5, 'a scale of spacing');
  assert.equal(new Set(names).size, names.length, 'a token is set twice');
});

// The rules that use the signal colour, and those among them whose selector does not name fail.
const signalRules = (css) => rules(css).filter((r) => /var\(--signal/.test(r.body));
const NAMES_FAIL = /(?<![a-z0-9])fail(?![a-z0-9])/i;
const signalMisuse = (css) => signalRules(css).filter((r) => !r.selector.split(',').every((s) => NAMES_FAIL.test(s))).map((r) => r.selector);

test('the signal colour is used only by a rule whose every selector names fail', () => {
  for (const sheet of SHEETS) assert.deepEqual(signalMisuse(read(sheet)), [], sheet);
  assert.deepEqual(signalRules(read('tokens.css')), []);
  // The Check report screen is where a fail is shown, so its stylesheet uses the colour.
  assert.ok(signalRules(read('check-report.css')).length >= 2, 'check-report.css gives a fail no signal colour');
  // A build's checks are where the Bundle and Exhibit set screens show a fail (build issue 203).
  assert.ok(signalRules(read('working-screens.css')).length >= 2, 'working-screens.css gives a fail no signal colour');
  // A selector names fail as a whole word, so "failover" and "nofail" are no fail.
  assert.deepEqual(signalMisuse('.failover { color: var(--signal); } [data-status="fail"] { color: var(--signal); } .fail-cell { color: var(--signal); } .nofail { color: var(--signal); }'), ['.failover', '.nofail']);
  assert.deepEqual(signalMisuse('.st.fail { color: var(--signal); } .fail-cell, .count.fail { background: var(--signal-wash); } .warn { color: var(--signal); } .st.fail, .st.warn { color: var(--signal); } @media (min-width: 1px) { button { border-color: var(--signal-wash); } }'), ['.warn', '.st.fail, .st.warn', 'button']);
});

test('the font stack starts with Geist, names Windows fonts that cover Chinese and Tamil, and ends in a generic family (ruling 5)', () => {
  const stack = Object.fromEntries(properties(read('tokens.css')))['--font-sans'].split(',').map((f) => f.trim());
  assert.equal(stack[0], '"Geist"');
  assert.ok(stack.includes('"Microsoft YaHei"'), stack.join(', '));
  assert.ok(stack.includes('"Nirmala UI"'), stack.join(', '));
  assert.equal(stack.at(-1), 'sans-serif');
  assert.ok(declarations(read('style.css')).some(([p, v]) => p === 'font-family' && v === 'var(--font-sans)'), 'the page is not set in the stack');
});

// Every url() of a stylesheet, as written.
const urls = (css) => [...withoutComments(css).matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g)].map((m) => m[2]);
const outside = (url) => /^[a-z][a-z0-9+.-]*:|^\/|^\\|\.\./i.test(url);

test('Geist is loaded by one @font-face from the file inside the app, and no stylesheet names an address outside it (ruling 4)', () => {
  const tokens = withoutComments(read('tokens.css'));
  const faces = [...tokens.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(faces.length, 1);
  assert.match(faces[0], /font-family:\s*"Geist"/);
  assert.deepEqual(urls(tokens), ['fonts/geist/Geist%5Bwght%5D.ttf']);
  for (const sheet of SHEETS) assert.deepEqual(urls(read(sheet)), [], sheet);
  assert.doesNotMatch(tokens + SHEETS.map((sheet) => withoutComments(read(sheet))).join(''), /@import/);
  // The file it names is one app://ui/ serves.
  const served = uiFiles(RENDERER);
  for (const url of urls(tokens)) {
    assert.equal(outside(url), false, url);
    assert.ok(served.has(decodeURIComponent(url)), `${url} is not a file the app serves`);
  }
  for (const url of ['https://fonts.example.invalid/g.ttf', '//fonts.example.invalid/g.ttf', '/fonts/g.ttf', '../fonts/g.ttf', 'file:///C:/g.ttf', 'data:font/ttf;base64,AA==']) assert.equal(outside(url), true, url);
});
