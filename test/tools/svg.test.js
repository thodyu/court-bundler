'use strict';

// tools/lib/svg.js (build issue 206): the XML reader and the check of one SVG, which were the logo
// test's own (build issue 205), the SVG files of docs/logo/ that the icon and the top bar are drawn
// from, and the drawing of an SVG in pixels that makes the app's icon. The checks of the reader and
// of checkSvg read a lockup made here, in a repository made here, so that they hold in a tree with
// no lockup or social card of the logo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, tempDir, writeFile } = require('./helpers');
const { GEIST, SVG_NS, SvgError, readXml, checkSvg, markOf, rasterize, strokePieces } = require('../../tools/lib/svg');

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// text with its one old swapped for new. It fails when old is not there, so that no case passes on a file left as it was.
function swap(text, old, replacement) {
  assert.equal(text.split(old).length - 1, 1, `the text to break, ${old}, is there once`);
  return text.replace(old, () => replacement);
}

const WELL_FORMED = `<svg xmlns="${SVG_NS}" viewBox="0 0 32 32"><title>A &amp; B</title><!-- a note --><g id="mark"><path d="M1 1h2"/></g></svg>`;

test('the XML reader passes a well-formed file and gives its elements', () => {
  const { elements, problems } = readXml(WELL_FORMED);
  assert.deepEqual(problems, []);
  assert.deepEqual(elements.map((e) => e.name), ['svg', 'title', 'g', 'path']);
  assert.equal(elements[1].text, 'A &amp; B');
  assert.deepEqual(elements[3].attrs, { d: 'M1 1h2' });
  assert.deepEqual(elements.map((e) => e.parent && e.parent.name), [null, 'svg', 'svg', 'g']);
});

test('the XML reader refuses a file that is not well formed or is empty or holds what it does not know', () => {
  const broken = {
    'an element closed by its parent': [swap(WELL_FORMED, '</g>', ''), /<\/svg> closes <g>/],
    'a root never closed': [WELL_FORMED.slice(0, -'</svg>'.length), /<svg> is never closed/],
    'a closing tag with no opening one': [swap(WELL_FORMED, '<g id="mark">', ''), /<\/g> closes <svg>/],
    'an attribute with no quotes': [swap(WELL_FORMED, 'id="mark"', 'id=mark'), /not well formed at character/],
    'an attribute in single quotes': [swap(WELL_FORMED, 'id="mark"', "id='mark'"), /not well formed at character/],
    'an attribute given twice': [swap(WELL_FORMED, 'id="mark"', 'id="mark" id="other"'), /two id attributes/],
    'two root elements': [`${WELL_FORMED}<svg/>`, /2 root elements/],
    'text outside the root': [`${WELL_FORMED}tail`, /text outside the root element/],
    'an empty file': ['', /0 root elements/],
    'a doctype': [`<!DOCTYPE svg>${WELL_FORMED}`, /not well formed at character 0/],
    'a bare ampersand in text': [swap(WELL_FORMED, 'A &amp; B', 'A & B'), /<title> holds an ampersand/],
    'a bare ampersand in an attribute': [swap(WELL_FORMED, 'id="mark"', 'id="a&b"'), /id="a&b" holds an ampersand/],
    'two hyphens in a comment': [swap(WELL_FORMED, 'a note', 'a -- note'), /comment holds two hyphens/],
    'a tag cut off': [WELL_FORMED.slice(0, -3), /not well formed at character/],
  };
  for (const [name, [text, expected]] of Object.entries(broken)) {
    assert.match(readXml(text).problems.join('\n'), expected, name);
  }
});

// A lockup laid out as the logo's are, at docs/logo/lockup.svg of a repository made here that holds the
// app's font file (a stand-in of a few bytes, since only its place counts) and one other font file.
const LOCKUP = 'docs/logo/lockup.svg';
const FONT_URL = '../../app/renderer/fonts/geist/Geist%5Bwght%5D.ttf';
const LOCKUP_TEXT = `<svg xmlns="${SVG_NS}" viewBox="0 0 162 32" role="img" aria-labelledby="t">
  <title id="t">Court Bundler</title>
  <style>
    @font-face { font-family: "Geist"; src: url("${FONT_URL}") format("truetype"); font-weight: 100 900; }
  </style>
  <g transform="translate(-6 0)">
  <g id="mark">
    <path d="M7 3h18v26H7z" fill="#ffffff" stroke="#0b0b0c" stroke-width="2"/>
  </g>
  </g>
  <text id="wordmark" x="29.2" y="23.2" font-family="Geist" font-size="20" font-weight="600" letter-spacing="-0.2" fill="#0b0b0c">Court Bundler</text>
</svg>
`;

