'use strict';

// What is wrong with a reading the screens' run took of the shell and the
// Matter screen (build issue 201), as lines, empty when nothing is: the contrast of each
// text (ruling 7), the signal colour in use (edge case 6) and the fonts a
// document's name was drawn with (ruling 5). They take what screens-page.js's
// scripts and the harness gave and need no Electron, so screens-page.test.js
// runs each on readings it writes, and screens-electron.test.js on the run's.

const contrast = require('./contrast');

// texts: screens-page.js's TEXTS. A text of a disabled control is left out, as
// WCAG 1.4.3 leaves it out. A text over a background image, or under an opacity
// below 1, is a problem, since the ratio would not be of what is seen.
function contrastProblems(texts) {
  const out = [];
  for (const t of texts.filter((x) => !x.disabled)) {
    const name = `${t.where} ${JSON.stringify(t.text)}`;
    if (t.images.length) out.push(`${name} lies over a background image, which the check does not read`);
    else if (t.opacity !== 1) out.push(`${name} is drawn at an opacity of ${t.opacity}, which the check does not read`);
    else {
      const j = contrast.judge(t);
      if (!j.ok) out.push(`${name} is ${j.ratio.toFixed(2)} to 1 (${t.color} at ${t.size} px, weight ${t.weight}), under the ${j.needed} to 1 it needs`);
    }
  }
  return out;
}

// colours: screens-page.js's COLOURS. tokens: its TOKENS. Each value in use
// that names the signal colour or its wash, with the first element that has it.
function signalUses(colours, tokens) {
  const [signal, wash] = [contrast.parse(tokens.signal), contrast.parse(tokens.wash)];
  return colours.values.filter((v) => contrast.names(v.value, signal) || contrast.names(v.value, wash)).map((v) => `${v.where} has ${v.value}`);
}

// The Deadlines screen's states, each as the run read it (build issue 204, F1, and build issue 201
// ruling 3): the colours the page read in that state. out: the run's result,
// with `deadlinesNone` and `deadlines` (screens-main.js). A shell and a screen
// on show draw at least this many elements (the Matter screen's case reads the
// same floor).
const DEADLINE_STATES = [
  ['no matter open', (out) => out.deadlinesNone],
  ['no proposal', (out) => out.deadlines && out.deadlines.empty],
  ['a proposal refused', (out) => out.deadlines && out.deadlines.failed],
  ['a proposal being made', (out) => out.deadlines && out.deadlines.working],
  ['a proposal, as staff', (out) => out.deadlines && out.deadlines.late],
  ['a proposal, as the lawyer', (out) => out.deadlines && out.deadlines.lawyer],
  ['a date confirmed', (out) => out.deadlines && out.deadlines.confirmed],
  ['two proposals', (out) => out.deadlines && out.deadlines.christmas],
];
const MIN_ELEMENTS = 60;

// Each fault of the colours read in the Deadlines screen's states: a state whose
// colours were not read, one that read fewer than MIN_ELEMENTS elements or none
// of the page's own ink (so the reading is of something else), and each value in
// use that is the signal colour or its wash, which only a failed check holds.
function deadlineColourProblems(out, tokens) {
  const ink = contrast.parse(tokens.ink);
  const problems = [];
  for (const [state, of] of DEADLINE_STATES) {
    const step = of(out);
    const colours = step && step.colours;
    if (!colours || !Array.isArray(colours.values)) {
      problems.push(`${state}: the colours were not read`);
      continue;
    }
    if (!(colours.elements >= MIN_ELEMENTS)) problems.push(`${state}: ${colours.elements} elements were read, under the ${MIN_ELEMENTS} a screen with its shell has`);
    if (!colours.values.some((v) => contrast.names(v.value, ink))) problems.push(`${state}: the ink is not in use`);
    problems.push(...signalUses(colours, tokens).map((use) => `${state}: ${use}`));
  }
  return problems;
}

