'use strict';

// The building guide's "Install, run and demo" section (build issue 40, T7.1, moved from the README by build issue 199)
// names only what the repository holds.
// Every path (in code or in plain prose), `node` script and `npm run` name must exist, the flags it
// gives a tool must be whole words of the tool's source, the versions and hashes it quotes must be the
// pin file's, each line it quotes from a tool must be whole in the section and printed by the tool,
// and each word it quotes from the app must be a whole word the app shows. A person following the
// guide alone has no one to ask, so a renamed script or a stale hash must turn this red. The checker
// is a function, so the cases below can feed it text that names something missing. Nothing here runs
// a command or reads the network.
//
// Not read: a path written with a space or a line break in it, a word of the app quoted without
// double quotes, the `...` and the sample figures in the quoted output, the web addresses (only the
// release address's version is compared with the pin), and what the section says about Windows
// itself (the execution policy, winget, the folder dialog).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('../tools/helpers');

const HEADING = 'Install, run and demo';
// The Poppler build the demo PC was set up with, ruled on build issue 40 (R2). The repository holds no Poppler version.
const POPPLER = '25.07.0';
// The clone line, with no owner's handle in it (ruled on build issue 46, L6).
const CLONE = "git clone <the repository's address on GitHub>";
// What the section must still give: deleting a step turns the test red, as "To come." does.
const REQUIRED = [
  'git clone <>',
  'npm.cmd ci --ignore-scripts --omit=optional',
  'npm.cmd run scan',
  'git diff tools/electron-pin.json',
  'running scripts is disabled on this system',
  '-ExecutionPolicy Bypass -File tools/net-watch.ps1',
  'node tools/check-electron',
  'pdftoppm -v',
  'node tools/demo-reset',
  'tools/net-watch.ps1',
  'tools/electron-pin.json',
  'electron.exe',
  'poll: pass',
  'net log: pass',
];

// What the section quotes that a tool prints, as { file, line, parts }. The section must hold `line`
// whole, with each `<placeholder>` cut to `<>` and {zip}, {zipSha}, {exeSha} and {builtSha} filled from the pin
// file ({exeSha} is the hash of Electron's own electron.exe, and {builtSha} that of Court Bundler.exe as the portable
// build makes it, build issue 233), and `file` must hold `parts` in order (the text between them is a value the tool fills in).
// So a message changed in the tool, or a line changed in the section, turns the test red.
// Not read: the `...` of "expected ..., got ..." and of "recorded the inputs of ...", and the
// sample figures of "state-agreed: 25 files in 620 ms", which are shown, not promised.
const OUTPUT = [
  { file: 'tools/check-electron', line: 'check-electron:', parts: ['check-electron: '] },
  { file: 'tools/check-electron', line: 'ok: {zip} matches SHASUMS256.txt ({zipSha})', parts: ['ok: ', ' matches SHASUMS256.txt (', ')'] },
  { file: 'tools/check-electron', line: 'electron.exe sha256 {exeSha}', parts: ['electron.exe sha256 '] },
  { file: 'tools/check-electron', line: 'Court Bundler.exe sha256 {builtSha}', parts: ['Court Bundler.exe sha256 '] },
  { file: 'tools/check-electron', line: 'unpacked to <>', parts: ['unpacked to '] },
  { file: 'tools/check-electron', line: 'wrote <>\\tools\\electron-pin.json', parts: ['wrote '] },
  { file: 'tools/lib/electron.js', line: 'missing {zip} in <>', parts: ['missing ', ' in '] },
  { file: 'tools/lib/electron.js', line: 'missing SHASUMS256.txt in <>', parts: ['missing ', ' in ', 'SHASUMS256.txt'] },
  { file: 'tools/lib/electron.js', line: 'SHASUMS256.txt has no line for {zip}', parts: ['SHASUMS256.txt has no line for '] },
  { file: 'tools/lib/electron.js', line: '{zip} does not match SHASUMS256.txt: expected ..., got ...', parts: [' does not match SHASUMS256.txt: expected ', ', got '] },
  { file: 'tools/lib/electron.js', line: 'destination is not empty: <>', parts: ['destination is not empty: '] },
  { file: 'tools/demo-reset', line: 'demo-reset:', parts: ['demo-reset: '] },
  { file: 'tools/lib/demo-reset.js', line: 'emptied <>', parts: ['emptied '] },
  { file: 'tools/lib/demo-reset.js', line: 'recorded the inputs of ...', parts: ['recorded the inputs of ', ' in '] },
  { file: 'tools/lib/demo-reset.js', line: "... needs Poppler's pdftoppm on the PATH, so the folder was left as it was", parts: [" needs Poppler's pdftoppm on the PATH, so the folder was left as it was"] },
  { file: 'tools/lib/demo-reset.js', line: '... holds files and no court-bundler-demo-matter.txt, so it is not a demo matter folder that demo-reset made', parts: [' holds files and no ', ', so it is not a demo matter folder that demo-reset made'] },
  { file: 'tools/lib/demo-reset.js', line: 'court-bundler-demo-matter.txt', parts: ["const MARKER = 'court-bundler-demo-matter.txt'"] },
  { file: 'tools/net-watch.ps1', line: 'poll: pass', parts: ['poll: ', "'pass'"] },
  { file: 'tools/net-log-check', line: 'net log: pass', parts: ['net log: ', "'pass'"] },
  { file: 'tools/net-watch.ps1', line: 'net-watch: <> does not match tools\\electron-pin.json', parts: ['net-watch: ', ' does not match tools\\electron-pin.json'] },
  { file: 'tools/net-watch.ps1', line: "net-watch: <> already exists. Name a new folder, so no earlier run's logs are read.", parts: [' already exists. Name a new folder, so no earlier run\'s logs are read.'] },
  { file: 'tools/net-watch.ps1', line: 'problem:', parts: ['problem:'] },
];

