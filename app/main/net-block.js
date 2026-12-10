'use strict';

// The network block of spec section 4.2, widened as ruled on build issue 6 (F3). The main
// process loads it before any other module. It replaces each function below with
// one that throws and writes to the block log:
//
//   globalThis    fetch, WebSocket
//   http, https   request, get, and Agent.prototype.createConnection
//   http2         connect
//   net           connect, createConnection, and Socket.prototype.connect
//   tls           connect, TLSSocket
//   dgram         createSocket, and Socket.prototype send, connect and bind
//   dns           every lookup, resolve and reverse function, of dns, of
//                 dns/promises and of each Resolver
//   child_process spawn, spawnSync, exec, execSync, execFile, execFileSync,
//                 fork, and ChildProcess.prototype.spawn
//   worker_threads Worker
//
// In Electron's main process, the entry point (main.js) then passes Electron's
// module to blockElectron, which replaces net's request, fetch, resolveHost and
// WebSocket, shell's openExternal, openPath and showItemInFolder,
// utilityProcess.fork (a Node process the block is not in), autoUpdater's
// checkForUpdates and setFeedURL, app's setProxy and configureHostResolver, the
// fetch, resolveHost, preconnect, downloadURL, createInterruptedDownload and
// setProxy of every session as it is made, and the downloadURL of every web
// contents as it is made. The session's request filter (session.js) does not see
// the main process's own calls, so this closes that gap. The spike's SP10 runs
// this file.
//
// The block replaces the public modules and Electron's calls. It does not
// replace Node's native bindings (process.binding) or inspector, which only code
// already running in the main process can reach.

const http = require('node:http');
const https = require('node:https');
const http2 = require('node:http2');
const net = require('node:net');
const tls = require('node:tls');
const dgram = require('node:dgram');
const dns = require('node:dns');
const childProcess = require('node:child_process');
const workerThreads = require('node:worker_threads');

const log = [];
// Each replacement as { name, holder, key, fn }, so intact() can check it is still
// in place.
const replaced = [];

const MAX_TARGET = 300;

// What a call was aimed at: a URL, a fetch Request, an options object, a command
// and its arguments, the port and host of net.connect(port, host), or the port
// and address after a datagram's bytes.
function targetOf(args) {
  const [first, second] = args;
  if (typeof first === 'string') return Array.isArray(second) ? [first, ...second].join(' ') : first;
  if (typeof first === 'number') return `${typeof second === 'string' ? second : 'localhost'}:${first}`;
  if (first instanceof Uint8Array) {
    const at = args.findIndex((a, i) => i > 1 && typeof a === 'string');
    return at > 1 ? targetOf(args.slice(at - 1)) : '';
  }
  if (!first || typeof first !== 'object') return '';
  if (first.href || first.url) return first.href || first.url;
  if (first.file) return (Array.isArray(first.args) ? first.args : [first.file]).join(' ');
  const host = first.host || first.hostname;
  return host ? `${host}${first.port ? `:${first.port}` : ''}` : '';
}

// Puts fn in holder[key], and fails closed if the holder does not keep it.
function put(holder, key, fn) {
  try {
    holder[key] = fn;
  } catch {
    // a read-only property, defined again below
  }
  if (holder[key] !== fn) Object.defineProperty(holder, key, { value: fn, writable: true, configurable: true });
  if (holder[key] !== fn) throw new Error(`the network block could not replace ${key}`);
}

function block(holder, label, keys) {
  for (const key of keys) {
    const name = label ? `${label}.${key}` : key;
    const fn = function blocked(...args) {
      const target = targetOf(args);
      log.push({ name, target: target ? String(target).slice(0, MAX_TARGET) : '' });
      throw new Error(`network blocked: ${name}`);
    };
    put(holder, key, fn);
    replaced.push({ name, holder, key, fn });
  }
}

