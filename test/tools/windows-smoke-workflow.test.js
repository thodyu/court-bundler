'use strict';

// .github/workflows/windows-smoke.yml (build issue 141), read as text, since the repository has no YAML parser
// and takes no new dependency. The rulings it keeps are checked here: when it runs, its time limit,
// that each action is pinned by a full SHA with its version in a comment, that the red run's input
// is off by default and a tag never sets it, that the only unpackings are the two named in UNPACKS
// (the Poppler zip's and the app zip's Expand-Archive, each in its own step and after the check of its
// zip, build issue 152), and that the file it deletes is one the zip holds and the app needs.
//
// The unpackings are held by an allow-list, ALLOWED (build issue 152). It holds each line of the workflow that is not
// blank or a comment (a line whose text after its indent starts with `#Requires` counts as a line, since
// PowerShell acts on it), in the step the line is in (or before the first step, for the job's own keys)
// and in the order the lines are written. So any such line added, changed, moved to another step, moved
// within its step or removed turns allowListProblems red, whatever command it names. ANY EDIT OF A LINE
// THAT IS NOT BLANK OR A COMMENT NEEDS ALLOWED CHANGED IN THE SAME COMMIT. The allow-list compares lines
// and does not read what they mean, so changing ALLOWED to fit an edit is the review of that edit.
// What it does not hold: a blank line, and a comment line other than `#Requires`. Such a line is not YAML,
// and in a `run:` block it is a PowerShell comment, so it can be added, changed, moved or removed with no
// change to ALLOWED. A step moved whole to another place in the file is held by the step names that
// 'the steps of the workflow are read by name' pins, and not by ALLOWED.
//
// Each check is a function of the file's text, and each guard in the BROKEN table has a test that gives
// its check a copy of the text with that one guard broken. A guard that is not in the table, or is broken
// in a way the table does not try, is not shown to fail. That the workflow runs, and that the job goes
// red with the input on, is shown on GitHub and not here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, linesOf, block } = require('./helpers');
const { APP_FILES, zipName } = require('../../tools/lib/portable');

const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const WORKFLOW = '.github/workflows/windows-smoke.yml';
const text = read(WORKFLOW);

// Each check gives a list of problems, empty when the text keeps its ruling.
function triggerProblems(t) {
  const on = block(t, 'on');
  const out = [];
  const triggers = on.filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim().replace(/:.*$/, ''));
  if (JSON.stringify(triggers) !== JSON.stringify(['workflow_dispatch', 'push'])) out.push(`it runs on ${JSON.stringify(triggers)}, and should run on workflow_dispatch and push only`);
  const push = on.slice(on.findIndex((l) => l.trim() === 'push:') + 1).map((l) => l.trim());
  if (JSON.stringify(push) !== JSON.stringify(['tags: ["v*"]'])) out.push(`its push holds ${JSON.stringify(push)}, and should hold tags: ["v*"] only`);
  return out;
}

// The job's own limit is a key at the job's indent (4 spaces), which a step's limit is not.
function limitProblems(t) {
  const limits = [...t.matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map((m) => Number(m[1]));
  const out = [];
  if (limits.length !== 1) out.push(`it has ${limits.length} time limits at the job's own indent, and the job needs one`);
  else if (limits[0] < 1 || limits[0] > 30) out.push(`its time limit is ${limits[0]} minutes, over the 30 the ruling allows`);
  if (!/^ {4}runs-on: windows-latest$/m.test(t)) out.push('the job does not run on windows-latest');
  if (JSON.stringify(block(t, 'permissions')) !== JSON.stringify(['  contents: read'])) out.push('its permissions are not contents: read only');
  // A permissions key under the job overrides the top-level one on GitHub.
  const lower = linesOf(t).filter((l) => /^\s+permissions:/.test(l) && !l.trim().startsWith('#'));
  if (lower.length) out.push(`a permissions key below the top level: ${lower.map((l) => l.trim()).join(' | ')}`);
  return out;
}

function pinProblems(t) {
  const uses = linesOf(t).filter((l) => /\buses:/.test(l) && !l.trim().startsWith('#'));
  const out = uses.filter((l) => !/uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l)).map((l) => `not pinned by a full SHA with its release in a comment: ${l.trim()}`);
  if (uses.length < 3) out.push(`it uses ${uses.length} actions, and the build needs three`);
  return out;
}

function inputProblems(t) {
  const on = block(t, 'on');
  const inputs = on.slice(on.findIndex((l) => l.trim() === 'inputs:') + 1, on.findIndex((l) => l.trim() === 'push:'));
  const out = [];
  const names = inputs.filter((l) => /^ {6}\S/.test(l)).map((l) => l.trim());
  if (JSON.stringify(names) !== JSON.stringify(['break_the_copy:'])) out.push(`its inputs are ${JSON.stringify(names)}, and should be break_the_copy only`);
  if (!inputs.some((l) => l.trim() === 'type: boolean')) out.push('break_the_copy is not a boolean');
  if (!inputs.some((l) => l.trim() === 'default: false')) out.push('break_the_copy is not off by default');
  const readers = [...t.matchAll(/inputs\.break_the_copy/g)].length;
  if (readers !== 1) out.push(`${readers} places read break_the_copy, and one step should`);
  if (!t.includes("if: ${{ github.event_name == 'workflow_dispatch' && inputs.break_the_copy }}")) out.push('the break step does not run only for a hand run with the input on');
  return out;
}

// The file the break step deletes, as a path in the zip from its root, or null.
function deletedFile(t) {
  const found = /Remove-Item -LiteralPath \(Join-Path \$env:RUNNER_TEMP '([^']+)'\)/.exec(t);
  return found ? found[1].replace(/\\/g, '/') : null;
}

