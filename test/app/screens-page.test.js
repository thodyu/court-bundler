'use strict';

// The parts of the screens' run on Windows (screens-electron.test.js) that need
// no Electron, for build issues 201 and 204: each script the run gives the page compiles, and the
// judges of what the page gave (screens-judge.js) name each fault and pass a
// good reading. The run itself is by hand on the build machine.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./screens-page');
const { rasterize } = require('../../tools/lib/svg');
const { readIco } = require('../../tools/lib/icon');
const { contrastProblems, signalUses, deadlineColourProblems, fontProblems, markerProblems, stateHeadsOf, stateHeadProblems, markPixelProblems, listedIconProblems, titleBarGround, titleBarLine } = require('./screens-judge');

test('each script the screen run gives the page compiles, and names only ids the page holds', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  assert.deepEqual(Object.keys(page).sort(), ['ACTING', 'CHECK', 'COLOURS', 'DEADLINES', 'FACTS_READ', 'FONTS', 'MARK', 'MARKERS', 'MATTER', 'SETTLED', 'SHELL', 'STATE_HEADS', 'TEXTS', 'TOKENS']);
  const ids = new Set();
  for (const [name, script] of Object.entries(page)) {
    assert.doesNotThrow(() => new vm.Script(`(${script})`), name);
    for (const [, id] of script.matchAll(/(?:getElementById|text|hidden|pairs|shown|box)\('([^']+)'\)/g)) ids.add(id);
  }
  assert.ok(ids.size >= 35, [...ids].join());
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  // The scripts of build issue 204 read the notice, the list and the detail of the Deadlines screen, and the top bar's line, list and switch.
  for (const id of ['demo', 'demo-banner', 'demo-acting', 'deadlines-list', 'deadlines-detail', 'deadlines-proposal', 'acting', 'acting-user', 'switch-user']) assert.ok(ids.has(id), `no script reads #${id}`);
  // Its states are named in a list, each an id of the page.
  const deadlineStates = /states: \[([^\]]+)\]\.filter\(shown\)/.exec(page.DEADLINES)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  assert.deepEqual(deadlineStates, ['deadlines-working', 'deadlines-failed', 'deadlines-none', 'deadlines-empty', 'deadlines-proposal']);
  for (const id of deadlineStates) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  // The Check report screen's script (build issue 202) names its states, its counts, its list and its detail.
  for (const id of ['check-counts', 'check-lines', 'check-detail', 'check-detail-facts', 'check-checked']) assert.ok(ids.has(id), `CHECK does not read #${id}`);
  // Its four states are named in a list, each an id of the page.
  const states = /states: \[([^\]]+)\]\.filter\(shown\)/.exec(page.CHECK)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  assert.deepEqual(states, ['check-empty', 'check-working', 'check-failed', 'check-report']);
  for (const id of states) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  // An id the scripts name through a selector is one the page holds too.
  const selected = new Set(Object.values(page).flatMap((script) => [...script.matchAll(/'#([a-z][a-z0-9-]*)/g)].map((m) => m[1])));
  assert.ok(selected.has('check-counts'), [...selected].join());
  for (const id of selected) assert.ok(html.includes(`id="${id}"`), `index.html has no id ${id}`);
  // A script that does not compile is caught by the same check.
  assert.throws(() => new vm.Script('((() => { return { a: 1 )()'), SyntaxError);
});

// Build issue 219. After the read at start the status line is empty, and after a choice of matter it says the matter is open,
// so the waits are not the same: SETTLED is the first, and FACTS_READ is what the second adds its words to.
// rules and pc: how many facts each list of the Matter screen holds.
const read = (script, status, rules = 3, pc = 3) => {
  const node = (n) => ({ children: { length: n } });
  const elements = { 'matter-rules': node(rules), 'matter-pc': node(pc), status: { textContent: status } };
  return vm.runInNewContext(`(${script})`, { document: { getElementById: (id) => elements[id] } });
};

test('FACTS_READ holds once the Matter screen has its rules and this PC whatever the status line says and SETTLED holds only with an empty status line', () => {
  for (const script of [page.FACTS_READ, page.SETTLED]) {
    assert.equal(read(script, '', 0, 0), false, 'neither list is read');
    assert.equal(read(script, '', 3, 0), false, 'this PC is not read');
    assert.equal(read(script, '', 0, 3), false, 'the rules are not read');
  }
  assert.equal(read(page.FACTS_READ, '', 3, 3), true);
  assert.equal(read(page.FACTS_READ, 'Opened the matter Demo Matter.', 3, 3), true);
  assert.equal(read(page.SETTLED, '', 3, 3), true);
  assert.equal(read(page.SETTLED, 'Opened the matter Demo Matter.', 3, 3), false);
});

test('the Matter screen step of the Windows run waits for the words that say the matter is open after a choice of matter and not for an empty status line', () => {
  const main = fs.readFileSync(path.join(__dirname, 'screens-main.js'), 'utf8');
  const shown = main.slice(main.indexOf('const matterShown = async'), main.indexOf("mark('empty matter');"));
  assert.ok(shown.includes('page.FACTS_READ'), shown);
  assert.ok(shown.includes('`Opened the matter ${path.basename(folder)}.`'), shown);
  assert.ok(!shown.includes('page.SETTLED'), 'a wait after a choice of matter is not on an empty status line');
  // The first screen, read before any choice, is still the empty line of the start.
  assert.ok(main.includes("settled: await k.until(page.SETTLED, 'true', 30000)"));
});

// showsTheMatter (screens-electron.test.js) is the Windows run's judge of a Matter screen after a choice. The test file
// runs only on Windows, so its function is read from the source and run here against a reading in which the words
// never came (build issue 219, review N3): the wait gave { timedOut: true, last: true }, and the line it read is what
// tells a person on Windows what the page said instead.
test("when the words that say the matter is open never come the Windows run's failure names the status line it read", () => {
  const source = fs.readFileSync(path.join(__dirname, 'screens-electron.test.js'), 'utf8');
  const start = source.indexOf('function showsTheMatter(');
  assert.ok(start > 0, 'showsTheMatter is in the file');
  const showsTheMatter = vm.runInNewContext(`${source.slice(start, source.indexOf('\n}\n', start) + 2)}\nshowsTheMatter`, { assert, views: { matterView: () => ({}) } });
  const never = { settled: { timedOut: true, last: true }, status: 'Reading this PC and the matter.' };
  assert.throws(() => showsTheMatter(never, 'C:\\firm\\Demo Matter', {}), (error) => error.message.includes('the status line read "Reading this PC and the matter."') && error.message.includes('C:\\firm\\Demo Matter'), 'it says what the status line read, and which folder');
  // An empty line is named too, as the empty line.
  assert.throws(() => showsTheMatter({ ...never, status: '' }, 'C:\\firm\\Demo Matter', {}), (error) => error.message.includes('the status line read ""'));
});

// Build issue 204, cases 2 and 3: the Windows run holds the top bar's list of ids (ACTING reads each element of the
// header that has an id, in the page's order). The mark is the first of them since build issue 206.
test("the top bar's ids that the Windows run expects are the ids of index.html's header in its order and begin with the mark", () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'renderer', 'index.html'), 'utf8');
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  const ids = [...header.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['logo-mark', 'tagline', 'release-marker', 'acting', 'acting-user', 'switch-user']);
  // ACTING reads the header's ids with the selector that makes this list, and the run's case expects the same list.
  assert.ok(page.ACTING.includes("topBar: [...document.querySelectorAll('header [id]')].map((e) => e.id)"));
  const run = fs.readFileSync(path.join(__dirname, 'screens-electron.test.js'), 'utf8');
  assert.ok(run.includes(`assert.deepEqual(top.topBar, [${ids.map((id) => `'${id}'`).join(', ')}], name);`), 'the run expects another list of the top bar');
});

