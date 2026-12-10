'use strict';

// tools/check: node --check over every .js, .mjs and .cjs file under engine/ and app/ (tracked, or
// untracked and not ignored), and the prose check over the lines a change adds. Every test builds a
// throwaway git repository, plants one fault and runs the tool in it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tempDir, writeFile, runTool } = require('./helpers');

// The tests and the tool read no git configuration of the machine they run on: the global file is an
// empty one that sits beside the repository, and there is no system file.
const envFor = (dir) => ({
  ...process.env,
  GIT_CONFIG_GLOBAL: path.join(path.dirname(dir), 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
});

function git(dir, ...args) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: envFor(dir) });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

// A repository with one commit holding files, and origin/main at that commit.
function makeRepo(t, files = { 'README.txt': 'a clean tree\n' }) {
  const home = tempDir(t);
  writeFile(path.join(home, 'gitconfig'), '');
  const dir = path.join(home, 'repo');
  fs.mkdirSync(dir);
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'core.autocrlf', 'false');
  for (const [name, content] of Object.entries(files)) writeFile(path.join(dir, name), content);
  commitAll(dir, 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

function commitAll(dir, message) {
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

const check = (dir, ...args) => runTool('check', args, { cwd: dir, env: envFor(dir) });

const GOOD = "'use strict';\nmodule.exports = 1;\n";
const BAD = "'use strict';\nconst = ;\n";

test('a clean tree exits 0', (t) => {
  const dir = makeRepo(t, { 'engine/a.js': GOOD, 'app/b.js': GOOD });
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok: 2 files pass node --check/);
});

for (const folder of ['engine', 'app']) {
  test(`a syntax error in a tracked file under ${folder}/ exits 1 and names the file and the error`, (t) => {
    const dir = makeRepo(t, { [`${folder}/ok.js`]: GOOD, [`${folder}/deep/broken.js`]: BAD });
    const r = check(dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, new RegExp(`^${folder}/deep/broken\\.js:2: SyntaxError: `, 'm'));
    assert.doesNotMatch(r.stdout, new RegExp(`${folder}/ok\\.js`));
  });
}

test('a syntax error in an untracked file under engine/ that git does not ignore exits 1', (t) => {
  const dir = makeRepo(t, { 'engine/ok.js': GOOD });
  writeFile(path.join(dir, 'engine/new.js'), BAD);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^engine\/new\.js:2: SyntaxError: /m);
});

