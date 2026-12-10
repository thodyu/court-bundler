'use strict';

// CONTRIBUTING.md, CODE_OF_CONDUCT.md and the README's links to the two guides (build issue 199). The files are
// read as text. Each point of the contributing guide sits under its own heading and holds the words
// that make it that point, and the one line about build issue numbers is there word for word. Neither
// file holds an email address, since a report goes through GitHub and not through a person's inbox
// (ruling 3 of build issue 199). The README links to the building guide and the contributing guide, and each link
// names a file that exists. Each checker is a function, so the cases below can feed it text that
// breaks one rule and see it red. Nothing here runs a command or reads the network.
//
// Not read: whether a point's words are good advice, and whether GitHub's own menu still says
// "Report content". The Covenant's own words are not compared with its source, which the pull
// request body pins by commit.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, sectionUnder } = require('../tools/helpers');

const BUILD_ISSUE_LINE = "Build issue numbers refer to the private record of the build before 0.1.0, not to this repository's issues.";

// Each point of build issue 199's "What to build", as a heading and the words its section must hold, as whole
// phrases. A heading deleted, renamed or emptied of its words turns the test red.
const POINTS = [
  { heading: 'Issues are welcome', words: ['Open an issue'] },
  { heading: 'A pull request follows an issue', words: ['maintainer has agreed'] },
  { heading: 'What needs approval first', words: ['rule changes', 'new packages', 'network block', 'explicit approval on the issue'] },
  { heading: 'CI must pass', words: ['CI must pass'] },
  { heading: 'Your contribution is under Apache 2.0', words: ['Apache License 2.0', 'section 5', 'no separate agreement'] },
  { heading: 'Synthetic data only', words: ['no real matter, party, document or firm detail in any test or fixture'] },
  { heading: 'Build issue numbers', words: [BUILD_ISSUE_LINE] },
  { heading: 'How fast we answer', words: ['best-effort'] },
];

const CONDUCT_HEADINGS = ['Our Pledge', 'Our Standards', 'Enforcement Responsibilities', 'Scope', 'Enforcement', 'Enforcement Guidelines', 'Attribution'];

// The two guides the README must link to, and the file each link names.
const GUIDES = [
  { name: 'the building guide', target: 'docs/building.md' },
  { name: 'the contributing guide', target: 'CONTRIBUTING.md' },
];

