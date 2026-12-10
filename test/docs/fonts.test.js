'use strict';

// docs/fonts.md pins every font file in the repository's tree (build issue 194, ruling 2, and build issue 201, ruling 4):
// its path, its SHA-256 and the commit of github.com/google/fonts whose file has that hash. The
// tree is every folder from the top one down, but node_modules, whose packages carry their own
// licences, and a folder whose name starts with a dot, which git or a tool keeps. The check fails
// closed. A font file with no row, a row whose hash differs from the file, a row that names a file
// that is not there, and a row that does not parse each fail by their own message. The test says
// nothing about whether the commit named in a row is the right one, since no file here holds
// google/fonts.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { root } = require('../tools/helpers');
const { sha256 } = require('../fixtures/helpers');

const HEADING = '## Pinned files';
const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.ttc', '.woff', '.woff2']);
// A row's last cell is a 40-character commit, or this sentence when no commit of google/fonts was found.
const NO_COMMIT = 'No commit of google/fonts found';
const ROW = /^\|\s*`([^`]+)`\s*\|\s*`([0-9a-f]{64})`\s*\|\s*(`[0-9a-f]{40}`|No commit of google\/fonts found\b.*?)\s*\|$/;

// A folder the tree check does not read: the installed packages, and a dot folder.
const notRead = (name) => name === 'node_modules' || name.startsWith('.');

// Every font file under dir, as a path from repo with forward slashes. dir is '' for repo itself.
function fontFiles(repo, dir = '') {
  const found = [];
  for (const entry of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory() && notRead(entry.name)) continue;
    if (entry.isDirectory()) found.push(...fontFiles(repo, rel));
    else if (FONT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) found.push(rel);
  }
  return found;
}

// The rows of the "Pinned files" section, from its heading to the next "## " heading. A table line
// that does not parse is a problem, so a damaged row cannot hide a font file.
function pinnedRows(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(HEADING);
  if (start < 0) return { rows: new Map(), problems: [`docs/fonts.md has no "${HEADING}" heading`] };
  const end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  const rows = new Map();
  const problems = [];
  const table = lines.slice(start + 1, end < 0 ? lines.length : end).filter((line) => line.startsWith('|'));
  for (const line of table.slice(2)) { // the header row and the separator row
    const m = ROW.exec(line);
    if (!m) { problems.push(`docs/fonts.md has a pinned row that does not parse: ${line}`); continue; }
    if (rows.has(m[1])) { problems.push(`docs/fonts.md has two rows for ${m[1]}`); continue; }
    rows.set(m[1], { sha256: m[2], commit: m[3] });
  }
  return { rows, problems };
}

// Every problem between repo's docs/fonts.md and the font files in repo's tree.
function checkFonts(repo) {
  const { rows, problems } = pinnedRows(fs.readFileSync(path.join(repo, 'docs', 'fonts.md'), 'utf8'));
  const files = fontFiles(repo);
  for (const file of files) {
    const row = rows.get(file);
    if (!row) { problems.push(`${file} has no row in docs/fonts.md`); continue; }
    const actual = sha256(fs.readFileSync(path.join(repo, file)));
    if (actual !== row.sha256) problems.push(`${file} has SHA-256 ${actual}, and its row in docs/fonts.md says ${row.sha256}`);
  }
  for (const file of rows.keys()) {
    if (!files.includes(file)) problems.push(`docs/fonts.md has a row for ${file}, which is not a font file in the tree`);
  }
  return problems;
}

// A repo in a temporary folder with the font files given as { path: bytes } and the rows as [path, hash, commit].
function fixture(fonts, rows) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fonts-test-'));
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  for (const [file, bytes] of Object.entries(fonts)) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), bytes);
  }
  const table = rows.map(([file, hash, commit]) => `| \`${file}\` | \`${hash}\` | ${commit} |`);
  fs.writeFileSync(path.join(repo, 'docs', 'fonts.md'), [
    '# Fonts', '', HEADING, '', '| File | SHA-256 | Commit |', '|---|---|---|', ...table, '',
  ].join('\n'));
  return repo;
}
const sha = sha256;
const COMMIT = `\`${'a'.repeat(40)}\``;
const FILE = 'prototypes/character/fonts/x/X.ttf';
const APP_FONT = 'app/renderer/fonts/geist/Geist[wght].ttf';

test('a font file whose row holds its hash passes', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), COMMIT]]);
  assert.deepEqual(checkFonts(repo), []);
});

test('a row that says no commit was found passes when it keeps the hash', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), `${NO_COMMIT} whose file has this hash`]]);
  assert.deepEqual(checkFonts(repo), []);
});

test('a font file with no row fails in prototypes/ and in a folder below app/', () => {
  const repo = fixture({ [FILE]: 'one', 'prototypes/interface/Y.woff2': 'two' }, [[FILE, sha('one'), COMMIT]]);
  assert.deepEqual(checkFonts(repo), ['prototypes/interface/Y.woff2 has no row in docs/fonts.md']);
  const app = fixture({ [FILE]: 'one', 'app/renderer/fonts/x/X.ttf': 'two' }, [[FILE, sha('one'), COMMIT]]);
  assert.deepEqual(checkFonts(app), ['app/renderer/fonts/x/X.ttf has no row in docs/fonts.md']);
});