test('a syntax error in an untracked file that git ignores is not read', (t) => {
  const dir = makeRepo(t, { '.gitignore': 'engine/ignored.js\n', 'engine/ok.js': GOOD });
  writeFile(path.join(dir, 'engine/ignored.js'), BAD);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

for (const ext of ['mjs', 'cjs']) {
  test(`a syntax error in a .${ext} file under app/ exits 1`, (t) => {
    const dir = makeRepo(t, { [`app/x.${ext}`]: BAD });
    const r = check(dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, new RegExp(`^app/x\\.${ext}:2: SyntaxError: `, 'm'));
  });
}

test('a broken .js file outside engine/ and app/ is not a syntax failure', (t) => {
  const dir = makeRepo(t, { 'tools/x.js': BAD, 'engine/ok.js': GOOD });
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('a deleted file and a renamed file do not crash the tool', (t) => {
  const dir = makeRepo(t, { 'engine/gone.js': GOOD, 'engine/old.js': GOOD, 'docs/old.md': 'some words\n' });
  fs.rmSync(path.join(dir, 'engine/gone.js'));
  git(dir, 'mv', 'engine/old.js', 'engine/new.js');
  git(dir, 'mv', 'docs/old.md', 'docs/new.md');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok: 1 files pass node --check, 0 added lines in 0 files/);
});

test('a base that does not resolve exits 2 with one line on stderr', (t) => {
  const dir = makeRepo(t);
  const r = check(dir, '--base', 'no-such-ref');
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim().split('\n').length, 1);
  assert.match(r.stderr, /no-such-ref/);
});

test('--base with no value, and an argument the tool does not know, exit 2', (t) => {
  const dir = makeRepo(t);
  assert.equal(check(dir, '--base').status, 2);
  assert.equal(check(dir, '--nope').status, 2);
});

test('with no origin/main and no --base the tool exits 2 and says so on one line', (t) => {
  const dir = makeRepo(t);
  git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
  const r = check(dir);
  assert.equal(r.status, 2);
  assert.equal(r.stderr.trim().split('\n').length, 1);
  assert.match(r.stderr, /origin\/main/);
});

test('with no --base the base is not HEAD, so a change committed on the branch counts', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\ntwo\n' });
  writeFile(path.join(dir, 'b.txt'), 'three\nfour\nfive\n');
  commitAll(dir, 'a change on the branch');
  const noBase = check(dir);
  assert.equal(noBase.status, 0, noBase.stderr);
  assert.match(noBase.stdout, /3 added lines in 1 files/);
  // An explicit base of HEAD sees nothing added, so the default is not that.
  const headBase = check(dir, '--base', 'HEAD');
  assert.match(headBase.stdout, /0 added lines in 0 files/);
});

test('--base names the base, and a staged edit and an unstaged edit both count as added lines', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', 'b.txt': 'one\n' });
  const first = git(dir, 'rev-parse', 'HEAD');
  writeFile(path.join(dir, 'a.txt'), 'one\ntwo\n');
  git(dir, 'add', 'a.txt');
  writeFile(path.join(dir, 'b.txt'), 'one\ntwo\nthree\n');
  const r = check(dir, '--base', first);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 added lines in 2 files/);
});

test('every line of an untracked file that git does not ignore is an added line', (t) => {
  const dir = makeRepo(t, { '.gitignore': 'skipped.txt\n' });
  writeFile(path.join(dir, 'new.txt'), 'one\ntwo\n');
  writeFile(path.join(dir, 'skipped.txt'), 'one\ntwo\nthree\n');
  const r = check(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 added lines in 1 files/);
});

const EM = '\u{2014}';
const EN = '\u{2013}';
const BEL = '\u0007';

// The tool's output with the advice after each kind cut off, one hit per line.
const hits = (r) => r.stdout.split('\n').filter((l) => /^.+:\d+: /.test(l)).map((l) => l.replace(/\. .*$/, ''));

test('an em dash on an added line exits 1 and prints path:line: em or en dash', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\ntwo ${EM} three\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['notes.txt:2: em or en dash']);
});

test('an en dash on an added line exits 1', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\n1${EN}2\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['notes.txt:2: em or en dash']);
});

test('an em dash on a line already in the base exits 0 when the file is changed elsewhere', (t) => {
  const dir = makeRepo(t, { 'notes.txt': `old ${EM} line\nplain\n` });
  writeFile(path.join(dir, 'notes.txt'), `old ${EM} line\nplain\nnew line\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('an em dash on a line the change edits is a hit, since the edited line is added', (t) => {
  const dir = makeRepo(t, { 'notes.txt': `old ${EM} line\n` });
  writeFile(path.join(dir, 'notes.txt'), `old ${EM} line, edited\n`);
  assert.equal(check(dir).status, 1);
});

test('a control character U+0007 on an added line exits 1 and is named', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\ntw${BEL}o\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['notes.txt:2: control character U+0007']);
});

test('U+007F and U+001B are control hits, and a tab and a carriage return are not', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), 'one\r\n\ttabbed\r\nbad\u007f\nesc\u001b\n');
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['notes.txt:3: control character U+007F', 'notes.txt:4: control character U+001B']);
});

test('a line with a dash and a control character gives a hit for each, and one control code is named once', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\na${EM}b${BEL}c${BEL}d${EN}\n`);
  const r = check(dir);
  assert.deepEqual(hits(r), ['notes.txt:2: em or en dash', 'notes.txt:2: control character U+0007']);
});

