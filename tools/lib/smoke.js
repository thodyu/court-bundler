'use strict';

// The logic of tools/smoke-windows (build issue 141), the smoke test of the portable zip on a fresh Windows
// runner. The zip is extracted, and Court Bundler.exe runs under tools/net-watch.ps1 with two
// loopback ports open: Chromium's remote debugging, which the driver reads and presses the page
// through, and Node's inspector, which the driver uses for two things only. It replaces the
// native folder dialog's answer with the matter folder it is given, since a script cannot press a
// native dialog, and it asks the app to quit, so Chromium writes the net log as the app closes.
// Both speak the same JSON messages over a WebSocket, and Node 24's own WebSocket carries them.
//
// Everything that needs no Electron is here and takes what it uses as arguments, so the node
// tests run it on any PC: the messages, the waits, the checks of what the page shows, the order
// of the steps, the environment net-watch and the app are given (no PSModulePath and no Node on the
// PATH), the command line of net-watch and the start of it, the reasons to refuse to start, the
// arguments, the screenshots and the closing of the run with its exit code. What needs Windows and
// the zip is only the calls that tools/smoke-windows gives these (the real spawn of net-watch,
// taskkill, reading the files, writing the artefacts), and those are not tested here.

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { sleep } = require('./spike/checks');
const { matches } = require('../../app/main/panel');
const { PINS } = require('../../app/main/exe-pin');
const { DEMO } = require('./portable');

// The words of the data panel's checksum check when it passes for the exe the smoke test starts,
// the built Court Bundler.exe (build issue 233), as app/main/panel.js writes them.
const CHECKSUM_PASSES = matches(PINS.built);
// The release marker the top bar shows on every screen, and the plain notice of the Matter
// screen, the screen the app opens on (build issue 201, spec section 12), from app/renderer/index.html.
// The page's script adds the marker's version (app.js).
const releaseMarker = (version) => `Public preview ${version}`;
const PLAIN_NOTICE =
  'Court Bundler is a free tool, not legal advice. Check every bundle, exhibit set and date before you file. It has no tie to the Singapore courts or the judiciary. The deadline proposer is in demo mode until a lawyer at your firm confirms its rules.';
// The page of the app's window, and of the PDF window, as app/main/ serves them.
const UI_URL = 'app://ui/index.html';
const PDF_PREFIX = 'app://pdf/';

class SmokeError extends Error {}

// ---- the messages ----

// A client of one debugging socket: send(method, params) answers with the result, or rejects with
// the error the app gave, or with a line naming the limit when no answer comes in timeoutMs. A
// socket that closes rejects every call still waiting. WebSocketClass is Node's own by default.
function connect(url, { WebSocketClass = globalThis.WebSocket, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocketClass(url);
    const pending = new Map();
    let next = 0;
    const failAll = (reason) => {
      for (const { fail } of pending.values()) fail(new SmokeError(reason));
      pending.clear();
    };
    socket.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id);
      if (message.error) call.fail(new SmokeError(`${call.method} was refused: ${message.error.message}`));
      else call.done(message.result);
    };
    socket.onclose = () => failAll(`the connection to ${url} closed with a call unanswered`);
    socket.onerror = () => (clearTimeout(opening), reject(new SmokeError(`could not connect to ${url}`)));
    const opening = setTimeout(() => reject(new SmokeError(`${url} did not open in ${timeoutMs} ms`)), timeoutMs);
    socket.onopen = () => {
      clearTimeout(opening);
      resolve({
        send: (method, params = {}) =>
          new Promise((done, fail) => {
            next += 1;
            const id = next;
            const timer = setTimeout(() => {
              pending.delete(id);
              fail(new SmokeError(`${method} had no answer in ${timeoutMs} ms`));
            }, timeoutMs);
            pending.set(id, {
              method,
              done: (value) => (clearTimeout(timer), done(value)),
              fail: (error) => (clearTimeout(timer), fail(error)),
            });
            socket.send(JSON.stringify({ id, method, params }));
          }),
        close: () => socket.close(),
      });
    };
  });
}

// What an expression gives, run in the page or in the main process, as its value. A script that
// throws is a SmokeError naming what it threw. awaitPromise waits for a promise the script gives.
async function evaluate(client, expression, { awaitPromise = false } = {}) {
  const r = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) {
    const thrown = (r.exceptionDetails.exception && (r.exceptionDetails.exception.description || r.exceptionDetails.exception.value)) || r.exceptionDetails.text;
    throw new SmokeError(`the script threw: ${thrown}`);
  }
  return r.result.value;
}

// The targets a debugging port lists, from http://127.0.0.1:<port>/json/list. fetchImpl is Node's.
async function listTargets(port, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`http://127.0.0.1:${port}/json/list`);
  if (!response.ok) throw new SmokeError(`port ${port} answered ${response.status} to its list of targets`);
  return response.json();
}

