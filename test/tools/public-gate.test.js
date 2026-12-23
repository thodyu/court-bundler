'use strict';

// tools/public-gate: the command's stdout, stderr and exit code on fixture trees made in a temporary
// folder. gitleaks is a stub: a shell script in a tar.gz that the tool unpacks through --gitleaks,
// checked against a stub ci.yml pin, so no test runs the real gitleaks or touches the network.
// Every name, address and path below is invented. A fixture that the gate itself would flag (an
// address, a Windows user path) is put together from parts at run time, so that this file holds none
// and the repository's own tree stays clean under the gate.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { constants: { MAX_STRING_LENGTH } } = require('node:buffer');
const { spawn, spawnSync } = require('node:child_process');
const { tempDir, writeFile, runTool, root: ROOT } = require('./helpers');

const { sha256 } = require('../../tools/lib/electron');

// The stub gitleaks is a shell script and the tool unpacks the tarball with tar, as the Linux build of
// gitleaks needs. Cases that run it say so when they are skipped.
const NO_STUB = process.platform === 'win32' ? 'the stub gitleaks is a shell script run on Linux' : false;
const withStub = { skip: NO_STUB };

const at = (local, domain) => `${local}@${domain}`;
const userPath = (drive, sep, user) => [`${drive}:`, 'Users', user, 'x.txt'].join(sep);

// The stub reads `gitleaks dir <tree> ... --report-path <file>` and writes a gitleaks JSON report.
// A stub made with `leak` names that file and line as one finding. One made with `exit` stops with that
// code, naming the tree on stderr (or, made with `own`, the folder it runs from, or, made with `message`, writing that text and nothing else, which may be empty), and writes no report. One made with `report` writes that text as the
// report, one made with `noReport` exits 0 and writes none, and one made with `kill` kills itself with
// signal 9. The stub stops with status 9 unless it is given the flags the tool must give gitleaks:
// --no-banner, --redact, --exit-code 0 and --report-format json. When STUB_LOG names a file, the stub
// writes there what it was given: a line `ARG <argument>` for each argument, `ENV <name>=<value>` for
// each variable, `CONFIG <line>` for each line of the file named by --config, `IGNORE_COUNT <n>` for the
// entries of the folder named by --gitleaks-ignore-path (none when it is not named), and `OWN <name>`
// for each entry of the folder the stub itself was unpacked into.
function stubScript({ leak, exit, message, report, noReport, kill, own } = {}) {
  const body = [];
  body.push('#!/bin/sh');
  body.push('[ "$1" = dir ] || { echo "stub: expected dir, got $1" >&2; exit 9; }');
  for (const flag of ['--no-banner', '--redact', '--exit-code 0', '--report-format json']) {
    body.push(`case " $* " in *" ${flag} "*) ;; *) echo "stub: no ${flag}" >&2; exit 9;; esac`);
  }
  body.push('tree="$2"');
  body.push('if [ -n "$STUB_LOG" ]; then');
  body.push('  cfg=""; ign=""; prev=""');
  body.push('  for a in "$@"; do [ "$prev" = --config ] && cfg="$a"; [ "$prev" = --gitleaks-ignore-path ] && ign="$a"; prev="$a"; done');
  body.push('  {');
  body.push('    for a in "$@"; do printf "ARG %s\\n" "$a"; done');
  body.push('    env | sed "s/^/ENV /"');
  body.push('    [ -n "$cfg" ] && sed "s/^/CONFIG /" "$cfg"');
  body.push('    if [ -n "$ign" ]; then printf "IGNORE_COUNT %s\\n" "$(ls -A "$ign" | wc -l)"; else echo "IGNORE_COUNT none"; fi');
  body.push('    ls -A "$(dirname "$0")" | sed "s/^/OWN /"');
  body.push('  } > "$STUB_LOG"');
  body.push('fi');
  body.push('while [ $# -gt 0 ]; do [ "$1" = --report-path ] && out="$2"; shift; done');
  if (kill) body.push('kill -9 $$');
  else if (exit !== undefined && message !== undefined) body.push(`[ -z '${message}' ] || printf '%s\\n' '${message}' >&2; exit ${exit}`);
  else if (exit !== undefined && own) body.push(`echo "stub gitleaks: run from $0" >&2; exit ${exit}`);
  else if (exit !== undefined) body.push(`echo "stub gitleaks: failing on $tree" >&2; exit ${exit}`);
  else if (noReport) body.push('exit 0');
  else if (report !== undefined) body.push(`printf '%s' '${report}' > "$out"`);
  else if (leak) body.push(`printf '[{"RuleID":"stub-rule","StartLine":${leak.line},"File":"%s/%s","Match":"REDACTED","Secret":"REDACTED"}]' "$tree" '${leak.file}' > "$out"`);
  else body.push('printf "[]" > "$out"');
  body.push('exit 0');
  return body.join('\n') + '\n';
}

// A folder holding the stub tarball, a ci.yml that pins it, and an empty tree to fill. `home` is the name
// of a folder that holds the tarball, the ci.yml and the tree, so a path the tool prints can hold a
// name. `extra` names more files for the tarball to hold, as the release's holds a LICENSE, and `mode`
// is the mode of the stub in the tarball.
function setup(t, stub = {}, { home = '', extra = [], mode = 0o755 } = {}) {
  const base = tempDir(t);
  const top = home ? path.join(base, home) : base;
  fs.mkdirSync(top, { recursive: true });
  const make = path.join(base, 'make');
  fs.mkdirSync(make);
  writeFile(path.join(make, 'gitleaks'), stubScript(stub));
  fs.chmodSync(path.join(make, 'gitleaks'), mode);
  for (const name of extra) writeFile(path.join(make, name), 'extra member\n');
  const tarball = path.join(top, 'gitleaks_0.0.0_linux_x64.tar.gz');
  if (!NO_STUB) {
    const r = spawnSync('tar', ['-czf', tarball, '-C', make, 'gitleaks', ...extra], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  } else {
    fs.writeFileSync(tarball, 'not a tarball');
  }
  const ci = path.join(top, 'ci.yml');
  writeCi(ci, sha256(fs.readFileSync(tarball)));
  const tree = path.join(top, 'tree');
  fs.mkdirSync(tree);
  return { base, top, tarball, ci, tree };
}

function writeCi(file, hash) {
  writeFile(file, `jobs:\n  gitleaks:\n    env:\n      GITLEAKS_VERSION: "0.0.0"\n      GITLEAKS_SHA256: "${hash}"\n`);
}

// A run with no --name and no --machine says on stderr that those searches were skipped. A case that
// is not about that gives a machine name that no fixture holds, so its stderr stays empty.
const FILLER = ['--machine', 'filler0none'];
const given = (extra) => extra.includes('--name') || extra.includes('--machine');

function gate(s, extra = [], options = {}) {
  return runTool('public-gate', [s.tree, '--gitleaks', s.tarball, '--ci', s.ci, ...extra, ...(given(extra) ? [] : FILLER)], options);
}

// The run as it is, with no filler.
function bare(s, extra = [], options = {}) {
  return runTool('public-gate', [s.tree, '--gitleaks', s.tarball, '--ci', s.ci, ...extra], options);
}

// What the stub gitleaks recorded, when the run was given STUB_LOG.
function runLogged(s, extra = [], env = {}) {
  const log = path.join(s.base, 'stub.log');
  const r = gate(s, extra, { env: { ...process.env, STUB_LOG: log, ...env } });
  const text = fs.readFileSync(log, 'utf8').split('\n');
  const pick = (tag) => text.filter((l) => l.startsWith(`${tag} `)).map((l) => l.slice(tag.length + 1));
  return { r, args: pick('ARG'), env: pick('ENV'), config: pick('CONFIG'), ignoreCount: pick('IGNORE_COUNT'), own: pick('OWN') };
}

const lines = (text) => text.split('\n').filter(Boolean);

function assertOutput(r, expected, status = 1) {
  assert.equal(r.status, status, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stdout), expected);
}

function assertSilent(r) {
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('synthetic')]);

// 1. A clean tree.
test('a clean tree prints nothing and exits 0', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'README.txt'), 'A plain file.\nWith two lines.\n');
  writeFile(path.join(s.tree, 'src/code.js'), "'use strict';\nmodule.exports = 1;\n");
  assertSilent(gate(s));
});

// 2. Emails.
test('an email in a text file is one email line with the file and the line, and exit 1', withStub, (t) => {
  const s = setup(t);
  const address = at('person', 'firm.test');
  writeFile(path.join(s.tree, 'docs/notes.txt'), `first line\nwrite to ${address} today\n`);
  const r = gate(s);
  assertOutput(r, ['docs/notes.txt:2: email']);
  assert.ok(!(r.stdout + r.stderr).includes(address), 'the address is in the output');
  assert.ok(!(r.stdout + r.stderr).includes('person'), 'the local part is in the output');
});

test('an example.invalid address and a sub.example.invalid one give nothing', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('someone', 'example.invalid')}\n${at('other', 'sub.example.invalid')}\n`);
  assertSilent(gate(s));
});

test('an example.invalid domain is matched in capitals too', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('someone', 'Example.INVALID')}\n`);
  assertSilent(gate(s));
});

test('a domain that only ends in the letters example.invalid is an email', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('someone', 'notexample.invalid')}\n`);
  assertOutput(gate(s), ['a.txt:1: email']);
});

test('example.invalid in the middle of a longer domain is an email', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('someone', 'example.invalid.test')}\n`);
  assertOutput(gate(s), ['a.txt:1: email']);
});