// The file and folder names the section may give in plain prose without a separator: the repository's
// root-level files. Anything shaped like one must be in the root.
const ROOT_FILE = /^(package|package-lock|README|THIRD_PARTY_NOTICES)\.[A-Za-z]+$/;

// The words a person reads in the app: every file of app/ and the demo's two users.
function appText(repo) {
  const files = fs.readdirSync(path.join(repo, 'app'), { recursive: true }).filter((f) => /\.(js|html)$/.test(f));
  return [...files.map((f) => path.join('app', f)), path.join('tools', 'lib', 'demo-reset.js')].map((f) => fs.readFileSync(path.join(repo, f), 'utf8')).join('\n');
}

const GUIDE = 'docs/building.md';

function sectionOf(guide, heading = HEADING) {
  const lines = guide.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `## ${heading}`);
  if (start < 0) throw new Error(`${GUIDE} has no "## ${heading}" heading`);
  let end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n');
}

// The section's code: each line of a fenced block, and each inline span. A `<placeholder>` is
// cut to `<>` so a space inside it does not split a token.
function codeOf(section) {
  const pieces = [];
  const prose = section.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, body) => {
    for (const line of body.split('\n')) if (line.trim()) pieces.push(line.trim());
    return '';
  });
  for (const match of prose.matchAll(/`([^`\n]+)`/g)) pieces.push(match[1].trim());
  return pieces.map((piece) => piece.replace(/<[^>]*>/g, '<>').replace(/\\/g, '/'));
}

const tokensOf = (piece) => piece.split(/\s+/).map((t) => t.replace(/^['"(&]+|['",.;:)]+$/g, '')).filter(Boolean);

const REPO_DIRS = /^(app|engine|fixtures|docs|test|tools|\.github)\//;

// A token is a repository path when it has a separator and does not start in a place outside the
// clone: a placeholder, a drive, an environment variable, or the home folder. A name that ends in
// a separator and starts in no repository folder is a folder the app or the demo makes, such as
// `logs\`, so it is left alone.
const isRepoPath = (token) =>
  /\//.test(token) && !/^(<|%|\$|~|[A-Za-z]:|https?:)/.test(token) && !token.includes('<>') && (!token.endsWith('/') || REPO_DIRS.test(token));

function checkSection(section, repo = root, outputs = OUTPUT) {
  const problems = [];
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  const scripts = pkg.scripts || {};
  const pin = JSON.parse(fs.readFileSync(path.join(repo, 'tools', 'electron-pin.json'), 'utf8'));
  const code = codeOf(section);
  const flat = code.join('\n');

  for (const required of REQUIRED) if (!flat.includes(required)) problems.push(`the section no longer names \`${required}\``);

  // The clone line names the repository's address on GitHub, not the address, whose owner part is a
  // person's handle (ruled on build issue 46, L6). The only GitHub address the section holds is Electron's.
  if (!section.includes(CLONE)) problems.push(`the clone line is no longer \`${CLONE}\``);
  for (const [address] of section.matchAll(/github\.com\/(?!electron\/electron\/)\S*/g)) problems.push(`names the GitHub address ${address}, which is not Electron's`);

  // Each quoted line is whole in the section, and the tool that prints it holds its parts in order.
  const cut = section.replace(/<[^>]*>/g, '<>');
  for (const { file, line, parts } of outputs) {
    const want = line.replaceAll('{zip}', pin.zipName).replaceAll('{zipSha}', pin.zipSha256).replaceAll('{exeSha}', pin.electronExeSha256).replaceAll('{builtSha}', pin.courtBundlerExeSha256);
    if (!cut.includes(want)) {
      problems.push(`no longer gives "${want}", which ${file} prints`);
      continue;
    }
    let at = 0;
    const source = fs.readFileSync(path.join(repo, file), 'utf8');
    const printed = parts.every((part) => {
      const found = source.indexOf(part, at);
      at = found + part.length;
      return found >= 0;
    });
    if (!printed) problems.push(`gives "${want}", which ${file} does not print`);
  }

  // A path is checked once, wherever it is found: in code, or in plain prose when it starts in a
  // repository folder or is shaped like a root-level file. Not read: a repository path written
  // with a space or a line break in it.
  const checked = new Set();
  const checkPath = (token) => {
    if (checked.has(token)) return;
    checked.add(token);
    if (!fs.existsSync(path.join(repo, token))) problems.push(`names ${token}, which is not in the repository`);
  };
  const prose = tokensOf(cut.replace(/[`*]/g, '').replace(/\\/g, '/'));
  for (const token of prose.filter((t) => REPO_DIRS.test(t) || ROOT_FILE.test(t))) checkPath(token);

  for (const piece of code) {
    const tokens = tokensOf(piece);
    for (const token of tokens.filter((t) => isRepoPath(t) || ROOT_FILE.test(t))) checkPath(token);
    for (const match of piece.matchAll(/\bnpm(?:\.cmd)? run ([\w:.-]+)/g)) {
      if (!Object.hasOwn(scripts, match[1])) problems.push(`names \`npm run ${match[1]}\`, which package.json's scripts do not hold`);
    }
    const builtIn = /\bnpm(?:\.cmd)? (test|start|stop)\b/.exec(piece);
    if (builtIn && !Object.hasOwn(scripts, builtIn[1])) problems.push(`names \`npm ${builtIn[1]}\`, which package.json's scripts do not hold`);
    // The flags after a script are ones the script's own source reads, as a whole word. A missing
    // script is already reported by the path check above.
    const runner = tokens.findIndex((t, i) => (t === 'node' || t === '-File') && isRepoPath(tokens[i + 1] || ''));
    if (runner >= 0 && fs.existsSync(path.join(repo, tokens[runner + 1]))) {
      const script = tokens[runner + 1];
      const source = fs.readFileSync(path.join(repo, script), 'utf8');
      for (const flag of tokens.slice(runner + 2).filter((t) => /^--?[A-Za-z][\w-]*$/.test(t))) {
        if (!new RegExp(`(?<![\\w-])${flag}(?![\\w-])`).test(source)) problems.push(`gives ${script} the flag ${flag}, which the script does not read`);
      }
    }
  }

  // The words in double quotes are ones the app shows (a button, a list, a message), as whole words,
  // or a heading of the guide.
  const words = appText(repo);
  const headings = new Set(fs.readFileSync(path.join(repo, GUIDE), 'utf8').split(/\r?\n/).filter((l) => /^#+ /.test(l)).map((l) => l.replace(/^#+ /, '')));
  for (const [, quoted] of section.matchAll(/"([^"\n]+)"/g)) {
    const whole = new RegExp(`(?<!\\w)${quoted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`);
    if (!headings.has(quoted) && !whole.test(words)) problems.push(`quotes "${quoted}", which the app never shows`);
  }

  // The release page's address is not in the repository, but its version is the pin's.
  const release = /github\.com\/electron\/electron\/releases\/tag\/v([\d.]+)/.exec(section);
  if (!release) problems.push("no longer gives the address of Electron's release page");
  else if (release[1] !== pin.version) problems.push(`gives the release page of v${release[1]}, but tools/electron-pin.json pins ${pin.version}`);

  for (const [zip] of section.matchAll(/electron-v[\d.]+-win32-x64\.zip/g)) {
    if (zip !== pin.zipName) problems.push(`names ${zip}, but tools/electron-pin.json pins ${pin.zipName}`);
  }
  // The expected output lists the zip's pinned hash and the two pinned hashes of an exe, and no other.
  const hashes = [...section.matchAll(/\b[0-9a-f]{64}\b/gi)].map((m) => m[0].toLowerCase());
  const pinned = [['zipSha256', pin.zipSha256], ['electronExeSha256', pin.electronExeSha256], ['courtBundlerExeSha256', pin.courtBundlerExeSha256]];
  for (const hash of hashes) {
    if (!pinned.some(([, held]) => held === hash)) problems.push(`quotes the hash ${hash}, which tools/electron-pin.json does not hold as the zip's or an exe's`);
  }
  for (const [name, hash] of pinned) {
    if (!hashes.includes(hash)) problems.push(`no longer quotes the pin's ${name}`);
  }
  // Each of the two hashes of an exe is named by its field beside the file it is the hash of (build issue 233, ruling 1), and
  // the section says which the app's check holds in each case, in the app's own words, which the check of quoted words holds to the app.
  for (const [name, hash, label] of [['electronExeSha256', pin.electronExeSha256, 'electron.exe sha256'], ['courtBundlerExeSha256', pin.courtBundlerExeSha256, 'Court Bundler.exe sha256']]) {
    if (!section.includes(`${label} ${hash}`)) problems.push(`no longer gives the pin's ${name} as "${label}"`);
    if (!section.includes(`\`${label}\` is the pin's \`${name}\``)) problems.push(`no longer says that "${label}" is the pin's ${name}`);
  }
  for (const [words, field] of [["the pinned hash of Electron's electron.exe", 'electronExeSha256'], ['the pinned hash of Court Bundler.exe', 'courtBundlerExeSha256']]) {
    if (!new RegExp(`holds the running exe to the pin's \`${field}\` and says that it matches "${words.replace(/\./g, '\\.')}"`).test(section)) problems.push(`no longer says that the app's check holds the running exe to the pin's ${field} and names it "${words}"`);
  }
  for (const [version] of section.matchAll(/\b\d+\.\d+\.\d+\b/g)) {
    if (![pin.version, POPPLER].includes(version)) problems.push(`names the version ${version}, which is neither the pinned Electron's nor the demo PC's Poppler`);
  }
  // "22.13 or later" is the major and minor of package.json's engines.node.
  const node = pkg.engines.node.replace(/^>=/, '').split('.').slice(0, 2).join('.');
  for (const [, version] of section.matchAll(/\b(\d+\.\d+) or later/g)) {
    if (version !== node) problems.push(`says ${version} or later, but package.json's engines name Node ${node}`);
  }
  if (!/\b\d+\.\d+ or later/.test(section)) problems.push('no longer says which Node version is needed');

  if (/[\u2013\u2014]/.test(section)) problems.push('holds an em or en dash');
  if (section.includes(';')) problems.push('holds a semicolon');
  return problems;
}

