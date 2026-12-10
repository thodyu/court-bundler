'use strict';

// The four issue forms, the issue template config and SECURITY.md (build issue 198, rulings 1 to 6), read as text,
// since the repository has no YAML parser and takes no new dependency. Each form is split into its
// `body` items by the two-space `- type:` lines GitHub's schema is written with here, so the order of
// fields is their position in the file.
//
// Each check is a function of the file's text. The tick box, ask, config and policy checks and the email
// pattern have a test that gives them a copy of the text with one guard broken (CODING_STANDARDS 1). The
// folder listing, the form titles and the `required: true` of the extra fields have none, and the ask
// check looks for a label and not for `required`.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const TEMPLATE_DIR = '.github/ISSUE_TEMPLATE';
const FORMS = [
  '1-bundle-wrong.yml',
  '2-check-wrong.yml',
  '3-deadline-wrong.yml',
  '4-something-else.yml',
];
const CONFIG = 'config.yml';
const POLICY = 'SECURITY.md';
const SIX_FILES = [...FORMS.map((f) => `${TEMPLATE_DIR}/${f}`), `${TEMPLATE_DIR}/${CONFIG}`, POLICY];

const TICK_SENTENCE =
  'I have not attached or pasted any client document, name, case number or other confidential detail.';
const REPORT_URL = 'https://github.com/thodyu/court-bundler/security/advisories/new';

// Each form asks for these, besides the tick box (build issue 198, "What to build").
const SHAREABLE = [
  'App version',
  'Screen',
  "The check report's lines",
  'Page counts and file sizes',
  'A copy of the problem made with synthetic documents',
];
const EXTRA = {
  '2-check-wrong.yml': ['Rule ID', 'Practice Direction paragraph'],
  '3-deadline-wrong.yml': ['Service date', 'Time', 'Rule ID'],
};

// The body items of a form: the text of each `  - type:` item, in file order.
function bodyItems(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === 'body:');
  if (start < 0) return [];
  const items = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}- type: /.test(line)) items.push([line]);
    else if (items.length > 0) items[items.length - 1].push(line);
  }
  return items.map((item) => item.join('\n'));
}

// Problems with the tick box: it is the first body item, a checkboxes field, with one option that is
// the sentence word for word, and that option is required.
function tickProblems(text) {
  const items = bodyItems(text);
  if (items.length === 0) return ['the form has no body'];
  const first = items[0];
  const problems = [];
  if (!/^ {2}- type: checkboxes$/m.test(first.split('\n')[0])) {
    problems.push('the first body item is not a checkboxes field');
  }
  const options = first.split('\n').filter((l) => /^ {8}- label: /.test(l));
  if (options.length !== 1) problems.push(`the tick box has ${options.length} options, not one`);
  else if (options[0] !== `        - label: ${TICK_SENTENCE}`) problems.push('the option is not the sentence');
  if (!/^ {10}required: true$/m.test(first)) problems.push('the option is not required');
  // The tick box appears in no later item.
  if (items.slice(1).some((item) => item.includes(TICK_SENTENCE))) problems.push('the sentence is in a later item');
  return problems;
}

// The labels of the form's body items after the tick box, each `label:` at the two-space item's own level.
function labelsAfterTick(text) {
  return bodyItems(text)
    .slice(1)
    .flatMap((item) => item.split('\n').filter((l) => /^ {6}label: /.test(l)).map((l) => l.slice(13)));
}

function askProblems(text, wanted) {
  const labels = labelsAfterTick(text);
  return wanted.filter((w) => !labels.includes(w)).map((w) => `no field labelled "${w}" after the tick box`);
}

function configProblems(text) {
  const problems = [];
  if (!/^blank_issues_enabled: false$/m.test(text)) problems.push('blank issues are not turned off');
  if ((text.match(/^ {2}- name: /gm) || []).length !== 1) problems.push('contact_links does not hold exactly one entry');
  if (!/^contact_links:$/m.test(text)) problems.push('no contact_links');
  if (!new RegExp(`^ {4}url: ${REPORT_URL.replace(/[.]/g, '\\.')}$`, 'm').test(text)) {
    problems.push('the entry does not link to the private reporting page');
  }
  return problems;
}