test('two addresses on different lines are two email lines, and two on one line are one', withStub, (t) => {
  const s = setup(t);
  writeFile(
    path.join(s.tree, 'a.txt'),
    `${at('one', 'firm.test')} ${at('two', 'firm.test')}\nplain\n${at('three', 'firm.test')}\n`,
  );
  assertOutput(gate(s), ['a.txt:1: email', 'a.txt:3: email']);
});

test('a local part with letters outside ASCII is an email', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('田中', 'firm.test')}\n${at('jörg', 'firm.test')}\n`);
  assertOutput(gate(s), ['a.txt:1: email', 'a.txt:2: email']);
});

test('a scoped package name and a version are not emails', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), '@types/node and pkg@1.2.3 and @media screen\n');
  assertSilent(gate(s));
});

// 3. Windows user paths.
test('a Windows user path with backslashes is one windows-user-path line', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `ok\nsee ${userPath('C', '\\', 'someone')}\n`);
  assertOutput(gate(s), ['a.txt:2: windows-user-path']);
});

test('a Windows user path with forward slashes is one windows-user-path line', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `ok\nsee ${userPath('C', '/', 'someone')}\n`);
  assertOutput(gate(s), ['a.txt:2: windows-user-path']);
});

test('both forms in one tree are one line each, and a doubled backslash and a lower-case drive count', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${userPath('C', '\\', 'one')}\n`);
  writeFile(path.join(s.tree, 'b.txt'), `${userPath('C', '/', 'two')}\n`);
  writeFile(path.join(s.tree, 'c.json'), `{"p": "${userPath('d', '\\\\', 'three')}"}\n`);
  assertOutput(gate(s), ['a.txt:1: windows-user-path', 'b.txt:1: windows-user-path', 'c.json:1: windows-user-path']);
});

test('Users is read in any case', withStub, (t) => {
  const s = setup(t);
  const lower = userPath('c', '/', 'someone').replace('Users', 'users');
  const upper = userPath('C', '\\', 'someone').replace('Users', 'USERS');
  writeFile(path.join(s.tree, 'a.txt'), `${lower}\n${upper}\n`);
  assertOutput(gate(s), ['a.txt:1: windows-user-path', 'a.txt:2: windows-user-path']);
});

test('a path under a drive but not under Users, and Users with no user after it, are not user paths', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), ['C:\\CourtBundler\\download\\', 'C:\\Users\\', 'C:/Users/<name>/', 'xC:/Users/y/'].join('\n') + '\n');
  assertSilent(gate(s));
});

// 4. Machine names.
test('a machine name passed with --machine is found in capitals and inside a path, one line each', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'ran on QZX7 last night\n/srv/qzx7/data\nnothing here\n');
  const r = gate(s, ['--machine', 'qzx7']);
  assertOutput(r, ['a.txt:1: machine-name', 'a.txt:2: machine-name']);
  assert.ok(!/qzx7/i.test(r.stdout + r.stderr), 'the machine name is in the output');
});

test('the same word with no --machine is nothing', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'ran on QZX7 last night\n/srv/qzx7/data\n');
  assertSilent(gate(s));
});

test('a machine name inside a longer word of letters is nothing', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'xqzx7 and qzx7y and Aqzx7b\n');
  assertSilent(gate(s, ['--machine', 'qzx7']));
});

test('--machine given twice finds both names', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'qzx7\nplain\nwvu3\n');
  assertOutput(gate(s, ['--machine', 'qzx7', '--machine', 'wvu3']), ['a.txt:1: machine-name', 'a.txt:3: machine-name']);
});

// 5. Personal names.
test('a name passed with --name is found with a capital first letter, one personal-name line', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'by Ann Example\nlast line\n');
  const r = gate(s, ['--name', 'ann']);
  assertOutput(r, ['a.txt:1: personal-name']);
  assert.ok(!/ann/i.test(r.stdout + r.stderr), 'the name is in the output');
});

test('a longer word that holds the name inside it is nothing', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'the annex and a channel, banner and Joann\n');
  assertSilent(gate(s, ['--name', 'ann']));
});

test('a name is found in lower case inside a path', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'cd /home/ann/work\n');
  assertOutput(gate(s, ['--name', 'ann']), ['a.txt:1: personal-name']);
});

test('a name of two words is found across a run of blanks', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'Ann   Example wrote it\nAnn\nExample\n');
  assertOutput(gate(s, ['--name', 'Ann Example']), ['a.txt:1: personal-name']);
});

test('a name given with blanks around it is the name', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'by Ann\n');
  assertOutput(gate(s, ['--name', '  ann  ']), ['a.txt:1: personal-name']);
});

test('a name with regular-expression characters is read as plain text', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'axb\na.b\n');
  assertOutput(gate(s, ['--name', 'a.b']), ['a.txt:2: personal-name']);
});

test('a name with a letter outside ASCII is found, and a longer word holding it is not', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'Zoë wrote\nZoëlle wrote\n');
  assertOutput(gate(s, ['--name', 'zoë']), ['a.txt:1: personal-name']);
});

test('--name given twice finds both names', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'Ann\nplain\nBob\n');
  assertOutput(gate(s, ['--name', 'ann', '--name', 'bob']), ['a.txt:1: personal-name', 'a.txt:3: personal-name']);
});

test('a line with a name and a machine name has one line for each kind', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'Ann on qzx7\n');
  assertOutput(gate(s, ['--name', 'ann', '--machine', 'qzx7']), ['a.txt:1: machine-name', 'a.txt:1: personal-name']);
});

// 6. Binary files.
const BY_EXTENSION = [
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tif', 'tiff', 'zip', 'gz', '7z',
];
for (const extension of BY_EXTENSION) {
  test(`a file named .${extension} is one binary-file line with no line number`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, `assets/file.${extension}`), 'plain text inside\n');
    assertOutput(gate(s), [`assets/file.${extension}: binary-file`]);
  });
}

test('an extension is read in capitals too', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'FILE.PDF'), 'plain text inside\n');
  assertOutput(gate(s), ['FILE.PDF: binary-file']);
});

const SIGNATURES = {
  pdf: Buffer.from('%PDF-1.7\nsynthetic'),
  zip: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]),
  'empty zip': Buffer.from([0x50, 0x4b, 0x05, 0x06, 0x00, 0x00]),
  png: PNG,
  jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  'gif 87a': Buffer.from('GIF87a synthetic'),
  'gif 89a': Buffer.from('GIF89a synthetic'),
  'ole (an old Word or Excel file)': Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]),
  gzip: Buffer.from([0x1f, 0x8b, 0x08, 0x00]),
  '7z': Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0x00, 0x04]),
};
for (const [kind, bytes] of Object.entries(SIGNATURES)) {
  test(`a ${kind} renamed to .txt is one binary-file line`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'notes.txt'), bytes);
    assertOutput(gate(s), ['notes.txt: binary-file']);
  });
}

test('a file with only carriage returns for line ends has its lines counted', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'one\rtwo Ann\rthree\r');
  assertOutput(gate(s, ['--name', 'ann']), ['a.txt:2: personal-name']);
});

test('a text file that only mentions a signature further in is not a binary file', withStub, (t) => {
  const s = setup(t);
  // GIF89a and PK are signatures at the start of a file only, and %PDF- one in its first 1024 bytes.
  writeFile(path.join(s.tree, 'notes.txt'), `a note on GIF89a and PK headers\n${'x'.repeat(1100)}\na note on %PDF- again\n`);
  assertSilent(gate(s));
});

test('a file under a hundred bytes and an empty file are read without error', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'empty.txt'), '');
  writeFile(path.join(s.tree, 'one.txt'), 'x');
  assertSilent(gate(s));
});

test('a PNG whose path is in tools/public-gate-allow.txt of the tree is nothing', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/logo.png'), PNG);
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), 'docs/logo.png\n');
  assertSilent(gate(s));
});

test('the allow-list holds exact paths: another file, and a longer path, are still found', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/logo.png'), PNG);
  writeFile(path.join(s.tree, 'docs/other.png'), PNG);
  writeFile(path.join(s.tree, 'docs/logo.png.bak.png'), PNG);
  writeFile(path.join(s.tree, 'deep/docs/logo.png'), PNG);
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), 'docs/logo.png\n');
  assertOutput(gate(s), ['deep/docs/logo.png: binary-file', 'docs/logo.png.bak.png: binary-file', 'docs/other.png: binary-file']);
});

test('the allow-list reads blank lines, # comment lines and Windows line ends', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  writeFile(path.join(s.tree, 'b.png'), PNG);
  writeFile(path.join(s.tree, 'c.png'), PNG);
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), '# the logo\r\n\r\na.png\r\n  \r\n  b.png  \r\n');
  assertOutput(gate(s), ['c.png: binary-file']);
});

test('a file whose name starts with # is not allowed by a line of the allow-list, which reads as a comment', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, '#logo.png'), PNG);
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), '#logo.png\n');
  assertOutput(gate(s), ['#logo.png: binary-file']);
});

test('an allowed binary file is still searched for a name', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'logo.png'), Buffer.concat([PNG, Buffer.from('\nmade by Ann\n')]));
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), 'logo.png\n');
  // The PNG signature holds a carriage return and two line feeds, so the name is on line 4.
  assertOutput(gate(s, ['--name', 'ann']), ['logo.png:4: personal-name']);
});

