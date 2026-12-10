'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The GPL family by name, however it is spelt (GPL-3.0-only, GPLv3, GPL3, AGPLv3). LGPL does not match.
const COPYLEFT = /(?<![a-z])a?gpl/i;

// SPDX identifiers taken as plainly allowed, compared in lower case. Anything else fails
// until a person has reviewed it and added it here.
const ALLOWED = new Set(
  ['MIT', 'Apache-2.0', 'ISC', '0BSD', 'BlueOak-1.0.0', 'Zlib', 'BSD-2-Clause', 'BSD-3-Clause', 'Unlicense', 'CC0-1.0'].map(
    (id) => id.toLowerCase(),
  ),
);
const LICENCE_FILE = /^(licen[cs]e|copying|notice)(?:[.-].*)?$/i;

function tokenise(expression) {
  return expression.match(/\(|\)|[^\s()]+/g) || [];
}

// SPDX expression grammar: OR binds looser than AND, WITH attaches an exception
// to one licence, brackets group. Operators are read in either case.
function parse(expression) {
  const tokens = tokenise(expression);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (word) => peek() !== undefined && peek().toUpperCase() === word;

  function parseOr() {
    const options = [parseAnd()];
    while (isOp('OR')) {
      pos++;
      options.push(parseAnd());
    }
    return options.length === 1 ? options[0] : { type: 'or', options };
  }

  function parseAnd() {
    const terms = [parseTerm()];
    while (isOp('AND')) {
      pos++;
      terms.push(parseTerm());
    }
    return terms.length === 1 ? terms[0] : { type: 'and', terms };
  }

  function parseTerm() {
    const token = peek();
    if (token === undefined || token === ')' || isOp('AND') || isOp('OR')) {
      throw new Error('expected a licence');
    }
    pos++;
    if (token === '(') {
      const inner = parseOr();
      if (peek() !== ')') throw new Error('missing closing bracket');
      pos++;
      return inner;
    }
    let id = token;
    if (isOp('WITH')) {
      pos++;
      if (peek() === undefined) throw new Error('expected an exception after WITH');
      id = `${token} WITH ${tokens[pos++]}`;
    }
    return { type: 'id', id };
  }

  const tree = parseOr();
  if (pos !== tokens.length) throw new Error(`unexpected ${tokens[pos]}`);
  return tree;
}

function show(node, nested = false) {
  if (node.type === 'id') return node.id;
  const text = node.type === 'and' ? node.terms.map((t) => show(t, true)).join(' AND ') : node.options.map((o) => show(o, true)).join(' OR ');
  return nested ? `(${text})` : text;
}

function evaluate(node) {
  if (node.type === 'id') {
    if (COPYLEFT.test(node.id)) return { ok: false, reason: `${node.id} is GPL or AGPL only` };
    if (!ALLOWED.has(node.id.toLowerCase())) return { ok: false, reason: `${node.id} is not on the allowed list` };
    return { ok: true };
  }
  if (node.type === 'and') {
    const results = node.terms.map(evaluate);
    const failed = results.find((r) => !r.ok);
    if (failed) return failed;
    const notes = results.map((r) => r.note).filter(Boolean);
    return notes.length > 0 ? { ok: true, note: notes.join(' ') } : { ok: true };
  }
  const results = node.options.map((option) => ({ option, result: evaluate(option) }));
  const passing = results.filter((r) => r.result.ok);
  if (passing.length === 0) return { ok: false, reason: results.map((r) => r.result.reason).join(' and ') };
  if (passing.length === results.length) {
    const notes = passing.map((r) => r.result.note).filter(Boolean);
    return notes.length > 0 ? { ok: true, note: notes.join(' ') } : { ok: true };
  }
  // Some option does not pass. Take the MIT option if there is one, else the first that passes.
  const chosen = passing.find((r) => show(r.option).toLowerCase() === 'mit') || passing[0];
  const label = show(chosen.option);
  const gpl = results.some((r) => !r.result.ok && COPYLEFT.test(show(r.option)));
  return {
    ok: true,
    taken: label,
    note: gpl
      ? `Offered under a choice that includes the GPL, taken under its ${label} option.`
      : `Offered under a choice of licences, taken under its ${label} option.`,
  };
}

