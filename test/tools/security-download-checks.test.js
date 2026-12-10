'use strict';

// The two download-check commands in SECURITY.md are word for word those of the release notes
// (build issue 198 ruling 9), so a reader who follows either document runs the same command. Both files are read as
// text, and each backticked command that starts `(Get-FileHash` or `gh attestation verify` is compared.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const STARTS = ['(Get-FileHash', 'gh attestation verify'];

// The commands of `text`, one list per start, in file order. A command is a single-backtick span, or a
// line of a fenced block, that starts with one of STARTS.
function commands(text) {
  const found = [];
  for (const m of text.matchAll(/`([^`\n]+)`/g)) found.push(m[1]);
  for (const line of text.split('\n')) found.push(line.trim());
  return STARTS.map((start) => [...new Set(found.filter((c) => c.startsWith(start)))]);
}

function problems(policy, notes) {
  const out = [];
  const want = commands(notes);
  const have = commands(policy);
  STARTS.forEach((start, i) => {
    if (want[i].length === 0) out.push(`the release notes hold no command that starts ${start}`);
    if (have[i].length === 0) out.push(`SECURITY.md holds no command that starts ${start}`);
    for (const c of have[i]) {
      if (!want[i].includes(c)) out.push(`SECURITY.md has ${c} and the notes have ${want[i].join(' | ')}`);
    }
    for (const c of want[i]) {
      if (!have[i].includes(c)) out.push(`SECURITY.md lacks the notes' ${c}`);
    }
  });
  return out;
}

const POLICY = read('SECURITY.md');
const NOTES = read('docs/release-notes/v0.1.0.md');

test("SECURITY.md's download-check commands are the release notes' commands", () => {
  assert.deepEqual(problems(POLICY, NOTES), []);
});

test('the check fails when a command differs or is missing', () => {
  assert.notDeepEqual(problems(POLICY.replace('.ToLower()', ''), NOTES), []);
  assert.notDeepEqual(problems(POLICY.replace(' -R thodyu/court-bundler', ''), NOTES), []);
  assert.notDeepEqual(problems('', NOTES), []);
  assert.notDeepEqual(problems(POLICY, ''), []);
});

test('SECURITY.md says the zip name is the one on the release page', () => {
  assert.match(POLICY, /Court\.Bundler\.0\.1\.0\.Windows\.zip/);
});
