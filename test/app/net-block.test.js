'use strict';

// The app's network block (app/main/net-block.js), widened as ruled on build issue 6 (F3):
// each function it replaces throws the block's error and writes one entry to the
// block log. Each case runs in a fresh Node process with the block loaded first,
// and calls only behind the guard's own list (must-block.js), aimed at loopback.
// Electron's own functions are replaced by blockElectron, checked here with
// stand-ins and in the pinned Electron by electron.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const NET_BLOCK = path.join(root, 'app', 'main', 'net-block.js');
const MUST_BLOCK = path.join(__dirname, 'must-block.js');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-net-block-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Runs code in a fresh Node process with the block loaded first. The code runs
// only when every function on the guard's own list is the block's.
function runWithBlock(code, block = NET_BLOCK) {
  const guard = `const missed = require(${JSON.stringify(MUST_BLOCK)}).unblocked(); if (missed.length) { console.error('not blocked: ' + missed.join(', ')); process.exit(3); }`;
  return spawnSync(process.execPath, ['-e', `const block = require(${JSON.stringify(block)});\n${guard}\n${code}`], { encoding: 'utf8', timeout: 30000 });
}
function withBlock(code) {
  const r = runWithBlock(code);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('each function of the widened block throws the block error and writes one entry to the block log', () => {
  const out = withBlock(`
    const results = [];
    for (const [name, , call] of require(${JSON.stringify(MUST_BLOCK)}).NODE) {
      const before = block.log.length;
      let message = 'returned';
      try { call(); } catch (e) { message = e.message; }
      results.push({ name, message, added: block.log.slice(before) });
    }
    console.log(JSON.stringify(results));
  `);
  const { NODE } = require(MUST_BLOCK);
  assert.equal(out.length, NODE.length);
  for (const r of out) {
    assert.equal(r.message, `network blocked: ${r.name}`, r.name);
    assert.equal(r.added.length, 1, `${r.name}: ${JSON.stringify(r.added)}`);
    assert.equal(r.added[0].name, r.name);
    // Every call names loopback, except a socket made with no address.
    if (r.name !== 'dgram.createSocket') assert.match(r.added[0].target, /127\.0\.0\.1/, `${r.name}: ${r.added[0].target}`);
  }
});

test('the guard stops before any call when the block leaves a function out', (t) => {
  const source = fs.readFileSync(NET_BLOCK, 'utf8');
  for (const [from, to, missed] of [
    ["'lookupService', ", '', 'dns.lookupService'],
    ["[childProcess, 'child_process', ['spawn', ", "[childProcess, 'child_process', [",'child_process.spawn'],
    ["[net.Socket.prototype, 'net.Socket', ['connect']],", '', 'net.Socket.connect'],
  ]) {
    const short = source.replace(from, to);
    assert.notEqual(short, source, `the block list changed shape: ${from}`);
    const copy = path.join(tempDir(t), 'net-block.js');
    fs.writeFileSync(copy, short);
    const r = runWithBlock(`console.log('the guard let it through');`, copy);
    assert.equal(r.status, 3, r.stdout + r.stderr);
    assert.match(r.stderr, new RegExp(`not blocked: ${missed.replace('.', '\\.')}`));
    assert.doesNotMatch(r.stdout, /let it through/);
  }
});

test('every lookup, resolve and reverse function of dns and dns/promises is blocked, those of Resolver too', () => {
  const out = withBlock(`
    const dns = require('node:dns');
    const holders = { dns, 'dns.promises': dns.promises, 'dns.Resolver': dns.Resolver.prototype, 'dns.promises.Resolver': dns.promises.Resolver.prototype };
    const open = [];
    for (const [label, h] of Object.entries(holders)) {
      for (const k of Object.getOwnPropertyNames(h)) {
        if (/^(lookup|resolve|reverse)/.test(k) && typeof h[k] === 'function' && h[k].name !== 'blocked') open.push(label + '.' + k);
      }
    }
    console.log(JSON.stringify({ open, same: require('node:dns/promises') === dns.promises }));
  `);
  assert.deepEqual(out.open, []);
  assert.equal(out.same, true);
});

test('intact() is true with the block in place and false once any replaced function is put back', () => {
  for (const undo of ["require('node:dns').lookup = function undone() {}", "require('node:net').Socket.prototype.connect = function undone() {}", "require('node:worker_threads').Worker = class undone {}", 'globalThis.fetch = function undone() {}']) {
    const out = withBlock(`const was = block.intact(); ${undo}; console.log(JSON.stringify([was, block.intact()]));`);
    assert.deepEqual(out, [true, false], undo);
  }
});

test('a fetch given a Request is logged with its URL, and net.connect with its host and port', () => {
  const out = withBlock(`
    try { fetch(new Request('http://127.0.0.1:9/a')); } catch {}
    try { require('node:net').connect({ host: '127.0.0.1', port: 9 }); } catch {}
    try { require('node:net').connect(9); } catch {}
    console.log(JSON.stringify(block.log));
  `);
  assert.deepEqual(out, [
    { name: 'fetch', target: 'http://127.0.0.1:9/a' },
    { name: 'net.connect', target: '127.0.0.1:9' },
    { name: 'net.connect', target: 'localhost:9' },
  ]);
});

// Stand-ins for the parts of Electron the block replaces.
function fakeElectron() {
  const listeners = {};
  return {
    net: { request: () => 'request', fetch: () => 'fetch', resolveHost: () => 'resolveHost', WebSocket: class WebSocket {}, isOnline: () => true },
    shell: { openExternal: () => 'opened', openPath: () => 'path', showItemInFolder: () => 'shown', beep: () => 'beep' },
    utilityProcess: { fork: () => 'forked' },
    autoUpdater: { checkForUpdates: () => 'checked', setFeedURL: () => 'set', quitAndInstall: () => 'installed' },
    app: { on: (name, fn) => (listeners[name] = fn), setProxy: () => 'set', configureHostResolver: () => 'configured', resolveProxy: () => 'DIRECT', relaunch: () => 'relaunched', setLoginItemSettings: () => 'login item', setAsDefaultProtocolClient: () => true, setJumpList: () => 'ok', setUserTasks: () => true },
    listeners,
  };
}

test("blockElectron replaces Electron's net, shell's openExternal, openPath and showItemInFolder, utilityProcess.fork, autoUpdater, app's setProxy, configureHostResolver and the five calls that name a program to start, every session's fetch, resolveHost, preconnect, downloads and setProxy, and every web contents' downloadURL", () => {
  const out = withBlock(`
    const electron = (${fakeElectron.toString()})();
    block.blockElectron(electron);
    const session = { fetch: () => 'fetched', resolveHost: () => 'resolved', preconnect: () => 'connected', downloadURL: () => 'downloaded', createInterruptedDownload: () => 'resumable', setProxy: () => 'set', resolveProxy: () => 'DIRECT', getCacheSize: () => 0 };
    electron.listeners['session-created'](session);
    const contents = { downloadURL: () => 'downloaded', loadURL: () => 'loaded' };
    electron.listeners['web-contents-created']({}, contents);
    const calls = {
      'electron.net.request': () => electron.net.request('http://127.0.0.1:9/'),
      'electron.net.fetch': () => electron.net.fetch('http://127.0.0.1:9/'),
      'electron.net.resolveHost': () => electron.net.resolveHost('127.0.0.1'),
      'electron.net.WebSocket': () => new electron.net.WebSocket('ws://127.0.0.1:9/'),
      'shell.openExternal': () => electron.shell.openExternal('http://127.0.0.1:9/'),
      'shell.openPath': () => electron.shell.openPath('//127.0.0.1/share/x.pdf'),
      'shell.showItemInFolder': () => electron.shell.showItemInFolder('//127.0.0.1/share/x.pdf'),
      'utilityProcess.fork': () => electron.utilityProcess.fork('127.0.0.1.js'),
      'autoUpdater.setFeedURL': () => electron.autoUpdater.setFeedURL({ url: 'http://127.0.0.1:9/' }),
      'autoUpdater.checkForUpdates': () => electron.autoUpdater.checkForUpdates(),
      'app.setProxy': () => electron.app.setProxy({ pacScript: 'http://127.0.0.1:9/proxy.pac' }),
      'app.configureHostResolver': () => electron.app.configureHostResolver({ secureDnsMode: 'secure', secureDnsServers: ['https://127.0.0.1:9/dns-query'] }),
      'app.relaunch': () => electron.app.relaunch({ execPath: '//127.0.0.1/share/x.exe' }),
      'app.setLoginItemSettings': () => electron.app.setLoginItemSettings({ openAtLogin: true, path: '//127.0.0.1/share/x.exe' }),
      'app.setAsDefaultProtocolClient': () => electron.app.setAsDefaultProtocolClient('court-bundler-test', '//127.0.0.1/share/x.exe'),
      'app.setJumpList': () => electron.app.setJumpList([{ type: 'tasks', items: [{ type: 'task', title: 'Test', program: '//127.0.0.1/share/x.exe' }] }]),
      'app.setUserTasks': () => electron.app.setUserTasks([{ program: '//127.0.0.1/share/x.exe', arguments: '', iconPath: '', iconIndex: 0, title: 'Test', description: 'Test' }]),
      'session.fetch': () => session.fetch('http://127.0.0.1:9/'),
      'session.resolveHost': () => session.resolveHost('127.0.0.1'),
      'session.preconnect': () => session.preconnect({ url: 'http://127.0.0.1:9/' }),
      'session.downloadURL': () => session.downloadURL('http://127.0.0.1:9/'),
      'session.createInterruptedDownload': () => session.createInterruptedDownload({ path: 'x', urlChain: ['http://127.0.0.1:9/'] }),
      'session.setProxy': () => session.setProxy({ pacScript: 'http://127.0.0.1:9/proxy.pac' }),
      'webContents.downloadURL': () => contents.downloadURL('http://127.0.0.1:9/'),
    };
    const messages = {};
    for (const [name, call] of Object.entries(calls)) { try { messages[name] = call(); } catch (e) { messages[name] = e.message; } }
    const intact = block.intact();
    session.fetch = function undone() {};
    console.log(JSON.stringify({ messages, log: block.log, intact, after: block.intact(), kept: [electron.net.isOnline(), electron.shell.beep(), electron.app.resolveProxy(), session.getCacheSize(), session.resolveProxy(), contents.loadURL()] }));
  `);
  for (const [name, message] of Object.entries(out.messages)) assert.equal(message, `network blocked: ${name}`);
  assert.deepEqual(
    out.log.map((e) => e.name),
    Object.keys(out.messages),
  );
  // An interrupted download's chain of URLs, a proxy's settings, a host
  // resolver's, and the program a relaunch, login item, protocol handler, jump
  // list or user task names give no address as the target (a protocol
  // handler's target is its scheme's name).
  const untargeted = ['autoUpdater.checkForUpdates', 'app.setProxy', 'app.configureHostResolver', 'app.relaunch', 'app.setLoginItemSettings', 'app.setAsDefaultProtocolClient', 'app.setJumpList', 'app.setUserTasks', 'session.createInterruptedDownload', 'session.setProxy'];
  for (const e of out.log.filter((x) => !untargeted.includes(x.name))) assert.match(e.target, /127\.0\.0\.1/, e.name);
  assert.equal(out.intact, true);
  assert.equal(out.after, false, 'a session fetch put back is not seen');
  assert.deepEqual(out.kept, [true, 'beep', 'DIRECT', 0, 'DIRECT', 'loaded']);
});

test('the block holds no list of its own that the guard list does not name', () => {
  // Every name the block replaces in plain Node is on the guard's list, so the
  // guard sees the whole block.
  const out = withBlock('console.log(JSON.stringify(block.names()));');
  const { NODE } = require(MUST_BLOCK);
  const guarded = new Set(NODE.map(([n]) => n));
  // The guard names a sample of the dns functions, which the dns test covers whole.
  const missing = out.filter((n) => !guarded.has(n) && !/^dns\./.test(n));
  assert.deepEqual(missing, []);
});
