'use strict';

// The README, read for a lawyer first (build issue 207, build issue 193's "Repository files" and rulings 3 to 6, 8 and 11).
// It is read as text, as the release-files and portable-section tests read it. It holds the README to
//   - its sections in the order of the issue, with the header (a picture for each theme, the tagline, the three
//     badges), the plain notice and the one screenshot of the check report above the first heading, so that the
//     notice is in the first screenful (ruling 8);
//   - the plain notice, word for word as the app's own page shows it, and the tagline as the app's page shows it;
//   - the links the issue names: the release, each issue form, the security policy, the contributing guide and the
//     building guide, each relative link to a file that exists and each issue form to its file in .github/ISSUE_TEMPLATE;
//   - each safety point with its own line on how to check it, and each path and command it names present in the tree;
//   - no word that says it is a demo build or that the repository is private, and the maintainer named only as thodyu;
//   - the screenshot and both header images on tools/public-gate-allow.txt, which the gate then passes.
// The section for a person with no developer tools, the disclaimer and the licence paragraph have their own tests
// (portable-section, disclaimer, release-files). This test names that section's heading and nothing inside it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, tempDir, writeFile, sectionUnder, publishedZipName } = require('../tools/helpers');
const { readPng } = require('../../tools/lib/icon');
const { scanTree } = require('../../tools/lib/public-gate');

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));
const README = read('README.md');
const PAGE = read('app/renderer/index.html');

// A paragraph of the app's own page, by its id: the words the README must show as the app shows them.
function fromPage(id) {
  const m = PAGE.match(new RegExp(`<p id="${id}">([^<]*)</p>`));
  assert.ok(m, `app/renderer/index.html has no <p id="${id}">`);
  return m[1];
}
const NOTICE = fromPage('plain-notice');
const TAGLINE = fromPage('tagline');

const REPO = 'thodyu/court-bundler';
const GITHUB = `https://github.com/${REPO}`;

// The sections of the README, in the order of build issue 193, by their "## " headings. The plain notice has no heading
// of its own: it is the paragraph that follows the badges, above the screenshot (ruling 8).
const ORDER = [
  'Download for Windows',
  'What it does',
  'Why it is safe',
  'For a person with no developer tools',
  'For a developer',
  'A public preview',
  'Report a problem',
  'Disclaimer',
  'Licence',
];
const SAFETY = ['Offline', 'No AI', 'A lawyer decides', 'Synthetic data only'];
const PREVIEW = ['For real matters', 'Demo only', 'What comes next'];

const lines = README.split(/\r?\n/);
const headings = lines.filter((line) => /^## /.test(line));
const firstHeading = lines.findIndex((line) => /^## /.test(line));
const HEAD = firstHeading < 0 ? README : lines.slice(0, firstHeading).join('\n');

function section(heading) {
  const text = sectionUnder(README, heading);
  assert.ok(text !== null, `README.md has no "## ${heading}" heading`);
  return text;
}
// The "### " parts of a section's text, as [title, text] pairs.
function parts(text) {
  return text.split(/^### /m).slice(1).map((part) => {
    const [title, ...rest] = part.split(/\r?\n/);
    return [title, rest.join('\n')];
  });
}
// The attributes of one HTML tag, as an object.
function attrs(tag) {
  return Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}
// What a link or an image points at, with any #anchor or ?query dropped.
const target = (href) => href.replace(/[#?].*$/, '');
const allowList = () => read('tools/public-gate-allow.txt').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// Every Markdown link and image of the README, as { image, text, href }.
const LINKS = [...README.matchAll(/(!?)\[([^\]]*(?:\[[^\]]*\][^\]]*)*)\]\(([^)\s]+)\)/g)].map((m) => ({ image: m[1] === '!', text: m[2], href: m[3] }));

test('the README has its sections in the order of the issue and no other', () => {
  assert.deepEqual(headings, ORDER.map((h) => `## ${h}`));
});

test('the header is a picture that takes the dark header under prefers-color-scheme: dark with the name as its alt text', () => {
  const picture = HEAD.match(/<picture>([\s\S]*?)<\/picture>/);
  assert.ok(picture, 'the README has no <picture> above its first heading');
  const source = attrs(picture[1].match(/<source\b[^>]*>/)?.[0] ?? '');
  assert.equal(source.media, '(prefers-color-scheme: dark)');
  assert.equal(source.srcset, 'docs/logo/readme-header-dark.png');
  const img = attrs(picture[1].match(/<img\b[^>]*>/)?.[0] ?? '');
  assert.equal(img.src, 'docs/logo/readme-header.png');
  assert.equal(img.alt, 'Court Bundler');
  for (const file of [source.srcset, img.src]) assert.ok(exists(file), `${file} is not in the tree`);
});

