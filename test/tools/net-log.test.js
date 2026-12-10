'use strict';

// The net log half of T5.1 (spec section 2.5): tools/net-log-check reads the
// Chromium net log the app wrote with --log-net-log, and passes it only with no
// host resolution, no connect to a remote host, no PAC script fetch and no URL
// request. A request the session's filter cancels never reaches the network
// service, so it is not in the log, and the panel shows the block log's count
// apart (ruled on build issue 22, F-B). The logs here are synthetic, in the shape of the
// pinned Electron's (constants that name each number, then the events). The
// pinned Electron's own log is read in net-watch.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { tempDir, writeFile, runTool } = require('./helpers');
const { isLocal } = require('../../tools/lib/addresses');
const { parseNetLog, checkNetLog } = require('../../tools/lib/net-log');

const CONSTANTS = {
  logEventTypes: { REQUEST_ALIVE: 2, URL_REQUEST_START_JOB: 3, HOST_RESOLVER_MANAGER_REQUEST: 4, HOST_RESOLVER_SYSTEM_TASK: 5, TCP_CONNECT: 6, TCP_CONNECT_ATTEMPT: 7, UDP_CONNECT: 8, SOCKET_CONNECT: 9, PAC_FILE_DECIDER_FETCH_PAC_SCRIPT: 10, PROXY_CONFIG_CHANGED: 11, COOKIE_STORE_ALIVE: 12 },
  logSourceType: { NONE: 0, URL_REQUEST: 1, HOST_RESOLVER_IMPL_JOB: 2, SOCKET: 3, UDP_SOCKET: 4, PAC_FILE_DECIDER: 5, COOKIE_STORE: 6 },
  logEventPhase: { PHASE_BEGIN: 1, PHASE_END: 2, PHASE_NONE: 0 },
  netError: { ERR_ABORTED: -3, ERR_BLOCKED_BY_CLIENT: -20, ERR_NAME_NOT_RESOLVED: -105 },
};

const ev = (type, sourceType, id, params, phase = 1) => ({ type: CONSTANTS.logEventTypes[type], source: { id, type: CONSTANTS.logSourceType[sourceType], start_time: '1' }, phase, time: '1', ...(params ? { params } : {}) });

// A log with only what a clean run holds: the proxy set to direct and the cookie store.
const CLEAN = [ev('PROXY_CONFIG_CHANGED', 'NONE', 1, { new_config: { single_proxy: 'direct://' } }, 0), ev('COOKIE_STORE_ALIVE', 'COOKIE_STORE', 2)];
const log = (events) => ({ constants: CONSTANTS, events, polledData: {} });
// A URL request, ended with net_error.
const request = (id, url, netError) => [ev('REQUEST_ALIVE', 'URL_REQUEST', id), ev('URL_REQUEST_START_JOB', 'URL_REQUEST', id, { url, method: 'GET' }), ev('REQUEST_ALIVE', 'URL_REQUEST', id, { net_error: netError }, 2)];

test('loopback and unspecified addresses are local, and every other address is not', () => {
  for (const a of ['127.0.0.1', '127.5.6.7', '0.0.0.0', '::1', '::', '0:0:0:0:0:0:0:1', '0:0:0:0:0:0:0:0', '::ffff:127.0.0.1', '::1%1']) assert.equal(isLocal(a), true, a);
  for (const a of ['192.0.2.1', '10.0.0.1', '128.0.0.1', '126.255.255.255', '127.0.0.1.5', '1127.0.0.1', '2001:4860:4860::8888', '::2', '::ffff:192.0.2.1', 'fe80::1', 'wpad', 'localhost', '', null, undefined, 7]) assert.equal(isLocal(a), false, String(a));
});

test('a clean log passes, with no URL request in it', () => {
  const r = checkNetLog(log(CLEAN));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.urlRequests, []);
  assert.equal(r.events, CLEAN.length);
});

