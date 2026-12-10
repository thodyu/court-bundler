'use strict';

// The release notes of the first release, docs/release-notes/v<version>.md (build issue 200, ruling 4), which the
// release workflow's publish step uses as the release body and fails without (test/tools/release-workflow.test.js
// holds that step). They hold the plain notice of build issue 193's "What the release is" word for word, what a
// firm needs to know of the release, and the two commands a firm types to check its download, each
// whole. That each command runs and prints what the notes say is not shown here. Each word and each
// command is held by a broken copy of the notes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('../tools/helpers');

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const json = (v) => JSON.stringify(v);

const NOTICE = 'Court Bundler is a free tool, not legal advice. Check every bundle, exhibit set and date before you file. It has no tie to the Singapore courts or the judiciary. The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.';
const NOTES_WORDS = ['public preview', 'unsigned', 'SHA256SUMS.txt', 'demo mode', 'for real matters'];
// The two commands of "Check your download", each as a firm types it, in backticks. Get-FileHash prints
// capitals and SHA256SUMS.txt holds small letters, so the first command turns its output to small
// letters, for a firm to compare by eye as it is. The second names the repository that builds the zip.
const CHECK_COMMANDS = [
  "(Get-FileHash -Algorithm SHA256 <the zip's file name>).Hash.ToLower()",
  "gh attestation verify <the zip's file name> -R thodyu/court-bundler",
];
function notesProblems(notes) {
  const out = [];
  if (!notes.includes(NOTICE)) out.push('the notes do not hold the plain notice word for word');
  for (const words of NOTES_WORDS) if (!notes.toLowerCase().includes(words.toLowerCase())) out.push(`the notes do not say ${words}`);
  for (const command of CHECK_COMMANDS) if (!notes.includes(`\`${command}\``)) out.push(`the notes do not give the command ${command} whole`);
  return out;
}

test('the release notes for the tag that package.json makes are committed, and hold the plain notice, the words a firm needs and each check command whole', () => {
  const { version } = JSON.parse(read('package.json'));
  const file = `docs/release-notes/v${version}.md`;
  assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing, and the publish step fails without it`);
  assert.deepEqual(notesProblems(read(file)), []);
});

test('the plain notice, each word and each check command are held by the notes check, broken once in a copy of the notes', () => {
  const { version } = JSON.parse(read('package.json'));
  const notes = read(`docs/release-notes/v${version}.md`);
  const without = (words) => (n) => n.replace(new RegExp(words.replace('.', '\\.'), 'gi'), 'x');
  const cases = [
    ['a notice with a word changed', (n) => n.replace('free tool', 'free product'), /plain notice/],
    ['a notice with its last sentence gone', (n) => n.replace(' The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.', ''), /plain notice/],
    ['a notice with no mention of the courts', (n) => n.replace(' It has no tie to the Singapore courts or the judiciary.', ''), /plain notice/],
    ['a hash command that prints capitals', (n) => n.replace('.Hash.ToLower()', '.Hash'), /do not give the command \(Get-FileHash/],
    ['a hash command for another algorithm', (n) => n.replace('-Algorithm SHA256', '-Algorithm SHA1'), /do not give the command \(Get-FileHash/],
    ['a hash command with another placeholder', (n) => n.replace('Get-FileHash -Algorithm SHA256 <the zip', 'Get-FileHash -Algorithm SHA256 -Path <the zip'), /do not give the command \(Get-FileHash/],
    ['an attestation line for another repository', (n) => n.replace('-R thodyu/court-bundler', '-R someone-else/court-bundler'), /do not give the command gh attestation verify/],
    ['an attestation line with no repository', (n) => n.replace(' -R thodyu/court-bundler', ''), /do not give the command gh attestation verify/],
    ['an attestation line that names the owner only', (n) => n.replace('-R thodyu/court-bundler', '-R thodyu'), /do not give the command gh attestation verify/],
    ...NOTES_WORDS.map((words) => [`no mention of ${words}`, without(words), new RegExp(`do not say ${words.replace('.', '\\.')}`)]),
  ];
  for (const [what, edit, message] of cases) {
    const broken = edit(notes);
    assert.notEqual(broken, notes, `${what}: the edit changed nothing`);
    const problems = notesProblems(broken);
    assert.ok(problems.some((p) => message.test(p)), `${what}: ${json(problems)}`);
  }
  assert.ok(notesProblems('').length > 0);
});