test('the header holds the picture then the tagline as the app shows it then the three badges then the plain notice then the screenshot in that order', () => {
  const headLines = HEAD.split(/\r?\n/);
  // The offset of a line's first character, so a line and a span of text compare in one order.
  const offset = (lineIndex) => (lineIndex < 0 ? -1 : headLines.slice(0, lineIndex).join('\n').length + (lineIndex > 0 ? 1 : 0));
  const at = {
    picture: HEAD.indexOf('</picture>'),
    tagline: offset(headLines.findIndex((l) => l.trim() === TAGLINE)),
    badges: HEAD.indexOf('[![Licence]'),
    notice: offset(headLines.findIndex((l) => l === NOTICE)),
    screenshot: HEAD.search(/!\[Check report/),
  };
  for (const [name, i] of Object.entries(at)) assert.ok(i >= 0, `the header has no ${name}`);
  assert.ok(at.picture < at.tagline && at.tagline < at.badges && at.badges < at.notice && at.notice < at.screenshot, JSON.stringify(at));
});

test('the plain notice is one paragraph of its own in the header above the screenshot and the first heading and is nowhere else in the README', () => {
  const paragraphs = HEAD.split(/\r?\n\s*\r?\n/).map((p) => p.trim());
  assert.equal(paragraphs.filter((p) => p === NOTICE).length, 1, 'the notice is one paragraph of the header');
  assert.equal(README.split(NOTICE).length - 1, 1, 'the notice is in the README once');
  assert.ok(paragraphs.indexOf(NOTICE) < paragraphs.findIndex((p) => p.startsWith('![Check report')), 'the notice is above the screenshot');
});

test('the badges are licence and latest release and CI each an image link for this repository to a page that exists', () => {
  const badges = [...HEAD.matchAll(/\[!\[([^\]]*)\]\(([^)\s]+)\)\]\(([^)\s]+)\)/g)].map((m) => ({ alt: m[1], img: m[2], href: m[3] }));
  assert.deepEqual(badges.map((b) => b.alt), ['Licence', 'Latest release', 'CI']);
  for (const b of badges) {
    assert.match(b.img, new RegExp(`^https://(?:img\\.shields\\.io|github\\.com)/(?:github/[a-z/-]+/)?${REPO}(?:[/.]|$)`), `${b.alt}: ${b.img}`);
  }
  assert.equal(badges[0].href, 'LICENSE');
  assert.ok(exists('LICENSE'));
  assert.equal(badges[1].href, `${GITHUB}/releases/latest`);
  assert.equal(badges[2].href, `${GITHUB}/actions/workflows/ci.yml`);
  assert.ok(exists('.github/workflows/ci.yml'));
  assert.ok(badges[2].img.startsWith(`${GITHUB}/actions/workflows/ci.yml/badge.svg`));
});