const text = (over = {}) => ({ text: 'Matter', where: 'matter-title', color: 'rgb(11, 11, 12)', backgrounds: ['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'], images: [], opacity: 1, size: 17, weight: 600, disabled: false, ...over });

test('the contrast judge passes dark text on white, and names a text that is too light, one over an image and one under an opacity, and leaves a disabled control out', () => {
  assert.deepEqual(contrastProblems([text(), text({ color: 'rgb(98, 98, 105)', size: 12, weight: 400, backgrounds: ['rgb(241, 241, 243)'] })]), []);
  assert.deepEqual(contrastProblems([text({ where: 'tagline', text: 'free', color: 'rgb(119, 119, 119)', size: 13, weight: 400 })]), ['tagline "free" is 4.48 to 1 (rgb(119, 119, 119) at 13 px, weight 400), under the 4.5 to 1 it needs']);
  // The same grey as large text passes, at 3 to 1.
  assert.deepEqual(contrastProblems([text({ color: 'rgb(119, 119, 119)', size: 24, weight: 400 })]), []);
  assert.deepEqual(contrastProblems([text({ images: ['linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255))'] })]), ['matter-title "Matter" lies over a background image, which the check does not read']);
  assert.deepEqual(contrastProblems([text({ opacity: 0.7 })]), ['matter-title "Matter" is drawn at an opacity of 0.7, which the check does not read']);
  assert.deepEqual(contrastProblems([text({ color: 'rgb(200, 200, 200)', disabled: true })]), []);
  // A colour in a form the judge does not read is not passed over.
  assert.throws(() => contrastProblems([text({ color: 'color(srgb 0 0 0)' })]), /is not a colour this check reads/);
});