// Build issue 206, rulings 6 and 10, and build issue 207, ruling 5: the repository's own allow-list lets the logo's binary
// files through, the app's icon with its file for a dark title bar (build issue 234, ruling 8), the README headers for
// GitHub's light and dark themes, the social card, the README's screenshot of the check report and the Store package's
// three images (build issue 254), as they are, and
// still finds a binary file it does not list beside them.
test("the repository's allow-list lets the two icon files and the README headers and social card and screenshot and the three Store images through and finds an unlisted PNG beside them", withStub, (t) => {
  const s = setup(t);
  const SHIPPED = ['app/main/court-bundler.ico', 'app/main/court-bundler-dark.ico', 'docs/logo/readme-header.png', 'docs/logo/readme-header-dark.png', 'docs/logo/social-card.png', 'docs/screenshots/check-report.png', 'tools/msix/Assets/StoreLogo.png', 'tools/msix/Assets/Square150x150Logo.png', 'tools/msix/Assets/Square44x44Logo.png'];
  const own = fs.readFileSync(path.join(ROOT, 'tools/public-gate-allow.txt'), 'utf8');
  assert.deepEqual(own.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')), SHIPPED);
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), own);
  for (const file of SHIPPED) writeFile(path.join(s.tree, file), fs.readFileSync(path.join(ROOT, file)));
  assertSilent(gate(s));
  writeFile(path.join(s.tree, 'docs/logo/lockup.png'), fs.readFileSync(path.join(ROOT, 'docs/logo/readme-header.png')));
  assertOutput(gate(s), ['docs/logo/lockup.png: binary-file']);
});

// 7. gitleaks.
test('a finding from the stub gitleaks is one gitleaks line naming the file and the line', withStub, (t) => {
  const s = setup(t, { leak: { file: 'config/settings.txt', line: 4 } });
  writeFile(path.join(s.tree, 'config/settings.txt'), 'a\nb\nc\nd\n');
  assertOutput(gate(s), ['config/settings.txt:4: gitleaks']);
});

test('gitleaks is run on the tree it is given, and a finding line prints neither the tree nor the report text', withStub, (t) => {
  const s = setup(t, { leak: { file: 'x.txt', line: 1 } });
  writeFile(path.join(s.tree, 'x.txt'), 'a\n');
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.ok(!(r.stdout + r.stderr).includes(s.tree), 'the tree folder is in the output');
  assert.ok(!(r.stdout + r.stderr).includes('REDACTED'), 'the report text is in the output');
});

test('a tree path given with a trailing slash and as a relative path gives the same line', withStub, (t) => {
  const s = setup(t, { leak: { file: 'x.txt', line: 1 } });
  writeFile(path.join(s.tree, 'x.txt'), 'a\n');
  const r = runTool('public-gate', [path.basename(s.tree) + '/', '--gitleaks', s.tarball, '--ci', s.ci], { cwd: s.base });
  assertOutput(r, ['x.txt:1: gitleaks']);
});

test('gitleaks findings and the tool\'s own findings are listed together in path order', withStub, (t) => {
  const s = setup(t, { leak: { file: 'm.txt', line: 1 } });
  writeFile(path.join(s.tree, 'z.txt'), `${at('person', 'firm.test')}\n`);
  writeFile(path.join(s.tree, 'm.txt'), `a\n${at('person', 'firm.test')}\n`);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  assertOutput(gate(s), ['a.png: binary-file', 'm.txt:1: gitleaks', 'm.txt:2: email', 'z.txt:1: email']);
});

test('two gitleaks findings on one line are one line', withStub, (t) => {
  const s = setup(t, { report: '[{"File":"x.txt","StartLine":1},{"File":"x.txt","StartLine":1}]' });
  writeFile(path.join(s.tree, 'x.txt'), 'a\n');
  assertOutput(gate(s), ['x.txt:1: gitleaks']);
});

test('a gitleaks run that exits 0 and writes no report is exit 1, never a clean tree', withStub, (t) => {
  const s = setup(t, { noReport: true });
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: the gitleaks report was not written$/m);
});

test('a gitleaks run that fails is exit 1 with its status on stderr, never a clean tree', withStub, (t) => {
  const s = setup(t, { exit: 3 });
  writeFile(path.join(s.tree, 'a.txt'), 'clean\n');
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: gitleaks failed with status 3/m);
});

test('a gitleaks report that is not a list of findings is exit 1, never a clean tree', withStub, (t) => {
  for (const report of ['{"not":"a list"}', 'garbage', 'null', '[{"File":"x"}]', '[{"StartLine":1}]', '[null]', '[{"File":"x","StartLine":0}]', '[{"File":"x","StartLine":1.5}]']) {
    const s = setup(t, { report });
    writeFile(path.join(s.tree, 'a.txt'), 'clean\n');
    const r = gate(s);
    assert.equal(r.status, 1, `report ${report}: ${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, '', `report ${report}`);
    assert.match(r.stderr, /^public-gate: .*gitleaks report/m, `report ${report}`);
  }
});

test('the tool leaves nothing in the temporary folder', withStub, (t) => {
  const s = setup(t, { leak: { file: 'x.txt', line: 1 } });
  writeFile(path.join(s.tree, 'x.txt'), 'a\n');
  const tmp = path.join(s.base, 'tmp');
  fs.mkdirSync(tmp);
  const r = gate(s, [], { env: { ...process.env, TMPDIR: tmp } });
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('the tool leaves nothing in the temporary folder when gitleaks fails', withStub, (t) => {
  const s = setup(t, { exit: 3 });
  const tmp = path.join(s.base, 'tmp');
  fs.mkdirSync(tmp);
  const r = gate(s, [], { env: { ...process.env, TMPDIR: tmp } });
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('a tarball that does not hold gitleaks is exit 1 with the cause on stderr', withStub, (t) => {
  const s = setup(t);
  fs.writeFileSync(s.tarball, 'not a tarball');
  writeCi(s.ci, sha256(fs.readFileSync(s.tarball)));
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: cannot unpack /m);
});

test('a gitleaks report that names a file outside the tree is exit 1, and the path is not printed', withStub, (t) => {
  const s = setup(t, { leak: { file: '../elsewhere.txt', line: 1 } });
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: the gitleaks report names a file outside the tree$/m);
  assert.ok(!r.stderr.includes('elsewhere'), r.stderr);
});

test('a gitleaks report that names the tree itself is exit 1', withStub, (t) => {
  const s = setup(t, { leak: { file: '.', line: 1 } });
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: the gitleaks report names a file outside the tree$/m);
});

// Links, and files that are neither a file nor a link.
test('a link is searched by the text of its target, and is never followed', withStub, (t) => {
  const s = setup(t);
  const outside = path.join(s.base, 'outside');
  writeFile(path.join(outside, 'inside.txt'), `${at('jdoe', 'firm.test')} Ann\n`);
  fs.symlinkSync('/home/ann/work', path.join(s.tree, 'dangling.txt'));
  fs.symlinkSync(outside, path.join(s.tree, 'folder'));
  fs.symlinkSync('real.png', path.join(s.tree, 'plain'));
  const r = gate(s, ['--name', 'ann']);
  assertOutput(r, ['dangling.txt:1: personal-name']);
  assert.equal(r.stderr, '');
});

test('a link named like an image is one binary-file line', withStub, (t) => {
  const s = setup(t);
  fs.symlinkSync('elsewhere', path.join(s.tree, 'logo.png'));
  assertOutput(gate(s), ['logo.png: binary-file']);
});

// A named pipe cannot be in a git tree, and reading one would wait for a writer, so it is skipped.
const mkfifo = (file) => spawnSync('mkfifo', [file]).status === 0;
test('a named pipe is skipped, and stderr says so with its path', withStub, (t) => {
  const s = setup(t);
  for (const name of ['a', 'b']) {
    if (!mkfifo(path.join(s.tree, name))) return t.skip('mkfifo is not available');
  }
  const r = gate(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.deepEqual(lines(r.stderr).sort(), ['a', 'b'].map((n) => `public-gate: skipped ${n}, it is not a regular file or a link`));
});

// 8. A tarball that is not the pinned one.
test('a tarball whose hash differs from the pin is exit 2, one line naming both hashes, and no scan', (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('person', 'firm.test')}\n`);
  const pinned = 'ab'.repeat(32);
  writeCi(s.ci, pinned);
  const actual = sha256(fs.readFileSync(s.tarball));
  const r = gate(s);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(lines(r.stderr).length, 1, r.stderr);
  assert.ok(r.stderr.includes(actual), 'the hash of the file is named');
  assert.ok(r.stderr.includes(pinned), 'the pinned hash is named');
});

test('a commented-out GITLEAKS_SHA256 line is not a pin', withStub, (t) => {
  const s = setup(t);
  const hash = sha256(fs.readFileSync(s.tarball));
  writeFile(s.ci, `# GITLEAKS_SHA256: "${'ab'.repeat(32)}"\n      GITLEAKS_SHA256: "${hash}"  # the pin\n`);
  assertSilent(gate(s));
});

test('a pin written in capitals is the same pin', withStub, (t) => {
  const s = setup(t);
  writeCi(s.ci, sha256(fs.readFileSync(s.tarball)).toUpperCase());
  assertSilent(gate(s));
});

// The second pin is the real one, so only the count of pins can refuse it.
for (const [what, text, message] of [
  ['has no GITLEAKS_SHA256 line', () => 'jobs: {}\n', /has no GITLEAKS_SHA256 line$/m],
  ['has a pin that is not 64 hex digits', () => 'GITLEAKS_SHA256: "abc123"\n', /GITLEAKS_SHA256 in .* is not 64 hexadecimal digits$/m],
  ['has two pins', (hash) => `GITLEAKS_SHA256: "${hash}"\nGITLEAKS_SHA256: "${hash}"\n`, /has more than one GITLEAKS_SHA256 line$/m],
]) {
  test(`a ci.yml that ${what} is exit 2 with one line, and no scan`, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'a.txt'), `${at('person', 'firm.test')}\n`);
    writeFile(s.ci, text(sha256(fs.readFileSync(s.tarball))));
    const r = gate(s);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(lines(r.stderr).length, 1, r.stderr);
    assert.match(r.stderr, message);
  });
}