// Every Markdown file in the repository's root and under docs/, every Markdown and YAML file under .github/ (the issue
// forms, the pull request template and the workflows), as a path from the root, and the app's page.
function otherDocuments() {
  const found = fs.readdirSync(root).filter((f) => /\.md$/.test(f) && f !== 'README.md');
  const walk = (dir, ending) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`, ending);
      else if (ending.test(entry.name)) found.push(`${dir}/${entry.name}`);
    }
  };
  walk('docs', /\.md$/);
  walk('.github', /\.(?:md|ya?ml)$/);
  return [...found, 'app/renderer/index.html'];
}

test('the badges are in the README only', () => {
  const others = otherDocuments();
  for (const file of ['docs/building.md', 'SECURITY.md', '.github/pull_request_template.md', '.github/ISSUE_TEMPLATE/1-bundle-wrong.yml', '.github/workflows/ci.yml']) {
    assert.ok(others.includes(file), `the walk reads ${file}`);
  }
  for (const file of others) assert.ok(!/shields\.io|badge\.svg/.test(read(file)), `${file} holds a badge`);
});

test('the one screenshot is the check report as a PNG of 1366 by 768 under docs/ with no text chunk linked from the header and on the public gate allow-list', () => {
  const shots = LINKS.filter((l) => l.image && !/^https?:/.test(l.href) && !l.href.startsWith('docs/logo/'));
  assert.equal(shots.length, 1, 'one screenshot');
  const [shot] = shots;
  assert.match(shot.text, /^Check report/);
  assert.ok(HEAD.includes(`](${shot.href})`), 'the screenshot is in the header');
  assert.match(shot.href, /^docs\/[a-z0-9/-]+\.png$/);
  assert.ok(exists(shot.href), `${shot.href} is not in the tree`);
  const bytes = fs.readFileSync(path.join(root, shot.href));
  const { width, height } = readPng(bytes);
  assert.deepEqual([width, height], [1366, 768]);
  const types = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) types.push(bytes.toString('latin1', at + 4, at + 8));
  for (const type of types) assert.ok(['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'pHYs'].includes(type), `a ${type} chunk in the screenshot may hold a path or a name`);
  assert.ok(allowList().includes(shot.href), `${shot.href} is not a line of tools/public-gate-allow.txt`);
});

test('both header images are on the public gate allow-list and the gate finds nothing in a tree of the README and its three images', (t) => {
  const IMAGES = ['docs/logo/readme-header.png', 'docs/logo/readme-header-dark.png', LINKS.find((l) => l.image && l.text.startsWith('Check report')).href];
  for (const file of IMAGES) assert.ok(allowList().includes(file), `${file} is not on tools/public-gate-allow.txt`);
  const dir = tempDir(t);
  const make = (allow) => {
    writeFile(path.join(dir, 'README.md'), README);
    writeFile(path.join(dir, 'tools/public-gate-allow.txt'), allow.join('\n') + '\n');
    for (const file of IMAGES) writeFile(path.join(dir, file), fs.readFileSync(path.join(root, file)));
    return scanTree(dir, { mask: (x) => x });
  };
  assert.deepEqual(make(IMAGES).findings, []);
  // The gate does hold the screenshot to the list: with its line gone the gate finds it.
  assert.deepEqual(make(IMAGES.slice(0, 2)).findings.map((f) => `${f.path}: ${f.kind}`), [`${IMAGES[2]}: binary-file`]);
});

test('"Download for Windows" links to the latest release and names SHA256SUMS.txt and the zip as the release page lists it', () => {
  const text = section('Download for Windows');
  assert.ok(text.includes(`](${GITHUB}/releases/latest)`), 'a link to the latest release');
  assert.ok(text.includes('`SHA256SUMS.txt`'));
  const { version } = JSON.parse(read('package.json'));
  assert.ok(text.includes(`\`${publishedZipName(version)}\``), 'the zip as the release page lists it');
});

test('the plain notice is the notice of the app page word for word', () => {
  assert.match(NOTICE, /^Court Bundler is a free tool, not legal advice\./);
  assert.ok(HEAD.split(/\r?\n/).includes(NOTICE), 'a line of the header is the notice, word for word');
});

test('"What it does" is three lines each a list item', () => {
  const body = section('What it does').split(/\r?\n/).filter((l) => l.trim() !== '');
  assert.equal(body.length, 3);
  for (const line of body) assert.match(line, /^(?:- |\d+\. )\S/);
});

test('the third line of "What it does" says each check line shows the rule behind it or that it is the app\'s own check as the check report does', () => {
  // The words of a check line that rests on no court rule, as the app's own screen has them.
  const own = read('app/renderer/check-report.js').match(/NO_RULE\s*=\s*"([^"]*)"/);
  assert.ok(own, 'app/renderer/check-report.js has no NO_RULE');
  assert.match(own[1], /own check/);
  const third = section('What it does').split(/\r?\n/).filter((l) => l.trim() !== '')[2];
  assert.match(third, /\brule behind it\b/, 'a line with the rule behind it');
  assert.match(third, /\bown check\b/, 'or the note that it is the own check of the app');
  assert.doesNotMatch(third, /paragraph behind it/, 'a line has the rule behind it, and some rest on no paragraph');
});