test('each pass mark of the net log fails on the value that breaks it', () => {
  const cases = [
    ['a host resolution', [ev('HOST_RESOLVER_MANAGER_REQUEST', 'PAC_FILE_DECIDER', 5, { host: 'wpad:80' })], /1 host resolution events, for wpad:80/],
    ['a resolution with no host named', [ev('HOST_RESOLVER_SYSTEM_TASK', 'HOST_RESOLVER_IMPL_JOB', 6, {})], /1 host resolution events\./],
    ['a TCP connect to a remote host', [ev('TCP_CONNECT', 'SOCKET', 7, { address_list: ['127.0.0.1:443', '192.0.2.1:443'] })], /TCP_CONNECT to 192\.0\.2\.1:443/],
    ['a TCP connect attempt', [ev('TCP_CONNECT_ATTEMPT', 'SOCKET', 8, { address: '[2001:db8::1]:443' })], /TCP_CONNECT_ATTEMPT to \[2001:db8::1\]:443/],
    ['a UDP connect', [ev('UDP_CONNECT', 'UDP_SOCKET', 9, { address: '[2001:4860:4860::8888]:443' })], /UDP_CONNECT to \[2001:4860:4860::8888\]:443/],
    ['a socket connect', [ev('SOCKET_CONNECT', 'UDP_SOCKET', 10, { address: '192.0.2.53:53', net_error: -109 }, 0)], /SOCKET_CONNECT to 192\.0\.2\.53:53/],
    ['a PAC script fetch', [ev('PAC_FILE_DECIDER_FETCH_PAC_SCRIPT', 'PAC_FILE_DECIDER', 11, { source: 'WPAD DHCP' })], /1 PAC script fetches \(WPAD DHCP\)/],
    ['a request not cancelled', request(12, 'https://example.invalid/c', 0), /a URL request for https:\/\/example\.invalid\/c\./],
    ['a request that failed another way', request(13, 'https://example.invalid/d', -105), /a URL request for https:\/\/example\.invalid\/d\./],
    // A cancelled request is a request in the log all the same.
    ['a request the filter cancelled', request(14, 'https://example.invalid/e', -20), /a URL request for https:\/\/example\.invalid\/e\./],
    ['an aborted request', request(15, 'https://example.invalid/f', -3), /a URL request for https:\/\/example\.invalid\/f\./],
    ['a request with no URL named', [ev('REQUEST_ALIVE', 'URL_REQUEST', 16)], /a URL request for an unnamed URL\./],
  ];
  for (const [name, extra, pattern] of cases) {
    const r = checkNetLog(log([...CLEAN, ...extra]));
    assert.equal(r.problems.length, 1, `${name}: ${r.problems.join(' | ')}`);
    assert.match(r.problems[0], pattern, name);
  }
  // A connect to loopback or to no address in particular is not a problem.
  assert.deepEqual(checkNetLog(log([...CLEAN, ev('TCP_CONNECT', 'SOCKET', 17, { address_list: ['127.0.0.1:9', '[::1]:9'] }), ev('UDP_CONNECT', 'UDP_SOCKET', 18, { address: '0.0.0.0:0' })])).problems, []);
  // Two requests are two problems, each named once.
  assert.deepEqual(checkNetLog(log([...CLEAN, ...request(19, 'https://example.invalid/g', -20), ...request(20, 'https://example.invalid/h', -20)])).problems, ['The net log holds a URL request for https://example.invalid/g.', 'The net log holds a URL request for https://example.invalid/h.']);
});

test('a log cut off inside its events is read up to its last whole event, and one that is not a net log is refused', () => {
  // Chromium's layout: the constants, then one event a line.
  const head = `{"constants": ${JSON.stringify(CONSTANTS)},\n"events": [\n`;
  const lines = CLEAN.map((e) => JSON.stringify(e));
  const whole = `${head}${lines.join(',\n')}\n],\n"polledData": {}\n}\n`;
  assert.deepEqual(parseNetLog(whole), { log: log(CLEAN), truncated: false });
  const cut = `${head}${lines.join(',\n')},\n${lines[0].slice(0, 25)}`;
  const parsed = parseNetLog(cut);
  assert.equal(parsed.truncated, true);
  assert.deepEqual(parsed.log.events, CLEAN);
  assert.deepEqual(checkNetLog(parsed.log).problems, []);
  assert.throws(() => parseNetLog('not json'), /not JSON/);
  assert.throws(() => checkNetLog({ events: [] }), /no constants/);
});

test('net-log-check prints each problem and exits 1, passes a clean log with 0, and refuses a bad usage with 2', (t) => {
  const dir = tempDir(t);
  const clean = path.join(dir, 'clean.json');
  writeFile(clean, JSON.stringify(log(CLEAN)));
  let r = runTool('net-log-check', [clean]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /net log: pass/);
  assert.match(r.stdout, /^URL requests: 0$/m);
  // The block log's count is the panel's to show, and the check takes none.
  assert.doesNotMatch(r.stdout, /block log/);
  const dirty = path.join(dir, 'dirty.json');
  writeFile(dirty, JSON.stringify(log([...CLEAN, ev('HOST_RESOLVER_MANAGER_REQUEST', 'PAC_FILE_DECIDER', 5, { host: 'wpad:80' })])));
  r = runTool('net-log-check', [dirty]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /net log: fail/);
  assert.match(r.stdout, /host resolution events, for wpad:80/);
  // A log cut off fails: the app was killed or crashed, and the lost tail is what
  // T5.1 looks for (review of build issue 22, F4). Here one whole event, then a host
  // resolution cut in the middle.
  const cut = path.join(dir, 'cut.json');
  const resolve = JSON.stringify(ev('HOST_RESOLVER_MANAGER_REQUEST', 'PAC_FILE_DECIDER', 5, { host: 'wpad:80' }));
  writeFile(cut, `{"constants": ${JSON.stringify(CONSTANTS)},\n"events": [\n${JSON.stringify(CLEAN[0])},\n${resolve.slice(0, resolve.length - 12)}`);
  r = runTool('net-log-check', [cut]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /net log: fail/);
  assert.match(r.stdout, /^events: 1 \(the log was cut off/m);
  assert.match(r.stdout, /^problem: The net log was cut off, so events after the last whole one were not read\.$/m);
  for (const args of [[], [clean, '--block-count', '1'], [clean, '--other'], [clean, clean]]) assert.equal(runTool('net-log-check', args).status, 2, args.join(' '));
  assert.equal(runTool('net-log-check', [path.join(dir, 'missing.json')]).status, 1);
});