test('an em dash in an untracked file that git does not ignore exits 1, and in an ignored one exits 0', (t) => {
  const dir = makeRepo(t, { '.gitignore': 'ignored.txt\n' });
  writeFile(path.join(dir, 'ignored.txt'), `a ${EM} b\n`);
  assert.equal(check(dir).status, 0);
  writeFile(path.join(dir, 'new.txt'), `fine\na ${EM} b\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['new.txt:2: em or en dash']);
});

test('a staged edit and an unstaged edit with an em dash each exit 1', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', 'b.txt': 'one\n' });
  writeFile(path.join(dir, 'a.txt'), `one\ntwo ${EM}\n`);
  git(dir, 'add', 'a.txt');
  assert.equal(check(dir).status, 1);
  git(dir, 'reset', '--quiet', 'HEAD', 'a.txt');
  git(dir, 'checkout', '--quiet', '--', 'a.txt');
  assert.equal(check(dir).status, 0);
  writeFile(path.join(dir, 'b.txt'), `one\ntwo ${EM}\n`);
  assert.equal(check(dir).status, 1);
});

test('a line added in a commit on the branch counts with no --base, and not with --base HEAD', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  writeFile(path.join(dir, 'a.txt'), `one\ntwo ${EM}\n`);
  commitAll(dir, 'a change on the branch');
  assert.equal(check(dir).status, 1);
  assert.equal(check(dir, '--base', 'HEAD').status, 0);
});

test('a line added in a commit before the base does not count', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  writeFile(path.join(dir, 'a.txt'), `one\ntwo ${EM}\n`);
  const early = commitAll(dir, 'the line arrives');
  writeFile(path.join(dir, 'a.txt'), `one\ntwo ${EM}\nthree\n`);
  commitAll(dir, 'a later line');
  const r = check(dir, '--base', early);
  assert.equal(r.status, 0, r.stdout);
});

test('a file under fixtures/ is not read for dashes, controls or semicolons', (t) => {
  const dir = makeRepo(t);
  writeFile(path.join(dir, 'fixtures/quote.md'), `a ${EM} b${BEL}; c\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);

  // A line committed under fixtures/ and then edited and staged is not read either.
  const staged = makeRepo(t, { 'fixtures/quote.md': 'base\n' });
  writeFile(path.join(staged, 'fixtures/quote.md'), `base\na ${EM} b${BEL}; c\n`);
  git(staged, 'add', 'fixtures/quote.md');
  const s = check(staged);
  assert.equal(s.status, 0, s.stdout + s.stderr);
});

test('a binary file, untracked or staged, is not read, and each is named on stderr', (t) => {
  const dir = makeRepo(t);
  const bytes = Buffer.concat([Buffer.from(`a ${EM} b`), Buffer.from([0, 7, 0xff])]);
  fs.writeFileSync(path.join(dir, 'untracked.bin'), bytes);
  fs.writeFileSync(path.join(dir, 'staged.bin'), bytes);
  git(dir, 'add', 'staged.bin');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /untracked\.bin: not read, it holds a NUL byte/);
  assert.match(r.stderr, /staged\.bin: not read, it holds a NUL byte/);
});