test('the signal judge names each value in use that holds the signal colour or its wash, and nothing else', () => {
  const tokens = { signal: '#c2410c', wash: '#fff3ed', ink: '#0b0b0c', ground: '#f7f7f8' };
  const values = (...list) => ({ elements: list.length, values: list.map(([value, where]) => ({ value, where })) });
  assert.deepEqual(signalUses(values(['color: rgb(11, 11, 12)', 'body'], ['boxShadow: rgb(11, 11, 12) 2px 0px 0px 0px inset', 'show-matter'], ['backgroundImage: none', 'body']), tokens), []);
  assert.deepEqual(
    signalUses(values(['color: rgb(194, 65, 12)', 'matter-pc'], ['backgroundColor: rgb(255, 243, 237)', 'plain-notice'], ['boxShadow: rgb(194, 65, 12) 2px 0px 0px 0px inset', 'show-matter::before'], ['color: rgb(11, 11, 12)', 'body']), tokens),
    ['matter-pc has color: rgb(194, 65, 12)', 'plain-notice has backgroundColor: rgb(255, 243, 237)', 'show-matter::before has boxShadow: rgb(194, 65, 12) 2px 0px 0px 0px inset'],
  );
});

// A run's result as the Deadlines screen's states leave it: each step holds the
// colours the page read in that state (screens-main.js reads them in its `read`).
const INK = 'color: rgb(11, 11, 12)';
const reading = (...extra) => ({ colours: { elements: 80, values: [INK, ...extra].map((value, i) => ({ value, where: i ? `extra-${i}` : 'body' })) } });
const deadlinesRun = () => ({
  deadlinesNone: reading(),
  deadlines: { empty: reading(), failed: reading(), working: reading(), late: reading(), lawyer: reading(), confirmed: reading(), christmas: reading() },
});
const SIGNAL_TOKENS = { signal: '#c2410c', wash: '#fff3ed', ink: '#0b0b0c', ground: '#f7f7f8' };

