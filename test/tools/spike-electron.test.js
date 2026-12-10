'use strict';

// The spike's Electron side: the gate that refuses an electron.exe that does not
// match the pin, the network block, the session's request filter, and the glyph
// probe of SP8. The block and the filter are checked in plain Node, and so are
// the parts of the steps that take Electron's objects as arguments. The probe
// needs Chromium's canvas, so its test runs only in the pinned Electron, named by
// CB_ELECTRON, by hand on the build machine.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root, tempDir, writeFile, runTool } = require('./helpers');
const { waitingReason } = require('../../tools/lib/spike/electron');
const { isLocalUrl, lockDown, runSteps, sp8, STEP_MARK } = require('../../tools/lib/spike/checks');
const { readManifest } = require('../../fixtures/lib/manifest');

const NET_BLOCK = path.join(root, 'app', 'main', 'net-block.js');
const NET_CALLS = path.join(root, 'tools', 'lib', 'spike', 'net-calls.js');

const ELECTRON = process.env.CB_ELECTRON;
const ELECTRON_SKIP = process.env.CI
  ? 'needs Electron, which CI does not have. Run by hand on the build machine'
  : !ELECTRON
    ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>'
    : false;

test('the spike refuses an electron.exe that does not match the pin, before any step runs', (t) => {
  const exe = path.join(tempDir(t), 'electron.exe');
  writeFile(exe, 'synthetic electron.exe bytes');
  const r = runTool('spike', ['--electron', exe]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^spike: refused: .*electron\.exe does not match the pinned hash in tools\/electron-pin\.json/m);
  assert.doesNotMatch(r.stdout, /SP\d|The PC|spike table/, 'a step ran');
});

test('the spike refuses an electron.exe that does not exist, before any step runs', (t) => {
  const r = runTool('spike', ['--electron', path.join(tempDir(t), 'no-such', 'electron.exe')]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^spike: refused: .*electron\.exe does not exist/m);
  assert.doesNotMatch(r.stdout, /SP\d|The PC|spike table/, 'a step ran');
});

test('the gate gives a plain reason when the pin does not exist', (t) => {
  const exe = path.join(tempDir(t), 'electron.exe');
  writeFile(exe, 'x');
  assert.match(waitingReason(exe, path.join(path.dirname(exe), 'electron-pin.json')), /does not exist/);
});

// Runs code in a fresh Node process with the spike's network block loaded first.
// The code runs only when every function on the guard's own list is the block's,
// so a block that is broken, or was never complete, fails the test without a call
// being made.
function runWithBlock(code, block = NET_BLOCK) {
  const guard = `const missed = require(${JSON.stringify(NET_CALLS)}).unblocked(); if (missed.length) { console.error('not blocked: ' + missed.join(', ')); process.exit(3); }`;
  return spawnSync(process.execPath, ['-e', `const block = require(${JSON.stringify(block)});\n${guard}\n${code}`], { encoding: 'utf8', timeout: 20000 });
}
function withBlock(code) {
  const r = runWithBlock(code);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('SP10 the guard stops before any call when the block leaves a function out', (t) => {
  // A copy of the block with https.get left out of its list. Nothing after the
  // guard makes a call, so a guard that misses the gap makes none either.
  const source = fs.readFileSync(NET_BLOCK, 'utf8');
  const short = source.replace("[https, 'https', ['request', 'get']]", "[https, 'https', ['request']]");
  assert.notEqual(short, source, 'the block list changed shape');
  const copy = path.join(tempDir(t), 'net-block.js');
  fs.writeFileSync(copy, short);
  const r = runWithBlock(`console.log('the guard let it through');`, copy);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /not blocked: https\.get/);
  assert.doesNotMatch(r.stdout, /let it through/);
});

test('SP10 a fetch given a Request is logged with its URL', () => {
  const out = withBlock(`try { fetch(new Request('https://example.invalid/')); } catch {} console.log(JSON.stringify(block.log));`);
  assert.deepEqual(out, [{ name: 'fetch', target: 'https://example.invalid/' }]);
});

test('SP10 a fetch, an https.get and a net.connect to example.invalid each throw the block error', () => {
  const out = withBlock(`
    (async () => {
      const results = {};
      for (const [name, call] of require(${JSON.stringify(NET_CALLS)}).NET_CALLS) {
        try { await call(); results[name] = 'returned'; } catch (e) { results[name] = e.message; }
      }
      console.log(JSON.stringify({ results, log: block.log, intact: block.intact() }));
    })();
  `);
  assert.deepEqual(out.results, { fetch: 'network blocked: fetch', 'https.get': 'network blocked: https.get', 'net.connect': 'network blocked: net.connect' });
  assert.deepEqual(
    out.log.map((e) => e.name),
    ['fetch', 'https.get', 'net.connect'],
  );
  assert.ok(out.log.every((e) => /example\.invalid/.test(e.target)), JSON.stringify(out.log));
  assert.equal(out.intact, true);
});