test('a renamed file adds only the lines it changes, also with diff.renames set to false', (t) => {
  const dir = makeRepo(t, { 'old.txt': `one ${EM} two\nthree\nfour\nfive\n` });
  git(dir, 'config', 'diff.renames', 'false');
  git(dir, 'mv', 'old.txt', 'new.txt');
  assert.equal(check(dir).status, 0);
  writeFile(path.join(dir, 'new.txt'), `one ${EM} two\nthree\nfour\nfive ${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['new.txt:4: em or en dash']);
});

test('a path with a space and a path with a non-ASCII name are read', (t) => {
  const dir = makeRepo(t);
  writeFile(path.join(dir, 'a b.txt'), `x ${EM}\n`);
  writeFile(path.join(dir, 'caf\u{e9}.txt'), `x ${EM}\n`);
  git(dir, 'add', '--all');
  const r = check(dir);
  assert.deepEqual(hits(r).sort(), ['a b.txt:1: em or en dash', 'caf\u{e9}.txt:1: em or en dash']);
});

// A semicolon is a hit only on an added line of a .md file, outside code.
function semicolonResult(t, name, content) {
  const dir = makeRepo(t, { [name]: 'a first line\n' });
  writeFile(path.join(dir, name), `a first line\n${content}`);
  return check(dir);
}

test('a semicolon in plain text on an added line of a .md file exits 1 and prints path:line: semicolon', (t) => {
  const r = semicolonResult(t, 'docs/a.md', 'one; two\n');
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['docs/a.md:2: semicolon']);
});

test('a line with two semicolons gives one semicolon hit, and the name may end in .MD', (t) => {
  const r = semicolonResult(t, 'docs/A.MD', 'one; two; three\n');
  assert.deepEqual(hits(r), ['docs/A.MD:2: semicolon']);
});

test('a semicolon inside a fenced block exits 0, with a backtick fence, a tilde fence or a fence inside a list', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '```js\nlet x = 1;\n```\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', '~~~\nlet x = 1;\n~~~\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', '  - item\n\n    ```\n    let x = 1;\n    ```\n').status, 0);
});

test('a fence is closed only by a run of its own character at least as long, with nothing after it', (t) => {
  const r = semicolonResult(t, 'a.md', '````\n```\nlet x = 1;\n```js\n````\nafter; fence\n');
  assert.deepEqual(hits(r), ['a.md:7: semicolon']);
  assert.equal(semicolonResult(t, 'a.md', '~~~\n```\nx;\n~~~\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', '```\n```js\ny;\n```\n').status, 0);
  assert.deepEqual(hits(semicolonResult(t, 'a.md', '```\n```js\ny;\n```\nz;\n')), ['a.md:6: semicolon']);
});

test('a semicolon after a fence has closed is a hit', (t) => {
  const r = semicolonResult(t, 'a.md', '```\nlet x = 1;\n```\nthen; plain\n');
  assert.deepEqual(hits(r), ['a.md:5: semicolon']);
});

test('a semicolon inside an inline code span exits 0, whatever the length of the backtick run', (t) => {
  assert.equal(semicolonResult(t, 'a.md', 'use `a; b` here\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', 'use ``a ` b; c`` here\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', '`a;` and `b;`\n').status, 0);
});

test('a semicolon outside the span on the same line, and one after a backtick run that never closes, are hits', (t) => {
  assert.equal(semicolonResult(t, 'a.md', 'use `a` here; then\n').status, 1);
  assert.equal(semicolonResult(t, 'a.md', 'a ``b` c; d\n').status, 1);
  assert.equal(semicolonResult(t, 'a.md', 'a ` b; c\n').status, 1);
});

test('a span does not run on to the next line', (t) => {
  assert.equal(semicolonResult(t, 'a.md', 'open ` here\nthen; plain ` close\n').status, 1);
});

test('a semicolon in an HTML entity exits 0, named, decimal or hexadecimal', (t) => {
  assert.equal(semicolonResult(t, 'a.md', 'a &amp; b &#169; c &#xA9; d\n').status, 0);
  assert.equal(semicolonResult(t, 'a.md', 'a &amp; b; c\n').status, 1);
  assert.equal(semicolonResult(t, 'a.md', 'a &; b\n').status, 1);
});

test('a semicolon on an added line of a .js file or a .txt file exits 0', (t) => {
  assert.equal(semicolonResult(t, 'x.js', 'let a = 1;\n').status, 0);
  assert.equal(semicolonResult(t, 'x.txt', 'one; two\n').status, 0);
});

test('a semicolon in an indented block with no fence is a hit', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '    indented; text\n').status, 1);
});

test('a dash is a hit inside a fenced block of a .md file', (t) => {
  assert.equal(semicolonResult(t, 'a.md', `\`\`\`\na ${EM} b\n\`\`\`\n`).status, 1);
});