// ---- waiting ----

// Reads until test(value) is true, every everyMs, and gives the value. A read that throws counts
// as not yet. At timeoutMs it throws a SmokeError naming what, the limit and the last value read,
// or the last error, so a failure shows what the app showed.
async function waitFor(read, test, { what, timeoutMs, everyMs = 200, wait = sleep, now = Date.now }) {
  const end = now() + timeoutMs;
  let last;
  let lastError = null;
  for (;;) {
    try {
      last = await read();
      lastError = null;
      if (test(last)) return last;
    } catch (error) {
      lastError = error;
    }
    if (now() >= end) break;
    await wait(everyMs);
  }
  throw new SmokeError(`${what} did not come true within ${timeoutMs} ms, ${lastError ? `the last read threw ${lastError.message}` : `the last read gave ${JSON.stringify(last)}`}`);
}

// Electron's module, in a script run in the main process: the entry point's own require, which
// the inspector's global scope has no name for. A main process with no main module throws a line
// that says so.
const MAIN_ELECTRON = "(process.mainModule || (() => { throw new Error('the main process has no main module to take electron from'); })()).require('electron')";
// The script that asks the app to quit as a person closing its window does, so Chromium writes the net log.
const QUIT = `${MAIN_ELECTRON}.app.quit()`;

// ---- what the page shows ----

// The first screen and the data panel, as the page holds them: the top bar, the screens on show,
// the rail's current item and the Matter screen's notice, then the data panel's lists, which fill
// at the start whichever screen is on show. The same text goes to the page whatever the zip
// holds, and the checks below read what it gives.
const SCREEN = `(() => {
  const pairs = (id) => [...document.getElementById(id).querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling ? dt.nextElementSibling.textContent : null]);
  const text = (id) => document.getElementById(id).textContent;
  return {
    title: document.title,
    heading: document.querySelector('h1').textContent,
    marker: text('release-marker'),
    screens: [...document.querySelectorAll('main > section')].filter((s) => s.getClientRects().length > 0).map((s) => s.id),
    current: [...document.querySelectorAll('#rail [aria-current="page"]')].map((b) => b.id),
    notice: text('plain-notice'),
    demoShown: document.getElementById('demo').getClientRects().length > 0,
    banner: text('demo-banner'),
    bannerHidden: document.getElementById('demo-banner').hidden,
    acting: text('acting'),
    status: text('status'),
    where: pairs('where'),
    electron: pairs('electron'),
    blockedCount: text('blocked-count'),
    mainBlockedCount: text('main-blocked-count'),
  };
})()`;

const factOf = (pairs, name) => {
  const found = (pairs || []).find(([key]) => key === name);
  return found ? found[1] : undefined;
};
const sameFile = (a, b) => typeof a === 'string' && typeof b === 'string' && a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

