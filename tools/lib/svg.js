'use strict';

// The logo's SVG files, read and drawn (build issue 206). readXml reads a file as XML, checkSvg says
// what is wrong with one for the logo's rules, markOf finds its mark, and rasterize draws it in pixels
// for the app's icon. readXml and checkSvg were the logo test's own (build issue 205), and moved here
// so that a public test and the icon's build use the one copy.

const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..');
const GEIST = 'app/renderer/fonts/geist/Geist[wght].ttf';
const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.ttc', '.woff', '.woff2']);

// A reader of XML, enough for these files. It allows comments, elements whose attributes are in
// double quotes, and text, and it refuses the rest: a doctype, a processing instruction, CDATA, an
// attribute in single quotes or with none, and an ampersand that starts no entity. It gives every
// element in the order of the file as { name, attrs, text }, the text being the element's own.
const TOKEN = /<!--([\s\S]*?)-->|<\/([A-Za-z][\w:.-]*)\s*>|<([A-Za-z][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

function readXml(text) {
  const elements = [];
  const problems = [];
  const open = [];
  let roots = 0;
  let at = 0;
  while (at < text.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(text);
    if (!m) return { elements, problems: [...problems, `it is not well formed at character ${at}`] };
    at = TOKEN.lastIndex;
    const [, comment, closing, opening, attributes, selfClosing, chars] = m;
    if (comment !== undefined) {
      if (comment.includes('--')) problems.push('a comment holds two hyphens together');
    } else if (closing !== undefined) {
      const element = open.pop();
      if (!element || element.name !== closing) problems.push(`</${closing}> closes ${element ? `<${element.name}>` : 'nothing'}`);
    } else if (opening !== undefined) {
      const attrs = {};
      for (const [, name, value] of attributes.matchAll(/([A-Za-z_:][\w:.-]*)="([^"<]*)"/g)) {
        if (name in attrs) problems.push(`<${opening}> has two ${name} attributes`);
        if (ENTITY.test(value)) problems.push(`${name}="${value}" holds an ampersand that starts no entity`);
        attrs[name] = value;
      }
      if (!open.length) roots += 1;
      const element = { name: opening, attrs, text: '', parent: open.at(-1) ?? null };
      elements.push(element);
      if (!selfClosing) open.push(element);
    } else if (open.length) {
      if (ENTITY.test(chars)) problems.push(`<${open.at(-1).name}> holds an ampersand that starts no entity`);
      open.at(-1).text += chars;
    } else if (chars.trim()) {
      problems.push('text outside the root element');
    }
  }
  for (const element of open) problems.push(`<${element.name}> is never closed`);
  if (roots !== 1) problems.push(`${roots} root elements, where one is needed`);
  return { elements, problems };
}

const urlsIn = (text) => [...text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

// Every problem of one SVG: text is its content, and file is its path from repo, which is where
// the files it names are looked for. It is well formed, its root is an svg element with a viewBox,
// it names no address and no file outside the tree or not there, and its text is in Geist from
// the file the app ships.
function checkSvg(text, file, repo = REPO) {
  const { elements, problems } = readXml(text);
  if (problems.length) return problems.map((p) => `${file}: ${p}`);
  const say = (p) => problems.push(`${file}: ${p}`);
  const svg = elements[0];
  if (svg.name !== 'svg' || svg.attrs.xmlns !== SVG_NS) say('its root is not an svg element in the SVG namespace');
  const box = /^-?\d+(?:\.\d+)? -?\d+(?:\.\d+)? (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)$/.exec(svg.attrs.viewBox ?? '');
  if (!box || Number(box[1]) <= 0 || Number(box[2]) <= 0) say('its root has no viewBox of four numbers');

  // Every file or address the SVG names: an href or src attribute, and a url() in an attribute or in text.
  const named = [];
  const families = [];
  for (const element of elements) {
    for (const [name, value] of Object.entries(element.attrs)) {
      if (element === svg && name === 'xmlns') continue;
      if (/(^|:)(href|src)$/.test(name)) named.push(value);
      named.push(...urlsIn(value));
      if (value.includes('//')) say(`${name}="${value}" names an address`);
      if (name === 'font-family') families.push(value);
      if (name === 'style' || name === 'font') say(`a ${name} attribute, which this check does not read`);
    }
    named.push(...urlsIn(element.text));
    if (element.text.includes('//') || element.text.includes('@import')) say(`<${element.name}> names an address or imports a sheet`);
    if (/(^|[\s;{])font\s*:/.test(element.text)) say(`<${element.name}> sets a font in one word, which this check does not read`);
    for (const m of element.text.matchAll(/font-family\s*:\s*([^;}]*)/g)) families.push(m[1].trim());
  }

  const fonts = [];
  for (const name of named) {
    if (name.startsWith('#')) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(name) || name.startsWith('/')) { say(`${name} is not a path from the file's own folder`); continue; }
    let relative;
    try { relative = decodeURIComponent(name.split('#')[0]); } catch { say(`${name} does not decode`); continue; }
    const full = path.resolve(repo, path.dirname(file), relative);
    const inside = path.relative(repo, full);
    if (inside.startsWith('..') || path.isAbsolute(inside)) { say(`${name} leads outside the tree`); continue; }
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { say(`${name} names no file`); continue; }
    if (!FONT_EXTENSIONS.has(path.extname(full).toLowerCase())) continue;
    fonts.push(inside.split(path.sep).join('/'));
    if (fonts.at(-1) !== GEIST) say(`${name} is a font file other than ${GEIST}`);
  }

  for (const family of families) {
    if (family.replace(/^"(.*)"$/, '$1') !== 'Geist') say(`the font family ${family}, which is not Geist alone`);
  }
  const texts = elements.filter((e) => e.name === 'text');
  for (const element of texts) {
    if (element.attrs['font-family'] !== 'Geist') say('a text element whose font-family is not Geist');
  }
  if (texts.length && !fonts.includes(GEIST)) say(`text, and no @font-face that loads ${GEIST}`);
  return problems;
}

// The group of a file that holds its mark, as its text. It holds no group of its own.
function markOf(text) {
  const m = /<g id="mark"[^>]*>[\s\S]*?<\/g>/.exec(text);
  return m ? m[0] : null;
}

class SvgError extends Error {}
const refuse = (message) => {
  throw new SvgError(message);
};

// What rasterize draws: the elements, and on each the attributes, it reads. Any other element or
// attribute is refused, so that nothing in a file is drawn otherwise than a browser draws it.
const DRAWN = {
  svg: ['xmlns', 'viewBox', 'role', 'aria-labelledby'],
  title: ['id'],
  g: ['id', 'transform'],
  path: ['d', 'fill', 'stroke', 'stroke-width'],
};

// A path's data as its subpaths, each { points, closed }, with each arc cut into straight pieces,
// 16 to a quarter turn. The commands are M, L, H, V, A and Z, in capitals or not. An arc must be part
// of a circle, as the logo's are: rx equal to ry and no turn of its axes.
function subpathsOf(d) {
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const leftover = d.replace(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[\s,]/g, '');
  if (leftover) refuse(`the path ${d} holds ${leftover}, which this reader does not read`);
  const subpaths = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = null;
  const number = () => {
    const token = tokens.shift();
    if (token === undefined || /[A-Za-z]/.test(token)) refuse(`the path ${d} has a command with too few numbers`);
    return Number(token);
  };
  const flag = () => {
    const value = number();
    if (value !== 0 && value !== 1) refuse(`the path ${d} has an arc flag of ${value}`);
    return value;
  };
  const current = () => {
    if (!subpaths.length || subpaths.at(-1).closed) refuse(`the path ${d} draws before an M`);
    return subpaths.at(-1).points;
  };
  while (tokens.length) {
    if (/[A-Za-z]/.test(tokens[0])) command = tokens.shift();
    else if (command === null) refuse(`the path ${d} starts with a number`);
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (command.toUpperCase()) {
      case 'M':
        x = ox + number();
        y = oy + number();
        startX = x;
        startY = y;
        subpaths.push({ points: [[x, y]], closed: false });
        // Numbers after the first pair of an M are lines.
        command = relative ? 'l' : 'L';
        break;
      case 'L':
        x = ox + number();
        y = oy + number();
        current().push([x, y]);
        break;
      case 'H':
        x = ox + number();
        current().push([x, y]);
        break;
      case 'V':
        y = oy + number();
        current().push([x, y]);
        break;
      case 'A': {
        const rx = number();
        const ry = number();
        const turn = number();
        const large = flag();
        const sweep = flag();
        const toX = ox + number();
        const toY = oy + number();
        if (rx !== ry || turn !== 0) refuse(`the path ${d} has an arc that is not part of a circle`);
        current().push(...arcPoints(x, y, rx, large, sweep, toX, toY));
        x = toX;
        y = toY;
        break;
      }
      case 'Z':
        current();
        subpaths.at(-1).closed = true;
        x = startX;
        y = startY;
        // A command after Z with no M starts its own subpath at the same point.
        if (tokens.length && !/^[Mm]$/.test(tokens[0])) subpaths.push({ points: [[x, y]], closed: false });
        command = null;
        break;
      default:
        refuse(`the path ${d} has the command ${command}, which this reader does not draw`);
    }
  }
  return subpaths.filter((s) => s.points.length > 1 || s.closed);
}

// The points of a circular arc from (x1, y1) to (x2, y2), the end point last and the start left out,
// by the SVG specification's conversion from end points to a centre (its appendix on arcs).
function arcPoints(x1, y1, radius, large, sweep, x2, y2) {
  if (x1 === x2 && y1 === y2) return [];
  let r = Math.abs(radius);
  if (r === 0) return [[x2, y2]];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const half = Math.hypot(dx, dy);
  if (half > r) r = half;
  const lift = Math.sqrt(Math.max(0, r * r - half * half)) / half;
  const sign = large === sweep ? -1 : 1;
  const cx = (x1 + x2) / 2 + sign * lift * dy;
  const cy = (y1 + y2) / 2 - sign * lift * dx;
  const from = Math.atan2(y1 - cy, x1 - cx);
  let turn = Math.atan2(y2 - cy, x2 - cx) - from;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil((Math.abs(turn) / (Math.PI / 2)) * 16));
  const points = [];
  for (let i = 1; i < pieces; i += 1) {
    const angle = from + (turn * i) / pieces;
    points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  points.push([x2, y2]);
  return points;
}

// Twice the signed area of a polygon. Positive is clockwise on a grid whose y runs down.
const area2 = (points) => points.reduce((sum, [x1, y1], i) => {
  const [x2, y2] = points[(i + 1) % points.length];
  return sum + (x1 * y2 - x2 * y1);
}, 0);

// The same polygon, turned clockwise. Shapes all turned one way, filled by the nonzero rule, fill
// their union, which is how a stroke's pieces are filled as one.
const clockwise = (points) => (area2(points) < 0 ? [...points].reverse() : points);

// The pieces of a stroke of the given width along the subpaths, as SVG draws one by default: butt
// ends, and miter joins that fall back to a bevel past a miter length of 4 times the half width.
// Each piece is a polygon turned clockwise, so the pieces' union is the stroke.
function strokePieces(subpaths, width) {
  const half = width / 2;
  const pieces = [];
  for (const { points: raw, closed } of subpaths) {
    // The points with a point that repeats the one before it left out, and the first point dropped
    // from the end of a closed one.
    const points = raw.filter((p, i) => i === 0 || p[0] !== raw[i - 1][0] || p[1] !== raw[i - 1][1]);
    if (closed && points.length > 1 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]) points.pop();
    const count = closed ? points.length : points.length - 1;
    const unit = [];
    for (let i = 0; i < count; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      const length = Math.hypot(x2 - x1, y2 - y1);
      const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
      unit.push([ux, uy]);
      const [nx, ny] = [-uy * half, ux * half];
      pieces.push(clockwise([[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]]));
    }
    // A join at each point where two pieces meet: every point of a closed subpath, the inner points of an open one.
    for (let i = closed ? 0 : 1; i < count; i += 1) {
      const into = unit[(i - 1 + count) % count];
      const out = unit[i];
      const cross = into[0] * out[1] - into[1] * out[0];
      const dot = into[0] * out[0] + into[1] * out[1];
      if (Math.abs(cross) < 1e-12 && dot > 0) continue;
      const [px, py] = points[i];
      // The outer side is left of the way when the path turns right, and right of it when it turns left.
      const side = cross > 0 ? -1 : 1;
      const a = [px + side * -into[1] * half, py + side * into[0] * half];
      const b = [px + side * -out[1] * half, py + side * out[0] * half];
      // The miter's length over the half width is 1 / sin of half the angle between the pieces.
      const between = Math.acos(Math.max(-1, Math.min(1, -dot)));
      const ratio = 1 / Math.sin(between / 2);
      if (Math.abs(cross) < 1e-12 || ratio > 4) {
        if (Math.abs(area2([[px, py], a, b])) > 1e-12) pieces.push(clockwise([[px, py], a, b]));
      } else {
        const bx = side * -into[1] + side * -out[1];
        const by = side * into[0] + side * out[0];
        const norm = Math.hypot(bx, by);
        const tip = [px + (bx / norm) * half * ratio, py + (by / norm) * half * ratio];
        pieces.push(clockwise([[px, py], a, tip, b]));
      }
    }
  }
  return pieces;
}