test('a missing ci.yml is exit 2', (t) => {
  const s = setup(t);
  fs.rmSync(s.ci);
  const r = gate(s);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: cannot read /m);
});

test('the pin is read from .github/workflows/ci.yml of this repository when --ci is not given, and it is the real pin', (t) => {
  const s = setup(t);
  const r = runTool('public-gate', [s.tree, '--gitleaks', s.tarball]);
  // The stub tarball cannot match the real pin, so the run stops on the hash and names the real one.
  const ci = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  const pin = /GITLEAKS_SHA256: "([0-9a-f]{64})"/.exec(ci)[1];
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.ok(r.stderr.includes(pin), r.stderr);
});

// 9. Usage errors.
function assertUsage(r, message) {
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, message);
  assert.match(r.stderr, /^usage: public-gate <tree> --gitleaks <file> /m);
}

test('no --gitleaks is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(runTool('public-gate', [s.tree, '--ci', s.ci]), /^public-gate: --gitleaks is required/m);
});

test('--gitleaks with no value is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(runTool('public-gate', [s.tree, '--ci', s.ci, '--gitleaks']), /^public-gate: --gitleaks needs a value/m);
});

test('a gitleaks file that is missing is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(runTool('public-gate', [s.tree, '--ci', s.ci, '--gitleaks', path.join(s.base, 'nope.tar.gz')]), /^public-gate: cannot read /m);
});

test('a missing tree folder is exit 2 with a usage line', (t) => {
  const s = setup(t);
  const r = runTool('public-gate', [path.join(s.base, 'no-such-folder'), '--gitleaks', s.tarball, '--ci', s.ci]);
  assertUsage(r, /^public-gate: the tree .* is not a folder/m);
});

test('a tree that is a file is exit 2 with a usage line', (t) => {
  const s = setup(t);
  writeFile(path.join(s.base, 'file.txt'), 'x');
  const r = runTool('public-gate', [path.join(s.base, 'file.txt'), '--gitleaks', s.tarball, '--ci', s.ci]);
  assertUsage(r, /^public-gate: the tree .* is not a folder/m);
});

test('no tree argument is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(runTool('public-gate', ['--gitleaks', s.tarball, '--ci', s.ci]), /^public-gate: a tree folder is required/m);
});

test('a second tree argument is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(gate(s, [s.tree]), /^public-gate: unexpected argument, only one tree folder/m);
});

test('an unknown flag is exit 2 with a usage line', (t) => {
  const s = setup(t);
  assertUsage(gate(s, ['--frobnicate']), /^public-gate: unknown option --frobnicate/m);
});

test('--name and --machine with no value, or with an empty one, are exit 2 with a usage line', (t) => {
  const s = setup(t);
  for (const flag of ['--name', '--machine']) {
    assertUsage(gate(s, [flag]), new RegExp(`^public-gate: ${flag} needs a value`, 'm'));
    assertUsage(gate(s, [flag, '']), new RegExp(`^public-gate: ${flag} needs a value`, 'm'));
    assertUsage(gate(s, [flag, '   ']), new RegExp(`^public-gate: ${flag} needs a value`, 'm'));
    assertUsage(gate(s, [flag, '--gitleaks', s.tarball]), new RegExp(`^public-gate: ${flag} needs a value`, 'm'));
  }
});

test('an option written with an equals sign is named up to the sign, so no text after it is printed', (t) => {
  const s = setup(t);
  const r = gate(s, ['--name=ann']);
  assertUsage(r, /^public-gate: unknown option --name$/m);
  assert.equal(lines(r.stderr)[0], 'public-gate: unknown option --name');
});

test('an unexpected argument is not printed, since it may be a name', (t) => {
  const s = setup(t);
  const r = gate(s, ['zzzname']);
  assert.equal(r.status, 2);
  assert.ok(!r.stderr.includes('zzzname'), r.stderr);
});

test('a usage error never prints a name passed on the command line', (t) => {
  const s = setup(t);
  const r = gate(s, ['--name', 'ann', '--machine', 'qzx7', '--frobnicate']);
  assert.equal(r.status, 2);
  assert.ok(!/ann|qzx7/i.test(r.stderr), r.stderr);
});

// 10. No line holds a passed-in name or a matched address. Cases 2, 4 and 5 check their own output
// above, and this one runs every kind of finding in one tree and reads the whole output.
test('with every kind of finding in one tree, no output holds a name, a machine name or an address', withStub, (t) => {
  const s = setup(t, { leak: { file: 'k.txt', line: 1 } });
  const address = at('jdoe', 'firm.test');
  writeFile(path.join(s.tree, 'k.txt'), 'a\n');
  writeFile(path.join(s.tree, 'mix.txt'), `Ann at ${address} on QZX7 in ${userPath('C', '\\', 'annsuser')}\n`);
  writeFile(path.join(s.tree, 'p.png'), PNG);
  const r = gate(s, ['--name', 'ann', '--machine', 'qzx7']);
  assertOutput(r, [
    'k.txt:1: gitleaks',
    'mix.txt:1: email',
    'mix.txt:1: machine-name',
    'mix.txt:1: personal-name',
    'mix.txt:1: windows-user-path',
    'p.png: binary-file',
  ]);
  const everything = r.stdout + r.stderr;
  for (const secret of [address, 'jdoe', 'ann', 'qzx7', 'annsuser']) {
    assert.ok(!everything.toLowerCase().includes(secret), `the output holds ${secret}`);
  }
});

// The work a line costs.
test('a long line of letters is read in a time the length allows', withStub, (t) => {
  const s = setup(t);
  // Each line ends in an @ with no domain after it, so the address search runs on the whole line.
  writeFile(path.join(s.tree, 'long.txt'), 'a'.repeat(120_000) + '@\n');
  writeFile(path.join(s.tree, 'long2.txt'), 'a.'.repeat(60_000) + '@\n');
  const small = setup(t);
  writeFile(path.join(small.tree, 'long.txt'), 'a'.repeat(2_000) + '@\n');
  const started = Date.now();
  assertSilent(gate(small, ['--name', 'ann', '--machine', 'qzx7']));
  const baseline = Math.max(Date.now() - started, 50);
  const t0 = Date.now();
  assertSilent(gate(s, ['--name', 'ann', '--machine', 'qzx7']));
  // A quadratic read of 120 000 characters on one line would take tens of seconds. A linear one is a few times the baseline run, which
  // is dominated by starting node and the stub.
  assert.ok(Date.now() - t0 < baseline * 40 + 2000, `took ${Date.now() - t0} ms against a baseline of ${baseline} ms`);
});

// Paths and masking, more kinds of text, gitleaks' own configuration, and the failures of the tree walk and the allow-list.
const adminShare = (sep, user) => [`${sep}${sep}host`, 'c$', 'Users', user, 'x.txt'].join(sep);
const encodedPath = (drive, user) => [`${drive}%3A`, 'Users', user, 'x.txt'].join('%5C');
const utf16 = (text, order) => {
  const le = Buffer.from(text, 'utf16le');
  return order === 'le'
    ? Buffer.concat([Buffer.from([0xff, 0xfe]), le])
    : Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(le).swap16()]);
};
const mkfifoAt = (file) => spawnSync('mkfifo', [file]).status === 0;

// The paths are searched for names, and every path that is printed is masked.
test('a file name that holds a name is one personal-name line, with the matched part printed as ***', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'notes-Ann.txt'), 'plain\n');
  const r = gate(s, ['--name', 'ann']);
  assertOutput(r, ['notes-***.txt: personal-name']);
  assert.ok(!/ann/i.test(r.stdout + r.stderr), 'the name is in the output');
});

test('a folder name that holds a machine name is one machine-name line, masked, for each file in it', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/QZX7/a.txt'), 'plain\n');
  writeFile(path.join(s.tree, 'docs/qzx7/b.txt'), 'plain\n');
  const r = gate(s, ['--machine', 'qzx7']);
  assertOutput(r, ['docs/***/a.txt: machine-name', 'docs/***/b.txt: machine-name']);
  assert.ok(!/qzx7/i.test(r.stdout + r.stderr), 'the machine name is in the output');
});

test('a file named for a name that holds an address prints the address finding with the name masked too', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'notes-ann.txt'), `${at('person', 'firm.test')}\n`);
  const r = gate(s, ['--name', 'ann']);
  assertOutput(r, ['notes-***.txt: personal-name', 'notes-***.txt:1: email']);
  assert.ok(!/ann/i.test(r.stdout + r.stderr), 'the name is in the output');
});

test('every kind of finding on a file named for a name or a machine name prints the path masked', withStub, (t) => {
  const s = setup(t, { leak: { file: 'ann/qzx7.png', line: 1 } });
  writeFile(path.join(s.tree, 'ann/qzx7.png'), PNG);
  writeFile(path.join(s.tree, 'ann/mix.txt'), `Ann ${userPath('C', '\\', 'someone')} QZX7\n`);
  const r = gate(s, ['--name', 'ann', '--machine', 'qzx7']);
  assertOutput(r, [
    '***/mix.txt: personal-name',
    '***/mix.txt:1: machine-name',
    '***/mix.txt:1: personal-name',
    '***/mix.txt:1: windows-user-path',
    '***/***.png: binary-file',
    '***/***.png: machine-name',
    '***/***.png: personal-name',
    '***/***.png:1: gitleaks',
  ]);
  assert.ok(!/ann|qzx7/i.test(r.stdout + r.stderr), 'a name is in the output');
});