test('SP10 the block covers http, https, net, tls, dgram, fetch and WebSocket', () => {
  const out = withBlock(`
    const names = { http: ['request', 'get'], https: ['request', 'get'], net: ['connect', 'createConnection'], tls: ['connect'], dgram: ['createSocket'] };
    const thrown = [];
    for (const [mod, fns] of Object.entries(names)) for (const fn of fns) {
      try { require('node:' + mod)[fn]('http://127.0.0.1:9/'); } catch (e) { thrown.push(e.message); }
    }
    for (const g of ['fetch', 'WebSocket']) { try { globalThis[g]('ws://127.0.0.1:9/'); } catch (e) { thrown.push(e.message); } }
    console.log(JSON.stringify(thrown));
  `);
  assert.equal(out.length, 10);
  assert.ok(out.every((m) => /^network blocked: /.test(m)), out.join(', '));
});

test("SP10 the guard's own list names every function the block replaces", () => {
  const { MUST_BLOCK } = require(NET_CALLS);
  assert.deepEqual(
    [...MUST_BLOCK].sort(),
    ['http.request', 'http.get', 'https.request', 'https.get', 'net.connect', 'net.createConnection', 'tls.connect', 'dgram.createSocket', 'fetch', 'WebSocket'].sort(),
  );
});

test('SP10 a block that was undone is reported as not intact', () => {
  const out = withBlock(`require('node:https').get = function undone() {}; console.log(JSON.stringify(block.intact()));`);
  assert.equal(out, false);
});
test('SP10 sp10.js loads the network block before any other module', () => {
  const source = fs.readFileSync(path.join(root, 'tools', 'spike-electron', 'sp10.js'), 'utf8');
  const first = /require\(\s*'([^']+)'\s*\)/.exec(source);
  assert.equal(first[1], './net-block');
  // The calls are made only behind the guard's own list. sp10.js runs only in
  // Electron, so its guard line is read here.
  assert.match(source, /result\.unblocked = unblocked\(\);\s+result\.blockIntact = block\.intact\(\) && result\.unblocked\.length === 0;/);
  assert.ok(source.indexOf('if (result.blockIntact)') < source.indexOf('await call()'), 'sp10.js calls before the guard');
});

test('the Electron steps load the network block before any other module', () => {
  const source = fs.readFileSync(path.join(root, 'tools', 'spike-electron', 'main.js'), 'utf8');
  const first = /require\(\s*'([^']+)'\s*\)/.exec(source);
  assert.equal(first[1], './net-block');
});

test('the gate refuses a folder given as electron.exe with a plain reason', (t) => {
  const r = runTool('spike', ['--electron', tempDir(t)]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^spike: refused: .* is not a file$/m);
  assert.doesNotMatch(r.stderr, /\n\s+at |EISDIR/, 'a stack trace was printed');
});

test('the gate refuses a pin that is not JSON with a plain reason', (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'electron.exe');
  const pin = path.join(dir, 'electron-pin.json');
  writeFile(exe, 'x');
  writeFile(pin, '{ not json');
  assert.match(waitingReason(exe, pin), /^refused: tools\/electron-pin\.json is not JSON/);
  writeFile(pin, 'null');
  assert.match(waitingReason(exe, pin), /^refused: .* does not match the pinned hash/);
});