function buildProblems(t) {
  const pin = JSON.parse(read('tools/electron-pin.json'));
  const out = [];
  const wanted = [
    [`ELECTRON_VERSION: "${pin.version}"`, "fetches the pinned version of Electron, from tools/electron-pin.json"],
    ['node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'makes the matter with tools/demo-reset'],
    ['node tools/build-portable "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\dist"', 'builds with tools/build-portable on the Electron folder and the output folder, with no demo root'],
    ['electron-v$env:ELECTRON_VERSION-win32-x64.zip', "fetches Electron's zip"],
    ["'SHASUMS256.txt'", "fetches Electron's SHASUMS256.txt"],
    ['node tools/smoke-windows --exe "$env:RUNNER_TEMP\\unzipped\\Court Bundler.exe"', 'runs the driver on the extracted exe'],
    ['--matter "$env:RUNNER_TEMP\\smoke-root\\matter"', 'gives the driver the matter that tools/demo-reset made, in a folder of the runner temp'],
    ["Join-Path $env:RUNNER_TEMP 'unzipped'", 'extracts into a folder of the runner temp, outside the checkout'],
    ['if ($actual -ne $expected) { throw', 'checks the zip against its SHA256SUMS.txt'],
    ['if ($actual -ne $env:POPPLER_SHA256) { throw', 'checks the Poppler zip against its SHA-256'],
    ['if (-not $held) { throw', 'refuses a SHA256SUMS.txt that is not one line for the zip'],
    ['-Recurse -Filter pdftoppm.exe', 'looks in the Poppler zip for pdftoppm.exe, the program tools/demo-reset runs'],
    ['if (-not $bin) { throw', "refuses a Poppler zip with no pdftoppm.exe"],
    ['Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin', "puts Poppler's folder on the PATH of the later steps"],
    ['Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_ENV -Value "ZIP=$zip"', 'hands the checked zip to the later steps'],
  ];
  for (const [words, what] of wanted) if (!t.includes(words)) out.push(`it no longer ${what}`);
  const names = ['Build the zip as the release does', 'Check the zip against its SHA256SUMS.txt', 'Extract the zip into a folder outside the checkout', 'Break the copy, so the job must fail', "Install Poppler for the matter's reset", 'Make the matter outside the zip', 'Run the app under net-watch and drive it'];
  const at = names.map((name) => t.indexOf(`- name: ${name}`));
  if (!at.every((a, i) => a > 0 && (i === 0 || a > at[i - 1]))) out.push(`the steps are missing or out of order: ${at}`);
  if (t.includes('GITHUB_WORKSPACE')) out.push('it names the checkout as a place to extract into');
  const kept = t.slice(t.indexOf('- name: Keep the screenshots'));
  if (!(kept.includes('if: ${{ always() }}') && kept.includes('actions/upload-artifact@') && kept.includes('path: ${{ runner.temp }}\\smoke'))) out.push('the screenshots and the summary are not kept when the run fails');
  return out;
}

// Build issue 251: the zip holds no demo, so the matter the smoke test opens is made outside it. tools/demo-reset makes it in a
// folder of the runner's temp folder, and tools/smoke-windows is given that same folder as --matter. The build is given the Electron
// folder and the output folder and no demo root, and the run is given the zip's folder only as --exe, never as the matter.
function matterProblems(t) {
  const out = [];
  const made = [...t.matchAll(/node tools\/demo-reset "([^"]*)"/g)].map((m) => m[1]);
  const given = [...t.matchAll(/--matter "([^"]*)"/g)].map((m) => m[1]);
  if (made.length !== 1) out.push(`${made.length} runs of tools/demo-reset, and the job needs one`);
  if (given.length !== 1) out.push(`${given.length} runs of tools/smoke-windows give a --matter, and the job needs one`);
  if (made.length === 1 && given.length === 1 && made[0] !== given[0]) out.push(`tools/demo-reset makes ${made[0]}, and tools/smoke-windows opens ${given[0]}`);
  for (const folder of [...made, ...given]) {
    if (!/^\$env:RUNNER_TEMP\\[^\\]+\\matter$/.test(folder)) out.push(`the matter folder ${folder} is not a matter in a folder of the runner's temp folder`);
    if (/^\$env:RUNNER_TEMP\\(unzipped|dist|electron|smoke)\\/.test(folder)) out.push(`the matter folder ${folder} is inside the zip's folder, the build's or the run's`);
  }
  const builds = [...t.matchAll(/node tools\/build-portable (.*)$/gm)].map((m) => m[1]);
  if (builds.length !== 1 || !/^"[^"]*" "[^"]*"$/.test(builds[0])) out.push(`tools/build-portable is run ${builds.length} times, and with the arguments ${JSON.stringify(builds)}, where it takes the Electron folder and the output folder`);
  if (/RUNNER_TEMP\\demo\b/.test(t)) out.push('a folder named demo of the runner temp folder is still named');
  return out;
}

// The pattern the job reads SHA256SUMS.txt's one line with, as tools/lib/portable.js writes the
// line (build-portable.test.js holds the writer to this form): the zip's SHA-256, two spaces and
// the zip's name. PowerShell's -match ignores case, and the pattern here is made so too.
function sumsProblems(t) {
  const found = /\$held = \$lines\.Count -eq 1 -and \$lines\[0\] -match '([^']+)'/.exec(t);
  if (!found) return ['the job no longer reads SHA256SUMS.txt as one line matched against one pattern'];
  const pattern = new RegExp(found[1], 'i');
  const sha = 'a1'.repeat(32);
  const line = `${sha}  ${zipName('1.2.3')}`;
  const out = [];
  const taken = pattern.exec(line);
  if (!taken || taken[1] !== sha || taken[2] !== zipName('1.2.3')) out.push(`the pattern for the sums line does not read ${JSON.stringify(line)}, which is the form tools/lib/portable.js writes`);
  const refused = [
    ['a hash one digit short', `${sha.slice(1)}  ${zipName('1.2.3')}`],
    ['a hash one digit long', `${sha}0  ${zipName('1.2.3')}`],
    ['a hash that is not hex', `${'g'.repeat(64)}  ${zipName('1.2.3')}`],
    ['one space between the hash and the name', `${sha} ${zipName('1.2.3')}`],
    ['three spaces between the hash and the name', `${sha}   ${zipName('1.2.3')}`],
    ['another zip', `${sha}  Other 1.2.3 Windows.zip`],
    ['a name with a tail', `${line}.exe`],
    ['a name with a head', `x${line}`],
    ['a name with no version', `${sha}  Court Bundler Windows.zip`],
    ['no name', `${sha}  `],
    ['an empty line', ''],
  ];
  for (const [what, bad] of refused) if (pattern.test(bad)) out.push(`the pattern for the sums line takes ${what}: ${JSON.stringify(bad)}`);
  return out;
}

