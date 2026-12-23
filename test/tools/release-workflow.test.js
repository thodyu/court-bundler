'use strict';

// .github/workflows/release.yml (build issue 200), read as text, since the repository has no YAML parser and
// takes no new dependency, as test/tools/windows-smoke-workflow.test.js reads the smoke workflow. The
// rulings it keeps are checked here: when it runs, its jobs and the order they need each other in, that
// each action is pinned by a full SHA with its version in a comment and is one of five first-party
// actions (no third-party release action), that the Electron zip is checked before the build, that the
// zip and its SHA256SUMS.txt are kept as an artefact on a manual run and attached to the release, that
// the attest step runs only on a tag push in a public repository, that the publish job needs the smoke
// job of the same run and fails without its release notes file, and that a write permission is on the
// job that needs it and on no other, and that the first job holds the text of the two refusals of a
// tag push, a repository that is not public and a tag that is not v and package.json's version (rulings
// 12 and 13), with a third for an unset Store identity variable (build issue 254). That a refusal prints one line and
// fails the job is shown by a run on GitHub, not here. Build issue 254 also holds the Store package: the app folder
// is built once and the zip and the MSIX are both made from it, the MSIX is kept as an artefact and attested beside the
// zip, and the publish job does not name it.
//
// The steps that the smoke job and the build job share with windows-smoke.yml are compared with that
// workflow's own, line by line, so each is held in one form. The zip holds no demo (build issue 251): the build job
// installs no Poppler and resets no demo, and the smoke job makes the matter it opens outside the zip, with the
// Poppler that tools/demo-reset needs, as windows-smoke.yml does. Each check is a function of the file's
// text, and each guard in the BROKEN table has a test that gives its check a copy of the text with
// that one guard broken. A guard that is not in the table, or is broken in a way the table does not
// try, is not shown to fail. This test holds no allow-list of every line, as the smoke workflow's
// test does: a line outside the guards here can be added with no change to this file. That the
// workflow runs, that its PowerShell and shell lines do what their names say, that a manual run
// produces the artefact and that GitHub keeps the release's file names are shown by a run on GitHub
// and not here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, linesOf, block } = require('./helpers');

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const text = read('.github/workflows/release.yml');
const smokeText = read('.github/workflows/windows-smoke.yml');

// The jobs of a workflow, each as { name, lines }: the lines under `jobs:` with no blank or comment
// line, split at each line with a two-space indent that ends in a colon.
function jobsOf(t) {
  const jobs = [];
  for (const line of block(t, 'jobs')) {
    const head = /^ {2}(\S[^:]*):$/.exec(line);
    if (head) jobs.push({ name: head[1], lines: [] });
    else if (jobs.length) jobs[jobs.length - 1].lines.push(line);
  }
  return jobs;
}
const jobNamed = (t, name) => jobsOf(t).find((j) => j.name === name);

// The value of a key at a job's own indent (four spaces), or null.
function jobKey(job, key) {
  const found = job.lines.map((l) => new RegExp(`^ {4}${key}: (.*)$`).exec(l)).find(Boolean);
  return found ? found[1] : null;
}

// The lines under a key at the job's own indent, trimmed, up to the next key at that indent.
function jobBlock(job, key) {
  const at = job.lines.indexOf(`    ${key}:`);
  if (at < 0) return null;
  const rest = job.lines.slice(at + 1);
  const end = rest.findIndex((l) => /^ {4}\S/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).map((l) => l.trim());
}

// The job's steps, each as { name, lines } with its lines as written. A step with no `name:` is named by
// the action it uses.
function stepsOf(job) {
  const steps = [];
  for (const line of job.lines) {
    if (/^ {6}- /.test(line)) steps.push({ name: null, lines: [] });
    if (steps.length) steps[steps.length - 1].lines.push(line);
  }
  for (const step of steps) {
    const named = step.lines.map((l) => /^(?: {6}- | {8})name: (.*)$/.exec(l)).find(Boolean);
    const used = step.lines.map((l) => /\buses: ([^@\s]+)@/.exec(l)).find(Boolean);
    step.name = named ? named[1] : used ? used[1] : null;
  }
  return steps;
}
const stepNamed = (job, name) => (job ? stepsOf(job).find((s) => s.name === name) : undefined);
const stepKey = (step, key) => {
  const found = step.lines.map((l) => new RegExp(`^ {8}${key}:(?: (.*))?$`).exec(l)).find(Boolean);
  return found ? (found[1] ?? '') : null;
};
const needsOf = (job) => {
  const value = jobKey(job, 'needs');
  return value === null ? [] : value.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean).sort();
};

const json = (v) => JSON.stringify(v);

// Each check gives a list of problems, empty when the text keeps its ruling.

// Edge case 1: a v* tag push and a manual run, and nothing else, with no input.
const WANT_ON = ['  workflow_dispatch:', '  push:', '    tags: ["v*"]'];
function triggerProblems(t) {
  const on = block(t, 'on');
  return json(on) === json(WANT_ON) ? [] : [`its triggers are ${json(on)}, and should be ${json(WANT_ON)}`];
}

// Edge case 2 and ruling 5: every action is pinned by a full SHA with its version in a comment, is one
// of the five first-party actions below, and is pinned to one SHA wherever the file uses it.
const ACTIONS = ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact', 'actions/download-artifact', 'actions/attest'];
function pinProblems(t) {
  const uses = linesOf(t).filter((l) => /\buses:/.test(l) && !l.trim().startsWith('#'));
  const out = uses.filter((l) => !/uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l)).map((l) => `not pinned by a full SHA with its release in a comment: ${l.trim()}`);
  const pins = new Map();
  for (const l of uses) {
    const found = /uses: ([^@\s]+)@(\S+)/.exec(l);
    if (!found || !ACTIONS.includes(found[1])) out.push(`an action outside the five first-party ones: ${l.trim()}`);
    else pins.set(found[1], new Set([...(pins.get(found[1]) ?? []), found[2]]));
  }
  for (const action of ACTIONS) {
    if (!pins.has(action)) out.push(`it no longer uses ${action}`);
    else if (pins.get(action).size > 1) out.push(`${action} is pinned to ${pins.get(action).size} different SHAs`);
  }
  return out;
}

// A line of the text that is not a comment holds the word.
const holdsWord = (t, word) => linesOf(t).some((l) => !l.trim().startsWith('#') && l.includes(word));

// The jobs, in order, with the runner each needs, the jobs each waits for, and a time limit of at most 30
// minutes. Only publish has a condition of its own at the job. No line of the workflow holds a word that
// lets a job go on after a failure (ruling 2), which is not to say that no other way is shut.
const JOBS = [
  { name: 'build', runner: 'windows-latest', needs: [], condition: null },
  { name: 'smoke', runner: 'windows-latest', needs: ['build'], condition: null },
  { name: 'attest', runner: 'ubuntu-latest', needs: ['smoke'], condition: null },
  { name: 'publish', runner: 'ubuntu-latest', needs: ['attest', 'smoke'], condition: "${{ github.event_name == 'push' }}" },
];
function jobProblems(t) {
  const jobs = jobsOf(t);
  const out = [];
  if (json(jobs.map((j) => j.name)) !== json(JOBS.map((j) => j.name))) out.push(`its jobs are ${json(jobs.map((j) => j.name))}, and should be ${json(JOBS.map((j) => j.name))}`);
  for (const want of JOBS) {
    const job = jobs.find((j) => j.name === want.name);
    if (!job) continue;
    if (jobKey(job, 'runs-on') !== want.runner) out.push(`the ${want.name} job does not run on ${want.runner}`);
    if (json(needsOf(job)) !== json(want.needs)) out.push(`the ${want.name} job needs ${json(needsOf(job))}, and should need ${json(want.needs)}`);
    if (jobKey(job, 'if') !== want.condition) out.push(`the ${want.name} job has the condition ${json(jobKey(job, 'if'))}, and should have ${json(want.condition)}`);
    const limit = jobKey(job, 'timeout-minutes');
    if (!/^\d+$/.test(limit ?? '') || Number(limit) < 1 || Number(limit) > 30) out.push(`the ${want.name} job has the time limit ${json(limit)}, and needs one of 1 to 30 minutes`);
    const pwsh = job.lines.includes('        shell: pwsh');
    if (want.runner === 'windows-latest' && !pwsh) out.push(`the ${want.name} job does not run its steps in pwsh`);
    if (want.runner !== 'windows-latest' && pwsh) out.push(`the ${want.name} job runs its steps in pwsh, which its runner is not for`);
  }
  for (const word of ['continue-on-error', 'failure()', 'cancelled()', '|| true', 'exit 0']) {
    if (holdsWord(t, word)) out.push(`the workflow holds ${word}, which lets a job go on after a failure`);
  }
  return out;
}