function lockupRepo(t) {
  const repo = tempDir(t);
  writeFile(path.join(repo, GEIST), 'a stand-in font file');
  writeFile(path.join(repo, 'other', 'Geist[wght].ttf'), 'another font file');
  writeFile(path.join(repo, LOCKUP), LOCKUP_TEXT);
  return repo;
}

test('the lockup made here passes checkSvg so that each case below fails on its one change', (t) => {
  assert.deepEqual(checkSvg(LOCKUP_TEXT, LOCKUP, lockupRepo(t)), []);
});

test('an SVG with no viewBox or with a root that is not an svg element fails', (t) => {
  const repo = lockupRepo(t);
  const text = LOCKUP_TEXT;
  assert.match(checkSvg(swap(text, ' viewBox="0 0 162 32"', ''), LOCKUP, repo).join('\n'), /no viewBox of four numbers/);
  assert.match(checkSvg(swap(text, 'viewBox="0 0 162 32"', 'viewBox="0 0 162"'), LOCKUP, repo).join('\n'), /no viewBox of four numbers/);
  assert.match(checkSvg(swap(text, 'viewBox="0 0 162 32"', 'viewBox="0 0 0 32"'), LOCKUP, repo).join('\n'), /no viewBox of four numbers/);
  assert.match(checkSvg(swap(text, `xmlns="${SVG_NS}" `, ''), LOCKUP, repo).join('\n'), /not an svg element in the SVG namespace/);
});