test('the Deadlines colour judge passes a run whose eight states keep the signal colour off, and names a state that has it, one that has its wash, one whose colours were not read and one that read too few elements (build issue 204, F1)', () => {
  assert.deepEqual(deadlineColourProblems(deadlinesRun(), SIGNAL_TOKENS), []);
  // The failed state and the flag of a date to confirm: the obvious "warning" colour is the signal's.
  const run = deadlinesRun();
  run.deadlines.failed = reading('color: rgb(194, 65, 12)');
  run.deadlines.christmas = reading('backgroundColor: rgb(255, 243, 237)', 'borderTopColor: rgb(194, 65, 12)');
  assert.deepEqual(deadlineColourProblems(run, SIGNAL_TOKENS), [
    'a proposal refused: extra-1 has color: rgb(194, 65, 12)',
    'two proposals: extra-1 has backgroundColor: rgb(255, 243, 237)',
    'two proposals: extra-2 has borderTopColor: rgb(194, 65, 12)',
  ]);
  // A state read with no colours is not passed over: the page script's `read` dropped them.
  const dropped = deadlinesRun();
  delete dropped.deadlines.working.colours;
  delete dropped.deadlinesNone.colours;
  assert.deepEqual(deadlineColourProblems(dropped, SIGNAL_TOKENS), ['no matter open: the colours were not read', 'a proposal being made: the colours were not read']);
  assert.deepEqual(deadlineColourProblems({ deadlinesNone: reading(), deadlines: {} }, SIGNAL_TOKENS).slice(0, 2), ['no proposal: the colours were not read', 'a proposal refused: the colours were not read']);
  // A reading of a page that drew almost nothing, or none of the page's own ink, says so.
  const thin = deadlinesRun();
  thin.deadlines.lawyer.colours.elements = 12;
  thin.deadlines.confirmed.colours.values = [{ value: 'color: rgb(1, 2, 3)', where: 'body' }];
  assert.deepEqual(deadlineColourProblems(thin, SIGNAL_TOKENS), ['a proposal, as the lawyer: 12 elements were read, under the 60 a screen with its shell has', 'a date confirmed: the ink is not in use']);
});

test('the font judge passes a Latin name drawn by Geist alone and a Chinese or Tamil name drawn by Geist and another font, and names each fault', () => {
  const geist = (glyphCount) => ({ familyName: 'Geist', isCustomFont: true, glyphCount });
  const other = (familyName, glyphCount) => ({ familyName, isCustomFont: false, glyphCount });
  assert.deepEqual(fontProblems('Surat (synthetic).pdf', [geist(21)], 21), []);
  assert.deepEqual(fontProblems('合同副本 (synthetic).pdf', [geist(16), other('Microsoft YaHei', 4)], 16), []);
  // Tamil is shaped, so its glyphs are not one a character, and a space may go with either font.
  assert.deepEqual(fontProblems('ஒப்பந்தம் (synthetic).pdf', [geist(15), other('Nirmala UI', 7)], 16), []);
  assert.match(fontProblems('合同副本 (synthetic).pdf', [geist(20)], 16).join('\n'), /Geist drew 20 glyphs where the name has 16 characters it holds, so a character had no font \(Geist \(20\)\)\n.*no other font drew a glyph/);
  assert.match(fontProblems('ஒப்பந்தம் (synthetic).pdf', [geist(16), other('Nirmala UI', 0)], 16)[0], /has characters Geist does not hold, and no other font drew a glyph/);
  assert.match(fontProblems('Surat (synthetic).pdf', [geist(10), other('Segoe UI', 11)], 21)[0], /is all in Latin letters, and Segoe UI drew part of it/);
  assert.match(fontProblems('Surat (synthetic).pdf', [other('Segoe UI', 21)], 21).join('\n'), /Segoe UI drew part of it[^]*Geist drew none of it/);
  assert.match(fontProblems('Surat (synthetic).pdf', [{ familyName: 'Geist', isCustomFont: false, glyphCount: 21 }], 21)[0], /Geist was not the font the app ships/);
  for (const none of [[], undefined, { error: 'the debugger did not attach' }]) assert.match(fontProblems('x', none, 1)[0], /was drawn with no font the run could read/);
});

// Build issue 206: the judges of the top bar's mark as captured and of the window's icon as Windows lists it.
const logoSvg = (name) => fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'logo', name), 'utf8');