// What is wrong with the first screen once the data panel has filled, as a list of lines, empty
// when nothing is. expect: { appVersion, electronVersion, exe, exeSha256 }, from the repository,
// which is the reference the zip is held to. exeSha256 is the pin's hash of the built Court Bundler.exe.
function firstScreenProblems(shown, expect) {
  const out = [];
  if (!shown || typeof shown !== 'object') return ['the page gave no reading of its first screen'];
  if (shown.title !== 'Court Bundler') out.push(`the window's title reads ${JSON.stringify(shown.title)}, not "Court Bundler"`);
  if (shown.heading !== 'Court Bundler') out.push(`the page's heading reads ${JSON.stringify(shown.heading)}, not "Court Bundler"`);
  if (shown.marker !== releaseMarker(expect.appVersion)) out.push(`the release marker reads ${JSON.stringify(shown.marker)}, not ${JSON.stringify(releaseMarker(expect.appVersion))}`);
  if (JSON.stringify(shown.screens) !== '["matter"]') out.push(`the screens on show are ${JSON.stringify(shown.screens)}, and the app opens on the Matter screen alone`);
  if (JSON.stringify(shown.current) !== '["show-matter"]') out.push(`the rail's current item is ${JSON.stringify(shown.current)}, not the Matter screen's`);
  if (shown.notice !== PLAIN_NOTICE) out.push(`the plain notice reads ${JSON.stringify(shown.notice)}, not the words of spec section 12`);
  // The demo-mode notice is the Deadlines screen's own (build issue 204), so the Matter screen shows none.
  if (shown.demoShown !== false) out.push("the demo-mode notice is on show on the Matter screen, and it is the Deadlines screen's own");
  if (shown.status !== '') out.push(`the status line reads ${JSON.stringify(shown.status)}, and it should be empty once the panel has filled`);
  if (!Array.isArray(shown.where) || shown.where.length !== 5 || shown.where.some(([, value]) => !value)) out.push(`the data panel's "where" list holds ${JSON.stringify(shown.where)}, not five filled rows`);
  if (!Array.isArray(shown.electron) || shown.electron.length !== 6) {
    // With no rows to read, a line for each fact would say the same thing six times.
    out.push(`the data panel's Electron list holds ${JSON.stringify(shown.electron)}, not six rows`);
  } else {
    const fact = (name) => factOf(shown.electron, name);
    if (fact('App version') !== expect.appVersion) out.push(`the panel's app version is ${JSON.stringify(fact('App version'))}, and package.json says ${JSON.stringify(expect.appVersion)}`);
    if (fact('Electron version') !== expect.electronVersion) out.push(`the panel's Electron version is ${JSON.stringify(fact('Electron version'))}, and the pin says ${JSON.stringify(expect.electronVersion)}`);
    if (fact('Checksum check') !== CHECKSUM_PASSES) out.push(`the panel's checksum check reads ${JSON.stringify(fact('Checksum check'))}, not ${JSON.stringify(CHECKSUM_PASSES)}`);
    // The panel labels the running exe's row with the exe's own file name (build issue 237), so the row to read is the one
    // named for the exe the driver started, without regard to case as sameFile reads a path, and a label of another
    // name is read as no row.
    const exeLabel = path.win32.basename(String(expect.exe));
    const exeRow = shown.electron.find(([key]) => String(key).toLowerCase() === exeLabel.toLowerCase());
    if (!sameFile(exeRow && exeRow[1], expect.exe)) out.push(`the panel's ${exeLabel} is ${JSON.stringify(exeRow ? exeRow[1] : undefined)}, and the driver started ${JSON.stringify(expect.exe)}`);
    if (fact('SHA-256 now') !== expect.exeSha256) out.push(`the panel's SHA-256 of the running exe is ${JSON.stringify(fact('SHA-256 now'))}, and the pin says ${expect.exeSha256}`);
  }
  out.push(...blockedProblems(shown));
  return out;
}

// The two counts of the data panel, which must read zero: nothing the session's filter cancelled
// and nothing the network block stopped in the main process, as the words of views.panelView.
function blockedProblems(shown) {
  const out = [];
  if (shown.blockedCount !== "0 requests blocked by the session's filter.") out.push(`the panel's count of blocked requests reads ${JSON.stringify(shown.blockedCount)}`);
  if (shown.mainBlockedCount !== '0 calls stopped in the main process.') out.push(`the panel's count of stopped calls reads ${JSON.stringify(shown.mainBlockedCount)}`);
  return out;
}

// What is wrong with the demo-mode banner once the matter is open: it must be the rules' banner,
// in words, in the notice of the Deadlines screen, which is read here while the Matter screen is
// on show. The banner's own element must not be hidden, so the notice shows it once that screen
// is opened.
function bannerProblems(shown, expectBanner) {
  const out = [];
  if (shown.bannerHidden !== false) out.push('the demo-mode banner is hidden after the matter was opened');
  if (shown.banner !== expectBanner) out.push(`the demo-mode banner reads ${JSON.stringify(shown.banner)}, not ${JSON.stringify(expectBanner)}`);
  return out;
}

// The name of the PDF a build's status line starts with ("Built <name>.", and "Wrote <name>."
// before what the check's counts come to), or null.
function pdfNameIn(status, verb) {
  const match = new RegExp(`^${verb} (.+\\.pdf)\\.`).exec(String(status));
  return match ? match[1] : null;
}

// The file name that an address on app://pdf/ ends in, as app/main/pdf-window.js pdfUrl writes it
// (the name is escaped, and follows the build's ID), or null for any other address.
function pdfUrlName(url) {
  if (typeof url !== 'string' || !url.startsWith(PDF_PREFIX)) return null;
  try {
    return decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
  } catch {
    return null;
  }
}

// What is wrong with how the report was shown, as a list of lines, empty when nothing is: the
// status line must say that this report is shown, and the PDF window's address must name it.
// shown: { status, pdfUrl }, and file is the report's path on disk.
function shownProblems({ status, pdfUrl }, file) {
  const name = path.win32.basename(String(file));
  const out = [];
  if (status !== `${name} is shown in the PDF window.`) out.push(`the status line reads ${JSON.stringify(status)}, and the report is ${name}`);
  if (pdfUrlName(pdfUrl) !== name) out.push(`the PDF window's address is ${JSON.stringify(pdfUrl)}, and the report is ${name}`);
  return out;
}

// The words the status line holds once the folder dialog has opened the matter and the page has
// read it (build issue 219): app.js's "Opened the matter <name>.", with the folder's name as the Matter
// screen shows it. matter is the matter folder's path.
function openedWords(matter) {
  return `Opened the matter ${path.win32.basename(String(matter))}.`;
}