test('a fenced block opened on an unchanged line, with a semicolon added inside it, exits 0', (t) => {
  const dir = makeRepo(t, { 'a.md': 'intro\n```\nlet x = 1;\n```\nafter\n' });
  writeFile(path.join(dir, 'a.md'), 'intro\n```\nlet x = 1;\nlet y = 2;\n```\nafter\n');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('a semicolon added after a fence that was opened and closed on unchanged lines is a hit', (t) => {
  const dir = makeRepo(t, { 'a.md': 'intro\n```\nlet x = 1;\n```\nafter\n' });
  writeFile(path.join(dir, 'a.md'), 'intro\n```\nlet x = 1;\n```\nafter\nand; more\n');
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['a.md:6: semicolon']);
});

test('a fence that never closes runs to the end of its file, and says so on stderr', (t) => {
  const r = semicolonResult(t, 'a.md', '```\nlet x = 1;\n');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stderr, /a\.md:2: .*fence is never closed/);
});

test('a byte order mark and a CRLF line ending do not hide a fence or a semicolon', (t) => {
  const dir = makeRepo(t, { 'a.md': '\u{feff}```\r\nlet x = 1;\r\n```\r\n' });
  writeFile(path.join(dir, 'a.md'), '\u{feff}```\r\nlet x = 1;\r\nlet y = 2;\r\n```\r\nthen; plain\r\n');
  const r = check(dir);
  assert.deepEqual(hits(r), ['a.md:5: semicolon']);
});

test('hits come in file order, and within a line the dash comes before the semicolon', (t) => {
  const dir = makeRepo(t, { 'a.md': 'first\n' });
  writeFile(path.join(dir, 'a.md'), `first\none; ${EM}\ntwo ${EM}\nthree;\n`);
  const r = check(dir);
  assert.deepEqual(hits(r), ['a.md:2: em or en dash', 'a.md:2: semicolon', 'a.md:3: em or en dash', 'a.md:4: semicolon']);
});