// The share of each pixel of a grid of width by height that the polygons cover, filled by the nonzero
// rule. Each pixel row is read on 16 lines across it, and along a line the cover is exact.
const LINES = 16;
function coverage(polygons, width, height) {
  const cover = new Float64Array(width * height);
  const edges = [];
  for (const polygon of polygons) {
    polygon.forEach(([x1, y1], i) => {
      const [x2, y2] = polygon[(i + 1) % polygon.length];
      if (y1 !== y2) edges.push(y1 < y2 ? [x1, y1, x2, y2, 1] : [x2, y2, x1, y1, -1]);
    });
  }
  for (let row = 0; row < height; row += 1) {
    for (let line = 0; line < LINES; line += 1) {
      const y = row + (line + 0.5) / LINES;
      const crossings = [];
      for (const [x1, y1, x2, y2, way] of edges) {
        if (y1 <= y && y < y2) crossings.push([x1 + ((y - y1) * (x2 - x1)) / (y2 - y1), way]);
      }
      crossings.sort((p, q) => p[0] - q[0]);
      let winding = 0;
      let from = 0;
      for (const [x, way] of crossings) {
        const before = winding;
        winding += way;
        if (before === 0 && winding !== 0) from = x;
        else if (before !== 0 && winding === 0) addSpan(cover, row * width, width, from, x);
      }
    }
  }
  return cover;
}