test('a font file in node_modules or in a dot folder is not read and one in any other folder is', () => {
  const fonts = { [FILE]: 'one', 'node_modules/pkg/fonts/P.ttf': 'two', '.tmp/copy/C.ttf': 'three', 'app/node_modules/pkg/Q.ttf': 'four', 'top.ttf': 'five' };
  assert.deepEqual(checkFonts(fixture(fonts, [[FILE, sha('one'), COMMIT]])), ['top.ttf has no row in docs/fonts.md']);
});

test('a row whose hash differs from the file fails', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('other'), COMMIT]]);
  assert.deepEqual(checkFonts(repo), [
    `${FILE} has SHA-256 ${sha('one')}, and its row in docs/fonts.md says ${sha('other')}`,
  ]);
});

test('a row that names a file that is not there fails', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), COMMIT], ['prototypes/character/fonts/x/Gone.ttf', sha('gone'), COMMIT]]);
  assert.deepEqual(checkFonts(repo), [
    'docs/fonts.md has a row for prototypes/character/fonts/x/Gone.ttf, which is not a font file in the tree',
  ]);
});

test('a damaged row and a doubled row and a missing section fail', () => {
  const damaged = fixture({ [FILE]: 'one' }, [[FILE, sha('one').slice(1), COMMIT]]);
  assert.match(checkFonts(damaged)[0], /does not parse/);
  assert.match(checkFonts(damaged)[1], /has no row in docs\/fonts.md/);
  const noCommit = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), 'unknown']]);
  assert.match(checkFonts(noCommit)[0], /does not parse/);
  const doubled = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), COMMIT], [FILE, sha('one'), COMMIT]]);
  assert.deepEqual(checkFonts(doubled), [`docs/fonts.md has two rows for ${FILE}`]);
  const none = fixture({ [FILE]: 'one' }, []);
  fs.writeFileSync(path.join(none, 'docs', 'fonts.md'), '# Fonts\n');
  assert.deepEqual(checkFonts(none), [`docs/fonts.md has no "${HEADING}" heading`, `${FILE} has no row in docs/fonts.md`]);
});

test('a row with a hash or a commit of the wrong length or case fails to parse', () => {
  const good = sha('one');
  const rows = [
    [FILE, `${good}0`, COMMIT], // 65 characters
    [FILE, good.toUpperCase(), COMMIT],
    [FILE, good, `\`${'a'.repeat(39)}\``],
    [FILE, good, `\`${'a'.repeat(41)}\``],
    [FILE, good, `\`${'A'.repeat(40)}\``],
    [FILE, good, 'No commit found'],
  ];
  for (const row of rows) {
    const problems = checkFonts(fixture({ [FILE]: 'one' }, [row]));
    assert.match(problems[0], /does not parse/, `row ${row.slice(1).join(' | ')}`);
  }
});

test('a row with more text after its commit cell fails to parse', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), `${COMMIT} | extra`]]);
  assert.match(checkFonts(repo)[0], /does not parse/);
});

test('a file with an .otf or .ttc or .woff extension is a font file', () => {
  for (const ext of ['.otf', '.ttc', '.woff']) {
    const file = FILE.replace('.ttf', ext);
    assert.deepEqual(checkFonts(fixture({ [file]: 'one' }, [])), [`${file} has no row in docs/fonts.md`], ext);
  }
});

test('a table in a later section of docs/fonts.md is not a pinned row', () => {
  const repo = fixture({ [FILE]: 'one' }, [[FILE, sha('one'), COMMIT]]);
  const file = path.join(repo, 'docs', 'fonts.md');
  fs.appendFileSync(file, '\n## Later\n\n| a | b |\n|---|---|\n| `prototypes/x/Z.ttf` | `nothing` |\n');
  assert.deepEqual(checkFonts(repo), []);
});

test('a file with a font extension in any case is a font file and another file is not', () => {
  const repo = fixture({ [FILE.replace('.ttf', '.TTF')]: 'one', 'prototypes/character/fonts/x/OFL.txt': 'licence', 'prototypes/a.css': 'x' }, []);
  assert.deepEqual(checkFonts(repo), [`${FILE.replace('.ttf', '.TTF')} has no row in docs/fonts.md`]);
});

test('every font file of this repository has a row with its hash and every row names a font file there and the font the app ships is among them', () => {
  const files = fontFiles(root);
  assert.ok(files.includes(APP_FONT), `found no ${APP_FONT}, the font the app ships, so the check would pass on nothing`);
  assert.deepEqual(checkFonts(root), []);
});

// Ruling 4 of build issue 201: the licence of the app's Geist sits beside it. (Its bytes are held by its row in
// docs/fonts.md. The prototypes' copy it was once compared with is not in this repository.)
test("the app's Geist has its OFL.txt beside it", () => {
  const licence = fs.readFileSync(path.join(root, path.dirname(APP_FONT), 'OFL.txt'), 'utf8');
  assert.match(licence, /SIL Open Font License, Version 1\.1/);
});