test('a syntax failure and a prose hit are both printed before the exit', (t) => {
  const dir = makeRepo(t, { 'engine/a.js': GOOD, 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'engine/a.js'), BAD);
  writeFile(path.join(dir, 'notes.txt'), `one\n${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /engine\/a\.js:2: SyntaxError/);
  assert.match(r.stdout, /notes\.txt:2: em or en dash/);
});

test('a clean change prints an ok line', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), 'one\ntwo\n');
  const r = check(dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ok: 0 files pass node --check, 1 added lines in 1 files pass the prose check\n$/);
});

test('the default base is the merge-base, not the tip of origin/main when that has moved on', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const content = `two ${EM}\n`;
  git(dir, 'checkout', '--quiet', '-b', 'moved');
  writeFile(path.join(dir, 'b.txt'), content);
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '-m', 'main moves on with the same line');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '--quiet', 'main');
  writeFile(path.join(dir, 'b.txt'), content);
  commitAll(dir, 'the branch adds the same line');
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['b.txt:1: em or en dash']);
});

test('a base that is a name starting with a dash, or a tree and not a commit, exits 2', (t) => {
  const dir = makeRepo(t);
  assert.equal(check(dir, '--base', '--nope').status, 2);
  const r = check(dir, '--base', 'HEAD^{tree}');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /does not name a commit/);
});

test('a repository that sets a diff prefix, colour, an external diff and a textconv driver does not change what is read', (t) => {
  const dir = makeRepo(t, { '.gitattributes': '*.txt diff=conv\n', 'notes.txt': 'one\n' });
  git(dir, 'config', 'diff.noprefix', 'true');
  git(dir, 'config', 'diff.mnemonicPrefix', 'true');
  git(dir, 'config', 'color.ui', 'always');
  git(dir, 'config', 'diff.external', 'false');
  git(dir, 'config', 'diff.conv.textconv', 'false');
  writeFile(path.join(dir, 'notes.txt'), `one\ntwo ${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['notes.txt:2: em or en dash']);
});

test('an added line that itself begins with two plus signs is read as a line, not as a file header', (t) => {
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\n++ two ${EM}\n`);
  const r = check(dir);
  assert.deepEqual(hits(r), ['notes.txt:2: em or en dash']);
});

test('every control character of the range is a hit, at both ends of each run', (t) => {
  const codes = [0x01, 0x08, 0x0b, 0x0c, 0x0e, 0x1f, 0x7f];
  const dir = makeRepo(t, { 'notes.txt': 'one\n' });
  writeFile(path.join(dir, 'notes.txt'), `one\n${codes.map((c) => `a${String.fromCharCode(c)}b`).join('\n')}\n`);
  const expected = codes.map((c, i) => `notes.txt:${i + 2}: control character U+${c.toString(16).toUpperCase().padStart(4, '0')}`);
  assert.deepEqual(hits(check(dir)), expected);
});

test('hits and syntax failures come in path order, whether the file is tracked or untracked', (t) => {
  const dir = makeRepo(t, { 'engine/z.js': GOOD, 'z.txt': 'one\n' });
  writeFile(path.join(dir, 'engine/z.js'), BAD);
  writeFile(path.join(dir, 'engine/a.js'), BAD);
  writeFile(path.join(dir, 'z.txt'), `one\n${EM}\n`);
  writeFile(path.join(dir, 'a.txt'), `${EM}\n`);
  const r = check(dir);
  const lines = r.stdout.split('\n').filter(Boolean);
  assert.deepEqual(lines.map((l) => l.split(':')[0]), ['engine/a.js', 'engine/z.js', 'a.txt', 'z.txt']);
});

test('a file in a merge conflict is named once', (t) => {
  const dir = makeRepo(t, { 'engine/a.js': GOOD });
  git(dir, 'checkout', '--quiet', '-b', 'other');
  writeFile(path.join(dir, 'engine/a.js'), "'use strict';\nmodule.exports = 2;\n");
  commitAll(dir, 'other');
  git(dir, 'checkout', '--quiet', 'main');
  writeFile(path.join(dir, 'engine/a.js'), "'use strict';\nmodule.exports = 3;\n");
  commitAll(dir, 'main');
  spawnSync('git', ['-C', dir, 'merge', 'other'], { encoding: 'utf8', env: envFor(dir) });
  const r = check(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.split('\n').filter((l) => l.startsWith('engine/a.js')).length, 1, r.stdout);
});

test('an untracked folder that is a repository of its own is skipped and named on stderr', (t) => {
  const dir = makeRepo(t);
  const inner = path.join(dir, 'inner');
  fs.mkdirSync(inner);
  git(inner, 'init', '--quiet');
  writeFile(path.join(inner, 'x.txt'), `x ${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /inner\/: not read, it is not a file/);
});

test('an untracked binary file is named on stderr as not read', (t) => {
  const dir = makeRepo(t);
  fs.writeFileSync(path.join(dir, 'untracked.bin'), Buffer.from([0x61, 0, 0x62]));
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /untracked\.bin: not read, it holds a NUL byte/);
});

test('a .md file with a NUL byte past the point where git reads it as binary is not read, and says so on stderr', (t) => {
  const filler = 'filler line\n'.repeat(800);
  const dir = makeRepo(t, { 'a.md': `${filler}old\u0000\n` });
  writeFile(path.join(dir, 'a.md'), `${filler}old\u0000\none; two ${EM}\n## Head\nmore\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /a\.md: not read, it holds a NUL byte/);
});

test('a backtick run that opens a span is closed only by a run of the same length', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '`a; b`` c\n').status, 1);
});

test('a line of two backticks does not open a fence', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '``\nx;\n``\n').status, 1);
});

for (const attribute of ['-diff', 'binary']) {
  test(`a tracked .md file marked ${attribute} in .gitattributes is read for a dash on an added line`, (t) => {
    const dir = makeRepo(t, { '.gitattributes': `*.md ${attribute}\n`, 'x.md': 'one\n' });
    writeFile(path.join(dir, 'x.md'), `one\na ${EM} b\n`);
    const r = check(dir);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(hits(r), ['x.md:2: em or en dash']);
  });
}