// The text split at each line that starts a step (`      - `, 6 spaces, wherever in the file), as a
// list of { name, lines, source }. The first part is named BEFORE_THE_STEPS and holds the lines before the
// first step (the job's own keys), and each later part is one step. A step with no `name:` is named by its
// place. `source` holds each line as it is written, and `lines` the same trimmed, and a blank line or a
// comment is left out of both, so a check of the lines reads the whole text of a step in whatever form
// its YAML is written: a block, a next-line value, a flow mapping, an `env:` or a `shell:` value. A
// leading `- ` or `run: ` is taken off a line of `lines`, so that `run: <command>` and a block's command
// read the same. A line that starts with `#Requires`, in any case, is not a comment here: PowerShell acts
// on it (it loads a module, or stops the script), so it is kept like any other line.
const BEFORE_THE_STEPS = '(before the first step)';
const isComment = (raw) => raw.trim().startsWith('#') && !/^#requires\b/i.test(raw.trim());
function partsOf(t) {
  const parts = [{ name: BEFORE_THE_STEPS, lines: [], source: [] }];
  for (const raw of linesOf(t)) {
    const start = /^ {6}- (?:name: (.*))?/.exec(raw);
    if (start) parts.push({ name: start[1] === undefined ? `step ${parts.length}` : start[1], lines: [], source: [] });
    if (raw.trim() === '' || isComment(raw)) continue;
    const line = raw.trim().replace(/^- /, '').replace(/^run:\s*/, '');
    // A line that is only `run:` has no command of its own, and is kept in `source` alone.
    if (line !== '') parts[parts.length - 1].lines.push(line);
    parts[parts.length - 1].source.push(raw);
  }
  return parts;
}
const stepsOf = (t) => partsOf(t).slice(1);

// Every line of the workflow that is not blank or a comment (a `#Requires` line counts as a line), by the
// step it is in (BEFORE_THE_STEPS for the job's own keys), in the order it is written, each as it is
// written, with its indent. This is the whole of the workflow as it is today (build issue 152), but for its blank
// lines and other comments. It names no command and holds no list of names, so a line that is not here is
// refused whatever it is: a new command, a changed one, one moved to another step or within its step, a
// new step or a new job. The two unpackings in it are the ones UNPACKS names. Change this table in the
// same commit as the workflow.
const ALLOWED = [
  [BEFORE_THE_STEPS, [
    'name: windows-smoke',
    'on:',
    '  workflow_dispatch:',
    '    inputs:',
    '      break_the_copy:',
    '        description: "Delete resources/app/app/renderer/views.js from the extracted folder before the app starts, so the job must fail"',
    '        type: boolean',
    '        default: false',
    '  push:',
    '    tags: ["v*"]',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  windows-smoke:',
    '    name: windows-smoke',
    '    runs-on: windows-latest',
    '    timeout-minutes: 30',
    '    defaults:',
    '      run:',
    '        shell: pwsh',
    '    env:',
    '      ELECTRON_VERSION: "44.5.1"',
    '      POPPLER_VERSION: "25.07.0-0"',
    '      POPPLER_SHA256: "435e6265738470b7ae6498b8a298a4025bacb9349656207ef54d0f069687ce57"',
    '    steps:',
  ]],
  ['step 1', [
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    '        with:',
    '          persist-credentials: false',
  ]],
  ['step 2', [
    '      - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0',
    '        with:',
    '          node-version: 24',
  ]],
  ['Install from the lockfile', [
    '      - name: Install from the lockfile',
    '        run: npm ci --ignore-scripts --omit=optional',
  ]],
  ['Fetch Electron and its checksums', [
    '      - name: Fetch Electron and its checksums',
    '        run: |',
    "          $dir = Join-Path $env:RUNNER_TEMP 'electron'",
    '          New-Item -ItemType Directory -Path $dir | Out-Null',
    '          $base = "https://github.com/electron/electron/releases/download/v$env:ELECTRON_VERSION"',
    "          foreach ($name in @(\"electron-v$env:ELECTRON_VERSION-win32-x64.zip\", 'SHASUMS256.txt')) {",
    '            Invoke-WebRequest -MaximumRetryCount 3 -RetryIntervalSec 5 -Uri "$base/$name" -OutFile (Join-Path $dir $name)',
    '          }',
  ]],
  ['Build the zip as the release does', [
    '      - name: Build the zip as the release does',
    '        run: node tools/build-portable "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\dist"',
  ]],
  ['Check the zip against its SHA256SUMS.txt', [
    '      - name: Check the zip against its SHA256SUMS.txt',
    '        run: |',
    "          $dist = Join-Path $env:RUNNER_TEMP 'dist'",
    "          $lines = @(Get-Content -LiteralPath (Join-Path $dist 'SHA256SUMS.txt'))",
    "          $held = $lines.Count -eq 1 -and $lines[0] -match '^([0-9a-f]{64})  (Court Bundler \\d+\\.\\d+\\.\\d+ Windows\\.zip)$'",
    "          if (-not $held) { throw \"SHA256SUMS.txt does not hold one line for the zip: $($lines -join ' | ')\" }",
    '          $expected = $Matches[1]',
    '          $zip = Join-Path $dist $Matches[2]',
    '          $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()',
    '          if ($actual -ne $expected) { throw "$zip has SHA-256 $actual, and SHA256SUMS.txt names $expected" }',
    '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_ENV -Value "ZIP=$zip"',
  ]],
  ['Extract the zip into a folder outside the checkout', [
    '      - name: Extract the zip into a folder outside the checkout',
    "        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')",
  ]],
  ['Break the copy, so the job must fail', [
    '      - name: Break the copy, so the job must fail',
    "        if: ${{ github.event_name == 'workflow_dispatch' && inputs.break_the_copy }}",
    "        run: Remove-Item -LiteralPath (Join-Path $env:RUNNER_TEMP 'unzipped\\resources\\app\\app\\renderer\\views.js') -ErrorAction Stop",
  ]],
  ["Install Poppler for the matter's reset", [
    "      - name: Install Poppler for the matter's reset",
    '        run: |',
    "          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'",
    '          Invoke-WebRequest -MaximumRetryCount 3 -RetryIntervalSec 5 -Uri "https://github.com/oschwartz10612/poppler-windows/releases/download/v$env:POPPLER_VERSION/Release-$env:POPPLER_VERSION.zip" -OutFile $zip',
    '          $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()',
    '          if ($actual -ne $env:POPPLER_SHA256) { throw "Poppler\'s zip has SHA-256 $actual, and the workflow names $env:POPPLER_SHA256" }',
    "          $dir = Join-Path $env:RUNNER_TEMP 'poppler'",
    '          Expand-Archive -LiteralPath $zip -DestinationPath $dir',
    '          $bin = (Get-ChildItem -LiteralPath $dir -Recurse -Filter pdftoppm.exe | Select-Object -First 1).DirectoryName',
    '          if (-not $bin) { throw "Poppler\'s zip holds no pdftoppm.exe" }',
    '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin',
  ]],
  ['Make the matter outside the zip', [
    '      - name: Make the matter outside the zip',
    '        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"',
  ]],
  ['Run the app under net-watch and drive it', [
    '      - name: Run the app under net-watch and drive it',
    '        run: node tools/smoke-windows --exe "$env:RUNNER_TEMP\\unzipped\\Court Bundler.exe" --out "$env:RUNNER_TEMP\\smoke" --matter "$env:RUNNER_TEMP\\smoke-root\\matter"',
  ]],
  ["Keep the screenshots and net-watch's summary", [
    "      - name: Keep the screenshots and net-watch's summary",
    '        if: ${{ always() }}',
    '        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2',
    '        with:',
    '          name: windows-smoke',
    '          path: ${{ runner.temp }}\\smoke',
    '          if-no-files-found: warn',
    '          retention-days: 14',
  ]],
];