// What is wrong with the status line once the matter is open, as a list of lines, empty when
// nothing is. The line must be those words, once the page has read the matter, and not empty or
// another line. shown: { status }.
function openedProblems({ status }, matter) {
  const words = openedWords(matter);
  return status === words ? [] : [`the status line reads ${JSON.stringify(status)} after the matter was opened, and not ${JSON.stringify(words)}`];
}

// ---- the files the builds wrote ----

// The PDF of that name in the matter's output folder, read from disk by the driver and not by the
// app: its path, or a SmokeError when it is missing, empty or not a PDF. fsImpl is node:fs.
function outputPdf(outputDir, name, fsImpl = fs) {
  const file = path.join(outputDir, name);
  let head;
  try {
    const fd = fsImpl.openSync(file, 'r');
    try {
      head = Buffer.alloc(5);
      const n = fsImpl.readSync(fd, head, 0, 5, 0);
      head = head.subarray(0, n);
    } finally {
      fsImpl.closeSync(fd);
    }
  } catch (error) {
    throw new SmokeError(`${file} cannot be read: ${error.code || error.message}`);
  }
  if (head.toString('latin1') !== '%PDF-') throw new SmokeError(`${file} does not start with %PDF-, it starts with ${JSON.stringify(head.toString('latin1'))}`);
  return file;
}

// The folder of the output folder that holds the check report. engine/report/index.js writes the
// report to <matter>/court-bundler-output/reports/ (its reportsDir), and the bundle's PDF goes in
// the output folder itself. A test holds this name to the engine's own folder.
const REPORTS_FOLDER = 'reports';

// The check report's PDF of that name, as outputPdf reads it, in the folder the engine wrote it to.
function reportPdf(outputDir, name, fsImpl = fs) {
  return outputPdf(path.join(outputDir, REPORTS_FOLDER), name, fsImpl);
}

// ---- the PATH the app is given ----

// A PATH value without each folder that holds node, npm, npx or corepack (the files Windows runs
// them by), so the app has no Node or npm beside it. exists(file) says whether a file is there.
// The folders are split and joined on ";", as Windows does.
const NODE_FILES = ['node.exe', 'node', 'npm', 'npm.cmd', 'npx', 'npx.cmd', 'corepack', 'corepack.cmd'];
function pathWithoutNode(value, exists) {
  return String(value || '')
    .split(';')
    .filter((entry) => {
      // A folder may be written in quotes, which Windows takes off.
      const folder = entry.replace(/^"(.*)"$/, '$1');
      return folder !== '' && !NODE_FILES.some((name) => exists(path.win32.join(folder, name)));
    })
    .join(';');
}

// Whether a folder lies outside the repository: not the repository, and not under it. A folder
// whose name only starts with two dots, such as ..x, is under it. p is node:path, or its win32
// form, which a test gives to try another drive on any PC.
function isOutside(repo, folder, p = path) {
  const rel = p.relative(repo, folder);
  // On another drive, path.relative gives the folder's own absolute path. The repository itself
  // gives an empty path, which is neither absolute nor a step up, so it is not outside.
  if (p.isAbsolute(rel)) return true;
  return rel === '..' || rel.startsWith(`..${p.sep}`);
}

// Why the driver refuses to start, as one line, or null. input: { platform, exe, out, matter, repo } with
// absolute paths, and stat(file) giving 'file', 'folder' or null for a path. The matter is a folder that
// tools/demo-reset made, outside the extracted zip and outside the repository, since the zip holds no demo
// (build issue 251), and the run writes its output in it.
function refusalFor({ platform, exe, out, matter, repo, stat }) {
  if (platform !== 'win32') return 'this runs on Windows only, since it starts Court Bundler.exe and tools/net-watch.ps1';
  const folder = path.dirname(exe);
  if (path.basename(exe) !== 'Court Bundler.exe' || stat(exe) !== 'file') return `${exe} is not a Court Bundler.exe`;
  if (!isOutside(repo, folder)) return `${folder} lies inside the checkout ${repo}, so the app could lean on it`;
  const app = path.join(folder, 'resources', 'app');
  if (stat(app) !== 'folder') return `${app} is not a folder, and the extracted zip should hold it`;
  // No release holds a demo, so a zip that does is refused whatever else it holds.
  if (stat(path.join(folder, DEMO)) !== null) return `${path.join(folder, DEMO)} is in the extracted zip, and no release holds a demo`;
  if (!isOutside(folder, matter)) return `the matter folder ${matter} lies inside the extracted zip ${folder}, and the matter is made outside the zip`;
  if (!isOutside(repo, matter)) return `the matter folder ${matter} lies inside the checkout ${repo}, so the run would write its output there`;
  if (stat(matter) !== 'folder') return `the matter folder ${matter} is not a folder, and the smoke test opens the matter it is given`;
  if (stat(out) !== null) return `${out} already exists. Name a new folder, so no earlier run's logs are read.`;
  return null;
}