test('a name that holds another name is masked whole, since the longer one is tried first', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'ann smith/a.png'), PNG);
  const r = gate(s, ['--name', 'ann', '--name', 'ann smith']);
  assertOutput(r, ['***/a.png: binary-file', '***/a.png: personal-name']);
});

test('two files whose names differ only in the masked part are two lines each', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'ann.png'), PNG);
  writeFile(path.join(s.tree, 'ANN.png'), PNG);
  assertOutput(gate(s, ['--name', 'ann']), [
    '***.png: binary-file', '***.png: personal-name', '***.png: binary-file', '***.png: personal-name',
  ]);
});

test('a path is not a name finding when only letters join the name to it, and is when anything else does', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'annex.txt'), 'plain\n');
  writeFile(path.join(s.tree, 'ann_notes.txt'), 'plain\n');
  writeFile(path.join(s.tree, 'ann2.txt'), 'plain\n');
  assertOutput(gate(s, ['--name', 'ann']), ['***2.txt: personal-name', '***_notes.txt: personal-name']);
});

test('a file name with an @ and a dot after it is not an email, since a name is searched for names only', withStub, (t) => {
  const s = setup(t);
  // The name of a double-density image, put together so that this file holds no such address.
  writeFile(path.join(s.tree, at('icon', '2x.txt')), 'plain\n');
  assertSilent(gate(s));
});

test('a path with no passed-in name in it is printed as it is', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/logo.png'), PNG);
  assertOutput(gate(s, ['--name', 'ann']), ['docs/logo.png: binary-file']);
});

test('the skipped line masks the path of the file it names', withStub, (t) => {
  const s = setup(t);
  if (!mkfifoAt(path.join(s.tree, 'qzx7-pipe'))) return t.skip('mkfifo is not available');
  const r = gate(s, ['--machine', 'qzx7']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stderr), ['public-gate: skipped ***-pipe, it is not a regular file or a link']);
});

// Every line of stderr that names a path is masked. The folder that holds the tarball, the ci file and
// the tree is named for a machine name, so each of those paths holds it.
const withHome = (t, stub) => setup(t, stub, { home: 'qzx7-home' });
const MACHINE = ['--machine', 'qzx7'];

function assertMasked(r, status, pattern) {
  assert.equal(r.status, status, r.stdout + r.stderr);
  assert.ok(!/qzx7/i.test(r.stdout + r.stderr), `a name is in the output: ${r.stdout}${r.stderr}`);
  assert.match(r.stderr, pattern);
  assert.match(r.stderr, /\*\*\*/);
}

test('a missing tree names its path masked', (t) => {
  const s = withHome(t);
  const r = runTool('public-gate', [path.join(s.top, 'qzx7-missing'), '--gitleaks', s.tarball, '--ci', s.ci, ...MACHINE]);
  assertMasked(r, 2, /^public-gate: the tree .* is not a folder$/m);
});

test('a missing gitleaks file names its path masked', (t) => {
  const s = withHome(t);
  fs.rmSync(s.tarball);
  assertMasked(bare(s, MACHINE), 2, /^public-gate: cannot read the gitleaks file .* \(ENOENT\)$/m);
});

test('a missing ci file names its path masked', (t) => {
  const s = withHome(t);
  fs.rmSync(s.ci);
  assertMasked(bare(s, MACHINE), 2, /^public-gate: cannot read the ci file .* \(ENOENT\)$/m);
});

test('the hash mismatch line names both paths masked and both hashes whole', (t) => {
  const s = withHome(t);
  const pinned = 'ab'.repeat(32);
  writeCi(s.ci, pinned);
  const r = bare(s, MACHINE);
  assertMasked(r, 2, /^public-gate: .* has sha256 [0-9a-f]{64}, but GITLEAKS_SHA256 in .* is [0-9a-f]{64}$/m);
  assert.ok(r.stderr.includes(sha256(fs.readFileSync(s.tarball))) && r.stderr.includes(pinned), r.stderr);
});

test('the pin errors name the ci path masked', (t) => {
  const pin = 'ab'.repeat(32);
  for (const text of ['jobs: {}\n', 'GITLEAKS_SHA256: "abc"\n', `GITLEAKS_SHA256: "${pin}"\nGITLEAKS_SHA256: "${pin}"\n`]) {
    const s = withHome(t);
    writeFile(s.ci, text);
    assertMasked(bare(s, MACHINE), 2, /^public-gate: .*GITLEAKS_SHA256/m);
  }
});

test('an unpack failure names the tarball path masked', withStub, (t) => {
  const s = withHome(t);
  fs.writeFileSync(s.tarball, 'not a tarball');
  writeCi(s.ci, sha256(fs.readFileSync(s.tarball)));
  assertMasked(bare(s, MACHINE), 1, /^public-gate: cannot unpack .*: /m);
});

test('the first line of tar\'s own stderr is masked where it names a file of the tarball', withStub, (t) => {
  const s = setup(t);
  // The member gitleaks is a hard link to a member that is not unpacked, so tar names that member.
  const make = path.join(s.base, 'link-make');
  writeFile(path.join(make, 'qzx7'), 'x');
  fs.linkSync(path.join(make, 'qzx7'), path.join(make, 'gitleaks'));
  const made = spawnSync('tar', ['-czf', s.tarball, '-C', make, 'qzx7', 'gitleaks'], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  writeCi(s.ci, sha256(fs.readFileSync(s.tarball)));
  assertMasked(bare(s, MACHINE), 1, /^public-gate: cannot unpack .*: tar: gitleaks: Cannot hard link to .*\*\*\*/m);
});

// The temporary folder the gate unpacks into is made under TMPDIR, so it can hold a name too. It is
// short, since the first line of gitleaks' stderr is cut at 200 characters.
const namedTmp = (t) => {
  const tmp = fs.mkdtempSync('/tmp/qzx7-tmp-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return { env: { ...process.env, TMPDIR: tmp } };
};

test('the first line of gitleaks\' own stderr is masked where it names the tree', withStub, (t) => {
  const s = withHome(t, { exit: 3 });
  assertMasked(bare(s, MACHINE), 1, /^public-gate: gitleaks failed with status 3: stub gitleaks: failing on .*\*\*\*/m);
});

test('the first line of gitleaks\' own stderr is masked where it names the folder gitleaks runs from', withStub, (t) => {
  const s = setup(t, { exit: 3, own: true });
  assertMasked(bare(s, MACHINE, namedTmp(t)), 1, /^public-gate: gitleaks failed with status 3: stub gitleaks: run from .*\*\*\*/m);
});

test('a gitleaks that cannot be run names its path masked', withStub, (t) => {
  const s = setup(t, {}, { mode: 0o644 });
  assertMasked(bare(s, MACHINE, namedTmp(t)), 1, /^public-gate: cannot run gitleaks: .*EACCES/m);
});

test('an unknown option is printed with a name in it masked', (t) => {
  const s = withHome(t);
  assertMasked(bare(s, [...MACHINE, '--qzx7']), 2, /^public-gate: unknown option --\*\*\*$/m);
});

test('an unexpected error that holds a path prints it masked', withStub, (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('root reads any file');
  const s = withHome(t);
  const file = path.join(s.tree, 'qzx7.txt');
  writeFile(file, 'plain\n');
  fs.chmodSync(file, 0);
  assertMasked(bare(s, MACHINE), 1, /^public-gate: EACCES: permission denied, open .*\*\*\*/m);
});

// Only letters join a name.
test('an underscore, a digit or punctuation ends a name, so ann_notes, ann2, my_ann and 2ann are found', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'ann_notes\nann2\nmy_ann\n2ann\nann-x\n(ann)\n');
  assertOutput(gate(s, ['--name', 'ann']), [1, 2, 3, 4, 5, 6].map((n) => `a.txt:${n}: personal-name`));
});

test('an underscore or a digit ends a machine name too', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'qzx7_run\nqzx72\nqzx7y\n');
  assertOutput(gate(s, ['--machine', 'qzx7']), ['a.txt:1: machine-name', 'a.txt:2: machine-name']);
});

// An allowed binary file is still searched, for every kind of text finding.
test('an allowed binary file is still searched for an address, a user path and a machine name', withStub, (t) => {
  const s = setup(t);
  const text = `\n${at('person', 'firm.test')}\n${userPath('C', '\\', 'someone')}\nran on QZX7\n`;
  writeFile(path.join(s.tree, 'logo.png'), Buffer.concat([PNG, Buffer.from(text)]));
  writeFile(path.join(s.tree, 'tools/public-gate-allow.txt'), 'logo.png\n');
  // The PNG signature and its text end three lines, so the text starts on line 4.
  assertOutput(gate(s, ['--machine', 'qzx7']), ['logo.png:4: email', 'logo.png:5: windows-user-path', 'logo.png:6: machine-name']);
});

// GitHub's hosted runner accounts are not private.
for (const user of ['runner', 'runneradmin', 'RUNNER', 'RunnerAdmin']) {
  test(`a Windows user path of the ${user} account is not a finding`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'a.txt'), `${userPath('C', '\\', user)}\n${userPath('D', '/', user)}\n${adminShare('\\', user)}\n`);
    assertSilent(gate(s));
  });
}