// A capture of a drawing over white, in blue, green, red and alpha order, as capturePage gives it.
function captureOf({ width, height, rgba }) {
  const bgra = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const a = rgba[i * 4 + 3] / 255;
    const [r, g, b] = [0, 1, 2].map((c) => Math.round(rgba[i * 4 + c] * a + 255 * (1 - a)));
    bgra.set([b, g, r, 255], i * 4);
  }
  return { width, height, bgra };
}

test('the mark judge passes the drawing of mark-bar.svg as captured and names a hue and a mark not in ink on white and a changed pixel', () => {
  const drawn = rasterize(logoSvg('mark-bar.svg'), 17, 20);
  assert.deepEqual(markPixelProblems(captureOf(drawn), drawn), []);
  const signal = captureOf(drawn);
  signal.bgra.set([0x0c, 0x41, 0xc2, 255], (3 * 17 + 4) * 4);
  assert.match(markPixelProblems(signal, drawn).join('\n'), /^1 pixels of the mark have a hue, the first at 4,3: 194, 65, 12$/m);
  const white = { width: 17, height: 20, bgra: Buffer.alloc(17 * 20 * 4, 255) };
  assert.match(markPixelProblems(white, drawn).join('\n'), /not drawn in ink on white: 0 dark and 340 light pixels of 340/);
  const changed = captureOf(drawn);
  const ink = changed.bgra.findIndex((v, i) => i % 4 === 0 && v < 64);
  changed.bgra.set([128, 128, 128], ink);
  assert.deepEqual(markPixelProblems(changed, drawn), ['1 pixels of the mark are not those of docs/logo/mark-bar.svg']);
  // At another scale the capture is not the drawing's size, and only the hue and the ink are judged.
  const larger = rasterize(logoSvg('icon.svg'), 34, 34);
  assert.deepEqual(markPixelProblems(captureOf(larger), drawn), []);
});

test("the listed icon judge passes a frame of the app's icon and the logo drawn at a size it has no frame of and names any other icon", () => {
  const frames = readIco(fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'main', 'court-bundler.ico')));
  const at32 = frames.find((f) => f.width === 32);
  assert.deepEqual(listedIconProblems(at32, frames), []);
  // A clear pixel's colour counts for nothing: every clear pixel red is still the frame.
  const recoloured = { ...at32, rgba: Buffer.from(at32.rgba) };
  for (let i = 0; i < 32 * 32; i += 1) if (recoloured.rgba[i * 4 + 3] === 0) recoloured.rgba.set([200, 0, 0], i * 4);
  assert.deepEqual(listedIconProblems(recoloured, frames), []);
  // The frame moved 2 px right is not the frame.
  const moved = { ...at32, rgba: Buffer.alloc(at32.rgba.length) };
  for (let y = 0; y < 32; y += 1) at32.rgba.copy(moved.rgba, (y * 32 + 2) * 4, y * 32 * 4, (y * 32 + 30) * 4);
  assert.match(listedIconProblems(moved, frames)[0], /^the window's icon at 32 px is not the app's frame of that size: a mean difference of/);
  // At 40 px, which the file has no frame of, the logo passes and a blue icon or one with no ink does not. At such a
  // size the judge is given the icon file of the other theme too (build issue 234), which the case below holds.
  const others = readIco(fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'main', 'court-bundler-dark.ico')));
  assert.deepEqual(listedIconProblems(rasterize(logoSvg('icon.svg'), 40), frames, others), []);
  const blue = { width: 40, height: 40, rgba: Buffer.alloc(40 * 40 * 4) };
  for (let i = 0; i < 1600; i += 1) blue.rgba.set([40, 90, 200, 255], i * 4);
  assert.match(listedIconProblems(blue, frames, others).join('\n'), /has 1600 pixels with a hue[^]*has 0 pixels of ink of 1600/);
  assert.match(listedIconProblems({ width: 40, height: 40, rgba: Buffer.alloc(6400) }, frames, others)[0], /has 0 pixels of ink of 1600/);
});

