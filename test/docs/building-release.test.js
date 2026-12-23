'use strict';

// The building guide's tools section (moved from the README by build issue 199) where the two release workflows touch it (build issue 200). It reads docs/building.md and
// the two workflow files as text. It checks that the paragraph before the tools' list names each workflow
// and each tool that a workflow runs with `node tools/<name>`, so that a tool a workflow uses is not
// called "not part of CI" or "run by hand" in silence, that the check-electron bullet does not call the
// zip hand-downloaded when a workflow fetches it, and that the release bullet does not say that two zips
// of one commit match in every byte but some, which no build on a Windows runner has shown yet, and does not say that the zip holds a demo. It does not judge the building guide's other sentences, and a tool that a
// workflow starts in another way than `node tools/<name>` is not found.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, linesOf } = require('../tools/helpers');

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const WORKFLOWS = ['windows-smoke.yml', 'release.yml'];

// The tools that a workflow runs, from its lines of the form `node tools/<name>`, with no comment line.
function toolsRun(workflowText) {
  const found = linesOf(workflowText).filter((l) => !l.trim().startsWith('#')).flatMap((l) => [...l.matchAll(/\bnode (tools\/[\w-]+)/g)].map((m) => m[1]));
  return [...new Set(found)].sort();
}

// The paragraph that starts "These tools", and the list item that starts with the text, or '' when none.
function paragraph(guide) {
  const lines = linesOf(guide);
  const at = lines.findIndex((l) => l.startsWith('These tools'));
  return at < 0 ? '' : lines[at];
}
function bullet(guide, start) {
  return linesOf(guide).find((l) => l.startsWith(start)) ?? '';
}

function guideProblems(guide, workflows) {
  const out = [];
  const intro = paragraph(guide);
  if (!intro) return ['the building guide has no paragraph that starts "These tools"'];
  if (/not part of CI/.test(intro)) out.push('the paragraph says the tools are not part of CI, and two workflows run them');
  for (const name of WORKFLOWS) if (!intro.includes(name)) out.push(`the paragraph does not name ${name}`);
  const tools = [...new Set(Object.values(workflows).flatMap(toolsRun))].sort();
  if (tools.length === 0) out.push('no tool is found in the workflows, so the check has nothing to hold');
  for (const tool of tools) if (!intro.includes(`\`${tool}\``)) out.push(`the paragraph does not name ${tool}, which a workflow runs`);
  if (/hand-downloaded/.test(bullet(guide, '- `node tools/check-electron'))) out.push('the check-electron bullet says hand-downloaded, and the release workflow fetches the zip by script');
  const release = bullet(guide, '- The workflow `.github/workflows/release.yml`');
  if (!release) out.push('the building guide has no bullet for release.yml');
  if (/same in every byte|differ only|every byte/i.test(release)) out.push('the release bullet says two zips of one commit match in every byte but some, which no build on a Windows runner has shown yet');
  // The reason that two zips differed was the demo's files, named with the time and the machine. No release holds a demo now (build issue 251).
  if (/Court Bundler demo|resets the demo|do not have the same hash|names some files with the time/.test(release)) out.push('the release bullet says the zip holds a demo, that the build resets one, or that two zips differ for the demo files, and no release holds a demo');
  return out;
}

const workflows = () => Object.fromEntries(WORKFLOWS.map((name) => [name, read(`.github/workflows/${name}`)]));

test('the building guide names both release workflows and each tool they run, and claims no more of two zips than was shown', () => {
  assert.deepEqual(guideProblems(read('docs/building.md'), workflows()), []);
});

test('each claim of the building guide check is held by a broken copy of the guide', () => {
  const guide = read('docs/building.md');
  const cases = [
    ['the old words, not part of CI', (r) => r.replace('not part of the `ci` workflow', 'not part of CI'), /not part of CI/],
    ['no mention of release.yml', (r) => r.replace('`release.yml` runs', '`the release` runs'), /does not name release\.yml/],
    ['no mention of windows-smoke.yml', (r) => r.replace('`windows-smoke.yml` runs', '`the smoke` runs'), /does not name windows-smoke\.yml/],
    ['no mention of tools/check-electron', (r) => r.replace('`release.yml` runs `tools/check-electron`', '`release.yml` runs `tools/x`'), /does not name tools\/check-electron/],
    ['no mention of tools/smoke-windows', (r) => r.replace('`tools/smoke-windows`', '`tools/smoke`'), /does not name tools\/smoke-windows/],
    ['a hand-downloaded zip', (r) => r.replace('checks a downloaded `electron', 'checks a hand-downloaded `electron'), /hand-downloaded/],
    ['two zips said to match in every byte but some', (r) => r.replace('The `Court Bundler.exe` inside two zips built from one commit is the same, byte for byte', 'Two zips built from one commit are the same in every byte but a few'), /match in every byte/],
    ['a release bullet that says the build resets the demo', (r) => r.replace('runs `tools/build-portable` to make the app folder', 'resets the demo, runs `tools/build-portable` to make the app folder'), /says the zip holds a demo, that the build resets one/],
    ['a release bullet that says the demo files make two zips differ', (r) => r.replace('The `Court Bundler.exe` inside two zips built from one commit is the same', 'Two zips built from one commit do not have the same hash. The `Court Bundler.exe` inside them is the same'), /says the zip holds a demo/],
    ['a release bullet that names the demo folder in the zip', (r) => r.replace('It installs no Poppler and resets no demo, and the zip holds', 'It installs no Poppler and resets no demo, and the zip holds Court Bundler demo and'), /says the zip holds a demo/],
    ['no paragraph', (r) => r.replace('These tools are', 'The tools are'), /no paragraph/],
  ];
  for (const [what, edit, message] of cases) {
    const broken = edit(guide);
    assert.notEqual(broken, guide, `${what}: the edit changed nothing`);
    const problems = guideProblems(broken, workflows());
    assert.ok(problems.some((p) => message.test(p)), `${what}: ${JSON.stringify(problems)}`);
  }
  const bare = { 'a.yml': '      - run: node tools/x\n' };
  assert.ok(guideProblems(guide, bare).some((p) => /does not name tools\/x/.test(p)), 'a tool that a workflow runs and the building guide leaves out');
  assert.ok(guideProblems(guide, { 'a.yml': '' }).some((p) => /no tool is found/.test(p)));
});