test('a user path of a third user is still a finding, and so is one that only starts with a runner account', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), [
    `${userPath('C', '\\', 'runner')} and ${userPath('C', '/', 'someone')}`,
    userPath('C', '\\', 'runner2'),
    userPath('C', '\\', 'runners'),
    userPath('C', '\\', 'runneradmin2'),
    userPath('C', '\\', 'someone'),
  ].join('\n') + '\n');
  assertOutput(gate(s), [1, 2, 3, 4, 5].map((n) => `a.txt:${n}: windows-user-path`));
});

// An admin share and an escaped path.
test('an admin-share path of a drive\'s Users folder is a windows-user-path, with either slash', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${adminShare('\\', 'someone')}\n${adminShare('/', 'someone')}\n`);
  assertOutput(gate(s), ['a.txt:1: windows-user-path', 'a.txt:2: windows-user-path']);
});

test('a percent-encoded user path is a windows-user-path', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), [
    encodedPath('C', 'someone'),
    ['file:///C%3A', 'Users', 'someone'].join('/'),
    ['C:', 'Users', 'someone'].join('%5C'),
    ['\\\\host\\c%24', 'Users', 'someone'].join('\\'),
  ].join('\n') + '\n');
  assertOutput(gate(s), [1, 2, 3, 4].map((n) => `a.txt:${n}: windows-user-path`));
});

test('a percent-encoded runner path is not a finding', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${encodedPath('C', 'runner')}\n`);
  assertSilent(gate(s));
});

test('a name in a percent-encoded line is found', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'by%20Ann%20Example\n%41nn\n');
  assertOutput(gate(s, ['--name', 'ann example', '--name', 'ann']), ['a.txt:1: personal-name', 'a.txt:2: personal-name']);
});

test('a name followed by an escape that decodes to a letter is still found as it stands', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'ann%41\n');
  assertOutput(gate(s, ['--name', 'ann']), ['a.txt:1: personal-name']);
});

test('a percent sign that is no valid escape is read without error', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), '100% and %E4 and %C3%28 and %4 and %zz\n');
  assertSilent(gate(s));
});

// An escaped @, a domain with a letter outside ASCII, a quoted local part.
test('an address with %40 for the @ is an email, and one at example.invalid is not', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `mailto:${['person', 'firm.test'].join('%40')}\n${['person', 'example.invalid'].join('%40')}\n`);
  assertOutput(gate(s), ['a.txt:1: email']);
});