// The text's lines that are not in ALLOWED, and the lines of ALLOWED that are not in the text, each in its
// step: a line is matched to one listing of itself, so a line twice in a step needs two listings. When a
// step has the same lines as its listing but not in the same order, the first line that differs is named.
function allowListProblems(t) {
  const out = [];
  const parts = partsOf(t);
  for (const part of parts) {
    if (parts.findIndex((other) => other.name === part.name) !== parts.indexOf(part)) out.push(`a second step named "${part.name}"`);
    const all = (ALLOWED.find(([name]) => name === part.name) ?? [null, []])[1];
    const listed = [...all];
    const before = out.length;
    for (const line of part.source) {
      const at = listed.indexOf(line);
      if (at < 0) out.push(`a line outside the allow-list, in the step "${part.name}": ${line.trim()}`);
      else listed.splice(at, 1);
    }
    for (const line of listed) out.push(`a line of the allow-list that is not in the step "${part.name}": ${line.trim()}`);
    if (out.length === before) {
      const first = part.source.findIndex((line, i) => line !== all[i]);
      if (first >= 0) out.push(`the lines of the step "${part.name}" are not in the allow-list's order, the first difference at line ${first + 1} of ${all.length}: ${part.source[first].trim()} where the allow-list has ${all[first].trim()}`);
    }
  }
  for (const [name] of ALLOWED) {
    if (!parts.some((part) => part.name === name)) out.push(`the allow-list has a step "${name}" that the workflow does not`);
  }
  return out;
}

// The two unpackings the workflow has, each in its own step, each after the check of the zip it reads.
// `check` is the line that throws when the zip's SHA-256 is not the expected one, and `checkStep` the
// step that holds it. The Electron zip's check is in tools/lib/portable.js and not in this text, and
// build-portable unpacks it there, so the workflow itself has no unpacking of it.
const UNPACKS = [
  {
    zip: 'the Poppler zip',
    step: "Install Poppler for the matter's reset",
    command: 'Expand-Archive -LiteralPath $zip -DestinationPath $dir',
    checkStep: "Install Poppler for the matter's reset",
    check: 'if ($actual -ne $env:POPPLER_SHA256) { throw',
    tooEarly: 'the Poppler step unpacks the zip before it checks its SHA-256',
  },
  {
    zip: 'the app zip',
    step: 'Extract the zip into a folder outside the checkout',
    command: "Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')",
    checkStep: 'Check the zip against its SHA256SUMS.txt',
    check: 'if ($actual -ne $expected) { throw',
    tooEarly: 'the app zip is unpacked before it is checked against SHA256SUMS.txt',
  },
];
// The actions the job uses, none of which unpacks a zip of the job's own (build issue 152).
const ACTIONS = ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact'];