const guide = () => fs.readFileSync(path.join(root, GUIDE), 'utf8');
const pinFile = () => JSON.parse(fs.readFileSync(path.join(root, 'tools', 'electron-pin.json'), 'utf8'));

test("the building guide's section names only paths, scripts, flags, versions and hashes the repository holds", () => {
  assert.deepEqual(checkSection(sectionOf(guide())), []);
});

test('the checker is red on a section that names something the repository does not hold', async (t) => {
  const base = sectionOf(guide());
  const mutants = {
    'a renamed path': ['tools/electron-pin.json', 'tools/electron-pins.json'],
    'a renamed script': ['node tools/demo-reset', 'node tools/demo-restore'],
    'an npm run name that does not exist': ['npm.cmd run scan', 'npm.cmd run scann'],
    'npm in place of npm.cmd': ['npm.cmd ci', 'npm ci'],
    'the policy flag dropped from the network check': ['-ExecutionPolicy Bypass -File', '-File'],
    'a release page for another version': ['releases/tag/v44.5.1', 'releases/tag/v44.5.0'],
    'the second check dropped': ['git diff tools/electron-pin.json', 'git status'],
    'a flag the script does not read': ['--dest', '--destination'],
    'a stale hash': [pinFile().zipSha256, '0'.repeat(64)],
    'a dropped hash': [`electron.exe sha256 ${pinFile().electronExeSha256}`, 'electron.exe sha256 '],
    "the built exe's hash dropped": [`Court Bundler.exe sha256 ${pinFile().courtBundlerExeSha256}`, 'Court Bundler.exe sha256 '],
    "Electron's hash given as the built exe's": [`Court Bundler.exe sha256 ${pinFile().courtBundlerExeSha256}`, `Court Bundler.exe sha256 ${pinFile().electronExeSha256}`],
    "the icon's hash quoted, which is no hash of an exe": ['The pin holds two hashes of an exe', `The pin holds ${pinFile().iconSha256} and two hashes of an exe`],
    'the two hashes of an exe named the wrong way round': ["`Court Bundler.exe sha256` is the pin's `courtBundlerExeSha256`", "`Court Bundler.exe sha256` is the pin's `electronExeSha256`"],
    "the check from a clone said to hold the built exe's hash": ["holds the running exe to the pin's `electronExeSha256` and says", "holds the running exe to the pin's `courtBundlerExeSha256` and says"],
    "the built exe's check said in words the app does not show": ['"the pinned hash of Court Bundler.exe"', '"the pinned hash of the built exe"'],
    'a wrong Node version': ['22.13 or later', '22.12 or later'],
    'a flag cut short': ['--dest <unpack folder>', '--des <unpack folder>'],
    'a message the section no longer gives': ['poll: pass', 'poll: ok'],
    'a button the app does not have': ['"Fill the form"', '"Fill the forms"'],
    'a path in plain prose': ['choose Synthetic Lawyer One,', 'choose Synthetic Lawyer One (see tools/demo-resett),'],
    'an expected-output line that drifts': ['matches SHASUMS256.txt (', 'matched SHASUMS256.txt ('],
    'a failure line that drifts': ['`missing SHASUMS256.txt in <folder>`', '`missing SHASUMS in <folder>`'],
    'a root-level file name': ['`package.json` asks for', '`package.jsn` asks for'],
    'a quoted word that is only part of a word': ['"Built"', '"Buil"'],
    'a renamed repository folder': ['`tools/electron-pin.json`', '`tool/electron-pin.json`'],
    'a semicolon': ['pdftoppm -v', 'pdftoppm -v; echo done'],
    'the clone address with an owner in it, as the README held before build issue 46': [CLONE, 'git clone https://github.com/an-owner/court-bundler.git'],
  };
  for (const [name, [from, to]] of Object.entries(mutants)) {
    await t.test(name, () => {
      assert.ok(base.includes(from), `the section no longer holds ${from}, so this case cannot test it`);
      assert.notDeepEqual(checkSection(base.replace(from, to)), []);
    });
  }
});