// Build issue 234, ruling 8: the window carries the icon file of the theme, so the judge tells the light file's icon from
// the dark file's, at a size the files have a frame of and at one they have none of.
test("the listed icon judge tells the icon file of the theme from the other theme's at a size with a frame and at a size with none", () => {
  const ico = (name) => readIco(fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'main', name)));
  const light = ico('court-bundler.ico');
  const dark = ico('court-bundler-dark.ico');
  for (const size of [16, 20, 32]) {
    const [l, d] = [light, dark].map((frames) => frames.find((f) => f.width === size));
    assert.deepEqual(listedIconProblems(l, light, dark), [], `the light frame of ${size} px`);
    assert.deepEqual(listedIconProblems(d, dark, light), [], `the dark frame of ${size} px`);
    assert.match(listedIconProblems(d, light, dark)[0], new RegExp(`^the window's icon at ${size} px is not the app's frame of that size`));
    assert.match(listedIconProblems(l, dark, light)[0], new RegExp(`^the window's icon at ${size} px is not the app's frame of that size`));
  }
  // At 40 px, the large icon at 125% scaling, neither file has a frame. Each logo is its own file's and not the other's.
  const [l40, d40] = ['icon.svg', 'icon-dark.svg'].map((name) => rasterize(logoSvg(name), 40));
  assert.deepEqual(listedIconProblems(l40, light, dark), []);
  assert.deepEqual(listedIconProblems(d40, dark, light), []);
  const other = /^the window's icon at 40 px, a size the app's icon file has no frame of, is nearer the icon file of the other theme \(a mean difference of [0-9.]+ a channel\) than the file of this one \([0-9.]+\)$/;
  assert.match(listedIconProblems(d40, light, dark).join('\n'), other);
  assert.match(listedIconProblems(l40, dark, light).join('\n'), other);
  // At 30 px, as Windows draws the icon smaller from a larger frame, and at 300 px, larger than every frame.
  for (const size of [30, 300]) {
    const [l, d] = ['icon.svg', 'icon-dark.svg'].map((name) => rasterize(logoSvg(name), size));
    assert.deepEqual([listedIconProblems(l, light, dark), listedIconProblems(d, dark, light)], [[], []], `${size} px`);
    assert.match(listedIconProblems(l, dark, light).join('\n'), /is nearer the icon file of the other theme/, `${size} px`);
  }
  // With no file of the other theme to hold it against, an icon at a size with no frame is not passed.
  assert.match(listedIconProblems(l40, light).join('\n'), /^the window's icon at 40 px, a size the app's icon file has no frame of, was not held against the icon file of the other theme, which was not given$/);
  // A frame of the listed size needs no second file.
  assert.deepEqual(listedIconProblems(light[0], light), []);
});