// A copy of an environment with its PATH set to value. Windows names the variable Path, Node's
// copy of the environment keeps that spelling, and a second key spelt PATH would be a second
// variable, so the key that is there in any case is the one set.
function withPath(env, value) {
  return { ...env, [pathKey(env) || 'PATH']: value };
}

// The name an environment gives its PATH under, in whatever case, or undefined when it has none.
const pathKey = (env) => Object.keys(env).find((k) => k.toUpperCase() === 'PATH');

// A copy of an environment without PSModulePath, under any spelling of the name. net-watch runs in
// Windows PowerShell 5.1, and the step that starts this driver runs in PowerShell 7 (the workflow's
// `shell: pwsh`), whose PSModulePath names its own module folders first. Windows PowerShell started
// through Node is most likely to inherit that value and then resolve Microsoft.PowerShell.Utility to
// PowerShell 7's copy, which it cannot load, so Get-FileHash was "not recognized" (run 44728332091, and
// not shown to be the cause until a run on a runner passes this point). Microsoft's about_PSModulePath
// (the section "Starting Windows PowerShell from PowerShell 7") describes that case and says to remove
// the variable from the child's environment, and the section "Windows PowerShell startup" says it then
// builds its own from its own folders. The value is not set to Windows PowerShell's folders here, since
// PowerShell works those out.
function withoutPSModulePath(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== 'PSMODULEPATH'));
}

// The environment net-watch and the app under it are given: the one given, with no PSModulePath
// (withoutPSModulePath) and a PATH without Node or npm (pathWithoutNode), so the app has none beside it.
function netWatchEnvironment(env, exists) {
  const clean = withoutPSModulePath(env);
  const key = pathKey(clean);
  return withPath(clean, pathWithoutNode(key ? clean[key] : undefined, exists));
}

// Starts net-watch for one run and gives back what spawn gives. The environment is netWatchEnvironment
// of env, the output of the child goes to the file logFile, and the rest is netWatchCommand's. spawn is
// node:child_process's, and exists is fs.existsSync, so a test gives stand-ins.
function startNetWatch({ spawn, env, exists, cwd, logFile, ...input }) {
  const command = netWatchCommand(input);
  return spawn(command[0], command.slice(1), { cwd, env: netWatchEnvironment(env, exists), stdio: ['ignore', logFile, logFile] });
}

// The command line of net-watch for one run, as [program, ...arguments]. nodeExe is the full path
// of Node, which net-watch runs net-log-check with, since the app's PATH holds none.
function netWatchCommand({ repo, exe, app, out, nodeExe, remoteDebuggingPort, inspectPort, powershell = 'powershell.exe' }) {
  return [
    powershell,
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.win32.join(repo, 'tools', 'net-watch.ps1'),
    '-Electron',
    exe,
    '-App',
    app,
    '-Out',
    out,
    '-Node',
    nodeExe,
    '-RemoteDebuggingPort',
    String(remoteDebuggingPort),
    '-InspectPort',
    String(inspectPort),
  ];
}

// Two different free loopback ports, found by listening on both before either is let go.
async function freePorts(listen = net.createServer) {
  const servers = [];
  try {
    const ports = [];
    for (let i = 0; i < 2; i += 1) {
      const server = listen();
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      ports.push(server.address().port);
    }
    return ports;
  } finally {
    await Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve))));
  }
}

// ---- the arguments ----

// The --exe, --out and --matter of the command line, as { exe, out, matter }. A SmokeError names what is
// wrong: an unknown name, a name with no value or whose value is another flag, a name given twice, or a
// missing flag.
function parseArgs(args) {
  const found = {};
  for (let i = 0; i < args.length; i += 1) {
    const name = args[i];
    if (name !== '--exe' && name !== '--out' && name !== '--matter') throw new SmokeError(`unknown argument ${name}`);
    if (!args[i + 1] || args[i + 1].startsWith('--')) throw new SmokeError(`${name} needs a value`);
    if (name.slice(2) in found) throw new SmokeError(`${name} is given twice`);
    found[name.slice(2)] = args[(i += 1)];
  }
  if (!found.exe || !found.out || !found.matter) throw new SmokeError('name --exe, --out and --matter');
  return found;
}

// ---- the PDF window and the screenshots ----

// The first target on the debugging port that is a page of the PDF window, or undefined.
const pdfTarget = (list) => list.find((t) => t.type === 'page' && typeof t.url === 'string' && t.url.startsWith(PDF_PREFIX));