test('"Why it is safe" has four points in order and each says how to check it yourself', () => {
  const found = parts(section('Why it is safe'));
  assert.deepEqual(found.map(([title]) => title), SAFETY);
  for (const [title, text] of found) {
    const how = text.split(/\r?\n/).filter((l) => l.startsWith('**Check it yourself.**'));
    assert.equal(how.length, 1, `${title}: one "Check it yourself." paragraph`);
    assert.ok(how[0].replace('**Check it yourself.**', '').trim().split(/\s+/).length >= 8, `${title}: the check says something`);
    assert.ok(text.split(/\r?\n/).some((l) => l.trim() !== '' && !l.startsWith('**Check it yourself.**')), `${title}: a claim before the check`);
  }
});

test('the README says THIRD_PARTY_NOTICES.txt holds the licences of the packages and fonts only and says where Electron\'s licence and Chromium\'s credits are', () => {
  const notices = read('THIRD_PARTY_NOTICES.txt');
  // What the file holds: its own header says the packages and then the fonts, and it has no entry for Electron or Chromium.
  assert.match(notices, /ships the packages below, and after them the fonts/);
  assert.doesNotMatch(notices, /\bElectron\b|\bChromium\b/);
  // So each sentence of the README that names the file says that it holds the packages and the fonts.
  const sentences = README.split(/(?<=[.!?])\s+/).filter((s) => s.includes('THIRD_PARTY_NOTICES.txt'));
  assert.ok(sentences.length >= 2, 'the README names the file in the safety point and in the Licence section');
  for (const s of sentences) assert.match(s, /packages and (?:the )?fonts/, `"${s}" says more of the file than it holds`);
  // Electron's licence and Chromium's credits are where the Licences screen shows them, beside the app's exe in the zip.
  const point = parts(section('Why it is safe')).find(([title]) => title === 'No AI')[1];
  assert.match(point, /Electron's licence and Chromium's credits/);
  assert.match(point, /Licences screen/);
  assert.match(point, /in the zip as `LICENSE` and `LICENSES\.chromium\.html` beside `Court Bundler\.exe`/);
  assert.ok(point.includes('`LICENSES.chromium.html`') && point.includes('`Court Bundler.exe`'));
  assert.ok(read('app/main/licences.js').includes("CREDITS = 'LICENSES.chromium.html'"), 'the credits file is the one the Licences screen shows');
  // The zip's whole file list is held by build-portable.test.js, which names both files at the top of the zip with the exe.
  const zipList = read('test/tools/build-portable.test.js').match(/const expected = \[([\s\S]*?)\]\.sort\(\)/);
  assert.ok(zipList, 'test/tools/build-portable.test.js has no list of the zip\'s files');
  for (const name of ['Court Bundler.exe', 'LICENSE', 'LICENSES.chromium.html']) assert.ok(zipList[1].includes(`'${name}',`), `the zip's file list has no ${name}`);
  // The Licence section says the same of Electron and Chromium.
  assert.ok(section('Licence').includes("Electron's licence and Chromium's credits are on the Licences screen."));
});

test('"Demo only" names the rules of the live-use lock that docs/spec.md names each in the spec\'s own form and the calendar', () => {
  const lock = read('docs/spec.md').split(/\r?\n/).find((l) => l.startsWith('**Live-use lock.**'));
  assert.ok(lock, 'docs/spec.md has no live-use lock paragraph');
  const demo = parts(section('A public preview')).find(([title]) => title === 'Demo only')[1];
  // The rules the spec says a lawyer reads at source, each in the spec's own form: the words between "read, at source,"
  // and the definition of "non-court day", without its parentheses, its "in full" and its note on O 28 r 12(11).
  const listed = lock.match(/read, at source, (.*?), the definition of "non-court day", and the calendar, and that the rule table matches/);
  assert.ok(listed, 'the spec\'s lock paragraph no longer lists the rules in the form this test reads');
  const refs = listed[1].replace(/ \([^)]*\)/g, '').replace(/ in full/, '').replace(/, which applies.*$/, '').split(/, (?=O )/);
  assert.equal(refs.length, 6, `the spec lists ${refs.length} rules: ${refs.join(' | ')}`);
  for (const ref of refs) assert.ok(demo.includes(ref), `"Demo only" does not name ${ref}`);
  // The lawyer reads the definition and the calendar at source too, and confirms that the rule table matches.
  assert.match(demo, /at source: [^.]*the definition of "non-court day" and the calendar\./);
  assert.match(demo, /confirms that the app's rule table matches them/);
});