// {ok, reason} or {ok, note, taken}. Fails closed on an expression it cannot read.
function evaluateLicence(expression) {
  if (typeof expression !== 'string' || expression.trim() === '') return { ok: false, reason: 'no licence field' };
  if (/^UNLICENSED$/i.test(expression.trim()) || /^SEE LICENSE IN/i.test(expression.trim())) {
    return { ok: false, reason: `licence is not stated as an SPDX expression: ${expression}` };
  }
  let tree;
  try {
    tree = parse(expression);
  } catch (error) {
    return { ok: false, reason: `licence expression cannot be read (${error.message}): ${expression}` };
  }
  return evaluate(tree);
}

// The licence of a package.json as one SPDX expression, or undefined for none.
function licenceOf(manifest) {
  const field = manifest.license;
  if (typeof field === 'string' && field.trim() !== '') return field.trim();
  if (field && typeof field === 'object' && typeof field.type === 'string' && field.type !== '') return field.type;
  if (Array.isArray(manifest.licenses)) {
    const types = manifest.licenses.map((l) => (typeof l === 'string' ? l : l && l.type)).filter(Boolean);
    if (types.length === 1) return types[0];
    if (types.length > 1) return `(${types.join(' OR ')})`;
  }
  return undefined;
}

// packages: [{name, version, manifest}]. Returns {ok, failures, entries}.
function checkPackages(packages) {
  const failures = [];
  const entries = [];
  for (const { name, version, manifest } of packages) {
    const licence = licenceOf(manifest);
    const result = evaluateLicence(licence);
    if (!result.ok) {
      failures.push({ name, version, reason: licence === undefined ? 'no licence field' : result.reason });
    } else {
      entries.push({ name, version, licence, note: result.note });
    }
  }
  return { ok: failures.length === 0, failures, entries };
}

// The installed, non-dev packages in `npm ls --omit=dev --all --json` output,
// each once, with the folder it sits in under rootDir. A dependency npm lists
// but did not install (an optional one left out) has no version and is skipped,
// because it is not shipped. The folder is found the way Node finds a module,
// from the parent's folder up to rootDir, and not from npm's own `path` field,
// because npm masks parts of a printed path that look like a secret (a UUID).
function collectShipped(ls, rootDir) {
  const found = new Map();
  const root = path.resolve(rootDir);

  function locate(name, version, fromDir) {
    for (let dir = fromDir; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, 'node_modules', name);
      try {
        const manifest = JSON.parse(fs.readFileSync(path.join(candidate, 'package.json'), 'utf8'));
        if (manifest.version === version) return candidate;
      } catch {
        // not here, keep climbing
      }
      if (dir === root || path.dirname(dir) === dir) return undefined;
    }
  }

  (function walk(dependencies, fromDir) {
    for (const [name, node] of Object.entries(dependencies || {})) {
      if (node.missing) throw new Error(`${name} is missing: npm lists it as required but it is not installed`);
      if (!node.version) continue;
      const dir = locate(name, node.version, fromDir);
      if (dir === undefined) throw new Error(`${name}@${node.version} is listed by npm but not installed under ${root}`);
      const key = `${name}@${node.version}`;
      if (!found.has(key)) found.set(key, { name, version: node.version, path: dir });
      walk(node.dependencies, dir);
    }
  })(ls.dependencies, root);
  return [...found.values()].sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version));
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function readLicenceTexts(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && LICENCE_FILE.test(e.name))
    .map((e) => e.name)
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8') }));
}

function loadPackage({ name, version, path: dir }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  return { name, version, manifest, texts: readLicenceTexts(dir) };
}