// Waits until the PDF window is listed, and gives its URL. list() reads the targets.
async function pdfWindowUrl(list, { timeoutMs = 60000, ...options } = {}) {
  const targets = await waitFor(list, (l) => Boolean(pdfTarget(l)), { what: 'the PDF window on the debugging port', timeoutMs, ...options });
  return pdfTarget(targets).url;
}

// The function that takes a screenshot: (name, { pdfWindow, optional }). It shoots the page of the
// main window, or the PDF window through a client of its own that is closed after. An optional
// shot that cannot be taken is said through say(line, { stderr: true }), and any other throws.
//   page    the client of the main window
//   list    reads the targets of the debugging port
//   open    connects to a target's address
//   shoot   (client, name) saves a screenshot of that client's window
function screenshotter({ page, list, open, shoot, say }) {
  return async (name, { pdfWindow = false, optional = false } = {}) => {
    try {
      if (!pdfWindow) return await shoot(page, name);
      const target = pdfTarget(await list());
      if (!target) throw new SmokeError('no PDF window is listed');
      const client = await open(target.webSocketDebuggerUrl);
      try {
        return await shoot(client, name);
      } finally {
        client.close();
      }
    } catch (error) {
      if (!optional) throw error;
      say(`note: skipped the screenshot ${name}, which is optional: ${error.message}`, { stderr: true });
    }
    return undefined;
  };
}

// ---- the closing of the run ----

// The limits of the closing, in milliseconds. The app is asked to quit, and given quitMs to take the
// call. Then the client on Node's inspector is let go, so the app is not held at its exit. If net-watch has not ended in netWatchMs, the page is closed, which ends the app too, since
// the app quits when its last window closes. If net-watch has not ended pageCloseMs and afterCloseMs
// later, the app is stopped by its process ID. If it has not ended afterStopMs after that, net-watch
// and the tree under it are stopped.
const CLOSE_LIMITS = { quitMs: 5000, netWatchMs: 15000, pageCloseMs: 5000, afterCloseMs: 60000, afterStopMs: 60000 };

const TIMED_OUT = Symbol('timed out');

// What a promise gives, or TIMED_OUT after ms, with the timer let go either way.
function within(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Makes one call of the closing, and says through say when it failed or had no answer in ms. A
// call that fails does not stop the closing, which goes on to the next rung.
async function attempt(call, ms, what, say) {
  const result = await within(Promise.resolve().then(call).then(() => null, (error) => error), ms);
  if (result === TIMED_OUT) say(`${what} had no answer within ${ms} ms`);
  else if (result) say(`${what} failed: ${result.message}`);
}

// Closes the run: the steps are over (or failed), and what the driver started is to end. It gives
// { code, forced, exit }: net-watch's exit code, or 'stopped' when net-watch had to be stopped, the
// list of what had to be stopped, 'the app' and 'net-watch', and the exit code of the driver
// (exitCode). A run with anything forced fails, since an app that does not close when asked, or a
// net-watch that does not end, is a fault the run must show.
//   failure       the error that failed a step, or null
//   netWatchExit  a promise of net-watch's exit code
//   quit          asks the app to quit, or undefined when the run never reached its inspector
//   closePage     closes the app's page, or undefined when it never reached the page
//   closeInspector  lets the client on Node's inspector go. It is called as soon as the quit call has
//                   returned, failed or timed out (or at once, with no quit to make), and before the
//                   wait on net-watch, since Node holds a process started with --inspect at its exit
//                   while a debugger client is still connected ("Waiting for the debugger to
//                   disconnect...")
//   closeClients    lets the page's debugging socket go, after the waits, since closePage needs it
//   stopApp         stops the app by its process ID, or undefined when that was never read
//   stopNetWatch    stops net-watch and the tree under it
//   say(line)       is told each line of the closing
async function closeDown({ failure = null, netWatchExit, quit, closePage, closeInspector = () => {}, closeClients = () => {}, stopApp, stopNetWatch = () => {}, say = () => {}, limits = CLOSE_LIMITS }) {
  const forced = [];
  if (quit) await attempt(quit, limits.quitMs, 'asking the app to quit', say);
  closeInspector();
  let code = await within(netWatchExit, limits.netWatchMs);
  let waited = limits.netWatchMs;
  let after = 'quit';
  if (code === TIMED_OUT && closePage) {
    say(`net-watch did not end within ${limits.netWatchMs} ms of the quit, so the app's page is closed`);
    await attempt(closePage, limits.pageCloseMs, "closing the app's page", say);
    code = await within(netWatchExit, limits.afterCloseMs);
    waited = limits.afterCloseMs;
    after = 'page close';
  }
  closeClients();
  if (code === TIMED_OUT) {
    say(`net-watch did not end within ${waited} ms of the ${after}, so the app is ${stopApp ? 'stopped by its process ID' : 'left running, since its process ID was never read'}`);
    forced.push('the app');
    if (stopApp) stopApp();
    code = await within(netWatchExit, limits.afterStopMs);
  }
  if (code === TIMED_OUT) {
    say(`net-watch did not end within ${limits.afterStopMs} ms of the app's stop, so it is stopped with its tree`);
    forced.push('net-watch');
    stopNetWatch();
    code = 'stopped';
  }
  return { code, forced, exit: exitCode({ failure, code, forced }) };
}

// The exit code of the driver: 0 only when no step failed, net-watch ended with exit 0 (a network call
// is its exit 1, and a stop is the code 'stopped') and nothing had to be stopped by force. Any other
// state, an unknown code or no list included, is 1.
function exitCode({ failure, code, forced }) {
  return !failure && code === 0 && Array.isArray(forced) && forced.length === 0 ? 0 : 1;
}

// The line of the steps for net-watch's end.
const netWatchLine = (code) => `net-watch: ${code === 0 ? 'pass' : code === 'stopped' ? 'FAIL, it did not end in time and was stopped' : `FAIL, exit ${code}`}, its summary in net-watch/summary.txt`;

// A promise that rejects when net-watch ends while the run is not closing, and says its exit code.
// isClosing() is read when net-watch ends.
function netWatchEndedEarly(netWatchExit, isClosing) {
  return netWatchExit.then((code) => {
    if (!isClosing()) throw new SmokeError(`net-watch ended with exit ${code} before the run was done, see net-watch-console.txt`);
  });
}

// The line that says a failure that is not a step's, or null for a step's, which runSteps has said.
function failureLine(error) {
  if (error instanceof SmokeError && error.lines) return null;
  return `step the app opened and was read: FAIL, ${error && error.message !== undefined ? error.message : error}`;
}

// ---- the steps ----

// Runs the steps in order. Each is { name, run }. A step that throws stops the run with a
// SmokeError that names it, and the lines so far, ending in the failure, are in error.lines. On
// success the lines are returned. log(line) is told each line as it is made.
async function runSteps(steps, { log = () => {} } = {}) {
  const lines = [];
  const say = (line) => {
    lines.push(line);
    log(line);
  };
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      say(`step ${step.name}: FAIL, ${error.message}`);
      const failure = new SmokeError(`step "${step.name}" failed: ${error.message}`);
      failure.lines = lines;
      throw failure;
    }
    say(`step ${step.name}: pass`);
  }
  return lines;
}