test('an address whose domain holds a letter outside ASCII is an email', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('person', 'münchen.test')}\n${at('person', '例え.jp')}\n`);
  assertOutput(gate(s), ['a.txt:1: email', 'a.txt:2: email']);
});

test('an address with a quoted local part is an email, and one at example.invalid is not', withStub, (t) => {
  const s = setup(t);
  const quoted = (local, domain) => `"${local}"@${domain}`;
  writeFile(path.join(s.tree, 'a.txt'), `${quoted('person smith', 'firm.test')}\n${quoted('person smith', 'example.invalid')}\n`);
  assertOutput(gate(s), ['a.txt:1: email']);
});

test('a long line of quotes and a long quoted run are read in a time the length allows', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'q1.txt'), '"a'.repeat(60_000) + '@\n');
  writeFile(path.join(s.tree, 'q2.txt'), '"' + 'a'.repeat(120_000) + '@\n');
  const small = setup(t);
  writeFile(path.join(small.tree, 'q1.txt'), '"a'.repeat(1_000) + '@\n');
  const started = Date.now();
  assertSilent(gate(small));
  const baseline = Math.max(Date.now() - started, 50);
  const t0 = Date.now();
  assertSilent(gate(s));
  assert.ok(Date.now() - t0 < baseline * 40 + 2000, `took ${Date.now() - t0} ms against a baseline of ${baseline} ms`);
});

// A UTF-16 file.
const UTF16_TEXT = (address, user) => `first\r\n${address}\r\nran on QZX7 as Ann in ${user}\r\n`;
for (const order of ['le', 'be']) {
  test(`a UTF-16 ${order === 'le' ? 'little' : 'big'}-endian file with a byte order mark is searched like any text file`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'u.txt'), utf16(UTF16_TEXT(at('person', 'firm.test'), userPath('C', '\\', 'someone')), order));
    assertOutput(gate(s, ['--name', 'ann', '--machine', 'qzx7']), [
      'u.txt:2: email', 'u.txt:3: machine-name', 'u.txt:3: personal-name', 'u.txt:3: windows-user-path',
    ]);
  });
}

test('a UTF-16 file with a last odd byte is read without error, in either byte order', withStub, (t) => {
  const s = setup(t);
  for (const order of ['le', 'be']) {
    writeFile(path.join(s.tree, `${order}.txt`), Buffer.concat([utf16('first\r\nAnn\r\n', order), Buffer.from([0x41])]));
  }
  assertOutput(gate(s, ['--name', 'ann']), ['be.txt:2: personal-name', 'le.txt:2: personal-name']);
});

// A file name that starts with two dots stays inside the tree.
test('a gitleaks finding in a file whose name starts with two dots is a finding', withStub, (t) => {
  const s = setup(t, { leak: { file: '..env.local', line: 2 } });
  writeFile(path.join(s.tree, '..env.local'), 'a\nb\n');
  assertOutput(gate(s), ['..env.local:2: gitleaks']);
});

test('a gitleaks finding in a file named with three dots is a finding', withStub, (t) => {
  const s = setup(t, { leak: { file: '...', line: 1 } });
  writeFile(path.join(s.tree, '...'), 'a\n');
  assertOutput(gate(s), ['...:1: gitleaks']);
});

test('a gitleaks report that names the folder above the tree is exit 1', withStub, (t) => {
  const s = setup(t, { leak: { file: '..', line: 1 } });
  const r = gate(s);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: the gitleaks report names a file outside the tree$/m);
});

// The allow-list.
const ALLOW_PATH = 'tools/public-gate-allow.txt';

test('an allow-list that is a link out of the tree is not read, and says so on stderr', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  const outside = `${s.tree}-other`;
  writeFile(path.join(outside, 'allow.txt'), 'a.png\n');
  fs.mkdirSync(path.join(s.tree, 'tools'));
  fs.symlinkSync(path.join(outside, 'allow.txt'), path.join(s.tree, ALLOW_PATH));
  const r = gate(s);
  assertOutput(r, ['a.png: binary-file']);
  assert.deepEqual(lines(r.stderr), [`public-gate: ${ALLOW_PATH} is a link that leaves the tree, so it is not read`]);
});

test('an allow-list in a folder that is a link out of the tree is not read either', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  const outside = `${s.tree}-other`;
  writeFile(path.join(outside, 'public-gate-allow.txt'), 'a.png\n');
  fs.symlinkSync(outside, path.join(s.tree, 'tools'));
  const r = gate(s);
  assertOutput(r, ['a.png: binary-file']);
  assert.match(r.stderr, /is a link that leaves the tree, so it is not read$/m);
});

test('an allow-list that is a link to a file inside the tree is read', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  writeFile(path.join(s.tree, 'docs/allow.txt'), 'a.png\n');
  fs.mkdirSync(path.join(s.tree, 'tools'));
  fs.symlinkSync('../docs/allow.txt', path.join(s.tree, ALLOW_PATH));
  assertSilent(gate(s));
});

test('an allow-list line that names no file of the tree is an error line naming the line, and the run exits 1', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/logo.png'), PNG);
  writeFile(path.join(s.tree, ALLOW_PATH), '# the logo\r\ndocs/logo.png\r\ndocs/gone.png\n  docs  \n');
  const r = gate(s);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.deepEqual(lines(r.stderr), [
    `public-gate: ${ALLOW_PATH} line 3 names no file of the tree: docs/gone.png`,
    `public-gate: ${ALLOW_PATH} line 4 names no file of the tree: docs`,
  ]);
});

test('an allow-list line that names no file prints its path masked', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, ALLOW_PATH), 'docs/ann-gone.png\n');
  const r = gate(s, ['--name', 'ann']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stderr), [`public-gate: ${ALLOW_PATH} line 1 names no file of the tree: docs/***-gone.png`]);
});

test('an allow-list line that names a link of the tree is allowed', withStub, (t) => {
  const s = setup(t);
  fs.symlinkSync('elsewhere', path.join(s.tree, 'logo.png'));
  writeFile(path.join(s.tree, ALLOW_PATH), 'logo.png\n');
  assertSilent(gate(s));
});

// Guards of the allow-list read, of the name pattern and of the unpack.
test('an allow-list that cannot be read for a cause other than a missing file stops the run', withStub, (t) => {
  const s = setup(t);
  fs.mkdirSync(path.join(s.tree, ALLOW_PATH), { recursive: true });
  const r = gate(s);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^public-gate: EISDIR/m);
});

test('an allow-list path that cannot be looked up stops the run, and a missing allow-list does not', withStub, (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('root searches any folder');
  const s = setup(t);
  const tools = path.join(s.tree, 'tools');
  fs.mkdirSync(tools);
  fs.chmodSync(tools, 0o444);
  try {
    const r = gate(s);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^public-gate: EACCES/m);
  } finally {
    fs.chmodSync(tools, 0o755);
  }
});

test('a tree whose tools is a file has no allow-list, and is read without error', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'tools'), 'plain\n');
  assertSilent(gate(s));
});

for (const special of ['\\', '^', '$', '.', '*', '+', '?', '(', ')', '[', ']', '{', '}', '|']) {
  test(`a name with ${special} in it is read as plain text`, withStub, (t) => {
    const s = setup(t);
    const name = `a${special}b`;
    writeFile(path.join(s.tree, 'a.txt'), `x ${name} y\naxb\nab\na\nb\n`);
    assertOutput(gate(s, ['--name', name]), ['a.txt:1: personal-name']);
  });
}

test('tar unpacks only the gitleaks member of the tarball', withStub, (t) => {
  const s = setup(t, {}, { extra: ['LICENSE', 'README.md'] });
  const { r, own } = runLogged(s);
  assertSilent(r);
  assert.ok(own.includes('gitleaks'), own.join(','));
  assert.ok(!own.includes('LICENSE') && !own.includes('README.md'), `the unpacked folder holds ${own.join(',')}`);
});

// A file too long to read.
test('a file too long to read is one too-large line naming it, and the run goes on', withStub, (t) => {
  const s = setup(t);
  const big = path.join(s.tree, 'big.txt');
  fs.closeSync(fs.openSync(big, 'w'));
  fs.truncateSync(big, MAX_STRING_LENGTH + 1);
  writeFile(path.join(s.tree, 'z.txt'), `${at('person', 'firm.test')}\n`);
  assertOutput(gate(s), ['big.txt: too-large', 'z.txt:1: email']);
});

test('a too-large file whose name holds a name prints its path masked', withStub, (t) => {
  const s = setup(t);
  const big = path.join(s.tree, 'ann.txt');
  fs.closeSync(fs.openSync(big, 'w'));
  fs.truncateSync(big, MAX_STRING_LENGTH + 1);
  assertOutput(gate(s, ['--name', 'ann']), ['***.txt: personal-name', '***.txt: too-large']);
});

// gitleaks stopped by a signal.
test('gitleaks stopped by a signal is exit 1 with a line naming the signal', withStub, (t) => {
  const s = setup(t, { kill: true });
  const r = gate(s);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^public-gate: gitleaks was stopped by signal SIGKILL$/m);
});

// No names given.
const NOTICE = /^public-gate: no --name or --machine given, so the personal-name and machine-name searches were skipped$/m;

test('a run with no --name and no --machine says on stderr that those searches were skipped, and exits 0 on a clean tree', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), 'plain\n');
  const r = bare(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, NOTICE);
  assert.equal(lines(r.stderr).length, 1, r.stderr);
});

test('a run with no names and a finding says so on stderr and exits 1', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('person', 'firm.test')}\n`);
  const r = bare(s);
  assertOutput(r, ['a.txt:1: email']);
  assert.match(r.stderr, NOTICE);
});

test('a run with a --name or a --machine does not say it skipped the name searches', withStub, (t) => {
  const s = setup(t);
  assert.doesNotMatch(bare(s, ['--name', 'ann']).stderr, NOTICE);
  assert.doesNotMatch(bare(s, ['--machine', 'qzx7']).stderr, NOTICE);
});

test('a usage error does not say the name searches were skipped', (t) => {
  const s = setup(t);
  assert.doesNotMatch(bare(s, ['--frobnicate']).stderr, NOTICE);
});

// The tarball is read once.
test('the tarball is read once, so the bytes that are unpacked are the bytes that were checked', withStub, (t) => {
  const s = setup(t, { leak: { file: 'x.txt', line: 1 } });
  writeFile(path.join(s.tree, 'x.txt'), 'a\n');
  const pipe = path.join(s.base, 'gitleaks.fifo');
  if (!mkfifoAt(pipe)) return t.skip('mkfifo is not available');
  // A named pipe gives its bytes once. A second reading of it waits for a writer that never comes, so
  // the run would be stopped by its limit. The writer gives up after 25 s if nothing reads it, and the
  // empty write after the run lets a reader that waits go. Neither holds the test process back.
  spawn('timeout', ['25', 'sh', '-c', 'cat "$0" > "$1"', s.tarball, pipe], { stdio: 'ignore' }).unref();
  let r;
  try {
    r = runTool('public-gate', [s.tree, '--gitleaks', pipe, '--ci', s.ci, ...FILLER], { timeout: 20_000 });
  } finally {
    spawn('timeout', ['2', 'sh', '-c', ': > "$0"', pipe], { stdio: 'ignore' }).unref();
  }
  assertOutput(r, ['x.txt:1: gitleaks']);
});

// The gate sets gitleaks' configuration itself.
test('gitleaks is run with a --config file inside a temporary folder of the gate, not in the tree', withStub, (t) => {
  const s = setup(t);
  const { r, args } = runLogged(s);
  assertSilent(r);
  const flag = args.indexOf('--config');
  assert.ok(flag > 0, args.join(' '));
  assert.ok(path.isAbsolute(args[flag + 1]) && !args[flag + 1].startsWith(s.tree), args[flag + 1]);
});

test('the config file extends gitleaks\' rules', withStub, (t) => {
  const s = setup(t);
  assert.ok(runLogged(s).config.includes('[extend]'));
});

test('the config file uses the default rules', withStub, (t) => {
  const s = setup(t);
  assert.ok(runLogged(s).config.includes('useDefault = true'));
});

test('gitleaks is given an ignore path, and its folder is empty', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, '.gitleaksignore'), 'x.txt:rule:1\n');
  const { args, ignoreCount } = runLogged(s);
  assert.ok(args.includes('--gitleaks-ignore-path'), args.join(' '));
  assert.deepEqual(ignoreCount, ['0']);
});

test('gitleaks is told to ignore gitleaks:allow comments', withStub, (t) => {
  const s = setup(t);
  assert.ok(runLogged(s).args.includes('--ignore-gitleaks-allow'));
});

test('GITLEAKS_CONFIG is not in gitleaks\' environment, and other variables are', withStub, (t) => {
  const s = setup(t);
  const { env } = runLogged(s, [], { GITLEAKS_CONFIG: '/nowhere/gitleaks.toml', GITLEAKS_UNRELATED: 'kept' });
  assert.ok(!env.some((line) => line.startsWith('GITLEAKS_CONFIG=')), 'GITLEAKS_CONFIG is set');
  assert.ok(env.includes('GITLEAKS_UNRELATED=kept'), 'another variable was removed');
});

test('GITLEAKS_CONFIG_TOML is not in gitleaks\' environment', withStub, (t) => {
  const s = setup(t);
  const { env } = runLogged(s, [], { GITLEAKS_CONFIG_TOML: '[allowlist]' });
  assert.ok(!env.some((line) => line.startsWith('GITLEAKS_CONFIG_TOML=')), 'GITLEAKS_CONFIG_TOML is set');
});

// The part the flags cannot do: gitleaks 8.30.1 reads the .gitleaksignore at the root of the
// tree it scans, whatever --gitleaks-ignore-path names. The gate makes the file itself a finding.
test('a .gitleaksignore at the root of the tree is one gitleaks line for the whole file', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, '.gitleaksignore'), 'x.txt:some-rule:1\n');
  assertOutput(gate(s), ['.gitleaksignore: gitleaks']);
});

test('a .gitleaksignore in a folder below the root is nothing, since gitleaks does not read it', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'docs/.gitleaksignore'), 'x.txt:some-rule:1\n');
  assertSilent(gate(s));
});

test('a folder named .gitleaksignore is nothing, since gitleaks does not read it', withStub, (t) => {
  const s = setup(t);
  fs.mkdirSync(path.join(s.tree, '.gitleaksignore'));
  assertSilent(gate(s));
});

// A name written with %XX escapes in a path is masked as it is found.
const ESCAPED_PATHS = [
  ['a letter of the name escaped', 'notes-%41nn.txt', ['--name', 'ann'], 'notes-***.txt: personal-name'],
  ['every letter escaped, in either case', 'notes-%41%6e%6E.txt', ['--name', 'ann'], 'notes-***.txt: personal-name'],
  ['the blank of a name of two words escaped', 'notes-ann%20smith.txt', ['--name', 'ann smith'], 'notes-***.txt: personal-name'],
  ['a letter outside ASCII escaped, as two bytes', 'j%C3%B6rg.txt', ['--name', 'jörg'], '***.txt: personal-name'],
  ['a folder named for a machine, a letter escaped', 'docs/%71zx7/a.txt', ['--machine', 'qzx7'], 'docs/***/a.txt: machine-name'],
  ['a name written plain and the same name escaped', 'ann-%41nn.txt', ['--name', 'ann'], '***-***.txt: personal-name'],
  ['a name followed by an escape that is a letter', 'ann%41.txt', ['--name', 'ann'], '***%41.txt: personal-name'],
  ['an escape that is not UTF-8 beside an escaped name', '%FF-%41nn.txt', ['--name', 'ann'], '%FF-***.txt: personal-name'],
  ['a name escaped in one run of a two-byte letter and a letter', '%C3%B6%78.txt', ['--name', 'öx'], '***.txt: personal-name'],
  ['a letter above the first plane escaped, as four bytes', '%F0%90%90%A8nn.txt', ['--name', '\u{10428}nn'], '***.txt: personal-name'],
  ['an escaped dash before a plain name', '%2Dann.txt', ['--name', 'ann'], '%2D***.txt: personal-name'],
  ['a name of three words escaped inside another name', 'ann%20smith%20jones.txt', ['--name', 'ann smith jones', '--name', 'smith'], '***.txt: personal-name'],
];
for (const [what, file, args, expected] of ESCAPED_PATHS) {
  test(`a path with a name written with %XX escapes is printed with the name as ***: ${what}`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, file), 'plain\n');
    assertOutput(gate(s, args), [expected]);
  });
}

test('a path whose escape is not UTF-8 and joins a name by a letter is printed as it is', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, '%FFann.png'), PNG);
  assertOutput(gate(s, ['--name', 'ann']), ['%FFann.png: binary-file']);
});