// The fonts the app ships (build issue 201, ruling 4), read from <rootDir>/app/renderer/fonts/: one entry
// for each folder there, named by its font files, with those files as paths from rootDir and the
// text of the OFL.txt beside them. It fails closed. A folder with no OFL.txt, one whose OFL.txt
// is not the SIL Open Font License 1.1, one with no font file, one that holds a folder (where a
// font file would sit out of this list's reach), and a font file beside the folders are each a
// failure, so no font is listed, or shipped, without its licence.
const FONTS_DIR = ['app', 'renderer', 'fonts'];
const FONT_FILE = /\.(ttf|otf|ttc|woff2?)$/i;
const FONT_LICENCE = { file: 'OFL.txt', id: 'OFL-1.1', words: 'SIL Open Font License, Version 1.1' };

function shippedFonts(rootDir) {
  const dir = path.join(rootDir, ...FONTS_DIR);
  const rel = (...parts) => [...FONTS_DIR, ...parts].join('/');
  const fonts = [];
  const failures = [];
  const entries = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name)) : [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      if (FONT_FILE.test(entry.name)) failures.push({ name: rel(entry.name), reason: 'is not in a folder of its own with its licence' });
      continue;
    }
    const inside = fs.readdirSync(path.join(dir, entry.name), { withFileTypes: true });
    const files = inside.map((e) => e.name).filter((n) => FONT_FILE.test(n)).sort();
    const licence = path.join(dir, entry.name, FONT_LICENCE.file);
    const fail = (reason) => failures.push({ name: rel(entry.name), reason });
    if (inside.some((e) => e.isDirectory())) fail('holds a folder, and each font file must sit beside the licence');
    else if (!files.length) fail('holds no font file');
    else if (!fs.existsSync(licence)) fail(`holds no ${FONT_LICENCE.file}`);
    else {
      const text = fs.readFileSync(licence, 'utf8');
      if (!text.includes(FONT_LICENCE.words)) fail(`its ${FONT_LICENCE.file} is not the ${FONT_LICENCE.words}`);
      // The name is the first font file's, up to its axes, its style or its extension.
      else fonts.push({ name: files[0].split(/[[.-]/)[0], licence: FONT_LICENCE.id, files: files.map((f) => rel(entry.name, f)), texts: [{ file: FONT_LICENCE.file, text }] });
    }
  }
  return { fonts, failures };
}

const PREAMBLE = [
  'THIRD PARTY NOTICES',
  '',
  'Court Bundler ships the packages below, and after them the fonts of its',
  'interface. Each package is listed with the licence its package.json declares',
  'and the licence text it ships with. Each font is listed with its files and',
  'the licence text that sits beside them.',
  '',
  'Where a package is offered under a choice of licences that includes the GPL,',
  'it is taken under the option named in its entry.',
  '',
  'This file is generated by tools/check-licences --write from the output of',
  'npm ls --omit=dev --all and the folders of app/renderer/fonts/. Do not edit',
  'it by hand.',
  '',
].join('\n');

// entries: the packages, as checkPackages gives them with their texts. fonts:
// shippedFonts' fonts, listed after the packages.
function renderNotices(entries, fonts = []) {
  const sorted = [...entries].sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version));
  const unix = (text) => text.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const fontBlocks = [...fonts]
    .sort((a, b) => compare(a.name, b.name))
    .map((font) => [`${font.name} (font)`, `Licence: ${font.licence}`, `Files: ${font.files.join(', ')}`, ...font.texts.flatMap(({ file, text }) => ['', `--- ${file} ---`, unix(text)])].join('\n'));
  const packageBlocks = sorted.map((entry) => {
    const lines = [`${entry.name} ${entry.version}`, `Licence: ${entry.licence}`];
    if (entry.note) lines.push(entry.note);
    if (!entry.texts || entry.texts.length === 0) {
      lines.push('', '(no licence file in the package)');
    }
    for (const { file, text } of entry.texts || []) {
      lines.push('', `--- ${file} ---`, unix(text));
    }
    return lines.join('\n');
  });
  const rule = '='.repeat(72);
  return `${PREAMBLE}\n${rule}\n${[...packageBlocks, ...fontBlocks].join(`\n\n${rule}\n`)}\n`;
}

module.exports = {
  evaluateLicence,
  licenceOf,
  checkPackages,
  collectShipped,
  shippedFonts,
  loadPackage,
  renderNotices,
};