// The steps of the drive, from the first screen to the report. page.eval(expression) and
// main.eval(expression) give what a script gives in the page and in the main process, page.screenshot(name)
// saves a screenshot, page.pdfWindow() resolves when the PDF window is open and says its URL, and
// outputDir is the matter's output folder. expect is firstScreenProblems' reference and
// expectBanner the rules' banner. wait is waitFor's, so a test shortens it.
function driveSteps({ page, main, matter, outputDir, expect, expectBanner, fsImpl = fs, wait = waitFor }) {
  const click = (id) => page.eval(`document.getElementById(${JSON.stringify(id)}).click()`);
  const until = (what, expression, test, timeoutMs) => wait(() => page.eval(expression), test, { what, timeoutMs });
  const status = () => page.eval("document.getElementById('status').textContent");
  const rows = (id) => `document.getElementById(${JSON.stringify(id)}).rows.length`;
  const picked = {};
  return [
    {
      name: 'first screen: the Matter screen with its notice and the release marker, and the data panel filled with no press',
      async run() {
        const shown = await until('the data panel filling', SCREEN, (s) => Array.isArray(s.electron) && s.electron.length > 0 && s.status === '', 60000);
        const problems = firstScreenProblems(shown, expect);
        if (problems.length) throw new SmokeError(problems.join('. '));
        await page.screenshot('01-first-screen');
      },
    },
    {
      name: 'the folder dialog answered with the matter given',
      async run() {
        const said = await main.eval(
          `(() => { const { dialog } = ${MAIN_ELECTRON}; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(matter)}] }); return typeof dialog.showOpenDialog; })()`,
        );
        if (said !== 'function') throw new SmokeError(`the main process gave ${JSON.stringify(said)} after the dialog was replaced`);
        await click('choose-matter');
        await until("the saved inputs of the matter's bundle screen", "[...document.querySelectorAll('#bundle-saved button.pick')].map((b) => b.firstElementChild.textContent)", (o) => o.includes('state-agreed'), 60000);
        // The page reads the users, the lock and the panel after the saved inputs. The top bar names who acts
        // in the same draw that writes the lock's banner, so it is read once the top bar does and the status line
        // says the matter is open (build issue 219), which the page's last read of the panel writes.
        const shown = await until('the top bar naming who acts and the status line saying the matter is open', SCREEN, (s) => s.acting !== '' && s.status === openedWords(matter), 60000).catch(() => page.eval(SCREEN));
        const problems = [...bannerProblems(shown, expectBanner), ...openedProblems(shown, matter)];
        if (problems.length) throw new SmokeError(problems.join('. '));
      },
    },
    {
      name: 'a bundle built from the matter, and its PDF on disk',
      async run() {
        await click('show-bundle');
        // The saved inputs are a list (build issue 203): state-agreed is pressed in it by its name, which opens
        // it, and "Fill the form" fills the form from the opened one, as the demo's steps word it.
        const chosen = await page.eval(
          `(() => { const b = [...document.querySelectorAll('#bundle-saved button.pick')].find((x) => x.firstElementChild.textContent === ${JSON.stringify('state-agreed')}); if (!b) return false; b.click(); return true; })()`,
        );
        if (chosen !== true) throw new SmokeError('the list of saved inputs of the bundle screen holds no state-agreed to press');
        await click('bundle-fill');
        await until("the bundle's documents filling", rows('bundle-documents'), (n) => n > 0, 60000);
        await click('bundle-build');
        await until('the bundle built', "({ status: document.getElementById('status').textContent, tables: document.querySelectorAll('#bundle-built table').length, show: !document.getElementById('bundle-show').disabled })", (s) => pdfNameIn(s.status, 'Built') && s.tables > 0 && s.show, 120000);
        const name = pdfNameIn(await status(), 'Built');
        picked.bundle = outputPdf(outputDir, name, fsImpl);
        await page.screenshot('02-bundle-built');
      },
    },
    {
      name: 'the check report run on that bundle, and opened in the PDF window',
      async run() {
        await click('show-check');
        await click('check-built');
        await until('the built bundle in the check form', rows('check-files'), (n) => n > 0, 60000);
        await click('check-run');
        await until('the check run', "({ status: document.getElementById('status').textContent, tables: document.querySelectorAll('#check-result table').length, show: !document.getElementById('check-show').disabled })", (s) => pdfNameIn(s.status, 'Wrote') && s.tables > 0 && s.show, 120000);
        const name = pdfNameIn(await status(), 'Wrote');
        picked.report = reportPdf(outputDir, name, fsImpl);
        await page.screenshot('03-check-report');
        await click('check-show');
        const said = await until('the status line saying a PDF is shown', "document.getElementById('status').textContent", (s) => / is shown in the PDF window\.$/.test(s), 60000);
        picked.pdfUrl = await page.pdfWindow();
        await page.screenshot('04-pdf-window', { pdfWindow: true, optional: true });
        const problems = shownProblems({ status: said, pdfUrl: picked.pdfUrl }, picked.report);
        if (problems.length) throw new SmokeError(problems.join('. '));
      },
    },
    {
      name: 'the data panel read again: nothing blocked, and the bundle and the report among its files',
      async run() {
        await click('show-panel');
        await click('refresh');
        const shown = await until('the panel read again', `(() => ({ ...${SCREEN}, files: [...document.querySelectorAll('#files button.pick')].map((b) => b.firstElementChild.textContent) }))()`, (s) => s.status === '' && Array.isArray(s.files) && s.files.length > 0, 60000);
        const problems = blockedProblems(shown);
        for (const file of [picked.bundle, picked.report]) {
          const base = path.win32.basename(file);
          if (!shown.files.some((f) => f.endsWith(`/${base}`) || f === base)) problems.push(`the panel's files do not list ${base}, which is on disk`);
        }
        if (problems.length) throw new SmokeError(problems.join('. '));
      },
    },
  ];
}

module.exports = {
  CHECKSUM_PASSES,
  releaseMarker,
  PLAIN_NOTICE,
  UI_URL,
  PDF_PREFIX,
  SCREEN,
  SmokeError,
  connect,
  evaluate,
  listTargets,
  waitFor,
  firstScreenProblems,
  blockedProblems,
  bannerProblems,
  pdfNameIn,
  shownProblems,
  openedWords,
  openedProblems,
  outputPdf,
  reportPdf,
  REPORTS_FOLDER,
  pathWithoutNode,
  isOutside,
  refusalFor,
  withPath,
  withoutPSModulePath,
  netWatchEnvironment,
  startNetWatch,
  netWatchCommand,
  parseArgs,
  pdfTarget,
  pdfWindowUrl,
  screenshotter,
  CLOSE_LIMITS,
  closeDown,
  exitCode,
  netWatchLine,
  netWatchEndedEarly,
  failureLine,
  QUIT,
  MAIN_ELECTRON,
  freePorts,
  runSteps,
  driveSteps,
};