// A picture of a window as the run captures it: a title bar of the ground given over a body of the body's colour, with
// a title in the other tone at its left and buttons at its right, as Windows draws them.
// sides: the colour of the title bar's left and right 35%, where a title and the buttons lie, when they fill it.
// specks: every third pixel of the title bar is in the title's tone, across its whole width.
function windowPicture({ width = 400, height = 200, bar = 31, ground, body = [255, 255, 255], sides = null, specks = false }) {
  const rgba = Buffer.alloc(width * height * 4, 255);
  const text = ground[0] < 128 ? [255, 255, 255] : [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inBar = y < bar;
      const atSide = x < width * 0.35 || x >= width * 0.65;
      const marked = inBar && (specks || (y > 8 && y < 22 && (x < 120 || x > width - 100))) && (x + y) % 3 === 0;
      rgba.set(inBar && sides && atSide ? sides : marked ? text : inBar ? ground : body, (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

test("the title bar judge reads the ground of the title bar in a capture of the window and says whether it is the theme's", () => {
  // A window of 400 by 200 whose content is 384 by 161, as Electron gives the two: 39 px are not content, the title bar
  // of 31 px and the frame's lower edge.
  const [window, content] = [[400, 200], [384, 161]];
  const dark = titleBarGround(windowPicture({ ground: [0x20, 0x20, 0x20] }), window, content);
  assert.deepEqual(dark, { colour: '#202020', dark: true });
  const light = titleBarGround(windowPicture({ ground: [0xf3, 0xf3, 0xf3], body: [0, 0, 0] }), window, content);
  assert.deepEqual(light, { colour: '#f3f3f3', dark: false });
  // The body's colour is not read: a dark page under a light title bar is a light title bar, and the other way round.
  assert.equal(titleBarGround(windowPicture({ ground: [0x20, 0x20, 0x20], body: [255, 255, 255] }), window, content).dark, true);
  // A capture at another scale than the window's own size is read at its own scale: at a quarter of the size the
  // title bar is 8 px high, and the rows a full-size title bar would have are the page.
  assert.deepEqual(titleBarGround(windowPicture({ width: 100, height: 50, bar: 8, ground: [0x2b, 0x2b, 0x2b] }), window, content), { colour: '#2b2b2b', dark: true });
  assert.deepEqual(titleBarGround(windowPicture({ width: 600, height: 300, bar: 46, ground: [0x2b, 0x2b, 0x2b] }), window, content), { colour: '#2b2b2b', dark: true });
  // Only the middle of the title bar is read: a title and buttons that fill its sides in another colour count for nothing.
  assert.deepEqual(titleBarGround(windowPicture({ ground: [0x20, 0x20, 0x20], sides: [0xf3, 0xf3, 0xf3] }), window, content), { colour: '#202020', dark: true });
  assert.deepEqual(titleBarGround(windowPicture({ ground: [0xf3, 0xf3, 0xf3], sides: [0, 0, 0] }), window, content), { colour: '#f3f3f3', dark: false });
  // The ground is the middle value, so a third of the pixels in another tone, as a title drawn across the middle
  // would be, do not change it, on a dark title bar or a light one.
  assert.deepEqual(titleBarGround(windowPicture({ ground: [0x20, 0x20, 0x20], specks: true }), window, content), { colour: '#202020', dark: true });
  assert.deepEqual(titleBarGround(windowPicture({ ground: [0xf3, 0xf3, 0xf3], specks: true }), window, content), { colour: '#f3f3f3', dark: false });
  // A window with no title bar above its content has no ground to read.
  assert.equal(titleBarGround(windowPicture({ ground: [0x20, 0x20, 0x20] }), [400, 200], [400, 200]), null);
  assert.equal(titleBarLine('dark', dark), "the title bar's ground in the capture on the dark theme is #202020, which is dark");
  assert.equal(titleBarLine('light', light), "the title bar's ground in the capture on the light theme is #f3f3f3, which is light");
  assert.equal(titleBarLine('dark', light), "the title bar's ground in the capture on the dark theme is #f3f3f3, which is light, so this capture does not show the mark on a dark title bar");
  assert.equal(titleBarLine('light', dark), "the title bar's ground in the capture on the light theme is #202020, which is dark, so this capture does not show the mark on a light title bar");
  assert.equal(titleBarLine('dark', null), "the title bar's ground in the capture on the dark theme was not read, since the capture has no title bar above the window's content");
});

// Build issue 220 (ruling 4, build issue 203 ruling 14): one status marker on every screen.
test('the marker judge passes one mark for each status on every screen, and names a status with two marks, two statuses with one mark, a marker with no status or one that is not its word, and a reading of too few statuses', () => {
  const m = (status, mark, extra = {}) => ({ status, text: status, none: false, mark, ...extra });
  const good = {
    check: [m('fail', 'red'), m('warn', 'ink'), m('needs a lawyer', 'open'), m('pass', 'grey'), m('fail', 'grey-none', { none: true })],
    bundle: [m('pass', 'grey'), m('needs a lawyer', 'open'), m('fail', 'red')],
    deadlines: [{ status: 'proposed', text: 'Proposed', none: false, mark: 'circle' }],
  };
  assert.deepEqual(markerProblems(good), []);
  assert.match(markerProblems({ ...good, bundle: [m('pass', 'grey'), m('needs a lawyer', 'filled')] }).join('\n'), /"needs a lawyer" is drawn 2 ways: open on check, filled on bundle/);
  assert.match(markerProblems({ ...good, bundle: [m('pass', 'red')] }).join('\n'), /"fail" and "pass" are drawn alike/);
  assert.match(markerProblems({ ...good, panel: [{ status: null, text: 'fail', none: false, mark: 'red' }] }).join('\n'), /panel: the marker "fail" has no status/);
  assert.match(markerProblems({ ...good, panel: [{ status: 'pass', text: 'fail', none: false, mark: 'grey' }] }).join('\n'), /panel: the marker "fail" has the status "pass"/);
  assert.match(markerProblems({ check: [m('pass', 'grey')] }).join('\n'), /1 statuses were read/);
  // A fact whose value fails has its own words, and its mark is a fail's (review-220, F7).
  const fact = (mark) => ({ status: 'fail', text: '1 fail, 6 pass', none: false, fact: true, mark });
  assert.deepEqual(markerProblems({ ...good, 'bundle tally': [fact('red')] }), []);
  assert.match(markerProblems({ ...good, 'panel checksum': [fact('auto / auto / none')] }).join('\n'), /"fail" is drawn 2 ways: red on check, auto \/ auto \/ none on panel checksum/);
  assert.match(markerProblems({ ...good, panel: [{ ...fact('red'), fact: false }] }).join('\n'), /panel: the marker "1 fail, 6 pass" has the status "fail"/);
});

// Review-220, F1: the shell's rule for a detail's headings drew the Deadlines
// detail's state headings as labels, while every other state's heading was bold.
test('the state heading judge passes headings drawn in one look, and names a second look, a heading drawn as a label, and a run that read none', () => {
  const h = (where, extra = {}) => ({ where, text: where, size: 14, weight: 600, transform: 'none', color: 'rgb(11, 11, 12)', read: 'out.x', ...extra });
  assert.deepEqual(stateHeadProblems([h('bundle-empty'), h('check-failed'), h('deadlines-none')]), []);
  const label = h('deadlines-none', { size: 11, weight: 500, transform: 'uppercase', color: 'rgb(98, 98, 105)', read: 'out.deadlinesNone' });
  assert.deepEqual(stateHeadProblems([h('bundle-empty'), label]), [
    'the headings of the states are drawn 2 ways: 14 px, weight 600, none, rgb(11, 11, 12) (#bundle-empty "bundle-empty"); 11 px, weight 500, uppercase, rgb(98, 98, 105) (#deadlines-none "deadlines-none")',
    '#deadlines-none "deadlines-none" is drawn as a label: 11 px, weight 500, uppercase (out.deadlinesNone)',
  ]);
  // One look on every screen, but a label's look, is still a fault.
  assert.match(stateHeadProblems([h('a', { transform: 'uppercase' }), h('b', { transform: 'uppercase' })]).join('\n'), /#a "a" is drawn as a label[^]*#b "b" is drawn as a label/);
  assert.match(stateHeadProblems([h('a', { weight: 500 })])[0], /#a "a" is drawn as a label: 14 px, weight 500, none/);
  for (const none of [[], undefined]) assert.deepEqual(stateHeadProblems(none), ['no heading of a state was read']);
  // Every reading named heads in the run's result is gathered, with where it was read.
  const run = { first: { heads: [h('matter-empty')] }, bundle: { seen: [{ heads: [h('bundle-working')] }, { heads: [] }] }, deadlinesNone: { heads: [h('deadlines-none')] }, other: null };
  assert.deepEqual(stateHeadsOf(run).map((x) => `${x.where} ${x.read}`), ['matter-empty out.first', 'bundle-working out.bundle.seen.0', 'deadlines-none out.deadlinesNone']);
});