// Each of the two unpackings in UNPACKS is held to its own step, to its one command there, and to coming
// after the check of its zip (in the step, or in an earlier step). That no other unpacking is in the
// workflow is allowListProblems's, which refuses any line not in ALLOWED. An action outside ACTIONS is
// refused here as well, which the allow-list already does for a line that names one.
function unpackProblems(t) {
  const steps = stepsOf(t);
  const out = [];
  for (const u of UNPACKS) {
    const held = steps.filter((s) => s.name === u.step).flatMap((s) => s.lines.filter((l) => l === u.command));
    const unpackAt = steps.findIndex((s) => s.name === u.step);
    const checkAt = steps.findIndex((s) => s.name === u.checkStep && s.lines.some((l) => l.startsWith(u.check)));
    if (unpackAt < 0 || held.length !== 1) out.push(`the step "${u.step}" should hold the one unpacking of ${u.zip}, ${u.command}, and holds ${held.length}`);
    else if (checkAt < 0) out.push(`the step "${u.checkStep}" has no check of ${u.zip}, ${u.check}`);
    else if (checkAt > unpackAt) out.push(u.tooEarly);
    else if (checkAt === unpackAt && steps[checkAt].lines.findIndex((l) => l.startsWith(u.check)) > steps[unpackAt].lines.indexOf(u.command)) out.push(u.tooEarly);
  }
  const actions = partsOf(t).flatMap((s) => s.lines).map((l) => /\buses:\s*([^@\s"']+)/.exec(l)).filter(Boolean).map((m) => m[1]);
  for (const action of actions) {
    if (!ACTIONS.includes(action)) out.push(`the workflow uses ${action}, which is not one of the three actions and may unpack`);
  }
  return out;
}

const SOUND = [triggerProblems, limitProblems, pinProblems, inputProblems, buildProblems, matterProblems, sumsProblems, unpackProblems, allowListProblems];

test('the workflow keeps each of the rulings: its triggers, its limit, its pins, its input, its build, its unpackings and its allow-list', () => {
  for (const check of SOUND) assert.deepEqual(check(text), [], check.name);
});

// Each guard, broken once in a copy of the text: the replaced words and what it is replaced with,
// and the check that must name it.
const BROKEN = [
  ['a push of any branch', triggerProblems, '    tags: ["v*"]', '    tags: ["v*"]\n    branches: ["main"]', /its push holds/],
  ['a pull request trigger', triggerProblems, '    tags: ["v*"]', '    tags: ["v*"]\n  pull_request:', /it runs on/],
  ['a schedule', triggerProblems, '    tags: ["v*"]', '    tags: ["v*"]\n  schedule:\n    - cron: "0 0 * * 1"', /it runs on/],
  ['every tag, not v* only', triggerProblems, 'tags: ["v*"]', 'tags: ["*"]', /its push holds/],
  ['a limit of 45 minutes', limitProblems, 'timeout-minutes: 30', 'timeout-minutes: 45', /its time limit is 45 minutes/],
  ['no time limit', limitProblems, '    timeout-minutes: 30\n', '', /it has 0 time limits/],
  ['a runner that is not Windows', limitProblems, 'runs-on: windows-latest', 'runs-on: ubuntu-latest', /does not run on windows-latest/],
  ['a write permission', limitProblems, 'contents: read', 'contents: write', /permissions are not contents: read only/],
  ['a write permission under the job', limitProblems, '    timeout-minutes: 30\n', '    timeout-minutes: 30\n    permissions:\n      contents: write\n', /a permissions key below the top level: permissions:/],
  ['a permissions key under the job in one line', limitProblems, '    timeout-minutes: 30\n', '    timeout-minutes: 30\n    permissions: write-all\n', /a permissions key below the top level: permissions: write-all/],
  ['a permissions key under a step', limitProblems, '        with:\n          node-version: 24', '        permissions: write-all\n        with:\n          node-version: 24', /a permissions key below the top level/],
  ['a time limit moved from the job to a step', limitProblems, ['    timeout-minutes: 30\n', '        run: npm ci --ignore-scripts --omit=optional\n'], ['', '        run: npm ci --ignore-scripts --omit=optional\n        timeout-minutes: 30\n'], /it has 0 time limits at the job's own indent/],
  ['an action by a tag', pinProblems, 'actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0', 'actions/setup-node@v7 # v7.0.0', /not pinned by a full SHA.*setup-node@v7/],
  ['an action with no version comment', pinProblems, 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1', 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', /not pinned by a full SHA.*checkout/],
  ['an action with a short SHA', pinProblems, 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9', 'actions/upload-artifact@cf430e0', /not pinned by a full SHA.*upload-artifact/],
  ['an input that is on by default', inputProblems, 'default: false', 'default: true', /not off by default/],
  ['an input that is not a boolean', inputProblems, 'type: boolean', 'type: string', /not a boolean/],
  ['a second input', inputProblems, '        default: false\n', '        default: false\n      another:\n        type: boolean\n', /its inputs are/],
  ['a break step that a tag can run', inputProblems, "github.event_name == 'workflow_dispatch' && inputs.break_the_copy", 'inputs.break_the_copy', /does not run only for a hand run/],
  ['a second reader of the input', inputProblems, 'with:\n          persist-credentials: false', 'with:\n          persist-credentials: ${{ inputs.break_the_copy }}', /2 places read break_the_copy/],
  ['another version of Electron', buildProblems, 'ELECTRON_VERSION: "44.5.1"', 'ELECTRON_VERSION: "44.5.0"', /no longer fetches the pinned version/],
  ['no check of the zip against its sums', buildProblems, 'if ($actual -ne $expected) { throw', 'if ($false) { throw', /no longer checks the zip against its SHA256SUMS\.txt/],
  ['no check of Poppler', buildProblems, 'if ($actual -ne $env:POPPLER_SHA256) { throw', 'if ($false) { throw', /no longer checks the Poppler zip/],
  ['an extraction into the checkout', buildProblems, "Join-Path $env:RUNNER_TEMP 'unzipped'", "Join-Path $env:GITHUB_WORKSPACE 'unzipped'", /no longer extracts into a folder of the runner temp/],
  ['no refusal of a sums file that is not one line', buildProblems, 'if (-not $held) { throw', 'if ($false) { throw', /no longer refuses a SHA256SUMS\.txt that is not one line/],
  ['a sums file that may hold two lines', sumsProblems, '$lines.Count -eq 1', '$lines.Count -ge 1', /no longer reads SHA256SUMS\.txt as one line/],
  ['a sums line with a hash one digit short', sumsProblems, '([0-9a-f]{64})', '([0-9a-f]{63})', /does not read/],
  ['a sums line with a hash of any length', sumsProblems, '([0-9a-f]{64})', '([0-9a-f]+)', /takes a hash one digit (short|long)/],
  ['a sums line with a hash of any characters', sumsProblems, '([0-9a-f]{64})', '(\\S{64})', /takes a hash that is not hex/],
  ['a sums line with any space between the hash and the name', sumsProblems, '{64})  (Court', '{64})\\s+(Court', /takes (one|three) space/],
  ['a sums line for any zip', sumsProblems, '(Court Bundler \\d+\\.\\d+\\.\\d+ Windows\\.zip)', '(.+)', /takes another zip/],
  ['a sums line with a name that has a tail', sumsProblems, 'Windows\\.zip)$\'', 'Windows\\.zip)\'', /takes a name with a tail/],
  ['a sums line with a name that has a head', sumsProblems, "'^([0-9a-f]{64})", "'([0-9a-f]{64})", /takes a name with a head/],
  ['a Poppler zip with no pdftoppm.exe that is not refused', buildProblems, 'if (-not $bin) { throw', 'if ($false) { throw', /no longer refuses a Poppler zip with no pdftoppm\.exe/],
  ['a Poppler search for another program', buildProblems, '-Filter pdftoppm.exe', '-Filter pdftotext.exe', /no longer looks in the Poppler zip for pdftoppm\.exe/],
  ["Poppler's folder left off the PATH", buildProblems, '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin\n', '', /no longer puts Poppler's folder on the PATH/],
  ['a checked zip that the later steps are not given', buildProblems, '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_ENV -Value "ZIP=$zip"\n', '', /no longer hands the checked zip/],
  ['a Poppler zip unpacked before its hash is checked', unpackProblems,
    ["          $dir = Join-Path $env:RUNNER_TEMP 'poppler'\n          Expand-Archive -LiteralPath $zip -DestinationPath $dir\n", '          $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()\n          if ($actual -ne $env:POPPLER_SHA256)'],
    ['', "          $dir = Join-Path $env:RUNNER_TEMP 'poppler'\n          Expand-Archive -LiteralPath $zip -DestinationPath $dir\n          $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()\n          if ($actual -ne $env:POPPLER_SHA256)"],
    /the Poppler step unpacks the zip before it checks its SHA-256/],
  ['the app zip unpacked in a step of its own before its sums check', allowListProblems,
    ["        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n", '      - name: Check the zip against its SHA256SUMS.txt\n'],
    ['        run: Write-Host extracted above\n', "      - name: Extract before the check\n        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n\n      - name: Check the zip against its SHA256SUMS.txt\n"],
    /a line outside the allow-list, in the step "Extract before the check": run: Expand-Archive/],
  ['the step that unpacks the app zip moved before the step that checks it', unpackProblems,
    ["      - name: Extract the zip into a folder outside the checkout\n        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n\n", '      - name: Check the zip against its SHA256SUMS.txt\n'],
    ['', "      - name: Extract the zip into a folder outside the checkout\n        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n\n      - name: Check the zip against its SHA256SUMS.txt\n"],
    /the app zip is unpacked before it is checked against SHA256SUMS\.txt/],
  ["a new step before Poppler's that downloads its zip and unpacks it before any hash check (build issue 152)", allowListProblems,
    "      - name: Install Poppler for the matter's reset\n",
    "      - name: Fetch and unpack Poppler early\n        run: |\n          $zip = Join-Path $env:RUNNER_TEMP 'early.zip'\n          Invoke-WebRequest -Uri \"https://github.com/oschwartz10612/poppler-windows/releases/download/v$env:POPPLER_VERSION/Release-$env:POPPLER_VERSION.zip\" -OutFile $zip\n          Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $env:RUNNER_TEMP 'early')\n\n      - name: Install Poppler for the matter's reset\n",
    /a line outside the allow-list, in the step "Fetch and unpack Poppler early": Expand-Archive -LiteralPath \$zip/],
  ['an unpack by tar before the Poppler zip has its hash checked (build issue 152)', allowListProblems,
    '-OutFile $zip\n',
    '-OutFile $zip\n          tar -xf $zip -C $env:RUNNER_TEMP\n',
    /a line outside the allow-list, in the step "Install Poppler for the matter's reset": tar -xf/],
  ["an Expand-Archive of the app zip inside its check step, before the hash (build issue 152)", allowListProblems,
    '          $zip = Join-Path $dist $Matches[2]\n',
    "          $zip = Join-Path $dist $Matches[2]\n          Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n",
    /a line outside the allow-list, in the step "Check the zip against its SHA256SUMS\.txt": Expand-Archive -LiteralPath \$zip/],
  ['a second unpacking of the app zip in its own step', allowListProblems,
    "        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n",
    "        run: |\n          Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n          Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'again')\n",
    /a line outside the allow-list, in the step "Extract the zip into a folder outside the checkout": Expand-Archive .*'again'/],
  ['the named unpacking of the app zip run twice in its step', unpackProblems,
    "        run: Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n",
    "        run: |\n          Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n          Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')\n",
    /should hold the one unpacking of the app zip.*holds 2/],
  ['the Poppler zip unpacked to another place than the named one', unpackProblems,
    'Expand-Archive -LiteralPath $zip -DestinationPath $dir',
    'Expand-Archive -LiteralPath $zip -DestinationPath $env:GITHUB_WORKSPACE',
    /should hold the one unpacking of the Poppler zip/],
  ["the Poppler step's unpacking gone from it", unpackProblems,
    '          Expand-Archive -LiteralPath $zip -DestinationPath $dir\n',
    '',
    /should hold the one unpacking of the Poppler zip.*holds 0/],
  ["the Poppler zip's check gone from its step", unpackProblems, 'if ($actual -ne $env:POPPLER_SHA256) { throw', 'if ($false) { throw', /has no check of the Poppler zip/],
  ["the app zip's check step with another name", unpackProblems, '- name: Check the zip against its SHA256SUMS.txt', '- name: Look at the zip', /has no check of the app zip/],
  ['an action that is not one of the three', unpackProblems, 'actions/setup-node@820762786026740c76f36085b0efc47a31fe5020 # v7.0.0', 'someone/unzip-action@820762786026740c76f36085b0efc47a31fe5020 # v1.0.0', /the workflow uses someone\/unzip-action, which is not one of the three actions/],
  ['a reusable workflow used by the job, before its steps', unpackProblems, '    runs-on: windows-latest\n', '    runs-on: windows-latest\n    uses: someone/x/.github/workflows/y.yml@main\n', /the workflow uses someone\/x\/\.github\/workflows\/y\.yml, which is not one of the three actions/],
  ...[
    '7zG x $zip',
    'bunzip2 -k $zip',
    'unxz -k $zip',
    '& (Get-Command Expand-Arch*) -LiteralPath $zip -DestinationPath early',
    `pwsh -c "& ('Expand-' + 'Archive') $zip early"`,
    `python -I -c "import shutil; shutil.unpack_archive('p.zip')"`,
  ].map((line) => [`the line ${line} added before the Poppler hash check`, allowListProblems, '-OutFile $zip\n', `-OutFile $zip\n          ${line}\n`, new RegExp(`a line outside the allow-list, in the step "Install Poppler for the matter's reset": ${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)]),
  // Each way a line of the workflow can differ from ALLOWED.
  ["a line added to the job's own keys", allowListProblems, '    timeout-minutes: 30\n', '    timeout-minutes: 30\n    continue-on-error: true\n', /a line outside the allow-list, in the step "\(before the first step\)": continue-on-error: true/],
  ['a line removed from a step', allowListProblems, '          persist-credentials: false\n', '', /a line of the allow-list that is not in the step "step 1": persist-credentials: false/],
  ['a line with another indent', allowListProblems, '    runs-on: windows-latest\n', '     runs-on: windows-latest\n', /a line outside the allow-list, in the step "\(before the first step\)": runs-on: windows-latest/],
  ['a line moved to another step', allowListProblems,
    ['        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n', '      - name: Build the zip as the release does\n'],
    ['', '      - name: Build the zip as the release does\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n'],
    /a line outside the allow-list, in the step "Build the zip as the release does": run: node tools\/demo-reset/],
  ["a line moved above another within its own step: the Poppler download above the line that sets $zip", allowListProblems,
    ["          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n", '-OutFile $zip\n'],
    ['', "-OutFile $zip\n          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n"],
    /the lines of the step "Install Poppler for the matter's reset" are not in the allow-list's order, the first difference at line 3 of 11: Invoke-WebRequest.* where the allow-list has \$zip = Join-Path/],
  ['a #Requires line as the first line of a run block', allowListProblems,
    "        run: |\n          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n",
    "        run: |\n          #Requires -Version 7\n          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n",
    /a line outside the allow-list, in the step "Install Poppler for the matter's reset": #Requires -Version 7/],
  ['a #requires line in lower case, which PowerShell reads as well', allowListProblems,
    "        run: |\n          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n",
    "        run: |\n          #requires -Modules Microsoft.PowerShell.Archive\n          $zip = Join-Path $env:RUNNER_TEMP 'poppler.zip'\n",
    /a line outside the allow-list, in the step "Install Poppler for the matter's reset": #requires -Modules/],
  ['a step repeated under its own name', allowListProblems,
    '      - name: Make the matter outside the zip\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n',
    '      - name: Make the matter outside the zip\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n\n      - name: Make the matter outside the zip\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n',
    /a second step named "Make the matter outside the zip"/],
  ['a listed line twice in its step', allowListProblems, '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin\n', '          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin\n          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin\n', /a line outside the allow-list, in the step "Install Poppler for the matter's reset": Add-Content/],
  ['a step removed', allowListProblems, '      - name: Make the matter outside the zip\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n\n', '', /the allow-list has a step "Make the matter outside the zip" that the workflow does not/],
  ['a second job after the last step', allowListProblems, '          retention-days: 14\n', '          retention-days: 14\n  second:\n    runs-on: ubuntu-latest\n', /a line outside the allow-list, in the step "Keep the screenshots and net-watch's summary": second:/],
  // Build issue 251: the matter is made outside the zip, and the driver is given the same one.
  ['a demo root handed to the build again', matterProblems, 'node tools/build-portable "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\dist"', 'node tools/build-portable "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\smoke-root" "$env:RUNNER_TEMP\\dist"', /tools\/build-portable is run 1 times, and with the arguments/],
  ['a build with no output folder', matterProblems, 'node tools/build-portable "$env:RUNNER_TEMP\\electron" "$env:RUNNER_TEMP\\dist"', 'node tools/build-portable "$env:RUNNER_TEMP\\electron"', /tools\/build-portable is run 1 times, and with the arguments/],
  ['a matter that the driver is not given', matterProblems, ' --matter "$env:RUNNER_TEMP\\smoke-root\\matter"', '', /0 runs of tools\/smoke-windows give a --matter/],
  ['a matter that is not the one tools/demo-reset made', matterProblems, '--matter "$env:RUNNER_TEMP\\smoke-root\\matter"', '--matter "$env:RUNNER_TEMP\\smoke-root\\other\\matter"', /tools\/demo-reset makes .*smoke-root.matter, and tools\/smoke-windows opens .*other.matter/],
  ['a matter made inside the folder the zip is extracted into', matterProblems, 'node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'node tools/demo-reset "$env:RUNNER_TEMP\\unzipped\\matter"', /is inside the zip's folder/],
  ['a matter made inside the checkout', matterProblems, 'node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'node tools/demo-reset "$env:GITHUB_WORKSPACE\\matter"', /is not a matter in a folder of the runner's temp folder/],
  ['a matter that is the folder the old demo was made in', matterProblems, 'node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'node tools/demo-reset "$env:RUNNER_TEMP\\demo\\matter"', /a folder named demo of the runner temp folder is still named/],
  ['a second reset of the matter', matterProblems, '      - name: Run the app under net-watch and drive it\n', '      - name: Run the app under net-watch and drive it\n        run: node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"\n      - name: Again\n', /2 runs of tools\/demo-reset/],
  ['a matter made after the app has run', buildProblems, '- name: Make the matter outside the zip', '- name: Run the app under net-watch and drive it\n        run: echo again\n\n      - name: Make the matter outside the zip', /the steps are missing or out of order/],
  ['no matter made by tools/demo-reset', buildProblems, 'node tools/demo-reset "$env:RUNNER_TEMP\\smoke-root\\matter"', 'node tools/demo-restore "$env:RUNNER_TEMP\\smoke-root\\matter"', /no longer makes the matter with tools\/demo-reset/],
  ['a driver run that is not given its matter', buildProblems, '--matter "$env:RUNNER_TEMP\\smoke-root\\matter"', '--matter "$env:RUNNER_TEMP\\smoke-root\\mat"', /no longer gives the driver the matter/],
  ['a break step that is gone', buildProblems, '- name: Break the copy, so the job must fail', '- name: Break the copy', /missing or out of order/],
  ['an artefact upload that waits for a pass', buildProblems, 'if: ${{ always() }}', 'if: ${{ success() }}', /not kept when the run fails/],
];

test('each guard of the workflow, broken once in a copy of its text, is named by its own check', () => {
  for (const [what, check, from, to, message] of BROKEN) {
    // A guard that is broken by two edits, such as a limit moved, gives each as a list.
    let broken = text;
    for (const [i, words] of [].concat(from).entries()) {
      assert.equal(text.split(words).length - 1, 1, `${what}: the words to break are not in the workflow exactly once`);
      broken = broken.replace(words, () => [].concat(to)[i]);
    }
    const problems = check(broken);
    assert.ok(problems.length > 0, `${what}: ${check.name} found nothing`);
    assert.ok(problems.some((p) => message.test(p)), `${what}: ${check.name} gave ${JSON.stringify(problems)}`);
  }
});

// Lines added to a copy of the workflow, once in a step of their own and once in the Poppler step before
// its hash check, each of which allowListProblems must name. The allow-list holds no name, so the lines
// are of every kind: unpackers by many names, one by a name that is built at the run, one by a path, an
// interpreter given a script, and lines that unpack nothing, which are refused as well.
const FORMS = [
  'tar -xf $zip',
  'C:\\Windows\\System32\\tar.exe -xf $zip',
  '& "C:\\Program Files\\7-Zip\\7z.exe" x $zip',
  '7zG x $zip',
  'bunzip2 -k $zip',
  'unxz -k $zip',
  'Expand-Archive -Path $zip -DestinationPath $dir',
  '& (Get-Command Expand-Arch*) -LiteralPath $zip -DestinationPath early',
  `pwsh -c "& ('Expand-' + 'Archive') $zip early"`,
  `python -I -c "import shutil; shutil.unpack_archive('p.zip')"`,
  '[IO.Compression.ZipFile]::ExtractToDirectory($zip, $dir)',
  '$shell = New-Object -ComObject Shell.Application',
  'powershell -EncodedCommand AAAA',
  'node -e "console.log(1)"',
  'Write-Host start',
  '$x = 1',
  'node tools/smoke-windows --exe x --out y',
  'Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin',
];

const withStepBefore = (t, name, run) => t.replace('      - name: Make the matter outside the zip\n', () => `      - name: ${name}\n        run: |\n          ${run}\n\n      - name: Make the matter outside the zip\n`);
const withLineBeforeHash = (t, line) => t.replace('-OutFile $zip\n', () => `-OutFile $zip\n          ${line}\n`);

test('a line added in a step of its own, or in the Poppler step before its hash check, is refused whatever it names', () => {
  for (const form of FORMS) {
    const own = allowListProblems(withStepBefore(text, 'Extra step', form));
    assert.ok(own.includes(`a line outside the allow-list, in the step "Extra step": ${form}`), `${form}: ${JSON.stringify(own)}`);
    const early = allowListProblems(withLineBeforeHash(text, form));
    assert.ok(early.includes(`a line outside the allow-list, in the step "Install Poppler for the matter's reset": ${form}`), `${form}: ${JSON.stringify(early)}`);
  }
});

// An unpacking in each form of YAML that a reader of the `run:` blocks alone would pass over, put into
// a copy of the workflow: each is refused, since the check reads every line that is not a comment.
const YAML_FORMS = [
  ['a flow mapping step', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - {name: Flow, run: "tar -xf a.zip"}\n      - name: Make the matter outside the zip\n')],
  ['a run value on the next line', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Next\n        run:\n          tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
  ['a block with an indent indicator', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Indicator\n        run: |2\n          tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
  ['a block marker followed by a comment', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Noted\n        run: | # note\n          tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
  ['a plain value over two lines', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Plain\n        run: echo hi\n          tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
  ['an env value', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Env\n        env:\n          X: tar -xf a.zip\n        run: echo hi\n      - name: Make the matter outside the zip\n')],
  ['a shell value', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - name: Shell\n        shell: tar -xf a.zip\n        run: echo hi\n      - name: Make the matter outside the zip\n')],
  ['a step after a comment with no indent', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '# a note\n      - name: After the note\n        run: tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
  ['a job-level env value, before the steps', (t) => t.replace('    timeout-minutes: 30\n', () => '    timeout-minutes: 30\n    env:\n      Y: tar -xf a.zip\n')],
  ['a second job', (t) => `${t}\n  second:\n    runs-on: windows-latest\n    steps:\n      - run: tar -xf a.zip\n`],
  ['a step with no name', (t) => t.replace('      - name: Make the matter outside the zip\n', () => '      - run: tar -xf a.zip\n      - name: Make the matter outside the zip\n')],
];

test('an unpacking in any form of YAML is refused, and one named in a comment only is not', () => {
  for (const [what, put] of YAML_FORMS) {
    const problems = allowListProblems(put(text));
    assert.ok(problems.some((p) => /^a line outside the allow-list, in the step ".*": .*tar -xf a\.zip/.test(p)), `${what}: ${JSON.stringify(problems)}`);
  }
  const noted = text.replace('      - name: Make the matter outside the zip\n', () => '      # tar -xf a.zip\n      - name: Make the matter outside the zip\n');
  assert.notEqual(noted, text);
  assert.deepEqual(allowListProblems(noted), []);
  assert.deepEqual(unpackProblems(noted), []);
});

test('an unpacking by tar is refused in four steps of the workflow, each after its own check as well as before it', () => {
  const tar = '          tar -xf $zip -C $dir\n';
  const after = (anchor) => [anchor, anchor + tar];
  const places = [
    ["Install Poppler for the matter's reset", after('          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_PATH -Value $bin\n')],
    ['Check the zip against its SHA256SUMS.txt', after('          Add-Content -Encoding utf8 -LiteralPath $env:GITHUB_ENV -Value "ZIP=$zip"\n')],
    ['Fetch Electron and its checksums', after('          New-Item -ItemType Directory -Path $dir | Out-Null\n')],
    ['Run the app under net-watch and drive it', ['        run: node tools/smoke-windows --exe', '        run: |\n          tar -xf $zip\n          node tools/smoke-windows --exe']],
  ];
  for (const [step, [from, to]] of places) {
    assert.equal(text.split(from).length - 1, 1, `${step}: the anchor is not in the workflow exactly once`);
    const problems = allowListProblems(text.replace(from, () => to));
    assert.ok(problems.some((p) => p.startsWith(`a line outside the allow-list, in the step "${step}": tar -xf`)), `${step}: ${JSON.stringify(problems)}`);
  }
});

test('the steps of the workflow are read by name, with their lines and without comments or blank lines', () => {
  const steps = stepsOf(text);
  assert.equal(partsOf(text)[0].name, BEFORE_THE_STEPS);
  assert.deepEqual(steps.map((s) => s.name), ['step 1', 'step 2', 'Install from the lockfile', 'Fetch Electron and its checksums', 'Build the zip as the release does', 'Check the zip against its SHA256SUMS.txt', 'Extract the zip into a folder outside the checkout', 'Break the copy, so the job must fail', "Install Poppler for the matter's reset", 'Make the matter outside the zip', 'Run the app under net-watch and drive it', "Keep the screenshots and net-watch's summary"]);
  assert.deepEqual(steps[2].lines, ['name: Install from the lockfile', 'npm ci --ignore-scripts --omit=optional']);
  assert.deepEqual(steps.find((s) => s.name === 'Extract the zip into a folder outside the checkout').lines, ['name: Extract the zip into a folder outside the checkout', "Expand-Archive -LiteralPath $env:ZIP -DestinationPath (Join-Path $env:RUNNER_TEMP 'unzipped')"]);
  assert.ok(steps.find((s) => s.name === "Install Poppler for the matter's reset").lines.length >= 8);
  assert.deepEqual(partsOf(''), [{ name: BEFORE_THE_STEPS, lines: [], source: [] }]);
  // A comment and a blank line are left out, a `- ` and a `run: ` are taken off `lines`, and `source` keeps each line as written.
  assert.deepEqual(partsOf('a\n\n  # note\n      - run: b\n        c\n'), [
    { name: BEFORE_THE_STEPS, lines: ['a'], source: ['a'] },
    { name: 'step 1', lines: ['b', 'c'], source: ['      - run: b', '        c'] },
  ]);
  // A `#Requires` line, in any case, is a line and not a comment.
  assert.deepEqual(partsOf('a\n  #Requires -Version 7\n  #requires x\n  # requires y\n  #Requiresx\n'), [
    { name: BEFORE_THE_STEPS, lines: ['a', '#Requires -Version 7', '#requires x'], source: ['a', '  #Requires -Version 7', '  #requires x'] },
  ]);
});

test('an empty text is refused by each check, not passed', () => {
  for (const check of SOUND) assert.ok(check('').length > 0, check.name);
});

test('the file the red run deletes is in the repository and the zip, is loaded by the page, and is read by app.js', () => {
  const inZip = deletedFile(text);
  assert.equal(inZip, 'unzipped/resources/app/app/renderer/views.js');
  const repoFile = inZip.replace('unzipped/resources/app/', '');
  assert.ok(fs.existsSync(path.join(root, repoFile)), `${repoFile} is not in the repository`);
  assert.ok(APP_FILES.some((entry) => entry.endsWith('/') && repoFile.startsWith(entry)), `the zip's app list holds no folder that has ${repoFile}`);
  // app.js calls views.bundleOrder at its top level (line 20), so without the file its script stops
  // there with a ReferenceError, before the panel is filled.
  assert.ok(/^const orders = views\.bundleOrder\(/m.test(read('app/renderer/app.js')));
  assert.ok(/<script src="views\.js" defer><\/script>/.test(read('app/renderer/index.html')));
  assert.equal(deletedFile(''), null);
});

test("Poppler is the building guide's version, its zip has a pinned hash, and the program the job looks for is the one the reset runs", () => {
  const version = /POPPLER_VERSION: "([\d.]+)-\d+"/.exec(text);
  assert.ok(version && read('docs/building.md').includes(`oschwartz10612.Poppler\`, version ${version[1]}`), 'the building guide names another version of Poppler');
  assert.match(text, /POPPLER_SHA256: "[0-9a-f]{64}"/);
  // The program the job looks for in Poppler's zip is the one tools/demo-reset runs, by that name.
  assert.ok(read('fixtures/lib/scan.js').includes("spawnSync('pdftoppm'"));
  assert.ok(text.includes('-Filter pdftoppm.exe'));
});