test('a tracked file whose added text holds a NUL byte is not read, and is named on stderr', (t) => {
  const dir = makeRepo(t, { 'x.txt': 'one\n' });
  writeFile(path.join(dir, 'x.txt'), `one\ntw${'\u0000'}o ${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /x\.txt: not read, it holds a NUL byte/);
});

test('a dash on a last line with no final newline is a hit, in an untracked file and in a tracked one', (t) => {
  const untracked = makeRepo(t);
  writeFile(path.join(untracked, 'n.txt'), `a ${EM} b`);
  const u = check(untracked);
  assert.equal(u.status, 1, u.stdout + u.stderr);
  assert.deepEqual(hits(u), ['n.txt:1: em or en dash']);

  const tracked = makeRepo(t, { 'n.txt': 'one\n' });
  writeFile(path.join(tracked, 'n.txt'), `one\na ${EM} b`);
  const k = check(tracked);
  assert.equal(k.status, 1, k.stdout + k.stderr);
  assert.deepEqual(hits(k), ['n.txt:2: em or en dash']);
});

// A Markdown heading needs a blank line before it (except on the first line of the file) and after it.
test('a heading with no blank line before it is a hit', (t) => {
  const r = semicolonResult(t, 'a.md', 'text\n## Head\n\nmore\n');
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['a.md:3: heading without a blank line before it']);
});

test('a heading with no blank line after it is a hit', (t) => {
  const r = semicolonResult(t, 'a.md', 'text\n\n## Head\nmore\n');
  assert.equal(r.status, 1);
  assert.deepEqual(hits(r), ['a.md:4: heading without a blank line after it']);
});

test('two headings in a row each name the side that has no blank line', (t) => {
  const r = semicolonResult(t, 'a.md', '\n## One\n### Two\n\n');
  assert.deepEqual(hits(r), ['a.md:3: heading without a blank line after it', 'a.md:4: heading without a blank line before it']);
});

test('a heading with a blank line on both sides, and one on the first line of a file, are no hit', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '\n## Head\n\nmore\n').status, 0);
  const dir = makeRepo(t);
  writeFile(path.join(dir, 'first.md'), '# Title\n\nbody\n');
  writeFile(path.join(dir, 'last.md'), 'body\n\n## Last');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('a line of one or two hashes alone is a heading, so it needs a blank line on each side', (t) => {
  assert.deepEqual(hits(semicolonResult(t, 'a.md', 'text\n#\n\nmore\n')), ['a.md:3: heading without a blank line before it']);
  assert.deepEqual(hits(semicolonResult(t, 'a.md', '\n##\nmore\n')), ['a.md:3: heading without a blank line after it']);
  assert.equal(semicolonResult(t, 'a.md', '\n#\n\n').status, 0);
});

test('a heading indented by up to three spaces, or with a tab after the hashes, is a heading', (t) => {
  assert.deepEqual(hits(semicolonResult(t, 'a.md', 'text\n   ## Head\n\n')), ['a.md:3: heading without a blank line before it']);
  assert.deepEqual(hits(semicolonResult(t, 'a.md', 'text\n##\tHead\n\n')), ['a.md:3: heading without a blank line before it']);
});

test('a line inside a fenced block that starts with hashes is not a heading', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '\n```\n# not a heading\n## nor this\n```\n\n').status, 0);
});

test('a line of hashes that is not a heading is no hit: no space, seven hashes, or an indented block', (t) => {
  assert.equal(semicolonResult(t, 'a.md', '\n#tag\n####### seven\n    # indented\n\n').status, 0);
});

test('a heading with no blank line round it is no hit in a .md file the change leaves alone, or in a .txt file', (t) => {
  const dir = makeRepo(t, { 'a.md': 'text\n## Head\nmore\n', 'b.txt': 'text\n## Head\nmore\n' });
  writeFile(path.join(dir, 'b.txt'), 'text\n## Head\nmore\n## Head\n');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// The heading rule reads every heading of a .md file the change adds lines to or deletes lines from.
function changedMarkdown(t, before, after) {
  const dir = makeRepo(t, { 'a.md': before });
  writeFile(path.join(dir, 'a.md'), after);
  return check(dir);
}

const SPACED = 'text\n\n## Head\n\nmore\n';

test('a blank line deleted before an unchanged heading is a hit on the heading', (t) => {
  const r = changedMarkdown(t, SPACED, 'text\n## Head\n\nmore\n');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['a.md:2: heading without a blank line before it']);
});

test('a blank line deleted after an unchanged heading is a hit on the heading', (t) => {
  const r = changedMarkdown(t, SPACED, 'text\n\n## Head\nmore\n');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['a.md:3: heading without a blank line after it']);
});

test('a line added directly above an unchanged heading is a hit on the heading', (t) => {
  const r = changedMarkdown(t, SPACED, 'text\n\nnew\n## Head\n\nmore\n');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['a.md:4: heading without a blank line before it']);
});