test('the checker is red on the placeholder the README held before this section was written', () => {
  const problems = checkSection('To come. This section is written when the build can be installed.');
  assert.ok(problems.length >= REQUIRED.length, problems.join('\n'));
});

test('the checker leaves placeholders, drives and environment variables alone', () => {
  const extra = 'Run `node tools/demo-reset C:\\CourtBundlerDemo\\matter` then look in `<root>\\.court-bundler\\users` and `%LOCALAPPDATA%\\CourtBundler\\logs\\`.';
  assert.deepEqual(checkSection(`${sectionOf(guide())}\n${extra}`), []);
});

test('the checker is red when a tool no longer prints a message the section quotes', () => {
  const gone = { file: 'tools/net-log-check', line: 'a line the section never gave', parts: ['x'] };
  const problems = checkSection(sectionOf(guide()), root, [gone, ...OUTPUT]);
  assert.deepEqual(problems, ['no longer gives "a line the section never gave", which tools/net-log-check prints']);
  const unprinted = { file: 'tools/net-log-check', line: 'check-electron:', parts: ['check-electron: '] };
  assert.deepEqual(checkSection(sectionOf(guide()), root, [unprinted]), ['gives "check-electron:", which tools/net-log-check does not print']);
});

test('sectionOf stops at the next heading and refuses a guide without the section', () => {
  assert.equal(sectionOf(`## ${HEADING}\none\n\n## Development\ntwo`).trim(), 'one');
  assert.throws(() => sectionOf('## Development\ntwo'), /no "## Install, run and demo" heading/);
});