// Edge case 8 and ruling 5: the top-level permissions are contents: read, and a write permission is on
// the job that needs it and no other, each as a block of its own and not in one line.
const WRITES = { build: [], smoke: [], attest: ['attestations: write', 'id-token: write'], publish: ['contents: write'] };
function permissionProblems(t) {
  const out = [];
  if (json(block(t, 'permissions')) !== json(['  contents: read'])) out.push(`its top-level permissions are ${json(block(t, 'permissions'))}, and should be contents: read only`);
  for (const job of jobsOf(t)) {
    const want = WRITES[job.name] ?? [];
    const held = jobBlock(job, 'permissions');
    if (json(held ? [...held].sort() : []) !== json(want)) out.push(`the ${job.name} job's permissions are ${json(held)}, and should be ${want.length ? json(want) : 'none of its own'}`);
    const keys = job.lines.filter((l) => /^\s+permissions:/.test(l));
    if (keys.length !== (want.length ? 1 : 0)) out.push(`the ${job.name} job has ${keys.length} permissions keys: ${keys.map((l) => l.trim()).join(' | ')}`);
    const writes = job.lines.map((l) => /^\s+([\w-]+): write(?:-all)?$/.exec(l)).filter(Boolean).map((m) => `${m[1]}: write`).sort();
    if (json(writes) !== json(want)) out.push(`the ${job.name} job has the write permissions ${json(writes)}, and should have ${json(want)}`);
  }
  if (/write-all|read-all/.test(linesOf(t).filter((l) => !l.trim().startsWith('#')).join('\n'))) out.push('the workflow holds write-all or read-all');
  return out;
}

// The steps that refuse a tag push at the start of the first job, each whole as written, so a line
// added, changed or removed is named. Each is held to run on a push only (a manual run is not affected),
// to take its facts from the environment and not from an expression inside the script, and to print one
// ::error:: line that names what is wrong and then exit 1 (a throw would add a trace to the line). The two
// that compare text do it with -cne, since PowerShell's -ne ignores case and a tag is case-sensitive. What PowerShell
// does with an empty or missing VISIBILITY (the comparison is true, so the step refuses) is its own rule,
// which no test here runs, and the first run on GitHub will show it.
const REFUSE_PRIVATE = 'Refuse a tag push in a repository that is not public';
const REFUSE_TAG = 'Refuse a tag that is not v and the package.json version';
// Build issue 254: a release's Store package takes its identity from three repository variables, and a tag push with one
// unset is refused before anything is fetched or built.
const REFUSE_IDENTITY = 'Refuse a tag push with a Store identity variable unset';
const IDENTITY_ENV = [
  '        env:',
  '          MSIX_IDENTITY_NAME: ${{ vars.MSIX_IDENTITY_NAME }}',
  '          MSIX_PUBLISHER: ${{ vars.MSIX_PUBLISHER }}',
  '          MSIX_PUBLISHER_DISPLAY_NAME: ${{ vars.MSIX_PUBLISHER_DISPLAY_NAME }}',
];
const GATE_STEPS = {
  [REFUSE_PRIVATE]: [
    `      - name: ${REFUSE_PRIVATE}`,
    "        if: ${{ github.event_name == 'push' }}",
    '        env:',
    '          VISIBILITY: ${{ github.event.repository.visibility }}',
    '        run: |',
    "          if ($env:VISIBILITY -cne 'public') { Write-Output \"::error::the repository's visibility is '$env:VISIBILITY' and not 'public', so a tag push makes no release, since its zip could not be attested\"; exit 1 }",
  ],
  [REFUSE_TAG]: [
    `      - name: ${REFUSE_TAG}`,
    "        if: ${{ github.event_name == 'push' }}",
    '        run: |',
    '          $version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version',
    '          if ($env:GITHUB_REF_NAME -cne "v$version") { Write-Output "::error::the tag is $env:GITHUB_REF_NAME, and package.json\'s version $version makes the tag v$version"; exit 1 }',
  ],
  [REFUSE_IDENTITY]: [
    `      - name: ${REFUSE_IDENTITY}`,
    "        if: ${{ github.event_name == 'push' }}",
    ...IDENTITY_ENV,
    '        run: |',
    "          $unset = @('MSIX_IDENTITY_NAME', 'MSIX_PUBLISHER', 'MSIX_PUBLISHER_DISPLAY_NAME' | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_)) })",
    "          if ($unset) { Write-Output \"::error::a tag push builds the Store package from repository variables, and these are unset: $($unset -join ', ')\"; exit 1 }",
  ],
};
function gateProblems(t) {
  const job = jobNamed(t, 'build');
  if (!job) return ['it has no build job'];
  const out = [];
  const first = stepsOf(job)[0];
  if (!first || first.name !== REFUSE_PRIVATE) out.push(`the first step of the build job is ${json(first?.name)}, and should be the refusal of a repository that is not public`);
  for (const [name, want] of Object.entries(GATE_STEPS)) {
    const step = stepNamed(job, name);
    if (!step) {
      out.push(`the build job has no step ${name}`);
      continue;
    }
    const at = Array.from({ length: Math.max(step.lines.length, want.length) }, (_, i) => i).find((i) => step.lines[i] !== want[i]);
    if (at !== undefined) out.push(`the step "${name}" differs at line ${at + 1}: it has ${step.lines[at]?.trim() ?? '(nothing)'} where the test has ${want[at]?.trim() ?? '(nothing)'}`);
  }
  return out;
}

// The names of a job's steps, in order. A step that is not named here, or is missing, or is moved, is a
// problem, so a new step in a job is a change to this table.
const STEPS = {
  build: [REFUSE_PRIVATE, 'actions/checkout', REFUSE_TAG, REFUSE_IDENTITY, 'actions/setup-node', 'Install from the lockfile', 'Read the pinned Electron version', 'Fetch Electron and its checksums', "Check Electron's zip against SHASUMS256.txt and the pin", 'Build the app folder', 'Build the zip', 'Build the MSIX', 'Keep the zip and its SHA256SUMS.txt', 'Keep the MSIX'],
  smoke: ['actions/checkout', 'actions/setup-node', 'Install from the lockfile', 'Fetch the zip the build made', 'Check the zip against its SHA256SUMS.txt', 'Extract the zip into a folder outside the checkout', "Install Poppler for the matter's reset", 'Make the matter outside the zip', 'Run the app under net-watch and drive it', "Keep the screenshots and net-watch's summary"],
  attest: ['Fetch the zip the build made', 'Fetch the MSIX the build made', 'Attest the build provenance of the zip and the MSIX'],
  publish: ['actions/checkout', 'Fetch the zip the build made', 'Name the files as GitHub keeps them, and write SHA256SUMS.txt', 'Publish the release with gh'],
};
function stepListProblems(t) {
  const out = [];
  for (const [name, want] of Object.entries(STEPS)) {
    const job = jobNamed(t, name);
    const got = job ? stepsOf(job).map((s) => s.name) : null;
    if (json(got) !== json(want)) out.push(`the ${name} job's steps are ${json(got)}, and should be ${json(want)}`);
  }
  return out;
}

// The steps the build and smoke jobs take from windows-smoke.yml, and which of its steps each is, held
// to the same lines as there, so that a step the two workflows share is one text.
const SHARED = [
  ['build', 'actions/checkout'], ['build', 'actions/setup-node'], ['build', 'Install from the lockfile'], ['build', 'Fetch Electron and its checksums'],
  ['smoke', 'actions/checkout'], ['smoke', 'actions/setup-node'], ['smoke', 'Install from the lockfile'], ['smoke', 'Check the zip against its SHA256SUMS.txt'], ['smoke', 'Extract the zip into a folder outside the checkout'],
  ['smoke', "Install Poppler for the matter's reset"], ['smoke', 'Make the matter outside the zip'], ['smoke', 'Run the app under net-watch and drive it'],
];
function sharedProblems(t) {
  const out = [];
  const smoke = jobNamed(smokeText, 'windows-smoke');
  for (const [jobName, stepName] of SHARED) {
    const mine = stepNamed(jobNamed(t, jobName), stepName);
    const theirs = stepNamed(smoke, stepName);
    if (!theirs) out.push(`windows-smoke.yml has no step ${stepName}`);
    else if (!mine) out.push(`the ${jobName} job has no step ${stepName}`);
    else if (json(mine.lines) !== json(theirs.lines)) out.push(`the ${jobName} job's step ${stepName} is not the line-for-line text of windows-smoke.yml's`);
  }
  // The smoke job's own env holds Poppler's version and hash, as windows-smoke.yml's does. The build job has no env, since
  // it installs no Poppler.
  const env = (job) => (job ? (jobBlock(job, 'env') ?? []).filter((l) => !l.startsWith('#')) : null);
  const wanted = env(smoke).filter((l) => l.startsWith('POPPLER'));
  if (wanted.length !== 2 || json(env(jobNamed(t, 'smoke'))) !== json(wanted)) out.push(`the smoke job's env is ${json(env(jobNamed(t, 'smoke')))}, and should be windows-smoke.yml's two Poppler lines ${json(wanted)}`);
  return out;
}