// name: a document's name as the page showed it. fonts: the fonts Chromium drew
// it with, each { familyName, isCustomFont, glyphCount }. latin: how many of the
// name's characters Geist holds. Geist is the page's own font and holds no
// Chinese and no Tamil, so a glyph it draws past its Latin characters is the box
// of a character no font had. A name all in Latin letters is drawn by Geist
// alone, and any other name by Geist and at least one more font.
function fontProblems(name, fonts, latin) {
  if (!Array.isArray(fonts) || !fonts.length) return [`${JSON.stringify(name)} was drawn with no font the run could read: ${JSON.stringify(fonts)}`];
  const out = [];
  const geist = fonts.filter((f) => f.familyName === 'Geist');
  const others = fonts.filter((f) => f.familyName !== 'Geist');
  const count = (list) => list.reduce((n, f) => n + f.glyphCount, 0);
  const said = fonts.map((f) => `${f.familyName} (${f.glyphCount})`).join(', ');
  if (geist.some((f) => !f.isCustomFont)) out.push(`${JSON.stringify(name)}: Geist was not the font the app ships, but one of the PC's (${said})`);
  if (count(geist) > latin) out.push(`${JSON.stringify(name)}: Geist drew ${count(geist)} glyphs where the name has ${latin} characters it holds, so a character had no font (${said})`);
  const plain = [...name].length === latin;
  if (plain && others.length) out.push(`${JSON.stringify(name)} is all in Latin letters, and ${others.map((f) => f.familyName).join(', ')} drew part of it (${said})`);
  if (plain && count(geist) === 0) out.push(`${JSON.stringify(name)} is all in Latin letters, and Geist drew none of it (${said})`);
  if (!plain && count(others) === 0) out.push(`${JSON.stringify(name)} has characters Geist does not hold, and no other font drew a glyph (${said})`);
  return out;
}

// Each pixel of a bitmap in blue, green, red and alpha order (a capture's toBitmap()), as it shows on white.
function* pixelsOnWhite(bgra) {
  for (let i = 0; i < bgra.length; i += 4) {
    const a = bgra[i + 3];
    yield [bgra[i + 2], bgra[i + 1], bgra[i]].map((v) => Math.round((v * a) / 255 + 255 - a));
  }
}
const hued = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 6;

// The logo's mark in the top bar as the page drew it (build issue 206, ruling 1): capture is the capture of the mark's
// box, { width, height, bgra }, at the display's scale, and drawn is docs/logo/mark-bar.svg drawn by tools/lib/svg.js at
// the box's size in CSS px. The mark is in ink on white: no pixel has a hue (a channel more than 6 from another), and
// over a fifth of its pixels are dark and over a fifth light. At a scale of 1 the capture is the drawing's size and
// each pixel is the drawing's over white, within 2 a channel.
function markPixelProblems(capture, drawn) {
  const out = [];
  const pixels = [...pixelsOnWhite(capture.bgra)];
  const withHue = pixels.map((p, i) => [i, p]).filter(([, p]) => hued(p));
  if (withHue.length) out.push(`${withHue.length} pixels of the mark have a hue, the first at ${withHue[0][0] % capture.width},${Math.floor(withHue[0][0] / capture.width)}: ${withHue[0][1].join(', ')}`);
  const dark = pixels.filter((p) => Math.max(...p) < 64).length;
  const light = pixels.filter((p) => Math.min(...p) > 240).length;
  if (dark <= pixels.length / 5 || light <= pixels.length / 5) out.push(`the mark is not drawn in ink on white: ${dark} dark and ${light} light pixels of ${pixels.length}`);
  if (capture.width === drawn.width && capture.height === drawn.height) {
    const unlike = pixels.filter((p, i) => {
      const a = drawn.rgba[i * 4 + 3] / 255;
      return p.some((v, c) => Math.abs(v - Math.round(drawn.rgba[i * 4 + c] * a + 255 * (1 - a))) > 2);
    }).length;
    if (unlike) out.push(`${unlike} pixels of the mark are not those of docs/logo/mark-bar.svg`);
  }
  return out;
}

// How far two drawings of one size are apart: the mean, over every byte, of the difference between each pixel's colour
// times its alpha, and its alpha, so that the colour of a clear pixel, which Windows may change, counts for nothing.
function meanDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.rgba.length; i += 1) {
    const at = (rgba) => (i % 4 === 3 ? rgba[i] : (rgba[i] * rgba[i - (i % 4) + 3]) / 255);
    sum += Math.abs(at(a.rgba) - at(b.rgba));
  }
  return sum / a.rgba.length;
}

// A frame drawn at another size, width by height px: each new pixel is the mean of the part of the frame it covers,
// colour times alpha, and its colour is then taken back out of its alpha.
function resized(frame, width, height) {
  const rgba = Buffer.alloc(width * height * 4);
  const [sx, sy] = [frame.width / width, frame.height / height];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sum = [0, 0, 0, 0];
      let area = 0;
      for (let fy = Math.floor(y * sy); fy < Math.min(frame.height, Math.ceil((y + 1) * sy)); fy += 1) {
        const high = Math.min(fy + 1, (y + 1) * sy) - Math.max(fy, y * sy);
        for (let fx = Math.floor(x * sx); fx < Math.min(frame.width, Math.ceil((x + 1) * sx)); fx += 1) {
          const share = high * (Math.min(fx + 1, (x + 1) * sx) - Math.max(fx, x * sx));
          const p = (fy * frame.width + fx) * 4;
          const a = frame.rgba[p + 3] / 255;
          for (const c of [0, 1, 2]) sum[c] += frame.rgba[p + c] * a * share;
          sum[3] += a * share;
          area += share;
        }
      }
      const a = sum[3] / area;
      const p = (y * width + x) * 4;
      if (a > 0) for (const c of [0, 1, 2]) rgba[p + c] = Math.round(sum[c] / sum[3]);
      rgba[p + 3] = Math.round(a * 255);
    }
  }
  return { width, height, rgba };
}

