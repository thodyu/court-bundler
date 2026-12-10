'use strict';

// No tool takes a path from npm's output. npm masks text that looks like a UUID in the paths it
// prints (`npm ls --json --long` printed `***` inside `path`), so a folder whose name holds a
// UUID gives a path that does not exist. See docs/notes/libraries.md.
//
// Each case works in a copy of the repository's tools and package files in a folder under
// os.tmpdir(), and runs the copy's own tools/ scripts. Cases that compare two runs use a plain
// copy and a UUID copy. node_modules is a junction to the real one, so the copy is small. The tools
// get saved npm output and no npm, and the environment points npm at an unreachable registry and
// leaves it no PATH, so no case runs npm or makes a registry call.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root: repoRoot } = require('./helpers');
const { collectShipped } = require('../../tools/lib/licences');

const UUID = '27b29dbf-8075-4279-ac24-dbbbb72248a2';
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
// The shipped tree today: pdf-lib, its two packages, pako, tslib and pdfjs-dist.
const SHIPPED_PACKAGES = 6;

// The environment the tools run in: npm points at a registry that nothing answers, and PATH holds
// an empty folder, so a tool that ran npm would fail instead of passing quietly.
function offlineEnv(t) {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-npm-paths-empty-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(path|npm_config_registry)$/i.test(key)) env[key] = value;
  }
  return { ...env, PATH: empty, npm_config_registry: 'http://127.0.0.1:9/' };
}

// Makes <tmp>/<random>/<folderName> holding tools/, the app's fonts, the package files and a junction to node_modules.
// Returns the copy's folder, or undefined after skipping the test where a link cannot be made.
// Cleanup is registered before anything else is made, so a copy that fails part-way still goes.
// The junction is taken off first, in its own try, so a failed unlink does not stop the folder
// going, and the real node_modules stays whichever way it ends.
function makeCopy(t, folderName, tmpRoot = os.tmpdir()) {
  const outer = fs.mkdtempSync(path.join(tmpRoot, 'cb-npm-paths-'));
  const dir = path.join(outer, folderName);
  t.after(() => {
    try {
      fs.unlinkSync(path.join(dir, 'node_modules'));
    } catch {
      // no junction was made, or it would not unlink
    }
    fs.rmSync(outer, { recursive: true, force: true });
  });
  fs.mkdirSync(dir);
  fs.cpSync(path.join(repoRoot, 'tools'), path.join(dir, 'tools'), { recursive: true });
  // The fonts the app ships, which check-licences lists after the packages (build issue 201).
  fs.cpSync(path.join(repoRoot, 'app', 'renderer', 'fonts'), path.join(dir, 'app', 'renderer', 'fonts'), { recursive: true });
  for (const file of ['package.json', 'package-lock.json', 'THIRD_PARTY_NOTICES.txt']) {
    fs.copyFileSync(path.join(repoRoot, file), path.join(dir, file));
  }
  try {
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  } catch (error) {
    t.skip(`cannot make a link here: ${error.code}`);
    return undefined;
  }
  return dir;
}

// Runs the copy's own script, from the copy.
function runCopyTool(copy, name, args, env) {
  const script = path.join(copy, 'tools', name);
  assert.ok(fs.existsSync(script), `${script} is not in the copy`);
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: copy, env });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// What npm prints for a path: every UUID in it becomes ***.
function maskLikeNpm(text) {
  return text.replace(new RegExp(UUID_PATTERN.source, 'gi'), '***');
}