const DNS = ['lookup', 'lookupService', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCaa', 'resolveCname', 'resolveMx', 'resolveNaptr', 'resolveNs', 'resolvePtr', 'resolveSoa', 'resolveSrv', 'resolveTlsa', 'resolveTxt', 'reverse'];
const RESOLVER = DNS.filter((k) => k !== 'lookup' && k !== 'lookupService');

// The Resolver classes are read before their module's functions are replaced.
const TARGETS = [
  [globalThis, '', ['fetch', 'WebSocket']],
  [http, 'http', ['request', 'get']],
  [https, 'https', ['request', 'get']],
  [http.Agent.prototype, 'http.Agent', ['createConnection']],
  [https.Agent.prototype, 'https.Agent', ['createConnection']],
  [http2, 'http2', ['connect']],
  [net, 'net', ['connect', 'createConnection']],
  [net.Socket.prototype, 'net.Socket', ['connect']],
  [tls, 'tls', ['connect', 'TLSSocket']],
  [dgram, 'dgram', ['createSocket']],
  [dgram.Socket.prototype, 'dgram.Socket', ['send', 'connect', 'bind']],
  [dns.Resolver.prototype, 'dns.Resolver', RESOLVER],
  [dns.promises.Resolver.prototype, 'dns.promises.Resolver', RESOLVER],
  [dns, 'dns', DNS],
  [dns.promises, 'dns.promises', DNS],
  [childProcess.ChildProcess.prototype, 'child_process.ChildProcess', ['spawn']],
  [childProcess, 'child_process', ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']],
  [workerThreads, 'worker_threads', ['Worker']],
];
for (const [holder, label, keys] of TARGETS) block(holder, label, keys);

// A session's own network calls, which the request filter does not see: a
// fetch, a host lookup, a socket opened with no request, a download, and a proxy
// set, since Chromium's proxy service fetches a PAC script URL set through it.
const SESSION = ['fetch', 'resolveHost', 'preconnect', 'downloadURL', 'createInterruptedDownload', 'setProxy'];
function blockSession(session) {
  block(session, 'session', SESSION);
}

// A web contents' download, the same as its session's.
const WEB_CONTENTS = ['downloadURL'];
function blockWebContents(_event, contents) {
  block(contents, 'webContents', WEB_CONTENTS);
}

// Electron's own calls that reach the network or start a program that could, as
// [its module's key, the name the block log gives, the functions]. shell's
// openPath and showItemInFolder hand a path to another program, which opens a
// URL's handler or a UNC path's share. app's setProxy sets the proxy, and so a
// PAC script URL, for the requests made without a session, and its
// configureHostResolver names DNS-over-HTTPS servers. app's relaunch,
// setLoginItemSettings, setAsDefaultProtocolClient, setJumpList and setUserTasks
// each name a program for Electron or Windows to start.
const ELECTRON = [
  ['net', 'electron.net', ['request', 'fetch', 'resolveHost', 'WebSocket']],
  ['shell', 'shell', ['openExternal', 'openPath', 'showItemInFolder']],
  ['utilityProcess', 'utilityProcess', ['fork']],
  ['autoUpdater', 'autoUpdater', ['setFeedURL', 'checkForUpdates']],
  ['app', 'app', ['setProxy', 'configureHostResolver', 'relaunch', 'setLoginItemSettings', 'setAsDefaultProtocolClient', 'setJumpList', 'setUserTasks']],
];

// electron: Electron's module in its main process. Every session made after this,
// the default session among them, and every web contents, has its own network
// calls blocked as it is made.
function blockElectron(electron) {
  for (const [key, label, fns] of ELECTRON) block(electron[key], label, fns);
  electron.app.on('session-created', blockSession);
  electron.app.on('web-contents-created', blockWebContents);
}

// Those of Electron's own network calls the module holds that are not the
// block's, as key.function, for start.js to refuse.
function electronUnblocked(electron) {
  return ELECTRON.flatMap(([key, , fns]) => (electron[key] ? fns.filter((f) => typeof electron[key][f] !== 'function' || electron[key][f].name !== 'blocked').map((f) => `${key}.${f}`) : []));
}

// Those of a session's own network calls that are not the block's, as
// session.function, for start.js to refuse once Electron is ready.
function sessionUnblocked(session) {
  return SESSION.filter((f) => typeof session[f] !== 'function' || session[f].name !== 'blocked').map((f) => `session.${f}`);
}

// Whether every function the block replaced is still the blocking one.
function intact() {
  return replaced.every(({ holder, key, fn }) => holder[key] === fn);
}

// The names of the functions replaced so far.
const names = () => replaced.map((r) => r.name);

module.exports = { log, intact, names, blockElectron, blockSession, electronUnblocked, sessionUnblocked };