// What an icon file shows at a size it has no frame of: its largest frame, drawn at the listed size.
function frameAt(frames, listed) {
  const largest = frames.reduce((a, b) => (b.width > a.width ? b : a));
  return resized(largest, listed.width, listed.height);
}

// The window's icon as Windows lists it (build issue 206, ruling 9), { width, height, rgba }, beside frames, the frames of
// the icon file the window should carry, and otherFrames, the frames of the icon file of the other theme (build issue
// 234, ruling 8). When the file has a frame of the listed size, the listed icon is that frame: it is a mean of under 3
// a channel from the frame (meanDifference), which the other file's frame, with white and ink exchanged, is not. When
// it has none, Windows drew the icon at a size of its own from a frame, and the listed icon is the logo's ink and
// white: no pixel that is over half opaque has a hue on white, and over a twentieth of its pixels are opaque ink.
// Electron's own icon, which a window with no icon of its own is given, is blue. Both files pass that, so the listed
// icon is also held against a frame of each file drawn at its size (frameAt), and must be nearer this file's than the
// other's. With no other file given, an icon at such a size is not passed.
function listedIconProblems(listed, frames, otherFrames) {
  const frame = frames.find((f) => f.width === listed.width && f.height === listed.height);
  if (frame) {
    const mean = meanDifference(frame, listed);
    return mean < 3 ? [] : [`the window's icon at ${listed.width} px is not the app's frame of that size: a mean difference of ${mean.toFixed(2)} a channel`];
  }
  const out = [];
  let withHue = 0;
  let ink = 0;
  for (let i = 0; i < listed.rgba.length; i += 4) {
    const [r, g, b, a] = listed.rgba.subarray(i, i + 4);
    const seen = [r, g, b].map((v) => Math.round((v * a) / 255 + 255 - a));
    if (a > 127 && hued(seen)) withHue += 1;
    if (a > 200 && Math.max(r, g, b) < 64) ink += 1;
  }
  const count = listed.width * listed.height;
  if (withHue) out.push(`the window's icon at ${listed.width} px, a size the app's icon file has no frame of, has ${withHue} pixels with a hue, where the logo is ink and white`);
  if (ink <= count / 20) out.push(`the window's icon at ${listed.width} px, a size the app's icon file has no frame of, has ${ink} pixels of ink of ${count}`);
  if (!otherFrames) return [...out, `the window's icon at ${listed.width} px, a size the app's icon file has no frame of, was not held against the icon file of the other theme, which was not given`];
  const [own, other] = [frames, otherFrames].map((file) => meanDifference(frameAt(file, listed), listed));
  if (!(own < other)) out.push(`the window's icon at ${listed.width} px, a size the app's icon file has no frame of, is nearer the icon file of the other theme (a mean difference of ${other.toFixed(2)} a channel) than the file of this one (${own.toFixed(2)})`);
  return out;
}

// The ground of the title bar in a capture of the app's window (build issue 234, ruling 5), as { colour, dark }, or null
// when the window has no title bar above its content. picture: the capture, { width, height, rgba }. window, content:
// the window's size and its content's, as Electron gives them, whose difference in height is the title bar and the
// frame's lower edge. The ground is the middle value of each colour over the middle fifth of the capture's width, from
// a quarter to three fifths of that height down, where Windows draws neither the title at the left nor the buttons at
// the right. It is dark when its three colours have a mean under 128.
function titleBarGround(picture, window, content) {
  const bar = ((window[1] - content[1]) * picture.height) / window[1];
  const [top, bottom] = [Math.floor(bar / 4), Math.floor((bar * 3) / 5)];
  if (!(bottom > top)) return null;
  const channels = [[], [], []];
  for (let y = top; y < bottom; y += 1) {
    for (let x = Math.floor(picture.width * 0.4); x < Math.ceil(picture.width * 0.6); x += 1) {
      for (const c of [0, 1, 2]) channels[c].push(picture.rgba[(y * picture.width + x) * 4 + c]);
    }
  }
  const middle = channels.map((values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]);
  return { colour: `#${middle.map((v) => v.toString(16).padStart(2, '0')).join('')}`, dark: (middle[0] + middle[1] + middle[2]) / 3 < 128 };
}