const EMAIL = /[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[A-Za-z]{2,}|mailto:/;

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

function checkContributing(text, points = POINTS) {
  const problems = [];
  if (!text.split(/\r?\n/).includes(BUILD_ISSUE_LINE)) problems.push(`no longer holds the line "${BUILD_ISSUE_LINE}" on a line of its own`);
  for (const { heading, words } of points) {
    const body = sectionUnder(text, heading);
    if (body === null) {
      problems.push(`has no "## ${heading}" heading`);
      continue;
    }
    // A phrase may start a sentence, so the words are matched without regard to case.
    for (const word of words) if (!body.toLowerCase().includes(word.toLowerCase())) problems.push(`"## ${heading}" no longer holds "${word}"`);
  }
  if (EMAIL.test(text)) problems.push('holds an email address');
  return problems;
}

function checkConduct(text) {
  const problems = [];
  if (!/^# Contributor Covenant Code of Conduct$/m.test(text)) problems.push('is not headed as the Contributor Covenant');
  for (const heading of CONDUCT_HEADINGS) {
    if (sectionUnder(text, heading) === null) problems.push(`has no "## ${heading}" heading`);
  }
  const attribution = sectionUnder(text, 'Attribution') || '';
  if (!/Contributor Covenant\]\[homepage\], version 2\.1/.test(attribution)) problems.push('"## Attribution" no longer says it is adapted from the Contributor Covenant, version 2.1');
  const enforcement = sectionUnder(text, 'Enforcement') || '';
  if (!enforcement.includes('Report content')) problems.push('"## Enforcement" no longer names GitHub\'s "Report content"');
  if (!/private vulnerability reporting/i.test(enforcement)) problems.push('"## Enforcement" no longer names GitHub\'s private vulnerability reporting');
  if (text.includes('[INSERT CONTACT METHOD]')) problems.push('still holds the Covenant\'s placeholder for a contact method');
  if (EMAIL.test(text)) problems.push('holds an email address');
  return problems;
}

function checkReadme(text, repo = root) {
  const problems = [];
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
  for (const { name, target } of GUIDES) {
    if (!links.includes(target)) problems.push(`has no link to ${name}, ${target}`);
    else if (!fs.existsSync(path.join(repo, target))) problems.push(`links to ${target}, which is not in the repository`);
  }
  return problems;
}

test('CONTRIBUTING.md holds each point of the issue under its own heading, and the build issue line word for word', () => {
  assert.deepEqual(checkContributing(read('CONTRIBUTING.md')), []);
});

test('the checker is red on a guide that drops or changes a point', async (t) => {
  const base = read('CONTRIBUTING.md');
  const mutants = {
    'the build issue line reworded': [BUILD_ISSUE_LINE, BUILD_ISSUE_LINE.replace('refer to', 'point to')],
    'the build issue line cut short': [BUILD_ISSUE_LINE, BUILD_ISSUE_LINE.replace(" not to this repository's issues.", '')],
    'the build issue line joined to a longer line': [BUILD_ISSUE_LINE, `Note: ${BUILD_ISSUE_LINE}`],
    'the issues heading renamed': ['## Issues are welcome', '## Issues'],
    'the approval heading renamed': ['## What needs approval first', '## Approval'],
    'the approval section without rule changes': ['Rule changes', 'Changes'],
    'the approval section without new packages': ['new packages', 'new things'],
    'the section on a pull request without the maintainer\'s agreement': ['maintainer has agreed', 'maintainer has read'],
    'the approval section without the network block': ['network block', 'network'],
    'the section on CI emptied of its words': ['CI must pass before', 'CI runs before'],
    'the licence section without section 5': ['section 5', 'section 6'],
    'the licence section naming a separate agreement': ['no separate agreement', 'a separate agreement'],
    'the synthetic data heading renamed': ['## Synthetic data only', '## Test data'],
    'the synthetic data rule without fixtures': ['fixture', 'sample'],
    'the response heading removed': ['## How fast we answer', '## Other'],
    'the response section without best effort': ['best-effort', 'prompt'],
    'an email address': ['## Issues are welcome\n', '## Issues are welcome\n\nWrite to maintainer@example.invalid.\n'],
  };
  for (const [name, [from, to]] of Object.entries(mutants)) {
    await t.test(name, () => {
      assert.ok(base.includes(from), `CONTRIBUTING.md no longer holds ${from}, so this case cannot test it`);
      assert.notDeepEqual(checkContributing(base.replaceAll(from, to)), []);
    });
  }
});

// One case for each heading and each phrase of POINTS, so that no point has a guard without a test
// that breaks it: the heading renamed, and the phrase cut out of its own section only.
test('the checker is red on each point of the guide, one at a time', async (t) => {
  const base = read('CONTRIBUTING.md');
  for (const { heading, words } of POINTS) {
    await t.test(`"${heading}" renamed`, () => {
      assert.ok(checkContributing(base.replace(`## ${heading}`, `## ${heading} (renamed)`)).includes(`has no "## ${heading}" heading`));
    });
    for (const word of words) {
      await t.test(`"${heading}" without "${word}"`, () => {
        const body = sectionUnder(base, heading);
        const cut = body.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
        assert.notEqual(cut, body, `the section no longer holds "${word}", so this case cannot test it`);
        const problems = checkContributing(base.replace(body, cut));
        assert.ok(problems.some((p) => p.includes(`"## ${heading}" no longer holds "${word}"`)), problems.join('\n'));
      });
    }
  }
});

test('the checker is red on each heading of the code of conduct, the Covenant\'s placeholder alone, and empty text', async (t) => {
  const base = read('CODE_OF_CONDUCT.md');
  for (const heading of CONDUCT_HEADINGS) {
    await t.test(`"${heading}" renamed`, () => {
      assert.ok(checkConduct(base.replace(`\n## ${heading}\n`, `\n## ${heading} (renamed)\n`)).includes(`has no "## ${heading}" heading`));
    });
  }
  assert.deepEqual(checkConduct(`${base}\nReport to [INSERT CONTACT METHOD].\n`), ["still holds the Covenant's placeholder for a contact method"]);
  assert.ok(checkConduct('').length >= CONDUCT_HEADINGS.length);
});

test('the checker is red on an empty guide, and on one with a mailto link', () => {
  assert.ok(checkContributing('').length >= POINTS.length);
  assert.ok(checkContributing(`${read('CONTRIBUTING.md')}\n[write](mailto:x)\n`).some((p) => p.includes('email')));
});

test('CODE_OF_CONDUCT.md is the Contributor Covenant 2.1 with its reports going through GitHub, and holds no email address', () => {
  assert.deepEqual(checkConduct(read('CODE_OF_CONDUCT.md')), []);
});

test('the checker is red on a code of conduct that breaks one rule', async (t) => {
  const base = read('CODE_OF_CONDUCT.md');
  const mutants = {
    'the Covenant\'s placeholder back in': ['"Report content"', '[INSERT CONTACT METHOD]'],
    'an email address in the enforcement section': ['"Report content"', 'conduct@example.invalid'],
    'Report content dropped': ['Report content', 'Report'],
    'private vulnerability reporting dropped': ['private vulnerability reporting', 'a private route'],
    'the attribution cut': ['## Attribution', '## Credit'],
    'another version of the Covenant': ['version 2.1, available', 'version 2.0, available'],
    'the title changed': ['# Contributor Covenant Code of Conduct', '# Code of Conduct'],
    'the enforcement ladder removed': ['## Enforcement Guidelines', '## Ladder'],
  };
  for (const [name, [from, to]] of Object.entries(mutants)) {
    await t.test(name, () => {
      assert.ok(base.includes(from), `CODE_OF_CONDUCT.md no longer holds ${from}, so this case cannot test it`);
      assert.notDeepEqual(checkConduct(base.replaceAll(from, to)), []);
    });
  }
});

test('the README links to the building guide and the contributing guide, and each link names a file that exists', () => {
  assert.deepEqual(checkReadme(read('README.md')), []);
});

test('the checker is red on a README without the link to a guide, or with a link to a missing file', async (t) => {
  const base = read('README.md');
  for (const { name, target } of GUIDES) {
    await t.test(`without the link to ${name}`, () => {
      assert.ok(base.includes(`](${target})`), `the README holds no link to ${target}, so this case cannot test it`);
      assert.deepEqual(checkReadme(base.replaceAll(`](${target})`, '](#)')), [`has no link to ${name}, ${target}`]);
    });
  }
  assert.deepEqual(checkReadme(base, path.join(root, 'test')), GUIDES.map(({ target }) => `links to ${target}, which is not in the repository`));
  assert.equal(checkReadme('').length, GUIDES.length);
});

test('the README no longer holds the developer set-up that moved to the building guide', () => {
  const headings = read('README.md').split(/\r?\n/).filter((line) => /^## /.test(line));
  for (const moved of ['Install, run and demo', 'Development']) assert.ok(!headings.includes(`## ${moved}`), `the README still has "## ${moved}"`);
  assert.ok(headings.includes('## For a person with no developer tools'), 'the README keeps its section for a person with no developer tools');
});
