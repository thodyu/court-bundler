'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function runTool(name, args, options = {}) {
  const result = spawnSync(process.execPath, [path.join(root, 'tools', name), ...args], {
    encoding: 'utf8',
    ...options,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// The files under a folder, as paths from it with forward slashes, in name order.
const filesUnder = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();

// The text under a "## " heading of a Markdown file, up to the next "## " heading, or null when
// the file has no such heading.
function sectionUnder(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(`## ${heading}`);
  if (start < 0) return null;
  const end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  return lines.slice(start + 1, end < 0 ? lines.length : end).join('\n');
}

const linesOf = (t) => t.split(/\r?\n/);

// The lines of a top-level key's block in a workflow's text: those after `key:` until the next line
// that starts at the left edge with something other than a comment, with no blank or comment line.
function block(t, key) {
  const lines = linesOf(t);
  const start = lines.indexOf(`${key}:`);
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && /^[^\s#]/.test(l));
  return lines.slice(start + 1, end < 0 ? lines.length : end).filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
}

// The name of the release zip as the release page lists it. tools/build-portable makes the zip as zipName gives it,
// with spaces, and .github/workflows/release.yml publishes a copy with each space turned into a dot
// (test/docs/zip-name.test.js holds that rule to the workflow's text).
function publishedZipName(version) {
  return require('../../tools/lib/portable').zipName(version).replaceAll(' ', '.');
}

module.exports = { root, tempDir, writeFile, runTool, filesUnder, sectionUnder, linesOf, block, publishedZipName };