// The text under a `## ` heading, up to the next one. Null unless the heading occurs exactly once.
function section(text, heading) {
  const lines = text.split('\n');
  const at = lines.map((l, i) => (l === `## ${heading}` ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) return null;
  const rest = lines.slice(at[0] + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

// Each point of ruling 5, under its own heading.
const POLICY_POINTS = [
  ['How to report', [REPORT_URL, 'never in a public issue']],
  [
    'What counts',
    [
      'any network call',
      'any document or data leaving the PC',
      'code running from a PDF',
      'a bypass of the live-use lock',
      'a tampered release zip',
    ],
  ],
  ['Supported versions', ['the latest 0.x only']],
  ['Bounty', ['There is no bounty']],
  ['Reply time', ['best effort', 'within 7 days']],
  ['Never send a client document', ['client document']],
  [
    'How to check a download',
    ['SHA256SUMS.txt', 'Get-FileHash', 'gh attestation verify', '-R thodyu/court-bundler'],
  ],
];

function policyProblems(text) {
  const problems = [];
  for (const [heading, phrases] of POLICY_POINTS) {
    const body = section(text, heading);
    if (body === null) {
      problems.push(`the heading "${heading}" is missing or repeated`);
      continue;
    }
    for (const phrase of phrases) {
      if (!body.includes(phrase)) problems.push(`"${heading}" does not hold "${phrase}"`);
    }
  }
  return problems;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/;

// Ruling 1, the files and their paths: the folder holds the four forms and the config, no more.
test('the issue template folder holds the four forms and config.yml, and nothing else', () => {
  const names = fs.readdirSync(path.join(root, TEMPLATE_DIR)).sort();
  assert.deepEqual(names, [...FORMS, CONFIG].sort());
});

// The chooser lists the forms by file name, so the title behind each number is build issue 198's order.
const TITLES = [
  'A bundle or exhibit set is wrong',
  'A check is wrong or missing',
  'A deadline is wrong',
  'Something else',
];

test('the forms, in file name order, carry the four titles of build issue 198 in its order', () => {
  const titles = FORMS.map((f) => /^name: (.*)$/m.exec(read(`${TEMPLATE_DIR}/${f}`))?.[1]);
  assert.deepEqual(titles, TITLES);
});

for (const form of FORMS) {
  const text = () => read(`${TEMPLATE_DIR}/${form}`);

  test(`${form}: the first body item is the required tick box with the sentence word for word`, () => {
    assert.deepEqual(tickProblems(text()), []);
  });

  test(`${form}: asks for the app version, screen, check report lines, page counts and file sizes, and a synthetic copy`, () => {
    assert.deepEqual(askProblems(text(), SHAREABLE), []);
  });

  if (EXTRA[form]) {
    test(`${form}: asks for ${EXTRA[form].join(', ')}`, () => {
      assert.deepEqual(askProblems(text(), EXTRA[form]), []);
    });
  }
}

test('config.yml turns blank issues off and holds one link, to the private reporting page', () => {
  assert.deepEqual(configProblems(read(`${TEMPLATE_DIR}/${CONFIG}`)), []);
});

test('SECURITY.md holds each point under its own heading', () => {
  assert.deepEqual(policyProblems(read(POLICY)), []);
});

test('no email address appears in the four forms, config.yml or SECURITY.md', () => {
  for (const file of SIX_FILES) assert.doesNotMatch(read(file), EMAIL, file);
});

// The broken copies: each guard above is given text with that one guard broken, and goes red.
const GOOD_FORM = [
  'name: A check is wrong or missing',
  'body:',
  '  - type: checkboxes',
  '    attributes:',
  '      label: Confidentiality',
  '      options:',
  `        - label: ${TICK_SENTENCE}`,
  '          required: true',
  '  - type: input',
  '    attributes:',
  '      label: App version',
  '',
].join('\n');

test('the good copy used by the broken-copy tests passes the tick box check', () => {
  assert.deepEqual(tickProblems(GOOD_FORM), []);
});

test('tick box guards: each broken copy of a form is refused', () => {
  const tickItem = GOOD_FORM.split('\n').slice(2, 8).join('\n');
  const otherItem = GOOD_FORM.split('\n').slice(8).join('\n');
  const head = 'name: x\nbody:\n';
  const cases = {
    'tick box second': `${head}${otherItem}${tickItem}\n`,
    'tick box not required': GOOD_FORM.replace('required: true', 'required: false'),
    'required line missing': GOOD_FORM.replace('          required: true\n', ''),
    'first item is not checkboxes': GOOD_FORM.replace('- type: checkboxes', '- type: input'),
    'sentence changed': GOOD_FORM.replace('confidential detail.', 'confidential details.'),
    'sentence missing its full stop': GOOD_FORM.replace('confidential detail.', 'confidential detail'),
    'two options': GOOD_FORM.replace('          required: true\n', '          required: true\n        - label: Another\n'),
    'sentence also in a later item': `${GOOD_FORM}      label: ${TICK_SENTENCE}\n`,
    'no body': 'name: x\n',
    'empty file': '',
  };
  for (const [name, text] of Object.entries(cases)) {
    assert.notDeepEqual(tickProblems(text), [], name);
  }
});

test('ask guard: a form with a field removed, or only before the tick box, is refused', () => {
  assert.deepEqual(askProblems(GOOD_FORM, ['App version']), []);
  assert.notDeepEqual(askProblems(GOOD_FORM, ['Rule ID']), []);
  assert.notDeepEqual(askProblems(GOOD_FORM.replace('App version', 'Version'), ['App version']), []);
  assert.notDeepEqual(askProblems('', ['App version']), []);
  // A label inside the tick box item (the tick box's own `label: Confidentiality`) is not a field after it.
  assert.notDeepEqual(askProblems(GOOD_FORM, ['Confidentiality']), []);
});

test('config guards: each broken copy of config.yml is refused', () => {
  const good = [
    'blank_issues_enabled: false',
    'contact_links:',
    '  - name: Report a security problem privately',
    `    url: ${REPORT_URL}`,
    '    about: Do not report a security problem in a public issue.',
    '',
  ].join('\n');
  assert.deepEqual(configProblems(good), []);
  const cases = {
    'blank issues on': good.replace('false', 'true'),
    'blank issues line missing': good.replace('blank_issues_enabled: false\n', ''),
    'no contact_links': good.replace('contact_links:\n', ''),
    'wrong url': good.replace('court-bundler/security', 'court-bundler-x/security'),
    'url of the issues page': good.replace('security/advisories/new', 'issues/new'),
    'two entries': `${good}  - name: Another\n    url: https://example.invalid/\n`,
    'no entry': 'blank_issues_enabled: false\ncontact_links:\n',
    'empty file': '',
  };
  for (const [name, text] of Object.entries(cases)) assert.notDeepEqual(configProblems(text), [], name);
});

test('policy guards: each point missing, its heading missing or repeated, or put under another heading, is refused', () => {
  const good = POLICY_POINTS.map(([h, phrases]) => `## ${h}\n\n${phrases.join('\n')}\n`).join('\n');
  assert.deepEqual(policyProblems(good), []);
  for (const [heading, phrases] of POLICY_POINTS) {
    assert.notDeepEqual(policyProblems(good.replace(`## ${heading}\n`, '## Renamed\n')), [], `heading ${heading}`);
    assert.notDeepEqual(policyProblems(`${good}\n## ${heading}\n\nagain\n`), [], `repeated ${heading}`);
    for (const phrase of phrases) {
      // Break the phrase inside its own section, not a heading that holds the same words.
      const body = section(good, heading);
      const removed = good.replace(body, body.replace(`${phrase}\n`, 'x\n'));
      assert.notEqual(removed, good, `${heading}: ${phrase} is in the section`);
      assert.notDeepEqual(policyProblems(removed), [], `${heading}: ${phrase}`);
    }
  }
  // A phrase that is present, but under the next heading, does not count for its own.
  const moved = good.replace('SHA256SUMS.txt\n', 'x\n').replace('## Bounty\n', '## Bounty\n\nSHA256SUMS.txt\n');
  assert.notDeepEqual(policyProblems(moved), []);
  assert.notDeepEqual(policyProblems(''), []);
});

test('email guard: an address is found whatever its domain', () => {
  for (const text of ['write to a@example.invalid', 'x.y+z@example.invalid', 'a@b.c.example.invalid']) assert.match(text, EMAIL);
  for (const text of ['gh attestation verify <zip> -R thodyu/court-bundler', 'v0.1.0', '']) assert.doesNotMatch(text, EMAIL);
});