// Adds a span of one line, from x a to x b, to the row of cover that starts at offset.
function addSpan(cover, offset, width, a, b) {
  const start = Math.max(0, a);
  const end = Math.min(width, b);
  for (let column = Math.floor(start); column < end; column += 1) {
    const part = Math.min(end, column + 1) - Math.max(start, column);
    if (part > 0) cover[offset + column] += part / LINES;
  }
}

const COLOUR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/;
function paintOf(value, what) {
  if (value === 'none') return null;
  const m = COLOUR.exec(value);
  if (!m) refuse(`a ${what} of ${value}, where a colour #rrggbb or none is needed`);
  return m.slice(1).map((hex) => parseInt(hex, 16) / 255);
}

// A transform of a group, as the move it makes: translate(x y) or translate(x), and nothing else.
function moveOf(transform) {
  if (transform === undefined) return [0, 0];
  const m = /^translate\(\s*([-+]?[\d.]+)(?:[\s,]+([-+]?[\d.]+))?\s*\)$/.exec(transform);
  if (!m || !Number.isFinite(Number(m[1])) || (m[2] !== undefined && !Number.isFinite(Number(m[2])))) refuse(`the transform ${transform}, where only translate(x y) is read`);
  return [Number(m[1]), Number(m[2] ?? 0)];
}