test('a line added directly below an unchanged heading is a hit on the heading', (t) => {
  const r = changedMarkdown(t, SPACED, 'text\n\n## Head\nnew\n\nmore\n');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['a.md:3: heading without a blank line after it']);
});

test('a heading that already lacked a blank line is a hit once the change touches its file elsewhere', (t) => {
  const r = changedMarkdown(t, 'text\n## Head\n\nmore\n', 'text\n## Head\n\nmore\nand more\n');
  assert.deepEqual(hits(r), ['a.md:2: heading without a blank line before it']);
});

test('a heading is read in a .md file that only loses a line elsewhere, and not in a file that is deleted', (t) => {
  const dir = makeRepo(t, { 'a.md': 'text\n## Head\n\nmore\nlast\n', 'gone.md': 'text\n## Head\nmore\n' });
  writeFile(path.join(dir, 'a.md'), 'text\n## Head\n\nmore\n');
  fs.rmSync(path.join(dir, 'gone.md'));
  const r = check(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(hits(r), ['a.md:2: heading without a blank line before it']);
});

test('a line of spaces or a tab beside a heading counts as a blank line', (t) => {
  const r = semicolonResult(t, 'a.md', '\n   \n## Head\n \t \nbody\n');
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('CRLF line ends round a heading are no hit, and a missing blank line is still one', (t) => {
  const ok = semicolonResult(t, 'a.md', '\r\n## Head\r\n\r\nbody\r\n');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.deepEqual(hits(semicolonResult(t, 'a.md', '\r\n## Head\r\nbody\r\n')), ['a.md:3: heading without a blank line after it']);
});

test('a tracked file with a NUL byte outside its changed lines is not read, and is named on stderr', (t) => {
  const dir = makeRepo(t, { 'blob.dat': 'head\u0000\nmid\nold\n' });
  writeFile(path.join(dir, 'blob.dat'), `head\u0000\nmid\nnew${BEL} ${EM}\n`);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /blob\.dat: not read, it holds a NUL byte/);
});

test('a heading fault in a file under fixtures/ is not read when the change only deletes a line there', (t) => {
  const dir = makeRepo(t, { 'fixtures/a.md': 'text\n## Head\nmore\nlast\n' });
  writeFile(path.join(dir, 'fixtures/a.md'), 'text\n## Head\nmore\n');
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('a tracked .md link whose target is missing is not read as Markdown, and says so on stderr', (t) => {
  const dir = makeRepo(t, { 'x.txt': 'one\n' });
  const link = path.join(dir, 'link.md');
  try {
    fs.symlinkSync('missing-one', link);
  } catch (error) {
    t.skip(`this machine cannot make a symbolic link: ${error.code}`);
    return;
  }
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '-m', 'link');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  fs.rmSync(link);
  fs.symlinkSync('missing-two', link);
  const r = check(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /link\.md: headings and semicolons not checked, it is not a file/);
});