// `npm ls --omit=dev --all --json --long` as saved from an installed tree: the production
// dependencies from package.json, resolved through the lockfile the way Node resolves them, each
// with a `path` that pathFor(copyDir, lockKey) gives. A package the lockfile holds but that is not
// installed (an optional one) has no version, as in npm's output.
function savedNpmLs(copyDir, pathFor) {
  const lock = JSON.parse(fs.readFileSync(path.join(copyDir, 'package-lock.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(copyDir, 'package.json'), 'utf8'));

  function lockKeyFor(name, fromKey) {
    for (let key = fromKey; ; key = key.slice(0, key.lastIndexOf('/node_modules/'))) {
      const candidate = `${key}${key === '' ? '' : '/'}node_modules/${name}`;
      if (lock.packages[candidate]) return candidate;
      if (key === '') return undefined;
    }
  }

  function describe(names, fromKey) {
    const out = {};
    for (const name of names) {
      const key = lockKeyFor(name, fromKey);
      const installed = key && fs.existsSync(path.join(copyDir, key, 'package.json'));
      if (!installed) {
        out[name] = { required: '*' };
        continue;
      }
      const entry = lock.packages[key];
      out[name] = {
        version: entry.version,
        path: pathFor(copyDir, key),
        dependencies: describe(Object.keys({ ...entry.dependencies, ...entry.optionalDependencies }), key),
      };
    }
    return out;
  }

  return { name: manifest.name, version: manifest.version, dependencies: describe(Object.keys(manifest.dependencies), '') };
}

// npm's masked form of a package's real path.
const npmPath = (copyDir, key) => maskLikeNpm(path.join(copyDir, key));
// The worst case: nothing of the path survives.
const allMasked = () => '***';
const realPath = (copyDir, key) => path.join(copyDir, key);

function allPaths(ls) {
  return Object.values(ls.dependencies || {}).flatMap((node) => [node.path, ...allPaths(node)]).filter(Boolean);
}

function shippedFolders(ls, copyDir) {
  return collectShipped(ls, copyDir).map((p) => `${p.name}@${p.version} ${path.relative(copyDir, p.path)}`);
}

test('the saved npm output is masked as npm masks it, and no masked path exists on disk', (t) => {
  const copy = makeCopy(t, UUID);
  if (!copy) return;
  assert.match(path.basename(copy), UUID_PATTERN);
  const paths = allPaths(savedNpmLs(copy, npmPath));
  assert.ok(paths.length >= SHIPPED_PACKAGES, `expected the shipped tree's paths, got ${paths.length}`);
  for (const p of paths) {
    assert.ok(p.includes('***'), `path was not masked: ${p}`);
    assert.doesNotMatch(p, UUID_PATTERN);
    assert.equal(fs.existsSync(p), false, `a masked path must not exist on disk: ${p}`);
  }
});

test('check-licences gives the same shipped list and result from a folder named with a UUID as from a plain one', (t) => {
  const env = offlineEnv(t);
  const plain = makeCopy(t, 'plain-copy');
  const uuid = makeCopy(t, UUID);
  if (!plain || !uuid) return;
  assert.match(path.basename(uuid), UUID_PATTERN);

  const [a, b] = [plain, uuid].map((copy) => {
    const lsFile = path.join(copy, 'ls.json');
    const ls = savedNpmLs(copy, npmPath);
    fs.writeFileSync(lsFile, JSON.stringify(ls));
    const notices = path.join(copy, 'notices.txt');
    const written = runCopyTool(copy, 'check-licences', ['--ls', lsFile, '--notices', notices, '--write'], env);
    const committed = runCopyTool(copy, 'check-licences', ['--ls', lsFile], env);
    return {
      folders: shippedFolders(ls, copy),
      written: { status: written.status, stdout: written.stdout.replaceAll(notices, 'NOTICES') },
      notices: fs.readFileSync(notices, 'utf8'),
      committed: { status: committed.status, stdout: committed.stdout },
      stderr: written.stderr + committed.stderr,
    };
  });

  assert.ok(a.folders.length >= SHIPPED_PACKAGES, `expected the shipped tree, got ${a.folders.length} packages`);
  assert.equal(a.stderr, '');
  assert.equal(a.written.status, 0);
  assert.equal(a.committed.status, 0, a.committed.stdout);
  assert.match(a.committed.stdout, /^ok: \d+ packages/);
  assert.deepEqual(b.folders, a.folders);
  assert.deepEqual(b.written, a.written);
  assert.equal(b.notices, a.notices);
  assert.deepEqual(b.committed, a.committed);
  // And the result is the repository's own: the notices written from the UUID copy match the committed file.
  assert.equal(b.notices, fs.readFileSync(path.join(repoRoot, 'THIRD_PARTY_NOTICES.txt'), 'utf8').replace(/\r\n/g, '\n'));
});

test('collectShipped gives the right folders when every path field in npm output is ***', (t) => {
  const copy = makeCopy(t, UUID);
  if (!copy) return;
  const masked = savedNpmLs(copy, allMasked);
  for (const p of allPaths(masked)) assert.equal(p, '***');
  const folders = shippedFolders(masked, copy);
  assert.ok(folders.length >= SHIPPED_PACKAGES);
  assert.deepEqual(folders, shippedFolders(savedNpmLs(copy, realPath), copy));
  for (const p of collectShipped(masked, copy)) assert.ok(fs.existsSync(path.join(p.path, 'package.json')), p.path);
});

test('collectShipped gives the same folders when a path field in npm output points at another real folder', (t) => {
  const copy = makeCopy(t, UUID);
  const elsewhere = makeCopy(t, 'plain-copy');
  if (!copy || !elsewhere) return;
  const stale = savedNpmLs(copy, (_dir, key) => path.join(elsewhere, key));
  assert.ok(allPaths(stale).every((p) => fs.existsSync(p)), 'the stale paths must exist, or the case proves nothing');
  const folders = shippedFolders(stale, copy);
  assert.ok(folders.length >= SHIPPED_PACKAGES);
  assert.deepEqual(folders, shippedFolders(savedNpmLs(copy, realPath), copy));
  for (const p of collectShipped(stale, copy)) assert.ok(p.path.startsWith(copy + path.sep), `${p.path} is not under ${copy}`);
});

test('check-publish-age gives the same result from a folder named with a UUID as from a plain one', (t) => {
  const env = offlineEnv(t);
  const plain = makeCopy(t, 'plain-copy');
  const uuid = makeCopy(t, UUID);
  if (!plain || !uuid) return;
  const [a, b] = [plain, uuid].map((copy) => {
    const lock = JSON.parse(fs.readFileSync(path.join(copy, 'package-lock.json'), 'utf8'));
    const times = {};
    for (const [key, entry] of Object.entries(lock.packages)) {
      if (key === '' || !entry.version) continue;
      const name = entry.name || key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
      times[name] = { ...times[name], [entry.version]: '2020-01-01T00:00:00.000Z' };
    }
    const timesFile = path.join(copy, 'times.json');
    fs.writeFileSync(timesFile, JSON.stringify(times));
    return runCopyTool(copy, 'check-publish-age', ['--times', timesFile, 'package-lock.json'], env);
  });
  assert.equal(a.status, 0, a.stdout + a.stderr);
  assert.match(a.stdout, /^ok: \d+ packages/);
  assert.deepEqual(b, a);
});

test('the offline environment stops a tool that runs npm, so the passing runs above ran none', (t) => {
  const env = offlineEnv(t);
  const copy = makeCopy(t, 'plain-copy');
  if (!copy) return;
  // The same tools, with no saved output to read: each has to run npm, and the environment gives it none.
  const licences = runCopyTool(copy, 'check-licences', [], env);
  assert.notEqual(licences.status, 0, licences.stdout);
  const age = runCopyTool(copy, 'check-publish-age', ['package-lock.json'], env);
  assert.notEqual(age.status, 0, age.stdout);
});

test('a copy leaves nothing under its temp folder, whether it is made or fails part-way', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-npm-paths-root-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const modules = path.join(repoRoot, 'node_modules');
  const before = fs.readdirSync(modules);

  await t.test('a copy that is made', (sub) => {
    assert.ok(makeCopy(sub, UUID, tmpRoot));
  });
  assert.deepEqual(fs.readdirSync(tmpRoot), []);

  // A folder name with a missing parent makes mkdirSync throw after the temp folder exists.
  await t.test('a copy that throws before the link is made', (sub) => {
    assert.throws(() => makeCopy(sub, path.join('no-such-parent', UUID), tmpRoot), { code: 'ENOENT' });
  });
  assert.deepEqual(fs.readdirSync(tmpRoot), []);
  assert.deepEqual(fs.readdirSync(modules), before, 'the real node_modules must be untouched');
});