test('every path and node script and npm script the README names in code is in the tree', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  const spans = [...README.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
  const checked = [];
  for (const span of spans) {
    let m;
    if ((m = span.match(/^node (\S+)/))) {
      checked.push(span);
      assert.ok(exists(m[1]), `${span}: ${m[1]} is not in the tree`);
    } else if ((m = span.match(/^npm run (\S+)/))) {
      checked.push(span);
      assert.ok(scripts[m[1]], `${span}: package.json has no script ${m[1]}`);
    } else if (/^[A-Za-z0-9_.][A-Za-z0-9_./-]*\/[A-Za-z0-9_.-]*$/.test(span) && !span.includes('://')) {
      checked.push(span);
      assert.ok(exists(span.replace(/\/$/, '')), `${span} is not in the tree`);
    } else if (/^(?:[A-Za-z0-9_-]+\.(?:md|txt|json|js|yml|ps1)|LICENSE|NOTICE)$/.test(span) && span !== 'SHA256SUMS.txt') {
      // A name with a file's ending, or a root file with none. SHA256SUMS.txt is a file of the release, not of the tree.
      checked.push(span);
      assert.ok(exists(span), `${span} is not in the tree`);
    }
  }
  assert.ok(checked.length >= 6, `the check read ${checked.length} names, too few to hold the safety points`);
});

test('every relative link and image of the README is to a file that exists', () => {
  const relative = LINKS.filter((l) => !/^(?:https?:|mailto:|#)/.test(l.href));
  assert.ok(relative.length >= 6);
  for (const l of relative) assert.ok(exists(target(l.href)), `${l.href} is not in the tree`);
});

test('"For a developer" links to the building guide and the contributing guide', () => {
  const text = section('For a developer');
  for (const file of ['docs/building.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md']) {
    assert.ok(text.includes(`](${file})`), `a link to ${file}`);
    assert.ok(exists(file));
  }
});

test('"A public preview" says what is for real matters and what is demo only and what comes next', () => {
  const found = parts(section('A public preview'));
  assert.deepEqual(found.map(([title]) => title), PREVIEW);
  const [real, demo, next] = found.map(([, text]) => text);
  for (const word of ['bundle', 'exhibit set', 'check report']) assert.match(real, new RegExp(word, 'i'));
  assert.match(demo, /deadline proposer/i);
  assert.match(demo, /live-use lock/i);
  // The named next steps of docs/spec.md section 9 and the signing of section 12, each by a word of its own.
  for (const word of ['Supreme Court', 'Family Justice Courts', 'Syariah Court', 'live-use lock', 'code signing']) assert.ok(next.includes(word), `what comes next names ${word}`);
});

test('"Report a problem" links each issue form by its own name to its file and the security policy', () => {
  const text = section('Report a problem');
  const forms = fs.readdirSync(path.join(root, '.github/ISSUE_TEMPLATE')).filter((f) => /^\d.*\.yml$/.test(f)).sort();
  assert.equal(forms.length, 4);
  for (const file of forms) {
    const name = read(`.github/ISSUE_TEMPLATE/${file}`).match(/^name: (.+)$/m)[1];
    assert.ok(text.includes(`[${name}](${GITHUB}/issues/new?template=${file})`), `a link named "${name}" to ${file}`);
  }
  assert.ok(text.includes('](SECURITY.md)'), 'a link to the security policy');
  assert.ok(exists('SECURITY.md'));
  assert.match(read('.github/ISSUE_TEMPLATE/config.yml'), new RegExp(`${GITHUB}/security/advisories/new`));
});

test('the README says nowhere that it is a demo build or that the repository is private', () => {
  assert.doesNotMatch(README, /demo build/i);
  assert.doesNotMatch(README, /not ready for live use/i);
  assert.doesNotMatch(README, /private (?:repo|repository|record)|(?:repo|repository)\b[^.\n]{0,40}\bprivate\b/i);
});

test('the README names the maintainer only as `thodyu` in the Licence section and gives no email address', () => {
  assert.match(section('Licence'), /maintained by `thodyu`/);
  // The word "maintain" in any form is in the Licence section and nowhere else, so no other line names a maintainer.
  const count = (text) => (text.match(/maintain/gi) || []).length;
  assert.equal(count(README), count(section('Licence')));
  for (const m of README.matchAll(/maintain(?:ed by|er is|er:)\s+(\S+)/gi)) assert.equal(m[1].replace(/[.,]$/, ''), '`thodyu`');
  assert.doesNotMatch(README, /[\w.+-]+@[\w-]+\.[\w.-]+/);
});