test('every kind of finding on a file named with an escaped name prints the path masked', withStub, (t) => {
  const s = setup(t, { leak: { file: '%41nn.png', line: 1 } });
  writeFile(path.join(s.tree, '%41nn.png'), `${at('person', 'firm.test')}\n`);
  assertOutput(gate(s, ['--name', 'ann']), [
    '***.png: binary-file', '***.png: personal-name', '***.png:1: email', '***.png:1: gitleaks',
  ]);
});

test('the skipped line masks a path with an escaped machine name', withStub, (t) => {
  const s = setup(t);
  if (!mkfifoAt(path.join(s.tree, '%71zx7-pipe'))) return t.skip('mkfifo is not available');
  const r = gate(s, ['--machine', 'qzx7']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stderr), ['public-gate: skipped ***-pipe, it is not a regular file or a link']);
});

// The first line of gitleaks' stderr is masked, and then cut to 200 characters.
const PAD = 'E'.repeat(196);

test('a name that starts before the 200th character of gitleaks\' stderr and ends after it is masked whole', withStub, (t) => {
  const s = setup(t, { exit: 3, message: `${PAD} qzx7 and more` });
  const r = bare(s, MACHINE);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stderr), [`public-gate: gitleaks failed with status 3: ${PAD} ***`]);
});

test('the first line of gitleaks\' stderr is cut at 200 characters, and no later line is printed', withStub, (t) => {
  const s = setup(t, { exit: 3, message: `${'E'.repeat(300)}\nsecond line` });
  const r = bare(s, MACHINE);
  assert.deepEqual(lines(r.stderr), [`public-gate: gitleaks failed with status 3: ${'E'.repeat(200)}`]);
});

// A failure of gitleaks with nothing on stderr says so.
for (const [what, message] of [['nothing', ''], ['only blanks', '   ']]) {
  test(`a gitleaks failure with ${what} on stderr ends its line with words that say stderr was empty`, withStub, (t) => {
    const s = setup(t, { exit: 3, message });
    const r = gate(s);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, '');
    assert.deepEqual(lines(r.stderr), ['public-gate: gitleaks failed with status 3: stderr was empty']);
  });
}

// A UTF-32 file with a byte order mark.
const utf32Mark = (order) => Buffer.from(order === 'le' ? [0xff, 0xfe, 0, 0] : [0, 0, 0xfe, 0xff]);
const raw32 = (order, codePoints) => {
  const out = Buffer.alloc(codePoints.length * 4);
  codePoints.forEach((cp, i) => (order === 'le' ? out.writeUInt32LE(cp, i * 4) : out.writeUInt32BE(cp, i * 4)));
  return out;
};
const utf32 = (text, order) => Buffer.concat([utf32Mark(order), raw32(order, Array.from(text, (ch) => ch.codePointAt(0)))]);
const UTF32_FOUND = ['u.txt:2: email', 'u.txt:3: machine-name', 'u.txt:3: personal-name', 'u.txt:3: windows-user-path'];

for (const order of ['le', 'be']) {
  test(`a UTF-32 ${order === 'le' ? 'little' : 'big'}-endian file with a byte order mark is searched like any text file`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'u.txt'), utf32(UTF16_TEXT(at('person', 'firm.test'), userPath('C', '\\', 'someone')), order));
    assertOutput(gate(s, ['--name', 'ann', '--machine', 'qzx7']), UTF32_FOUND);
  });

  test(`a UTF-32 ${order} file with a letter above the first plane keeps its lines and its text`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'u.txt'), utf32('first \u{1F600}\r\nAnn \u{1F600}\r\n', order));
    assertOutput(gate(s, ['--name', 'ann']), ['u.txt:2: personal-name']);
  });

  test(`a UTF-32 ${order} file with one to three bytes left over is read without error`, withStub, (t) => {
    const s = setup(t);
    for (const extra of [1, 2, 3]) {
      writeFile(path.join(s.tree, `x${extra}.txt`), Buffer.concat([utf32('first\r\nAnn\r\n', order), Buffer.alloc(extra, 0x41)]));
    }
    assertOutput(gate(s, ['--name', 'ann']), ['x1.txt:2: personal-name', 'x2.txt:2: personal-name', 'x3.txt:2: personal-name']);
  });

  test(`a UTF-32 ${order} file with a value that is no character is read without error`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'bad.txt'), Buffer.concat([
      utf32Mark(order), raw32(order, [0x7fffffff, 0xd800, 0x0a, 0x41, 0x6e, 0x6e, 0x0a]),
    ]));
    assertOutput(gate(s, ['--name', 'ann']), ['bad.txt:2: personal-name']);
  });
}

test('a UTF-32 file of many characters is read whole, with a name across a block of the read', withStub, (t) => {
  const s = setup(t);
  const text = `${'x'.repeat(4094)} Ann ${'y'.repeat(200000)}\nAnn\n`;
  for (const order of ['le', 'be']) writeFile(path.join(s.tree, `${order}.txt`), utf32(text, order));
  assertOutput(gate(s, ['--name', 'ann']), ['be.txt:1: personal-name', 'be.txt:2: personal-name', 'le.txt:1: personal-name', 'le.txt:2: personal-name']);
});

test('a file that is only a UTF-32 byte order mark is read without error', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'le.txt'), utf32Mark('le'));
  writeFile(path.join(s.tree, 'be.txt'), utf32Mark('be'));
  assertSilent(gate(s));
});

test('a UTF-16 little-endian file with a byte order mark is still UTF-16 when a letter follows', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'u.txt'), utf16('Ann\r\n', 'le'));
  assertOutput(gate(s, ['--name', 'ann']), ['u.txt:1: personal-name']);
});

// A PDF whose %PDF- comes within its first 1024 bytes.
for (const [what, offset, found] of [
  ['after a few bytes', 100, true],
  ['ending at the 1024th byte', 1019, true],
  ['ending after the 1024th byte', 1020, false],
]) {
  test(`a file with %PDF- ${what} is ${found ? 'one binary-file line' : 'nothing'}`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'notes.txt'), `${'x'.repeat(offset)}%PDF-1.4\nsynthetic\n`);
    if (found) assertOutput(gate(s), ['notes.txt: binary-file']);
    else assertSilent(gate(s));
  });
}

test('a PDF with bytes before its header is a binary-file line when its name is no PDF name', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'upload'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf, 0x0d, 0x0a]), Buffer.from('%PDF-1.7\n')]));
  assertOutput(gate(s), ['upload: binary-file']);
});

// The tree's own real path, in the check that the allow-list stays inside the tree.
test('an allow-list is read when the tree is given by a link to it', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  writeFile(path.join(s.tree, ALLOW_PATH), 'a.png\n');
  const link = path.join(s.base, 'link-to-tree');
  fs.symlinkSync(s.tree, link);
  assertSilent(gate({ ...s, tree: link }));
});

test('an allow-list is read when a folder above the tree is a link', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  writeFile(path.join(s.tree, ALLOW_PATH), 'a.png\n');
  const link = path.join(s.base, 'link-to-top');
  fs.symlinkSync(s.top, link);
  assertSilent(gate({ ...s, tree: path.join(link, 'tree') }));
});

test('an allow-list that leaves the tree is still refused when the tree is given by a link', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.png'), PNG);
  const outside = `${s.tree}-other`;
  writeFile(path.join(outside, 'allow.txt'), 'a.png\n');
  fs.mkdirSync(path.join(s.tree, 'tools'));
  fs.symlinkSync(path.join(outside, 'allow.txt'), path.join(s.tree, ALLOW_PATH));
  const link = path.join(s.base, 'link-to-tree');
  fs.symlinkSync(s.tree, link);
  const r = gate({ ...s, tree: link });
  assertOutput(r, ['a.png: binary-file']);
  assert.match(r.stderr, /is a link that leaves the tree, so it is not read$/m);
});

// A file name for a double-density image, in text.
const DENSITY_NAMES = [
  ['logo', '2x.png'], ['hero-image', '3X.JPG'], ['icon', '10x.svg'], ['photo', '2x.jpeg'], ['a', '1x.gif'], ['b', '2x.webp'],
  ['c', '2x.avif'], ['d', '2x.bmp'], ['e', '2x.ico'], ['f', '2x.tif'], ['g', '2x.tiff'],
];
for (const [local, domain] of DENSITY_NAMES) {
  test(`a file name ${local}, @, ${domain} in text is not an email`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'style.css'), `a { background: url(${at(local, domain)}); }\n`);
    assertSilent(gate(s));
  });
}

test('a file name for a double-density image in a sentence of Markdown is not an email', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.md'), `![The logo](${at('logo', '2x.png')}) and see ${at('logo', '2x.png')}.\n`);
  assertSilent(gate(s));
});

for (const domain of ['2x.com', '2x.png.firm.test', 'b2x.png', 'x.png', '2.png', '2x.zip', '2x.png2', '2xx.png', '2x.pngs', 'firm.2x.png']) {
  test(`an address at ${domain} is still an email`, withStub, (t) => {
    const s = setup(t);
    writeFile(path.join(s.tree, 'a.txt'), `${at('person', domain)}\n`);
    assertOutput(gate(s), ['a.txt:1: email']);
  });
}

test('a file name for a double-density image and a real address on one line is one email line', withStub, (t) => {
  const s = setup(t);
  writeFile(path.join(s.tree, 'a.txt'), `${at('logo', '2x.png')} ${at('person', 'firm.test')}\n`);
  assertOutput(gate(s), ['a.txt:1: email']);
});