test('an SVG that names an address or a file outside the tree or a file that is not there fails', (t) => {
  const repo = lockupRepo(t);
  const text = LOCKUP_TEXT;
  const withUrl = (url) => checkSvg(swap(text, FONT_URL, url), LOCKUP, repo).join('\n');
  assert.match(withUrl('https://fonts.example.invalid/geist.ttf'), /names an address/);
  assert.match(withUrl('https://fonts.example.invalid/geist.ttf'), /is not a path from the file's own folder/);
  assert.match(withUrl('//fonts.example.invalid/geist.ttf'), /names an address/);
  assert.match(withUrl('data:font/ttf,AAAA'), /is not a path from the file's own folder/);
  assert.match(withUrl('/app/renderer/fonts/geist/Geist%5Bwght%5D.ttf'), /is not a path from the file's own folder/);
  assert.match(withUrl('../../../outside/Geist.ttf'), /leads outside the tree/);
  assert.match(withUrl('../../app/renderer/fonts/geist/Gone.ttf'), /names no file/);
  assert.match(withUrl('%E0%A4%A.ttf'), /does not decode/);
  const image = swap(text, '<g transform="translate(-6 0)">', '<image href="http://example.invalid/a.png"/><g transform="translate(-6 0)">');
  assert.match(checkSvg(image, LOCKUP, repo).join('\n'), /href="http:\/\/example.invalid\/a.png" names an address/);
  const outside = swap(text, '<g transform="translate(-6 0)">', '<image href="../../../outside/a.png"/><g transform="translate(-6 0)">');
  assert.match(checkSvg(outside, LOCKUP, repo).join('\n'), /\.\.\/\.\.\/\.\.\/outside\/a\.png leads outside the tree/);
  const paint = swap(text, 'fill="#0b0b0c">Court Bundler', 'fill="url(../../../outside/paint.svg#p)">Court Bundler');
  assert.match(checkSvg(paint, LOCKUP, repo).join('\n'), /outside\/paint\.svg#p leads outside the tree/);
  const imported = swap(text, '@font-face', '@import "other.css"; @font-face');
  assert.match(checkSvg(imported, LOCKUP, repo).join('\n'), /imports a sheet/);
});

test('an SVG whose text is in another font or that loads a font file other than the one the app ships fails', (t) => {
  const repo = lockupRepo(t);
  const text = LOCKUP_TEXT;
  const check = (changed) => checkSvg(changed, LOCKUP, repo).join('\n');
  const other = '../../other/Geist%5Bwght%5D.ttf';
  assert.match(check(swap(text, FONT_URL, other)), /is a font file other than app\/renderer\/fonts\/geist\/Geist\[wght\]\.ttf/);
  assert.match(check(swap(text, FONT_URL, other)), /text, and no @font-face that loads/);
  assert.match(check(swap(text, 'font-family="Geist" font-size', 'font-family="Arial" font-size')), /font family Arial, which is not Geist alone/);
  assert.match(check(swap(text, 'font-family="Geist" font-size', 'font-family="Geist, Arial" font-size')), /font family Geist, Arial, which is not Geist alone/);
  assert.match(check(swap(text, 'font-family: "Geist";', 'font-family: "Inter";')), /font family "Inter", which is not Geist alone/);
  assert.match(check(swap(text, ' font-family="Geist" font-size', ' font-size')), /a text element whose font-family is not Geist/);
  assert.match(check(swap(text, 'fill="#0b0b0c">Court Bundler', 'style="font-family: Arial" fill="#0b0b0c">Court Bundler')), /a style attribute, which this check does not read/);
  assert.match(check(swap(text, '@font-face', 'text { font: 20px Arial; } @font-face')), /sets a font in one word/);
  const noFace = text.replace(/<style>[\s\S]*?<\/style>/, '');
  assert.notEqual(noFace, text);
  assert.match(check(noFace), /text, and no @font-face that loads/);
});

// The SVG files of docs/logo/, which the icon (tools/lib/icon.js) and the top bar (app/renderer/index.html)
// are drawn from. Each is a mark by itself: shapes only, with no text and no file named.
const DOCS_LOGO = 'docs/logo';
// The icon's drawings each have a twin for a dark title bar, with -dark after the name (build issue 234).
const LOGO_SVGS = ['icon-dark.svg', 'icon.svg', 'mark-16-dark.svg', 'mark-16.svg', 'mark-20-dark.svg', 'mark-20.svg', 'mark-24-dark.svg', 'mark-24.svg', 'mark-bar.svg'];

test('docs/logo holds the SVG files of the icon and the top bar and no other', () => {
  assert.deepEqual(fs.readdirSync(path.join(root, DOCS_LOGO)).filter((f) => f.toLowerCase().endsWith('.svg')).sort(), LOGO_SVGS);
});

test('each SVG of docs/logo is well formed with a viewBox and names no font file or address outside the tree', () => {
  for (const name of LOGO_SVGS) {
    const file = `${DOCS_LOGO}/${name}`;
    const text = read(file);
    assert.deepEqual(checkSvg(text, file), [], file);
    const { elements } = readXml(text);
    assert.deepEqual([...new Set(elements.map((e) => e.name))].sort(), ['g', 'path', 'svg', 'title'], `${file} holds only shapes`);
    assert.doesNotMatch(text, /url\(|href=|src=|font|@import/, `${file} names no file and no font`);
    assert.ok(markOf(text), `${file} has a group with the id mark`);
  }
});

// The icon's frames above 24 px are drawn from icon.svg (build issue 206, rulings 3 and 11 (c)), whose box centres the
// mark. Read at 32 px, a pixel to a unit, the ink and the whole drawing (ink and white edge) each lie
// within 1 unit of the middle across, and the box cuts none of either.
test("the icon's SVG holds the mark within 1 unit of the middle of its box across and cuts none of it", () => {
  const { width, height, rgba } = rasterize(read(`${DOCS_LOGO}/icon.svg`), 32);
  const margins = (keep) => {
    const columns = [];
    const rows = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = (y * width + x) * 4;
        if (keep(rgba.subarray(p, p + 4))) { columns.push(x); rows.push(y); }
      }
    }
    return { left: Math.min(...columns), right: width - 1 - Math.max(...columns), top: Math.min(...rows), bottom: height - 1 - Math.max(...rows) };
  };
  const ink = margins(([r, , , a]) => a > 0 && r < 128);
  const drawn = margins(([, , , a]) => a > 0);
  for (const [what, m] of [['ink', ink], ['drawing', drawn]]) {
    assert.ok(Math.abs(m.left - m.right) <= 1, `the ${what} has ${m.left} units left of it and ${m.right} right of it`);
    assert.ok(Math.min(m.left, m.right, m.top, m.bottom) >= 0 && Math.min(drawn.left, drawn.right) > 0, `the box cuts the ${what}`);
  }
});

// The drawing of an SVG in pixels.
const svgOf = (box, body) => `<svg xmlns="${SVG_NS}" viewBox="${box}">${body}</svg>`;
// The alpha of each pixel, as rows of numbers 0 to 255.
const alphas = ({ width, height, rgba }) => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => rgba[(y * width + x) * 4 + 3]));
const pixel = ({ width, rgba }, x, y) => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

test('rasterize fills a shape on whole pixels in its colour and leaves the rest clear', () => {
  const drawn = rasterize(svgOf('0 0 4 3', '<path d="M1 1H3V3H1z" fill="#0b0b0c"/>'), 4, 3);
  assert.deepEqual(alphas(drawn), [[0, 0, 0, 0], [0, 255, 255, 0], [0, 255, 255, 0]]);
  assert.deepEqual(pixel(drawn, 1, 1), [0x0b, 0x0b, 0x0c, 255]);
  assert.deepEqual(pixel(drawn, 0, 0), [0, 0, 0, 0]);
});

test('rasterize fills by the nonzero rule and paints the file in order and covers part of a pixel in part', () => {
  // A square of 3 with a square of 1 inside it drawn the same way round: by the nonzero rule the inside is filled.
  const same = rasterize(svgOf('0 0 3 3', '<path d="M0 0h3v3H0zM1 1h1v1H1z" fill="#000000"/>'), 3);
  assert.equal(pixel(same, 1, 1)[3], 255);
  // Drawn the other way round, the inside is a hole.
  const hole = rasterize(svgOf('0 0 3 3', '<path d="M0 0h3v3H0zM1 1v1h1V1z" fill="#000000"/>'), 3);
  assert.equal(pixel(hole, 1, 1)[3], 0);
  // A white square drawn after a black one is on top of it.
  const order = rasterize(svgOf('0 0 2 1', '<path d="M0 0h2v1H0z" fill="#000000"/><path d="M1 0h1v1H1z" fill="#ffffff"/>'), 2, 1);
  assert.deepEqual([pixel(order, 0, 0), pixel(order, 1, 0)], [[0, 0, 0, 255], [255, 255, 255, 255]]);
  // Half a pixel's width, and a quarter of its area.
  assert.equal(pixel(rasterize(svgOf('0 0 1 1', '<path d="M0 0h.5v1H0z" fill="#000000"/>'), 1), 0, 0)[3], 128);
  assert.equal(pixel(rasterize(svgOf('0 0 1 1', '<path d="M0 0h.5v.5H0z" fill="#000000"/>'), 1), 0, 0)[3], 64);
  // A white shape over half of a black pixel leaves a pixel of the mean, opaque.
  const half = rasterize(svgOf('0 0 1 1', '<path d="M0 0h1v1H0z" fill="#000000"/><path d="M0 0h.5v1H0z" fill="#ffffff"/>'), 1);
  assert.deepEqual(pixel(half, 0, 0), [128, 128, 128, 255]);
});

test('rasterize maps the origin and the size of the viewBox onto the pixels and moves a group by its translate', () => {
  const square = '<path d="M1 1H3V3H1z" fill="#000000"/>';
  const at = (box, body, size = 4) => alphas(rasterize(svgOf(box, body), size));
  // The origin 1 unit right shows the square 1 px further left.
  assert.deepEqual(at('1 0 4 4', square), [[0, 0, 0, 0], [255, 255, 0, 0], [255, 255, 0, 0], [0, 0, 0, 0]]);
  assert.deepEqual(at('0 1 4 4', square), [[0, 255, 255, 0], [0, 255, 255, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  // A box of 4 units drawn at 8 px: each unit 2 px.
  assert.deepEqual(at('0 0 4 4', square, 8).map((row) => row.join(' ')), ['0 0 0 0 0 0 0 0', '0 0 0 0 0 0 0 0', ...Array(4).fill('0 0 255 255 255 255 0 0'), '0 0 0 0 0 0 0 0', '0 0 0 0 0 0 0 0']);
  // A group's translate, and the translate of the group around it, both move what is in it.
  assert.deepEqual(at('0 0 4 4', `<g transform="translate(1 0)"><g transform="translate(0 -1)">${square}</g></g>`), [[0, 0, 255, 255], [0, 0, 255, 255], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.deepEqual(at('0 0 4 4', `<g transform="translate(-1)">${square}</g>`), [[0, 0, 0, 0], [255, 255, 0, 0], [255, 255, 0, 0], [0, 0, 0, 0]]);
});

test('rasterize strokes with butt ends and a miter join with the stroke centred on the line', () => {
  // A line 4 units long, stroke 2 units wide: rows 1 and 2, and nothing past either end.
  const line = alphas(rasterize(svgOf('0 0 6 4', '<path d="M1 2h4" fill="none" stroke="#000000" stroke-width="2"/>'), 6, 4));
  assert.deepEqual(line, [[0, 0, 0, 0, 0, 0], [0, 255, 255, 255, 255, 0], [0, 255, 255, 255, 255, 0], [0, 0, 0, 0, 0, 0]]);
  // A turn of a quarter: the miter fills the outer corner square, where a round or bevel join would not.
  const corner = rasterize(svgOf('0 0 6 6', '<path d="M1 1h4v4" fill="none" stroke="#000000" stroke-width="2"/>'), 6);
  assert.equal(pixel(corner, 5, 0)[3], 255);
  // The butt end at the start leaves column 0 clear.
  assert.deepEqual(alphas(corner)[0], [0, 255, 255, 255, 255, 255]);
  // A closed square's stroke goes round every corner, the first one too.
  const closed = alphas(rasterize(svgOf('0 0 4 4', '<path d="M1 1h2v2H1z" fill="none" stroke="#000000" stroke-width="2"/>'), 4));
  assert.deepEqual(closed, Array(4).fill([255, 255, 255, 255]));
});

test('a stroke that turns back on itself gets no join and a turn sharper than the miter limit gets a bevel', () => {
  // Out and back: the two pieces of the line, and no join.
  assert.equal(strokePieces([{ points: [[0, 0], [4, 0], [0, 0]], closed: false }], 2).length, 2);
  // A quarter turn: two pieces and a miter of 4 points, its tip at the outer corner.
  const quarter = strokePieces([{ points: [[0, 0], [4, 0], [4, 4]], closed: false }], 2);
  assert.equal(quarter.length, 3);
  assert.equal(quarter[2].length, 4);
  assert.ok(quarter[2].some(([x, y]) => Math.abs(x - 5) < 1e-9 && Math.abs(y + 1) < 1e-9), JSON.stringify(quarter[2]));
  // A turn of about 166 degrees puts the miter past 4 half widths, so the join is a bevel of 3 points.
  const sharp = strokePieces([{ points: [[0, 0], [8, 0], [0, 2]], closed: false }], 2);
  assert.equal(sharp[2].length, 3);
});

test('rasterize draws a circular arc as part of a circle', () => {
  // A circle of radius 2 in two halves, at 1 px a unit: its area is 4 pi.
  const circle = rasterize(svgOf('0 0 6 6', '<path d="M1 3a2 2 0 0 1 4 0a2 2 0 0 1-4 0z" fill="#000000"/>'), 6);
  const area = alphas(circle).flat().reduce((sum, a) => sum + a / 255, 0);
  assert.ok(Math.abs(area - 4 * Math.PI) < 0.05, `an area of ${area}`);
  // A rounded corner from the logo's frames, a quarter turn of radius 3: the corner pixel is left out.
  const rounded = alphas(rasterize(svgOf('0 0 4 4', '<path d="M3 0h1v4H0V3a3 3 0 0 1 3-3z" fill="#000000"/>'), 4));
  assert.ok(rounded[0][0] < 64 && rounded[3][3] === 255, JSON.stringify(rounded));
});

test('rasterize refuses what it does not draw as a browser draws it', () => {
  const square = '<path d="M0 0h1v1H0z" fill="#000000"/>';
  const refused = {
    'another element': [svgOf('0 0 4 4', '<circle cx="2" cy="2" r="1"/>'), /a circle element/],
    'text': [svgOf('0 0 4 4', '<text>B</text>'), /a text element/],
    'text in a group': [svgOf('0 0 4 4', `<g>B${square}</g>`), /text in a g element/],
    'an attribute it does not read': [svgOf('0 0 4 4', '<path d="M0 0h1v1H0z" stroke="#000000" stroke-linejoin="round"/>'), /the attribute stroke-linejoin on a path element/],
    'an opacity': [svgOf('0 0 4 4', '<path d="M0 0h1v1H0z" opacity="0.5"/>'), /the attribute opacity on a path element/],
    'a transform on a path': [svgOf('0 0 4 4', '<path d="M0 0h1v1H0z" transform="translate(1 0)"/>'), /the attribute transform on a path element/],
    'a style on a group': [svgOf('0 0 4 4', `<g style="fill: red">${square}</g>`), /the attribute style on a g element/],
    'a transform that is not a translate': [svgOf('0 0 4 4', `<g transform="scale(2)">${square}</g>`), /the transform scale\(2\)/],
    'a translate and a scale': [svgOf('0 0 4 4', `<g transform="translate(1 0) scale(2)">${square}</g>`), /the transform translate\(1 0\) scale\(2\)/],
    'a colour by name': [svgOf('0 0 4 4', '<path d="M0 0h1v1H0z" fill="red"/>'), /a fill of red/],
    'a colour in three digits': [svgOf('0 0 4 4', '<path d="M0 0h1v1H0z" stroke="#000"/>'), /a stroke of #000/],
    'a curve': [svgOf('0 0 4 4', '<path d="M0 0C1 1 2 2 3 3z"/>'), /the command C/],
    'an arc of an ellipse': [svgOf('0 0 4 4', '<path d="M0 0a2 1 0 0 1 2 2z"/>'), /an arc that is not part of a circle/],
    'an arc with turned axes': [svgOf('0 0 4 4', '<path d="M0 0a2 2 45 0 1 2 2z"/>'), /an arc that is not part of a circle/],
    'an arc flag that is not 0 or 1': [svgOf('0 0 4 4', '<path d="M0 0a2 2 0 2 1 2 2z"/>'), /an arc flag of 2/],
    'a number before any command': [svgOf('0 0 4 4', '<path d="1 1h1z"/>'), /starts with a number/],
    'a line before any M': [svgOf('0 0 4 4', '<path d="h1v1z"/>'), /draws before an M/],
    'a command with too few numbers': [svgOf('0 0 4 4', '<path d="M0 0h"/>'), /too few numbers/],
    'a character it does not read': [svgOf('0 0 4 4', '<path d="M0 0h1#v1z"/>'), /holds #/],
    'no viewBox': [`<svg xmlns="${SVG_NS}">${square}</svg>`, /a viewBox of undefined/],
    'a viewBox of three numbers': [svgOf('0 0 4', square), /a viewBox of 0 0 4/],
    'a viewBox of no width': [svgOf('0 0 0 4', square), /a viewBox of 0 0 0 4/],
    'a viewBox that does not scale evenly': [svgOf('0 0 4 2', square), /a viewBox of 4 by 2, which 4 by 4 px does not scale evenly/],
    'a root in no namespace': [`<svg viewBox="0 0 4 4">${square}</svg>`, /not an svg element in the SVG namespace/],
    'a file that is not well formed': [svgOf('0 0 4 4', '<g>'), /never closed|closes/],
    'a stroke of no width': [svgOf('0 0 4 4', '<path d="M0 0h1" stroke="#000000" stroke-width="0"/>'), /a stroke-width of 0/],
  };
  for (const [what, [text, pattern]] of Object.entries(refused)) {
    assert.throws(() => rasterize(text, 4), (e) => e instanceof SvgError && pattern.test(e.message), what);
  }
});