// The report line for a capture's title bar: its ground, whether that is dark or light, and, when it is not the
// theme's, that the capture does not show the mark on a title bar of that theme. ground: from titleBarGround.
function titleBarLine(theme, ground) {
  const subject = `the title bar's ground in the capture on the ${theme} theme`;
  if (!ground) return `${subject} was not read, since the capture has no title bar above the window's content`;
  const reading = `${subject} is ${ground.colour}, which is ${ground.dark ? 'dark' : 'light'}`;
  return ground.dark === (theme === 'dark') ? reading : `${reading}, so this capture does not show the mark on a ${theme} title bar`;
}

// The status markers read on each screen (build issue 220, ruling 4: one marker
// across every screen). byScreen: { screen: [{ status, text, none, fact, mark }] },
// a marker's data-status, its word, whether it is a count of none, whether it
// is a fact whose value has the status (whose words are the fact's own, such
// as "1 fail, 6 pass", review-220 F7), and how its mark is drawn. Each fault:
// a marker with no status or, other than a fact, one that is not its word, a
// status drawn two ways (a count of none apart, since it is drawn grey), two
// statuses drawn alike, and a reading of fewer than three statuses.
function markerProblems(byScreen) {
  const out = [];
  const marks = new Map();
  for (const [screen, markers] of Object.entries(byScreen)) {
    for (const k of markers || []) {
      if (!k.status) out.push(`${screen}: the marker ${JSON.stringify(k.text)} has no status`);
      else if (!k.fact && k.status !== k.text.toLowerCase()) out.push(`${screen}: the marker ${JSON.stringify(k.text)} has the status ${JSON.stringify(k.status)}`);
      if (!k.status) continue;
      const key = k.none ? `${k.status} (none)` : k.status;
      if (!marks.has(key)) marks.set(key, new Map());
      if (!marks.get(key).has(k.mark)) marks.get(key).set(k.mark, screen);
    }
  }
  for (const [key, ways] of marks) if (ways.size > 1) out.push(`${JSON.stringify(key)} is drawn ${ways.size} ways: ${[...ways].map(([mark, screen]) => `${mark} on ${screen}`).join(', ')}`);
  const statuses = [...marks].filter(([key]) => !key.endsWith(' (none)'));
  for (let i = 0; i < statuses.length; i += 1) {
    for (let j = i + 1; j < statuses.length; j += 1) {
      const [a, wa] = statuses[i];
      const [b, wb] = statuses[j];
      // A confirmed and a directed date share the plain mark, as do needs a person and proposed.
      const shared = [['confirmed', 'directed'], ['needs a person', 'proposed']].some((pair) => pair.includes(a) && pair.includes(b));
      if (!shared && [...wa.keys()].some((mark) => wb.has(mark))) out.push(`${JSON.stringify(a)} and ${JSON.stringify(b)} are drawn alike`);
    }
  }
  if (statuses.length < 3) out.push(`${statuses.length} statuses were read, under the 3 the screens show`);
  return out;
}

// Every heading of a state the run read (screens-page.js's STATE_HEADS), from
// each field named heads anywhere in the run's result, with the path of the
// reading it came from.
function stateHeadsOf(result, at = 'out') {
  if (!result || typeof result !== 'object') return [];
  const own = Array.isArray(result.heads) ? result.heads.map((h) => ({ ...h, read: at })) : [];
  return [...own, ...Object.entries(result).flatMap(([key, value]) => (key === 'heads' ? [] : stateHeadsOf(value, `${at}.${key}`)))];
}

// The headings of the states the run read (build issue 220, ruling 4: one look of
// a state on every screen; review-220 F1). heads: [{ where, text, size, weight,
// transform, color, read }]. Each fault: no heading read, the headings drawn in
// more than one look (each look with the first state that has it), and a look
// in capitals or under the weight 600, which is the look of a label.
function stateHeadProblems(heads) {
  if (!Array.isArray(heads) || !heads.length) return ['no heading of a state was read'];
  const looks = new Map();
  for (const h of heads) {
    const look = `${h.size} px, weight ${h.weight}, ${h.transform}, ${h.color}`;
    if (!looks.has(look)) looks.set(look, `#${h.where} ${JSON.stringify(h.text)}`);
  }
  const out = [];
  if (looks.size > 1) out.push(`the headings of the states are drawn ${looks.size} ways: ${[...looks].map(([look, first]) => `${look} (${first})`).join('; ')}`);
  for (const h of heads) {
    if (h.transform === 'uppercase' || h.weight < 600) out.push(`#${h.where} ${JSON.stringify(h.text)} is drawn as a label: ${h.size} px, weight ${h.weight}, ${h.transform} (${h.read})`);
  }
  return out;
}

module.exports = { contrastProblems, signalUses, deadlineColourProblems, fontProblems, markerProblems, stateHeadsOf, stateHeadProblems, markPixelProblems, listedIconProblems, titleBarGround, titleBarLine };