test('the session lets a file URL through only when it has no host', () => {
  for (const url of ['file:///C:/x/a.html', 'file://localhost/C:/x/a.pdf', 'data:text/html,x', 'blob:file:///1', 'devtools://devtools/x', 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html', 'chrome://resources/x']) {
    assert.equal(isLocalUrl(url), true, url);
  }
  for (const url of ['file://host/share/x', 'file:\\\\host\\share\\x', 'http://127.0.0.1/', 'https://example.invalid/', 'ws://x/', 'not a url']) {
    assert.equal(isLocalUrl(url), false, url);
  }
});

// A stand-in for Electron's session.defaultSession that keeps the handlers given.
function standInSession() {
  const set = {};
  return {
    set,
    setSpellCheckerEnabled: (on) => (set.spellCheck = on),
    setPermissionRequestHandler: (handler) => (set.permission = handler),
    webRequest: { onBeforeRequest: (handler) => (set.request = handler) },
  };
}

test('the session lets through what isLocalUrl allows, and cancels and keeps the rest', () => {
  const session = standInSession();
  const cancelled = [];
  lockDown(session, cancelled);
  const answer = (url) => {
    let given;
    session.set.request({ url }, (response) => (given = response));
    return given;
  };
  assert.deepEqual(answer('file:///C:/x/a.html'), {});
  assert.deepEqual(answer('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html'), {});
  assert.deepEqual(answer('https://example.invalid/'), { cancel: true });
  assert.deepEqual(answer('file://host/share/x'), { cancel: true });
  assert.deepEqual(cancelled, ['https://example.invalid/', 'file://host/share/x']);
  let granted;
  session.set.permission({}, 'media', (ok) => (granted = ok));
  assert.equal(granted, false);
  assert.equal(session.set.spellCheck, false);
});

test('the steps run in turn, each marked as it starts, and a step that throws keeps its error under its own key', async () => {
  const events = [];
  const blockLog = [];
  const steps = [
    ['sp4', async () => (events.push('run sp4'), { renderMs: 1 })],
    [
      'sp7',
      async () => {
        events.push('run sp7');
        // A call the block stops during a step is in the log read at the end.
        blockLog.push({ name: 'fetch', target: 'https://example.invalid/' });
        throw new Error('printToPDF failed');
      },
    ],
    ['sp8', async () => (events.push('run sp8'), { stopped: true })],
  ];
  const result = await runSteps(steps, { cancelled: ['https://x.invalid/'], blockLog, print: (line) => events.push(line) });
  assert.deepEqual(events, [`${STEP_MARK}sp4`, 'run sp4', `${STEP_MARK}sp7`, 'run sp7', `${STEP_MARK}sp8`, 'run sp8']);
  assert.deepEqual(result, {
    sp4: { renderMs: 1 },
    sp7: { error: 'printToPDF failed' },
    sp8: { stopped: true },
    blocked: ['https://x.invalid/'],
    netBlocked: ['fetch https://example.invalid/'],
  });
});

// A stand-in for the glyph probe's render: it stops on U+10FFFD, as the probe
// does, unless told to pass everything.
const probeStandIn = (calls, { passAll = false } = {}) => async (name, text) => {
  calls.push(name);
  if (!passAll && text.includes('\u{10FFFD}')) throw new Error('the index uses characters no installed font covers: U+10FFFD');
  return Buffer.from('%PDF-1.7 synthetic');
};

test('SP8 removes a PDF an earlier run left, so a stopped build is seen to write none', async (t) => {
  const keep = tempDir(t);
  const out = path.join(keep, 'sp8-should-not-exist.pdf');
  writeFile(out, 'left by an earlier run');
  const calls = [];
  const r = await sp8(keep, 'Tenancy குத்தகை', probeStandIn(calls));
  assert.deepEqual(r, { stopped: true, message: 'the index uses characters no installed font covers: U+10FFFD', written: false, descriptionPasses: true });
  assert.deepEqual(calls, ['sp8-probe.html', 'sp8-description.html']);
  // A probe that lets the character through writes the PDF, and it is seen.
  const missed = await sp8(keep, 'Tenancy', probeStandIn([], { passAll: true }));
  assert.deepEqual([missed.stopped, missed.written], [false, true]);
});

test('the Electron steps call the plain helpers and keep none of their logic', () => {
  const source = fs.readFileSync(path.join(root, 'tools', 'spike-electron', 'main.js'), 'utf8');
  assert.match(source, /lockDown\(session\.defaultSession, cancelled\)/);
  assert.match(source, /return runSteps\(\s*\[/);
  assert.match(source, /sp8\(keep, description, probedText\)/);
  assert.doesNotMatch(source, /onBeforeRequest|rmSync\(out|block\.log\.map/);
});

// Runs the glyph probe in the pinned Electron's render window on each text.
function probe(t, texts) {
  const dir = tempDir(t);
  const input = path.join(dir, 'texts.json');
  const result = path.join(dir, 'result.json');
  fs.writeFileSync(input, JSON.stringify(texts));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(ELECTRON, [path.join(root, 'tools', 'spike-electron', 'main.js'), '--mode=probe', `--input=${input}`, `--result=${result}`, `--data=${dir}`], { encoding: 'utf8', env, timeout: 60000, windowsHide: true });
  assert.ok(fs.existsSync(result), `no result (exit ${r.status})\n${r.stderr}`);
  return JSON.parse(fs.readFileSync(result, 'utf8'));
}

test('SP8 the glyph probe stops on a character no installed font covers and names it', { skip: ELECTRON_SKIP }, (t) => {
  assert.equal(waitingReason(ELECTRON), null, 'CB_ELECTRON must be the pinned electron.exe');
  const [missing] = probe(t, ['Index check \u{10FFFD}']);
  assert.deepEqual(missing, { stopped: true, message: 'the index uses characters no installed font covers: U+10FFFD' });
});

test('SP8 the glyph probe passes a string that the fonts of the stack cover', { skip: ELECTRON_SKIP }, (t) => {
  const description = readManifest('unicode').documents[0].description;
  const results = probe(t, [description, 'No. (To be numbered serially) Original/Copy Page 0123456789']);
  assert.deepEqual(results, [{ stopped: false }, { stopped: false }]);
});