// Edge cases 3 and 9, and ruling 7: the pin gives the Electron version and is not repeated, the zip is
// checked against SHASUMS256.txt and the pin before the build, the build writes the zip and its sums into
// the folder that the upload keeps, and the upload runs on a manual run as on a tag.
function buildProblems(t) {
  const pin = JSON.parse(read('tools/electron-pin.json'));
  const out = [];
  const job = jobNamed(t, 'build');
  if (!job) return ['it has no build job'];
  const step = (name) => stepNamed(job, name) ?? { name, lines: [] };
  const has = (s, words) => s.lines.some((l) => l.trim() === words);
  if (t.includes(pin.version)) out.push(`it names Electron's version ${pin.version}, which tools/electron-pin.json gives`);
  const readPin = step('Read the pinned Electron version');
  if (!has(readPin, '$pin = Get-Content -Raw -LiteralPath tools/electron-pin.json | ConvertFrom-Json') || !has(readPin, 'Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_ENV -Value "ELECTRON_VERSION=$($pin.version)"')) out.push("it no longer takes Electron's version from tools/electron-pin.json");
  const check = step("Check Electron's zip against SHASUMS256.txt and the pin");
  if (!has(check, "$checked = Join-Path $env:RUNNER_TEMP 'electron-checked.json'")) out.push('the check no longer names the pin file that tools/check-electron writes');
  if (!has(check, 'node tools/check-electron $dir --dest (Join-Path $env:RUNNER_TEMP \'electron-unpacked\') --pin $checked --version $env:ELECTRON_VERSION')) out.push('it no longer checks the zip with tools/check-electron, writing the pin it found to its own file');
  if (!has(check, 'if ($LASTEXITCODE -ne 0) { throw "tools/check-electron refused the Electron zip" }')) out.push('it no longer stops when tools/check-electron refuses the zip');
  if (!has(check, '$found = Get-Content -Raw -LiteralPath $checked | ConvertFrom-Json') || !has(check, '$pinned = Get-Content -Raw -LiteralPath tools/electron-pin.json | ConvertFrom-Json')) out.push('it no longer reads the pin that was found and the pin that is committed, each from its own file');
  const fields = /^foreach \(\$field in ([^)]*)\) \{$/.exec((check.lines.map((l) => l.trim()).find((l) => l.startsWith('foreach ($field in')) ?? ''));
  if (!fields || json(fields[1].split(',').map((s) => s.trim())) !== json(["'version'", "'zipName'", "'zipSha256'", "'electronExeSha256'", "'iconSha256'", "'courtBundlerExeSha256'"])) out.push("it no longer compares the zip's version, name and two hashes, the icon's hash and the hash of Court Bundler.exe with the committed pin");
  if (!has(check, 'if ($found.$field -ne $pinned.$field) { throw "tools/electron-pin.json names $field $($pinned.$field), and the checked zip has $($found.$field)" }')) out.push('it no longer stops when the zip differs from the committed pin');
  if (!has(step('Build the app folder'), 'run: node tools/build-portable --folder-only "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\app"')) out.push('it no longer builds the app folder with tools/build-portable on the Electron folder alone');
  if (!has(step('Build the zip'), 'run: node tools/build-portable --from-folder "$env:RUNNER_TEMP\\app" "$env:RUNNER_TEMP\\dist"')) out.push('it no longer makes the zip from the app folder, into a dist folder');
  // The zip holds no demo (build issue 251): nothing in the build job makes one, installs what makes one needs, or hands one to the build.
  for (const [words, what] of [['demo-reset', 'runs tools/demo-reset'], ['POPPLER', 'names Poppler'], ['Poppler', 'names Poppler'], ['pdftoppm', 'names pdftoppm'], ['\\demo', 'names a demo folder of the runner temp folder']]) {
    const at = job.lines.find((l) => !l.trim().startsWith('#') && l.includes(words));
    if (at) out.push(`the build job ${what}, and the zip holds no demo: ${at.trim()}`);
  }
  const upload = step('Keep the zip and its SHA256SUMS.txt');
  if (!upload.lines.some((l) => l.includes('uses: actions/upload-artifact@'))) out.push('the upload of the zip and its sums no longer uses actions/upload-artifact');
  for (const words of ['name: release-zip', 'path: ${{ runner.temp }}\\dist', 'if-no-files-found: error', 'retention-days: 14']) {
    if (!upload.lines.some((l) => l.trim() === words)) out.push(`the upload of the zip and its sums no longer holds ${words}`);
  }
  if (stepKey(upload, 'if') !== null) out.push(`the upload of the zip and its sums has a condition, ${stepKey(upload, 'if')}, and a manual run must keep the artefact as a tag does`);
  // The order is held by stepListProblems. A signing step fits before the zip.
  if (!/^ {6}# A SignPath step .*$/m.test(t)) out.push('the comment that says where a SignPath step goes is gone');
  return out;
}

// Build issue 254: the Store package is made from the folder the zip is made from. A manual run passes the test values
// written in the step, and any other run passes the repository variables, which tools/build-msix refuses when empty. The
// package is kept as an artefact of its own. The step is held whole.
const MSIX_STEP = [
  '      - name: Build the MSIX',
  ...IDENTITY_ENV,
  '        run: |',
  "          if ($env:GITHUB_EVENT_NAME -ceq 'workflow_dispatch') {",
  "            $env:MSIX_IDENTITY_NAME = 'CourtBundler.TestValue'",
  "            $env:MSIX_PUBLISHER = 'CN=Court Bundler test value'",
  "            $env:MSIX_PUBLISHER_DISPLAY_NAME = 'Court Bundler test value'",
  '          }',
  '          node tools/build-msix "$env:RUNNER_TEMP\\app" "$env:RUNNER_TEMP\\msix" --identity-name "$env:MSIX_IDENTITY_NAME" --publisher "$env:MSIX_PUBLISHER" --publisher-display-name "$env:MSIX_PUBLISHER_DISPLAY_NAME"',
];
const MSIX_UPLOAD = ['name: release-msix', 'path: ${{ runner.temp }}\\msix', 'if-no-files-found: error', 'retention-days: 14'];
function msixProblems(t) {
  const job = jobNamed(t, 'build');
  if (!job) return ['it has no build job'];
  const out = [];
  const made = stepNamed(job, 'Build the MSIX');
  if (!made) out.push('the build job has no step Build the MSIX');
  else {
    const at = Array.from({ length: Math.max(made.lines.length, MSIX_STEP.length) }, (_, i) => i).find((i) => made.lines[i] !== MSIX_STEP[i]);
    if (at !== undefined) out.push(`the step "Build the MSIX" differs at line ${at + 1}: it has ${made.lines[at]?.trim() ?? '(nothing)'} where the test has ${MSIX_STEP[at]?.trim() ?? '(nothing)'}`);
  }
  const upload = stepNamed(job, 'Keep the MSIX');
  if (!upload || !upload.lines.some((l) => l.includes('uses: actions/upload-artifact@'))) out.push('the upload of the MSIX no longer uses actions/upload-artifact');
  for (const words of MSIX_UPLOAD) {
    if (!upload || !upload.lines.some((l) => l.trim() === words)) out.push(`the upload of the MSIX no longer holds ${words}`);
  }
  if (upload && stepKey(upload, 'if') !== null) out.push(`the upload of the MSIX has a condition, ${stepKey(upload, 'if')}, and a manual run must keep it as a tag does`);
  return out;
}

// Build issue 254: nobody can install an unsigned MSIX, so it is never a release asset. No line of the publish job names it.
function releaseAssetProblems(t) {
  const job = jobNamed(t, 'publish');
  if (!job) return ['it has no publish job'];
  return job.lines.filter((l) => !l.trim().startsWith('#') && /msix|appx/i.test(l)).map((l) => `the publish job names the MSIX, which is no release asset: ${l.trim()}`);
}

// Ruling 2: the smoke job runs the zip the build kept, in the same run, and keeps what it saw.
function smokeProblems(t) {
  const out = [];
  const job = jobNamed(t, 'smoke');
  const build = jobNamed(t, 'build');
  if (!job || !build) return ['it has no smoke job or no build job'];
  const download = stepNamed(job, 'Fetch the zip the build made');
  const upload = stepNamed(build, 'Keep the zip and its SHA256SUMS.txt');
  const withKey = (step, key) => (step ? step.lines.map((l) => new RegExp(`^ {10}${key}: (.*)$`).exec(l)).find(Boolean)?.[1] : undefined);
  if (!download || !upload || withKey(download, 'name') === undefined || withKey(download, 'name') !== withKey(upload, 'name')) out.push("the smoke job does not fetch the artefact that the build job keeps, by the same name");
  if (!download || withKey(download, 'path') !== '${{ runner.temp }}\\dist') out.push('the smoke job does not fetch the zip into the dist folder of the runner temp, where the check of its sums reads it');
  const kept = stepNamed(job, "Keep the screenshots and net-watch's summary");
  if (!kept || stepKey(kept, 'if') !== '${{ always() }}' || !kept.lines.some((l) => l.includes('uses: actions/upload-artifact@')) || !kept.lines.includes('          name: release-smoke') || !kept.lines.includes('          path: ${{ runner.temp }}\\smoke')) out.push('the screenshots and the summary are not kept when the run fails');
  return out;
}

// The artefact is fetched by one name in every job that reads it.
function artefactProblems(t) {
  const out = [];
  const name = (job, step) => {
    const s = stepNamed(jobNamed(t, job), step);
    return s ? s.lines.map((l) => /^ {10}name: (.*)$/.exec(l)).find(Boolean)?.[1] : undefined;
  };
  const kept = name('build', 'Keep the zip and its SHA256SUMS.txt');
  for (const job of ['smoke', 'attest', 'publish']) {
    const got = name(job, 'Fetch the zip the build made');
    if (got === undefined || got !== kept) out.push(`the ${job} job fetches the artefact ${json(got)}, and the build job keeps ${json(kept)}`);
  }
  for (const job of ['attest', 'publish']) {
    const s = stepNamed(jobNamed(t, job), 'Fetch the zip the build made');
    if (!s || !s.lines.includes('          path: dist')) out.push(`the ${job} job does not fetch the zip into dist`);
  }
  const msixKept = name('build', 'Keep the MSIX');
  const msixGot = name('attest', 'Fetch the MSIX the build made');
  if (msixGot === undefined || msixGot !== msixKept) out.push(`the attest job fetches the MSIX artefact ${json(msixGot)}, and the build job keeps ${json(msixKept)}`);
  const fetched = stepNamed(jobNamed(t, 'attest'), 'Fetch the MSIX the build made');
  if (!fetched || !fetched.lines.includes('          path: msix')) out.push('the attest job does not fetch the MSIX into msix');
  return out;
}

// Edge case 5 and ruling 3: the attest step is the one use of actions/attest, in the attest job, and runs
// only on a tag push in a public repository. The condition is read as text.
const ATTEST_IF = "${{ github.event_name == 'push' && github.event.repository.visibility == 'public' }}";
function attestProblems(t) {
  const out = [];
  const all = jobsOf(t).flatMap((j) => stepsOf(j).filter((s) => s.lines.some((l) => l.includes('uses: actions/attest@'))).map((s) => ({ job: j.name, step: s })));
  if (all.length !== 1) return [`${all.length} steps use actions/attest, and one should`];
  const [{ job, step }] = all;
  if (job !== 'attest') out.push(`the attest step is in the ${job} job, and should be in the attest job`);
  if (step.name !== 'Attest the build provenance of the zip and the MSIX') out.push(`the attest step is named ${json(step.name)}`);
  if (stepKey(step, 'if') !== ATTEST_IF) out.push(`the attest step's condition is ${json(stepKey(step, 'if'))}, and should be ${json(ATTEST_IF)}`);
  const at = step.lines.indexOf('          subject-path: |');
  const subjects = at < 0 ? [] : step.lines.slice(at + 1).map((l) => l.trim()).filter(Boolean);
  if (json(subjects) !== json(['dist/*.zip', 'msix/*.msix'])) out.push(`the attest step's subjects are ${json(subjects)}, and should be the zip and the MSIX`);
  return out;
}

// Edges 4, 6 and 7, and rulings 2 and 4: the publish job runs only on a tag push, after the smoke and the
// attest jobs, checks the zip against the build's sums, names the files as GitHub keeps them, writes the
// release's SHA256SUMS.txt for the zip, fails when the release notes file is missing before it makes the
// release, and makes the release with gh from that file, with the zip and the sums attached. The two
// scripts are held line for line, so a line added, changed, moved or removed is named.
const NAME_SCRIPT = [
  'set -euo pipefail',
  'shopt -s nullglob',
  '(cd dist && sha256sum --check --strict SHA256SUMS.txt)',
  'zips=(dist/*.zip)',
  'if [ "${#zips[@]}" -ne 1 ]; then',
  'echo "::error::dist holds ${#zips[@]} zips, and the release needs one"',
  'exit 1',
  'fi',
  'asset="$(basename "${zips[0]}")"',
  'asset="${asset// /.}"',
  'if ! [[ "$asset" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then',
  'echo "::error::GitHub would rename the release file $asset"',
  'exit 1',
  'fi',
  'mkdir release',
  'cp "${zips[0]}" "release/$asset"',
  '(cd release && sha256sum "$asset" > SHA256SUMS.txt)',
  'echo "ASSET=$asset" >> "$GITHUB_ENV"',
];
const PUBLISH_SCRIPT = [
  'set -euo pipefail',
  'notes="docs/release-notes/${GITHUB_REF_NAME}.md"',
  'if [ ! -f "$notes" ]; then',
  'echo "::error::$notes is missing, and the release body comes from it"',
  'exit 1',
  'fi',
  'gh release create "$GITHUB_REF_NAME" "release/$ASSET" release/SHA256SUMS.txt --verify-tag --title "Court Bundler ${GITHUB_REF_NAME#v}" --notes-file "$notes"',
];
// The lines of a step's `run: |` block, trimmed, or null when the step has no such block.
function scriptOf(step) {
  const at = step.lines.indexOf('        run: |');
  return at < 0 ? null : step.lines.slice(at + 1).map((l) => l.trim());
}
// Where a script first differs from the wanted lines, as a problem, or nothing.
function scriptProblem(step, want) {
  const got = scriptOf(step);
  if (got === null) return `the step "${step.name}" has no run block`;
  const first = Array.from({ length: Math.max(got.length, want.length) }, (_, i) => i).find((i) => got[i] !== want[i]);
  return first === undefined ? null : `the script of the step "${step.name}" differs at line ${first + 1}: it has ${got[first] ?? '(nothing)'} where the test has ${want[first] ?? '(nothing)'}`;
}
function publishProblems(t) {
  const out = [];
  const job = jobNamed(t, 'publish');
  if (!job) return ['it has no publish job'];
  if (!needsOf(job).includes('smoke')) out.push('the publish job does not need the smoke job of the same run');
  const checkout = stepNamed(job, 'actions/checkout');
  if (!checkout || !checkout.lines.includes('          persist-credentials: false')) out.push('the publish job checks out with a token left in the checkout, or does not check out');
  const nameStep = stepNamed(job, 'Name the files as GitHub keeps them, and write SHA256SUMS.txt');
  const publishStep = stepNamed(job, 'Publish the release with gh');
  if (!nameStep || !publishStep) return [...out, 'the publish job has no step that names the files, or none that publishes'];
  for (const [step, want] of [[nameStep, NAME_SCRIPT], [publishStep, PUBLISH_SCRIPT]]) {
    const problem = scriptProblem(step, want);
    if (problem) out.push(problem);
  }
  if (stepKey(publishStep, 'env') === null) out.push('the publish step has no env for gh');
  for (const words of ['GH_TOKEN: ${{ github.token }}', 'GH_REPO: ${{ github.repository }}']) {
    if (!publishStep.lines.some((l) => l.trim() === words)) out.push(`the publish step no longer sets ${words}`);
  }
  return out;
}

// Edge case 3: the Electron zip is checked before the app folder is built from it.
function checkOrderProblems(t) {
  const names = stepsOf(jobNamed(t, 'build') ?? { lines: [] }).map((s) => s.name);
  const checkAt = names.indexOf("Check Electron's zip against SHASUMS256.txt and the pin");
  const buildAt = names.indexOf('Build the app folder');
  return checkAt >= 0 && buildAt > checkAt ? [] : ['the Electron zip is not checked before the build'];
}

const SOUND = [triggerProblems, pinProblems, jobProblems, permissionProblems, stepListProblems, gateProblems, sharedProblems, buildProblems, smokeProblems, artefactProblems, attestProblems, publishProblems, checkOrderProblems, msixProblems, releaseAssetProblems];

test('the workflow keeps each of the rulings: its triggers, pins, jobs, permissions, steps, build, smoke, attest and publish', () => {
  for (const check of SOUND) assert.deepEqual(check(text), [], check.name);
});

// An edit of the text, as a function of it. `swap` replaces words that are in the text exactly once,
// `swapAll` each place they are in, and `swapNth` the nth place. All three refuse a text that lacks them.
const count = (t, words) => t.split(words).length - 1;
const swap = (from, to) => (t) => {
  assert.equal(count(t, from), 1, `the words to break are not in the workflow exactly once: ${from}`);
  return t.replace(from, () => to);
};
const swapAll = (from, to) => (t) => {
  assert.ok(count(t, from) >= 1, `the words to break are not in the workflow: ${from}`);
  return t.split(from).join(to);
};
const swapNth = (from, to, n) => (t) => {
  assert.ok(count(t, from) > n, `the words to break are not in the workflow ${n + 1} times: ${from}`);
  const parts = t.split(from);
  return parts.slice(0, n + 1).join(from) + to + parts.slice(n + 1).join(from);
};
// A step cut out of the text, whole, from its first line to the line before the next step or job.
const stepStart = (lines, name) => {
  const at = lines.findIndex((l) => l === `      - name: ${name}`);
  assert.ok(at >= 0, `no step named ${name}`);
  return at;
};
// The index after the step's last line that is not blank: the line before the next step or job, or the end.
const stepEnd = (lines, start) => {
  let end = lines.findIndex((l, i) => i > start && /^( {6}- | {2}\S)/.test(l));
  if (end < 0) end = lines.length;
  while (lines[end - 1] === '') end -= 1;
  return end;
};
function cutStep(t, name) {
  const lines = t.split('\n');
  const start = stepStart(lines, name);
  const end = stepEnd(lines, start);
  return { rest: [...lines.slice(0, start), ...lines.slice(end)], step: lines.slice(start, end) };
}
const moveStepAfter = (name, after) => (t) => {
  const { rest, step } = cutStep(t, name);
  const end = stepEnd(rest, stepStart(rest, after));
  return [...rest.slice(0, end), '', ...step, ...rest.slice(end)].join('\n');
};

// A step of one job moved after another step of the same job.
const moveStepAfterIn = (jobName, name, after) => (t) => {
  const lines = t.split('\n');
  const jobAt = lines.findIndex((l) => l === `  ${jobName}:`);
  assert.ok(jobAt >= 0, `no job named ${jobName}`);
  const head = lines.slice(0, jobAt);
  const rest = lines.slice(jobAt);
  const { rest: without, step } = cutStep(rest.join('\n'), name);
  const end = stepEnd(without, stepStart(without, after));
  return [...head, ...without.slice(0, end), '', ...step, ...without.slice(end)].join('\n');
};

const SHA = (n) => n.repeat(40).slice(0, 40);
const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1';
const UPLOAD_KEPT = 'name: release-zip\n          path: ${{ runner.temp }}\\dist\n          if-no-files-found: error';
const NOTES_CHECK = '          if [ ! -f "$notes" ]; then\n            echo "::error::$notes is missing, and the release body comes from it"\n            exit 1\n          fi\n';

// Each guard, broken once in a copy of the text: the check that must name it, how the text is broken,
// and the words its problem holds. The numbers are the nine edge cases of build issue 200.
const BROKEN = [
  // 1. The triggers.
  ['a push of any branch', triggerProblems, swap('    tags: ["v*"]', '    tags: ["v*"]\n    branches: ["main"]'), /its triggers are/],
  ['a pull request trigger', triggerProblems, swap('    tags: ["v*"]', '    tags: ["v*"]\n  pull_request:'), /its triggers are/],
  ['a schedule', triggerProblems, swap('    tags: ["v*"]', '    tags: ["v*"]\n  schedule:\n    - cron: "0 0 * * 1"'), /its triggers are/],
  ['a release trigger', triggerProblems, swap('    tags: ["v*"]', '    tags: ["v*"]\n  release:\n    types: [published]'), /its triggers are/],
  ['every tag, not v* only', triggerProblems, swap('tags: ["v*"]', 'tags: ["*"]'), /its triggers are/],
  ['no manual run', triggerProblems, swap('  workflow_dispatch:\n', ''), /its triggers are/],
  ['an input on the manual run', triggerProblems, swap('  workflow_dispatch:\n', '  workflow_dispatch:\n    inputs:\n      publish:\n        type: boolean\n'), /its triggers are/],
  // 2. The pins, and no third-party action.
  ['an action by a tag', pinProblems, swap('actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2', 'actions/attest@v4 # v4.2.2'), /not pinned by a full SHA.*attest@v4/],
  ['a command that never fails, after a line of the workflow', jobProblems, swapNth('        run: npm ci --ignore-scripts --omit=optional\n', '        run: npm ci --ignore-scripts --omit=optional || true\n', 0), /holds \|\| true/],
  ['a command that never fails, in the smoke job', jobProblems, swapNth('        run: npm ci --ignore-scripts --omit=optional\n', '        run: npm ci --ignore-scripts --omit=optional || true\n', 1), /holds \|\| true/],
  ['an action with no version comment', pinProblems, swapAll('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2', 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'), /not pinned by a full SHA.*upload-artifact/],
  ['an action with a short SHA', pinProblems, swapAll('actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333', 'actions/download-artifact@9000827'), /not pinned by a full SHA.*download-artifact/],
  ['a third-party release action, pinned', pinProblems, swap('actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2', `softprops/action-gh-release@${SHA('ab')} # v2.0.0`), /an action outside the five first-party ones: .*softprops/],
  ['one action at two pins', pinProblems, swapNth('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', `actions/checkout@${SHA('cd')}`, 0), /actions\/checkout is pinned to 2 different SHAs/],
  ['a reusable workflow used by a job', pinProblems, swap('    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    permissions:\n      contents: write\n', '    uses: someone/x/.github/workflows/y.yml@main\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    permissions:\n      contents: write\n'), /not pinned by a full SHA.*y\.yml/],
  // 3. The Electron zip is checked before the build.
  ['no check of the Electron zip', stepListProblems, swap("- name: Check Electron's zip against SHASUMS256.txt and the pin", "- name: Look at Electron's zip"), /the build job's steps are/],
  ['the check of the Electron zip moved after the build', checkOrderProblems, moveStepAfter("Check Electron's zip against SHASUMS256.txt and the pin", 'Build the zip'), /not checked before the build/],
  ['no stop when tools/check-electron refuses', buildProblems, swap('          if ($LASTEXITCODE -ne 0) { throw "tools/check-electron refused the Electron zip" }\n', ''), /no longer stops when tools\/check-electron refuses/],
  ['the committed pin read from the file that was just written', buildProblems, swap('$pinned = Get-Content -Raw -LiteralPath tools/electron-pin.json', '$pinned = Get-Content -Raw -LiteralPath $checked'), /no longer reads the pin that was found and the pin that is committed/],
  ["the zip's hash left out of the comparison with the pin", buildProblems, swap("'version', 'zipName', 'zipSha256', 'electronExeSha256', 'iconSha256', 'courtBundlerExeSha256'", "'version', 'zipName'"), /no longer compares the zip's version, name and two hashes/],
  // Build issue 233: the runner's own check-electron works out the hash of Court Bundler.exe, so a runner that would make another exe stops here.
  ["the hash of Court Bundler.exe left out of the comparison with the pin", buildProblems, swap(", 'iconSha256', 'courtBundlerExeSha256') {", ') {'), /the icon's hash and the hash of Court Bundler\.exe with the committed pin/],
  ['no stop when the zip differs from the pin', buildProblems, swap('if ($found.$field -ne $pinned.$field) { throw', 'if ($false) { throw'), /no longer stops when the zip differs from the committed pin/],
  ["Electron's version written out in the workflow", buildProblems, swap('ELECTRON_VERSION=$($pin.version)', 'ELECTRON_VERSION=44.5.1'), /names Electron's version 44\.5\.1/],
  ['a check of the zip with another tool', buildProblems, swap('node tools/check-electron $dir', 'node tools/spike $dir'), /no longer checks the zip with tools\/check-electron/],
  ['an app folder built by something else than tools/build-portable', buildProblems, swap('run: node tools/build-portable --folder-only', 'run: node tools/spike --folder-only'), /no longer builds the app folder with tools\/build-portable/],
  ['a zip made by something else than tools/build-portable', buildProblems, swap('run: node tools/build-portable --from-folder', 'run: node tools/spike --from-folder'), /no longer makes the zip from the app folder/],
  ['a zip built from the Electron folder again and not from the app folder', buildProblems, swap('--from-folder "$env:RUNNER_TEMP\\app"', '"$env:RUNNER_TEMP\\electron"'), /no longer makes the zip from the app folder/],
  // 4. SHA256SUMS.txt is written for the zip and attached beside it.
  ['the sums left out of the release', publishProblems, swap(' release/SHA256SUMS.txt --verify-tag', ' --verify-tag'), /script of the step "Publish the release with gh" differs/],
  ['the zip left out of the release', publishProblems, swap(' "release/$ASSET" release/SHA256SUMS.txt', ' release/SHA256SUMS.txt'), /script of the step "Publish the release with gh" differs/],
  ['a release whose tag is not checked to exist', publishProblems, swap(' --verify-tag', ''), /script of the step "Publish the release with gh" differs/],
  ["no SHA256SUMS.txt written for the release's zip", publishProblems, swap('          (cd release && sha256sum "$asset" > SHA256SUMS.txt)\n', ''), /where the test has \(cd release && sha256sum/],
  ["the build's sums not checked against the zip before it is named", publishProblems, swap('          (cd dist && sha256sum --check --strict SHA256SUMS.txt)\n', ''), /where the test has \(cd dist && sha256sum --check --strict/],
  ['the check of the sums that does not refuse a line that is not in the right form', publishProblems, swap('sha256sum --check --strict SHA256SUMS.txt', 'sha256sum --check SHA256SUMS.txt'), /where the test has \(cd dist && sha256sum --check --strict/],
  ['no pattern for an empty list of zips', publishProblems, swap('          shopt -s nullglob\n', ''), /where the test has shopt -s nullglob/],
  ['no refusal of more or fewer than one zip', publishProblems, swap('          if [ "${#zips[@]}" -ne 1 ]; then\n', '          if false; then\n'), /where the test has if \[ "\$\{#zips/],
  ['the name GitHub would change not refused', publishProblems, swap('          if ! [[ "$asset" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then\n', '          if false; then\n'), /where the test has if ! \[\[ "\$asset"/],
  ['the zip not copied under its release name', publishProblems, swap('          cp "${zips[0]}" "release/$asset"\n', ''), /where the test has cp "/],
  ['the name of the zip not handed to the publish step', publishProblems, swap('          echo "ASSET=$asset" >> "$GITHUB_ENV"\n', ''), /it has \(nothing\) where the test has echo "ASSET=/],
  ['a step that names the files and goes on after an error', publishProblems, swapNth('          set -euo pipefail\n', '', 0), /"Name the files as GitHub keeps them, and write SHA256SUMS.txt" differs at line 1/],
  ['a publish step that goes on after an error', publishProblems, swapNth('          set -euo pipefail\n', '', 1), /"Publish the release with gh" differs at line 1/],
  ['a publish job that leaves its token in the checkout', publishProblems, swapNth('persist-credentials: false', 'persist-credentials: true', 2), /checks out with a token left in the checkout/],
  ['a zip kept for 90 days, where the building guide says 14', buildProblems, swapNth('retention-days: 14', 'retention-days: 90', 0), /no longer holds retention-days: 14/],
  ['the artefact kept with the zip only', buildProblems, swap('path: ${{ runner.temp }}\\dist\n          if-no-files-found: error', 'path: ${{ runner.temp }}\\dist\\*.zip\n          if-no-files-found: error'), /upload of the zip and its sums no longer holds path/],
  // 5. The attest step runs only on a tag push in a public repository.
  ['an attest step with no condition', attestProblems, swap(`        if: ${ATTEST_IF}\n`, ''), /the attest step's condition is null/],
  ['an attest step that a manual run reaches', attestProblems, swap("github.event_name == 'push' && ", ''), /the attest step's condition/],
  ['an attest step on a private repository', attestProblems, swap(" && github.event.repository.visibility == 'public'", ''), /the attest step's condition/],
  ['an attest step on a repository that is not private', attestProblems, swap("visibility == 'public'", "visibility != 'private'"), /the attest step's condition/],
  ['an attest step on a repository whose visibility is not public', attestProblems, swap("visibility == 'public'", "visibility == 'internal'"), /the attest step's condition/],
  ['an attest step on any event but a pull request', attestProblems, swapNth("github.event_name == 'push'", "github.event_name != 'pull_request'", 3), /the attest step's condition/],
  ['a second attest step', attestProblems, swap("      - name: Attest the build provenance of the zip and the MSIX\n", "      - name: Attest early\n        uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2\n        with:\n          subject-path: dist/*.zip\n\n      - name: Attest the build provenance of the zip and the MSIX\n"), /2 steps use actions\/attest/],
  ['an attest step with no zip to attest', attestProblems, swap('            dist/*.zip\n', '            dist/SHA256SUMS.txt\n'), /subjects are/],
  ['an attest step that leaves out the MSIX', attestProblems, swap('            msix/*.msix\n', ''), /subjects are \["dist\/\*\.zip"\]/],
  ['an attest step that names one subject in one line', attestProblems, swap('          subject-path: |\n            dist/*.zip\n            msix/*.msix\n', '          subject-path: dist/*.zip\n'), /subjects are \[\]/],
  // 6. The publish job needs the Windows smoke of the same run.
  ['a publish job that does not name the smoke job', publishProblems, swap('needs: [attest, smoke]', 'needs: [attest]'), /does not need the smoke job/],
  ['a publish job that does not wait for the attest job', jobProblems, swap('needs: [attest, smoke]', 'needs: [smoke]'), /the publish job needs/],
  ['an attest job that does not wait for the smoke job', jobProblems, swap('needs: smoke\n', 'needs: build\n'), /the attest job needs/],
  ['a smoke job that does not wait for the build', jobProblems, swap('    needs: build\n', ''), /the smoke job needs/],
  ['a publish job that goes on after a failed smoke', jobProblems, swap("needs: [attest, smoke]\n    if: ${{ github.event_name == 'push' }}", "needs: [attest, smoke]\n    if: ${{ always() && github.event_name == 'push' }}"), /the publish job has the condition/],
  ['a smoke job that may fail', jobProblems, swap('    needs: build\n', '    needs: build\n    continue-on-error: true\n'), /holds continue-on-error/],
  ['a step that may fail', jobProblems, swapNth('        run: npm ci --ignore-scripts --omit=optional\n', '        run: npm ci --ignore-scripts --omit=optional\n        continue-on-error: true\n', 0), /holds continue-on-error/],
  ['a publish job that runs when a job was cancelled', jobProblems, swap("needs: [attest, smoke]\n    if: ${{ github.event_name == 'push' }}", "needs: [attest, smoke]\n    if: ${{ !cancelled() && github.event_name == 'push' }}"), /holds cancelled\(\)/],
  ['a smoke job that runs another zip than the build kept', smokeProblems, swapNth('name: release-zip\n', 'name: another-zip\n', 1), /does not fetch the artefact that the build job keeps/],
  ['a publish job that fetches another artefact', artefactProblems, swapNth('name: release-zip\n', 'name: another-zip\n', 3), /the publish job fetches the artefact "another-zip"/],
  ['an attest job that fetches another artefact', artefactProblems, swapNth('name: release-zip\n', 'name: another-zip\n', 2), /the attest job fetches the artefact "another-zip"/],
  ['a smoke job that fetches the zip into another folder', smokeProblems, swapNth('path: ${{ runner.temp }}\\dist\n', 'path: ${{ runner.temp }}\\elsewhere\n', 1), /does not fetch the zip into the dist folder/],
  ['a smoke job with another name', jobProblems, swap('  smoke:\n', '  checks:\n'), /its jobs are/],
  ['no smoke job', stepListProblems, swap("      - name: Run the app under net-watch and drive it\n", "      - name: Look at the app\n"), /the smoke job's steps are/],
  ['screenshots not kept when the smoke fails', smokeProblems, swap('if: ${{ always() }}', 'if: ${{ success() }}'), /not kept when the run fails/],
  ["a smoke step that is not windows-smoke.yml's", sharedProblems, swap('Expand-Archive -LiteralPath $env:ZIP', 'Expand-Archive -Path $env:ZIP'), /Extract the zip into a folder outside the checkout is not the line-for-line text/],
  ["a check of the zip against its sums that is not windows-smoke.yml's", sharedProblems, swap('if ($actual -ne $expected) { throw', 'if ($false) { throw'), /Check the zip against its SHA256SUMS\.txt is not the line-for-line text/],
  ['a run of the app that is not windows-smoke.yml\'s', sharedProblems, swap('node tools/smoke-windows --exe', 'node tools/smoke-windows --x --exe'), /Run the app under net-watch and drive it is not the line-for-line text/],
  ["a matter that is not windows-smoke.yml's", sharedProblems, swap('node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\other"'), /the smoke job's step Make the matter outside the zip is not the line-for-line text/],
  ["a run of the app that is not given windows-smoke.yml's matter", sharedProblems, swap(' --matter "$env:RUNNER_TEMP\\smoke-root\\matter"', ''), /Run the app under net-watch and drive it is not the line-for-line text/],
  ["a Poppler hash that is not windows-smoke.yml's", sharedProblems, swap('POPPLER_SHA256: "435e', 'POPPLER_SHA256: "535e'), /the smoke job's env is/],
  ["a Poppler install that is not windows-smoke.yml's", sharedProblems, swap('-Filter pdftoppm.exe', '-Filter pdftotext.exe'), /Install Poppler for the matter's reset is not the line-for-line text/],
  ['an install of the lockfile in the smoke job that is not windows-smoke.yml\'s', sharedProblems, swapNth('run: npm ci --ignore-scripts --omit=optional', 'run: npm ci', 1), /the smoke job's step Install from the lockfile is not the line-for-line text/],
  // Build issue 251: the zip holds no demo, so the build job makes none and installs nothing for one.
  ['a demo root handed to the build again', buildProblems, swap('run: node tools/build-portable --folder-only "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\app"', 'run: node tools/build-portable --folder-only "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\demo" "$env:RUNNER_TEMP\\app"'), /no longer builds the app folder with tools\/build-portable on the Electron folder alone/],
  ['a demo reset in the build job', buildProblems, swap('      - name: Build the zip\n', '      - name: Make the matter\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n\n      - name: Build the zip\n'), /the build job runs tools\/demo-reset, and the zip holds no demo/],
  ['a Poppler version in the build job', buildProblems, swap('    runs-on: windows-latest\n    timeout-minutes: 30\n    defaults:\n      run:\n        shell: pwsh\n    steps:\n      # The attest', '    runs-on: windows-latest\n    timeout-minutes: 30\n    defaults:\n      run:\n        shell: pwsh\n    env:\n      POPPLER_VERSION: "25.07.0-0"\n    steps:\n      # The attest'), /the build job names Poppler, and the zip holds no demo: POPPLER_VERSION/],
  ['a Poppler install in the build job', buildProblems, swap('      - name: Read the pinned Electron version\n', '      - name: Get pdftoppm\n        run: winget install oschwartz10612.Poppler\n\n      - name: Read the pinned Electron version\n'), /the build job names Poppler, and the zip holds no demo: run: winget install oschwartz10612\.Poppler/],
  ['a demo folder of the runner temp folder in the build job', buildProblems, swap('      - name: Keep the zip and its SHA256SUMS.txt\n', '      - name: Look\n        run: dir $env:RUNNER_TEMP\\demo\n\n      - name: Keep the zip and its SHA256SUMS.txt\n'), /the build job names a demo folder of the runner temp folder/],
  ['no Poppler install in the smoke job', stepListProblems, swap("      - name: Install Poppler for the matter's reset\n", '      - name: Look for Poppler\n'), /the smoke job's steps are/],
  ['no matter made in the smoke job', stepListProblems, swap('      - name: Make the matter outside the zip\n', '      - name: Look for the matter\n'), /the smoke job's steps are/],
  ['no install of the lockfile in the smoke job', stepListProblems, swapNth('      - name: Install from the lockfile\n        run: npm ci --ignore-scripts --omit=optional\n\n', '', 1), /the smoke job's steps are/],
  ['a matter made after the app has run', stepListProblems, moveStepAfterIn('smoke', 'Make the matter outside the zip', 'Run the app under net-watch and drive it'), /the smoke job's steps are/],
  // 7. The publish step fails when docs/release-notes/<tag>.md is missing.
  ['no check that the release notes exist', publishProblems, swap(NOTES_CHECK, ''), /script of the step "Publish the release with gh" differs/],
  ['a check of the release notes that does not fail', publishProblems, swap('and the release body comes from it"\n            exit 1', 'and the release body comes from it"\n            exit 0'), /script of the step "Publish the release with gh" differs/],
  ['a check of the release notes that ends the step at its message', publishProblems, swap('and the release body comes from it"\n            exit 1', 'and the release body comes from it"; exit 0\n            exit 1'), /script of the step "Publish the release with gh" differs/],
  ["release notes from another file than the tag's", publishProblems, swap('notes="docs/release-notes/${GITHUB_REF_NAME}.md"', 'notes="docs/release-notes/latest.md"'), /script of the step "Publish the release with gh" differs/],
  ['a release made with notes the platform writes', publishProblems, swap('--notes-file "$notes"', '--generate-notes'), /script of the step "Publish the release with gh" differs/],
  ['a release made with notes typed in the command', publishProblems, swap('--notes-file "$notes"', '--notes-file "$notes" --notes "Release"'), /script of the step "Publish the release with gh" differs/],
  ['the check of the release notes after the release is made', publishProblems, (t) => swap(NOTES_CHECK, '')(t).replace(/( {10}gh release create .*\n)/, (made) => made + NOTES_CHECK), /script of the step "Publish the release with gh" differs/],
  ['no checkout for the notes file in the publish job', stepListProblems, swapNth('      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n', '', 2), /the publish job's steps are/],
  ['a publish job that runs on a manual run', jobProblems, swap("\n    if: ${{ github.event_name == 'push' }}\n", '\n'), /the publish job has the condition null/],
  ['a publish job with a condition on another event', jobProblems, swapNth("github.event_name == 'push'", "github.event_name == 'workflow_dispatch'", 4), /the publish job has the condition/],
  ['a release made in a step with no run block', publishProblems, swap('        run: |\n          set -euo pipefail\n          notes=', '        run: true\n          # notes='), /has no run block/],
  ['a publish step with no token for gh', publishProblems, swap('          GH_TOKEN: ${{ github.token }}\n', ''), /no longer sets GH_TOKEN/],
  // Build issue 254. A tag push with a Store identity variable unset fails the first job, with one line, and only a tag push.
  ['no refusal of an unset identity variable', stepListProblems, swap(`- name: ${REFUSE_IDENTITY}`, '- name: Look at the variables'), /the build job's steps are/],
  ['the refusal of an unset identity variable moved after the package is built', stepListProblems, moveStepAfter(REFUSE_IDENTITY, 'Build the MSIX'), /the build job's steps are/],
  ['the identity refusal that a manual run meets too', gateProblems, swapNth("        if: ${{ github.event_name == 'push' }}\n        env:\n", '        env:\n', 1), /differs at line 2/],
  ['an identity refusal that reads a secret for a variable', gateProblems, swapNth('MSIX_PUBLISHER: ${{ vars.MSIX_PUBLISHER }}', 'MSIX_PUBLISHER: ${{ secrets.MSIX_PUBLISHER }}', 0), /differs at line 5/],
  ['an identity refusal that looks at two of the three variables', gateProblems, swap("'MSIX_PUBLISHER', 'MSIX_PUBLISHER_DISPLAY_NAME' |", "'MSIX_PUBLISHER' |"), /differs at line 8/],
  ['an identity refusal that lets a blank variable pass', gateProblems, swap('[string]::IsNullOrWhiteSpace', '[string]::IsNullOrEmpty'), /differs at line 8/],
  ['an identity refusal that prints its error and goes on', gateProblems, swapNth('"; exit 1 }', '" }', 2), /differs at line 9/],
  // Build issue 254. The package is made from the app folder, with test values on a manual run alone.
  ['the test values on a tag push', msixProblems, swap("-ceq 'workflow_dispatch'", "-cne 'workflow_dispatch'"), /the step "Build the MSIX" differs/],
  ['the test values on every run', msixProblems, swap("if ($env:GITHUB_EVENT_NAME -ceq 'workflow_dispatch') {", 'if ($true) {'), /the step "Build the MSIX" differs/],
  ['a package built from another folder than the zip', msixProblems, swap('node tools/build-msix "$env:RUNNER_TEMP\\app"', 'node tools/build-msix "$env:RUNNER_TEMP\\other"'), /the step "Build the MSIX" differs/],
  ['an identity value written into the command', msixProblems, swap('--publisher "$env:MSIX_PUBLISHER"', '--publisher "CN=Someone"'), /the step "Build the MSIX" differs/],
  ['no upload of the MSIX', stepListProblems, swap('- name: Keep the MSIX', '- name: Leave the MSIX'), /the build job's steps are/],
  ['an upload of the MSIX only for a tag push', msixProblems, swap('      - name: Keep the MSIX\n', "      - name: Keep the MSIX\n        if: ${{ github.event_name == 'push' }}\n"), /the upload of the MSIX has a condition/],
  ['an upload that is not an error when the MSIX is missing', msixProblems, swap('path: ${{ runner.temp }}\\msix\n          if-no-files-found: error', 'path: ${{ runner.temp }}\\msix\n          if-no-files-found: warn'), /no longer holds if-no-files-found: error/],
  ['an attest job that fetches the zip artefact as the MSIX', artefactProblems, swap('name: release-msix\n          path: msix', 'name: release-zip\n          path: msix'), /the attest job fetches the MSIX artefact/],
  ['an MSIX attached to the release', releaseAssetProblems, swap('gh release create "$GITHUB_REF_NAME" "release/$ASSET"', 'gh release create "$GITHUB_REF_NAME" msix/*.msix "release/$ASSET"'), /names the MSIX/],
  // Ruling 12. A tag push in a repository that is not public fails the first job, with one line.
  ['no refusal of a tag push in a repository that is not public', stepListProblems, swap(`- name: ${REFUSE_PRIVATE}`, '- name: Look at the repository'), /the build job's steps are/],
  ['the refusal of a private repository moved after the build', stepListProblems, moveStepAfter(REFUSE_PRIVATE, 'Build the zip'), /the build job's steps are/],
  ['the refusal of a private repository that a manual run meets too', gateProblems, swapNth("        if: ${{ github.event_name == 'push' }}\n        env:\n", '        env:\n', 0), /differs at line 2/],
  ['a refusal that lets a private repository pass', gateProblems, swap("-cne 'public'", "-cne 'private'"), /differs at line 6/],
  ['a refusal that lets an internal repository pass', gateProblems, swap("-cne 'public'", "-ceq 'private'"), /differs at line 6/],
  ['a refusal that reads Public as public', gateProblems, swap("$env:VISIBILITY -cne 'public'", "$env:VISIBILITY -ne 'public'"), /differs at line 6/],
  ['a refusal that prints its error and goes on', gateProblems, swapNth('"; exit 1 }', '" }', 0), /differs at line 6/],
  ['a refusal that throws, which adds a trace to its one line', gateProblems, swap('{ Write-Output "::error::the repository\'s visibility', '{ throw "the repository\'s visibility'), /differs at line 6/],
  ['a refusal that prints no ::error:: mark', gateProblems, swap('Write-Output "::error::the repository', 'Write-Output "the repository'), /differs at line 6/],
  ['a refusal whose line does not say what is wrong', gateProblems, swap("the repository's visibility is '$env:VISIBILITY' and not 'public', so a tag push makes no release, since its zip could not be attested", 'stop'), /differs at line 6/],
  ['a refusal that reads the visibility from the event in the script', gateProblems, swap("if ($env:VISIBILITY -cne 'public')", "if ('${{ github.event.repository.visibility }}' -cne 'public')"), /differs at line 6/],
  ['a refusal that reads another visibility', gateProblems, swap('VISIBILITY: ${{ github.event.repository.visibility }}', 'VISIBILITY: ${{ github.repository_visibility }}'), /differs at line 4/],
  ['a refusal that is not the first step', gateProblems, moveStepAfter(REFUSE_PRIVATE, 'Install from the lockfile'), /the first step of the build job is/],
  // Ruling 13. A tag push whose tag is not v and package.json's version fails the first job, naming both.
  ['no refusal of a tag that is not the version', stepListProblems, swap(`- name: ${REFUSE_TAG}`, '- name: Look at the tag'), /the build job's steps are/],
  ['the refusal of a tag moved after the install', stepListProblems, moveStepAfter(REFUSE_TAG, 'Install from the lockfile'), /the build job's steps are/],
  ['the refusal of a tag that a manual run meets too', gateProblems, swapNth("        if: ${{ github.event_name == 'push' }}\n        run: |\n          $version", '        run: |\n          $version', 0), /differs at line 2/],
  ['a tag compared without its v', gateProblems, swap('-cne "v$version"', '-cne "$version"'), /differs at line 5/],
  ['a tag compared with the case ignored', gateProblems, swap('$env:GITHUB_REF_NAME -cne', '$env:GITHUB_REF_NAME -ne'), /differs at line 5/],
  ['a tag compared with a version written in the workflow', gateProblems, swap('$version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version', "$version = '0.1.0'"), /differs at line 4/],
  ['a version read from another package.json', gateProblems, swap('-LiteralPath package.json | ConvertFrom-Json).version', '-LiteralPath engine/package.json | ConvertFrom-Json).version'), /differs at line 4/],
  ['a tag refusal that prints its error and goes on', gateProblems, swapNth('"; exit 1 }', '" }', 1), /differs at line 5/],
  ['a tag refusal that throws, which adds a trace to its one line', gateProblems, swap('{ Write-Output "::error::the tag is', '{ throw "the tag is'), /differs at line 5/],
  ['a tag refusal that prints no ::error:: mark', gateProblems, swap('Write-Output "::error::the tag is', 'Write-Output "the tag is'), /differs at line 5/],
  ['a tag refusal that names the tag only', gateProblems, swap(", and package.json's version $version makes the tag v$version", ''), /differs at line 5/],
  ['a tag refusal that names the version only', gateProblems, swap('::error::the tag is $env:GITHUB_REF_NAME, and package.json', '::error::package.json'), /differs at line 5/],
  // 8. Write permissions are on the jobs that need them, and on no other.
  ['contents: write on the build job', permissionProblems, swap('    timeout-minutes: 30\n    defaults:\n      run:\n        shell: pwsh\n    steps:\n      # The attest', '    timeout-minutes: 30\n    permissions:\n      contents: write\n    defaults:\n      run:\n        shell: pwsh\n    steps:\n      # The attest'), /the build job's permissions are/],
  ['contents: write at the top', permissionProblems, swap('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n'), /its top-level permissions are/],
  ['write-all at the top', permissionProblems, swap('permissions:\n  contents: read\n', 'permissions: write-all\n'), /its top-level permissions are/],
  ['id-token: write on the publish job', permissionProblems, swap('      contents: write\n', '      contents: write\n      id-token: write\n'), /the publish job's permissions are/],
  ['contents: write on the attest job', permissionProblems, swap('      attestations: write\n', '      attestations: write\n      contents: write\n'), /the attest job's permissions are/],
  ['packages: write on the attest job', permissionProblems, swap('      attestations: write\n', '      attestations: write\n      packages: write\n'), /the attest job has the write permissions/],
  ['attestations: write on the smoke job', permissionProblems, swap('    needs: build\n', '    needs: build\n    permissions:\n      attestations: write\n'), /the smoke job's permissions are/],
  ['permissions of the publish job in one line', permissionProblems, swap('    permissions:\n      contents: write\n', '    permissions: write-all\n'), /the publish job's permissions are/],
  ['a publish job that reads only', permissionProblems, swap('      contents: write\n', '      contents: read\n'), /the publish job's permissions are/],
  ['no id-token on the attest job', permissionProblems, swap('      id-token: write\n', ''), /the attest job's permissions are/],
  ['a permissions key under a step', permissionProblems, swapNth('        with:\n          node-version: 24\n\n      - name: Install from the lockfile\n', '        permissions: write-all\n        with:\n          node-version: 24\n\n      - name: Install from the lockfile\n', 0), /the build job has 1 permissions keys/],
  ['a permissions key under a step of the smoke job', permissionProblems, swapNth('        with:\n          node-version: 24\n\n      - name: Install from the lockfile\n', '        permissions: write-all\n        with:\n          node-version: 24\n\n      - name: Install from the lockfile\n', 1), /the smoke job has 1 permissions keys/],
  // 9. A manual run keeps the zip and SHA256SUMS.txt as an artefact.
  ['an upload only for a tag push', buildProblems, swap('      - name: Keep the zip and its SHA256SUMS.txt\n', "      - name: Keep the zip and its SHA256SUMS.txt\n        if: ${{ github.event_name == 'push' }}\n"), /the upload of the zip and its sums has a condition/],
  ['a build job that runs only on a tag', jobProblems, swap('  build:\n    name: build\n', "  build:\n    name: build\n    if: ${{ github.event_name == 'push' }}\n"), /the build job has the condition/],
  ['no upload of the zip', stepListProblems, swap('- name: Keep the zip and its SHA256SUMS.txt', '- name: Leave the zip'), /the build job's steps are/],
  ['an upload of another folder than the one the build writes', buildProblems, swap(UPLOAD_KEPT, 'name: release-zip\n          path: ${{ runner.temp }}\\electron\n          if-no-files-found: error'), /no longer holds path/],
  ['an upload that is not an error when the zip is missing', buildProblems, swap(UPLOAD_KEPT, 'name: release-zip\n          path: ${{ runner.temp }}\\dist\n          if-no-files-found: warn'), /no longer holds if-no-files-found: error/],
  // Ruling 7, the limits and the runners.
  ['no comment for a signing step', buildProblems, swap('      # A SignPath step ', '      # A step '), /the comment that says where a SignPath step goes is gone/],
  ['a limit of 45 minutes', jobProblems, swapNth('timeout-minutes: 30', 'timeout-minutes: 45', 0), /the build job has the time limit "45"/],
  ['no time limit on the publish job', jobProblems, swap('    timeout-minutes: 10\n    permissions:\n      contents: write\n', '    permissions:\n      contents: write\n'), /the publish job has the time limit null/],
  ['a build job that is not on Windows', jobProblems, swapNth('runs-on: windows-latest', 'runs-on: ubuntu-latest', 0), /the build job does not run on windows-latest/],
  ['a publish job on Windows', jobProblems, swap('runs-on: ubuntu-latest\n    timeout-minutes: 10\n    permissions:\n      contents: write', 'runs-on: windows-latest\n    timeout-minutes: 10\n    permissions:\n      contents: write'), /the publish job does not run on ubuntu-latest/],
  ['a new job', jobProblems, (t) => `${t}\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`, /its jobs are/],
  ['a step added to the publish job', stepListProblems, swap("      - name: Publish the release with gh\n", "      - name: Tell someone\n        run: echo hi\n\n      - name: Publish the release with gh\n"), /the publish job's steps are/],
];

test('each guard of the workflow, broken once in a copy of its text, is named by its own check', () => {
  for (const [what, check, edit, message] of BROKEN) {
    const broken = edit(text);
    assert.notEqual(broken, text, `${what}: the edit changed nothing`);
    const problems = check(broken);
    assert.ok(problems.length > 0, `${what}: ${check.name} found nothing`);
    assert.ok(problems.some((p) => message.test(p)), `${what}: ${check.name} gave ${json(problems)}`);
  }
});

test('the workflow builds the Store package of build issue 254 from the folder of the zip and attests it and never publishes it', () => {
  for (const check of [stepListProblems, gateProblems, buildProblems, artefactProblems, attestProblems, msixProblems, releaseAssetProblems]) assert.deepEqual(check(text), [], check.name);
});

test('a comment at the left edge does not end a block of the workflow', () => {
  assert.deepEqual(block('jobs:\n  a:\n# a note\n    b: 1\n\nname: x\n', 'jobs'), ['  a:', '    b: 1']);
  assert.deepEqual(block('', 'jobs'), []);
});

test('an empty text is refused by each check, not passed', () => {
  for (const check of SOUND) assert.ok(check('').length > 0, check.name);
});