// The pixels of an SVG drawn width by height px, as { width, height, rgba }: rgba holds 4 bytes a
// pixel, red, green, blue and alpha, row by row from the top, the colour not multiplied by alpha,
// and 0 in each byte where nothing is drawn. The viewBox, origin and size, is mapped onto the whole
// grid, so its width over its height must be the grid's. Each path is filled, then stroked, in the
// order of the file, each shape laid over what is below it by the share of each pixel it covers.
function rasterize(text, width, height = width) {
  const { elements, problems } = readXml(text);
  if (problems.length) refuse(problems.join('; '));
  const svg = elements[0];
  if (svg.name !== 'svg' || svg.attrs.xmlns !== SVG_NS) refuse('its root is not an svg element in the SVG namespace');
  const box = (svg.attrs.viewBox ?? '').split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) refuse(`a viewBox of ${svg.attrs.viewBox}, where four numbers are needed`);
  const [left, top, boxWidth, boxHeight] = box;
  if (boxWidth * height !== boxHeight * width) refuse(`a viewBox of ${boxWidth} by ${boxHeight}, which ${width} by ${height} px does not scale evenly`);
  const scale = width / boxWidth;
  for (const element of elements) {
    const allowed = DRAWN[element.name];
    if (!allowed) refuse(`a ${element.name} element, which this reader does not draw`);
    for (const name of Object.keys(element.attrs)) {
      if (!allowed.includes(name)) refuse(`the attribute ${name} on a ${element.name} element, which this reader does not read`);
    }
    if (element.name !== 'title' && element.text.trim()) refuse(`text in a ${element.name} element, which this reader does not draw`);
  }

  const premultiplied = new Float64Array(width * height * 4);
  for (const element of elements.filter((e) => e.name === 'path')) {
    let [mx, my] = [0, 0];
    for (let up = element.parent; up; up = up.parent) {
      const [tx, ty] = moveOf(up.attrs.transform);
      mx += tx;
      my += ty;
    }
    const toGrid = ([x, y]) => [(x + mx - left) * scale, (y + my - top) * scale];
    const subpaths = subpathsOf(element.attrs.d ?? '').map((s) => ({ points: s.points.map(toGrid), closed: s.closed }));
    const fill = paintOf(element.attrs.fill ?? '#000000', 'fill');
    const stroke = paintOf(element.attrs.stroke ?? 'none', 'stroke');
    const strokeWidth = Number(element.attrs['stroke-width'] ?? 1);
    if (!(strokeWidth > 0)) refuse(`a stroke-width of ${element.attrs['stroke-width']}`);
    const shapes = [];
    if (fill) shapes.push([fill, subpaths.map((s) => s.points)]);
    if (stroke) shapes.push([stroke, strokePieces(subpaths, strokeWidth * scale)]);
    for (const [[r, g, b], polygons] of shapes) {
      const cover = coverage(polygons, width, height);
      for (let i = 0; i < cover.length; i += 1) {
        const a = Math.min(1, cover[i]);
        if (a === 0) continue;
        const p = i * 4;
        premultiplied[p] = r * a + premultiplied[p] * (1 - a);
        premultiplied[p + 1] = g * a + premultiplied[p + 1] * (1 - a);
        premultiplied[p + 2] = b * a + premultiplied[p + 2] * (1 - a);
        premultiplied[p + 3] = a + premultiplied[p + 3] * (1 - a);
      }
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const a = premultiplied[i * 4 + 3];
    if (a === 0) continue;
    for (let c = 0; c < 3; c += 1) rgba[i * 4 + c] = Math.round((Math.min(a, premultiplied[i * 4 + c]) / a) * 255);
    rgba[i * 4 + 3] = Math.round(a * 255);
  }
  return { width, height, rgba };
}

module.exports = { GEIST, SVG_NS, SvgError, readXml, checkSvg, markOf, rasterize, subpathsOf, strokePieces };
