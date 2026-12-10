'use strict';

// tools/net-watch.ps1, the harness of T5.1 (spec section 2.5), on what runs
// without the network. It polls a process tree every 250 ms, the root and every
// descendant found through their parent IDs, with the tree's TCP connections and
// UDP endpoints, read from the tables Win32_Process, Get-NetTCPConnection and
// Get-NetUDPEndpoint read (a test below compares them), and fails on a connection
// whose remote address, or a UDP endpoint whose address, is neither loopback nor
// unspecified. Here the tree is a Node process and its child, whose sockets stay
// on this PC: on loopback, or on this PC's own address, which the system loops
// back. With CB_ELECTRON set it runs the T5.6 harness in the pinned Electron end
// to end, its net log included. T5.1 itself, the whole demo with Wi-Fi on, is
// run by hand with the screens.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { root, tempDir } = require('./helpers');
const { waitingReason } = require('../../tools/lib/spike/electron');
const { BUILT_EXE, PINS } = require('../../app/main/exe-pin');

const SCRIPT = path.join(root, 'tools', 'net-watch.ps1');
const WINDOWS = process.platform === 'win32' && !process.env.CI ? false : 'needs Windows PowerShell and Windows networking. Run by hand on the build machine';
const ELECTRON = process.env.CB_ELECTRON;
const ELECTRON_SKIP = WINDOWS || (!ELECTRON ? 'needs the pinned electron.exe. Run by hand with CB_ELECTRON=<path to electron.exe>' : false);

function netWatch(args, options = {}) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args], { encoding: 'utf8', timeout: 240000, ...options });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// This PC's own IPv4 address on a network adapter, or null.
function ownAddress() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return null;
}

// A Node process whose child opens a TCP server on `host`, connects to it, and
// binds a UDP socket on `host`. Resolves with the parent and the child's process
// ID once the child is ready.
function tree(t, host) {
  const child = `
    const net = require('node:net'); const dgram = require('node:dgram');
    const server = net.createServer(() => {}).listen(0, ${JSON.stringify(host)}, () => {
      const socket = net.connect(server.address().port, ${JSON.stringify(host)}, () => {
        dgram.createSocket('udp4').bind(0, ${JSON.stringify(host)}, () => process.stdout.write('ready ' + process.pid + '\\n'));
      });
    });
    setTimeout(() => process.exit(0), 60000);`;
  const parent = `
    const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: ['ignore', 'inherit', 'inherit'] });
    setTimeout(() => process.exit(0), 60000);`;
  const p = spawn(process.execPath, ['-e', parent], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => {
    spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']);
  });
  return new Promise((resolve, reject) => {
    let text = '';
    p.stdout.on('data', (d) => {
      text += d;
      const m = /ready (\d+)/.exec(text);
      if (m) resolve({ parent: p.pid, child: Number(m[1]) });
    });
    p.on('exit', () => reject(new Error(`the tree stopped: ${text}`)));
  });
}

const csv = (file) => {
  const [head, ...rows] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const keys = head.split(',').map((k) => k.replace(/"/g, ''));
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v.replace(/"/g, '')])));
};

test('the poll finds a descendant\'s loopback connection and UDP endpoint, and passes them', { skip: WINDOWS }, async (t) => {
  const { parent, child } = await tree(t, '127.0.0.1');
  const out = path.join(tempDir(t), 'watch');
  const r = netWatch(['-WatchPid', String(parent), '-MaxSeconds', '3', '-Out', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^poll: pass$/m);
  assert.match(r.stdout, /^processes seen: [2-9]/m);
  assert.match(r.stdout, /^polls: \d+, longest gap \d+ ms$/m);
  const rows = csv(path.join(out, 'poll.csv'));
  const mine = rows.filter((x) => Number(x.Pid) === child);
  assert.ok(mine.some((x) => x.Kind === 'tcp' && x.RemoteAddress === '127.0.0.1' && x.State === 'Established'), JSON.stringify(rows));
  assert.ok(mine.some((x) => x.Kind === 'tcp' && x.State === 'Listen'), JSON.stringify(rows));
  assert.ok(mine.some((x) => x.Kind === 'udp' && x.LocalAddress === '127.0.0.1'), JSON.stringify(rows));
  assert.ok(rows.every((x) => x.Local === 'True'), JSON.stringify(rows));
  assert.match(fs.readFileSync(path.join(out, 'summary.txt'), 'utf8'), /^poll: pass$/m);

  // The poll keeps to its 250 ms: in 3 s, at least one poll every 500 ms. The
  // cmdlets were too slow for that on the build machine.
  const polls = Number(/^polls: (\d+)/m.exec(r.stdout)[1]);
  const least = (3 * 1000) / (2 * 250);
  assert.ok(polls >= least, `${polls} polls in 3 s, under the ${least} that one poll every 500 ms gives\n${r.stdout}`);

  // The entries are the ones Get-NetTCPConnection and Get-NetUDPEndpoint give,
  // but for a socket in the Bound state, which only the cmdlet lists and whose
  // remote address is always unspecified.
  const ps = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `@(Get-NetTCPConnection -OwningProcess ${child} | Where-Object { [string] $_.State -ne 'Bound' } | ForEach-Object { 'tcp,{0},{1},{2},{3},{4}' -f $_.LocalAddress, $_.LocalPort, $_.RemoteAddress, $_.RemotePort, $_.State }) + @(Get-NetUDPEndpoint -OwningProcess ${child} | ForEach-Object { 'udp,{0},{1},,,' -f $_.LocalAddress, $_.LocalPort })`], { encoding: 'utf8' });
  const fromCmdlets = ps.stdout.trim().split(/\r?\n/).sort();
  const fromPoll = mine.map((x) => [x.Kind, x.LocalAddress, x.LocalPort, x.RemoteAddress, x.RemotePort, x.State].join(',')).sort();
  assert.deepEqual(fromPoll, fromCmdlets);
});

test("the poll fails on a connection to this PC's own network address, and names it", { skip: WINDOWS || (ownAddress() ? false : 'this PC has no IPv4 address on a network adapter') }, async (t) => {
  const own = ownAddress();
  const { parent } = await tree(t, own);
  const out = path.join(tempDir(t), 'watch');
  const r = netWatch(['-WatchPid', String(parent), '-MaxSeconds', '3', '-Out', out]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^poll: fail$/m);
  assert.match(r.stdout, new RegExp(`problem: tcp .* to ${own.replace(/\./g, '\\.')}:\\d+`));
  assert.match(r.stdout, new RegExp(`problem: udp .* on ${own.replace(/\./g, '\\.')}:\\d+`));
});

// Test-Local on its own, for each kind of address T5.1 names:
// loopback in IPv4, IPv4-mapped and IPv6 form, and unspecified in both families.
// Any other address, this PC's own included, is not local, since the poll fails on
// it (the test above). The function's text is read from the script and run alone.
test('Test-Local takes loopback and unspecified addresses, and no other, public ones included (re-check of build issue 46, L11)', { skip: WINDOWS }, (t) => {
  const source = fs.readFileSync(SCRIPT, 'utf8');
  const fn = /^function Test-Local\b[\s\S]*?^}/m.exec(source);
  assert.ok(fn, 'tools/net-watch.ps1 holds no Test-Local function');
  const file = path.join(tempDir(t), 'test-local.ps1');
  fs.writeFileSync(file, `${fn[0]}\nforeach ($a in $args) { '{0}={1}' -f $a, (Test-Local $a) }\n`);
  const own = ownAddress();
  if (!own) process.stderr.write("Test-Local: this PC has no IPv4 address on a network adapter, so its own address is not tried\n");
  const expected = [
    ['127.0.0.1', true],
    ['127.255.255.254', true],
    ['::ffff:127.0.0.1', true],
    ['::1', true],
    ['::1%1', true],
    ['0.0.0.0', true],
    ['::', true],
    ...(own ? [[own, false]] : []),
    ['10.0.0.1', false],
    ['172.16.0.1', false],
    ['192.168.1.1', false],
    ['169.254.1.1', false],
    ['203.0.113.5', false],
    ['8.8.8.8', false],
    ['2001:4860:4860::8888', false],
    ['::ffff:203.0.113.5', false],
  ];
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...expected.map(([a]) => a)], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = r.stdout.trim().split(/\r?\n/).map((l) => l.trim());
  assert.deepEqual(got, expected.map(([a, local]) => `${a}=${local ? 'True' : 'False'}`));
});

// Build issue 233: the smoke test gives the harness the built Court Bundler.exe, whose hash is no longer Electron's own.
// The harness is PowerShell, so it holds its own copy of the rule of app/main/exe-pin.js, and this case reads its text,
// on any system: the exe's name picks the pin's field, with the names and fields exe-pin.js gives, and the refusal
// compares the exe's hash with that field alone.
test("the harness holds an exe named Court Bundler.exe to the pin's hash of the built exe and any other to Electron's own", () => {
  const lines = fs.readFileSync(SCRIPT, 'utf8').split(/\r?\n/).map((l) => l.trim());
  const pick = `$field = if ((Split-Path -Leaf $Electron) -ieq '${BUILT_EXE}') { '${PINS.built.field}' } else { '${PINS.electron.field}' }`;
  const refusal = lines.findIndex((l) => l.startsWith('if ($hash -ne $pin.$field) { Stop-Refused '));
  assert.equal(lines.indexOf(pick), refusal - 1, 'the field is picked on the line before the one refusal that reads it');
  assert.ok(refusal > 0);
  assert.deepEqual(lines.filter((l) => /\$pin\.\w*Sha256/.test(l)), [], 'no line compares with a field of the pin written out');
});

test('an electron.exe that is not the pinned one is refused before anything starts, and so is a bad usage', { skip: WINDOWS }, (t) => {
  const out = path.join(tempDir(t), 'watch');
  let r = netWatch(['-Electron', process.execPath, '-Out', out]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /does not match tools\\electron-pin\.json/);
  assert.equal(fs.existsSync(path.join(out, 'net-log.json')), false);
  r = netWatch(['-Out', out]);
  assert.equal(r.status, 2);
  assert.match(r.stdout + r.stderr, /name -Electron or -WatchPid/);
  r = netWatch(['-WatchPid', String(process.pid), '-PollMs', '0', '-Out', out]);
  assert.equal(r.status, 2);
  assert.match(r.stdout + r.stderr, /-PollMs needs a whole number of milliseconds, 1 or more, not 0/);
  // The output folder must be new, so no earlier run's logs are read.
  fs.mkdirSync(path.join(out, 'old'), { recursive: true });
  r = netWatch(['-WatchPid', String(process.pid), '-MaxSeconds', '1', '-Out', path.join(out, 'old')]);
  assert.equal(r.status, 2);
  assert.match(r.stdout + r.stderr, /already exists/);
});

test('-RemoteDebuggingPort and -InspectPort are refused outside 1 to 65535, and with -WatchPid, before anything starts (build issue 141)', { skip: WINDOWS }, (t) => {
  const out = path.join(tempDir(t), 'watch');
  for (const [option, value] of [['-RemoteDebuggingPort', '70000'], ['-RemoteDebuggingPort', '-5'], ['-InspectPort', '70000'], ['-InspectPort', '-5']]) {
    const r = netWatch(['-Electron', process.execPath, option, value, '-Out', out]);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes(`${option} needs a port from 1 to 65535, not ${value}.`), r.stdout + r.stderr);
  }
  // The ends of the range are taken: the refusal is then the pin's, which is checked after the ports.
  for (const option of ['-RemoteDebuggingPort', '-InspectPort']) {
    for (const value of ['1', '65535']) {
      const r = netWatch(['-Electron', process.execPath, option, value, '-Out', out]);
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, /does not match tools\\electron-pin\.json/, `${option} ${value}`);
    }
  }
  for (const option of ['-RemoteDebuggingPort', '-InspectPort']) {
    const r = netWatch(['-WatchPid', String(process.pid), option, '9222', '-MaxSeconds', '1', '-Out', out]);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes(`${option} is for -Electron, not -WatchPid.`), r.stdout + r.stderr);
  }
  assert.equal(fs.existsSync(out), false);
});

// tools/lib/net-tree.ps1's Get-Tree on a list of processes ({ pid, parent, name,
// created }) and seeds ({ pid: start time or null }), as the IDs it counts and
// the IDs it names as children whose start time Windows does not give.
function getTree(list, seeds) {
  const lib = path.join(root, 'tools', 'lib', 'net-tree.ps1');
  const procs = list.map((p) => `[pscustomobject] @{ Pid = ${p.pid}; ParentPid = ${p.parent}; Name = '${p.name}'; Created = [long] ${p.created} }`).join(', ');
  const seedText = Object.entries(seeds).map(([id, at]) => `${id} = ${at === null ? '$null' : `[long] ${at}`}`).join('; ');
  const command = `. '${lib}'; $unread = @{}; $tree = Get-Tree @(${procs}) @{ ${seedText} } $unread; ConvertTo-Json -Compress -InputObject @{ tree = @($tree.Keys | Sort-Object); unread = @($unread.Keys | Sort-Object) }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}

test("the tree counts a child only when both start times are known and the child's is later, and names a child whose time Windows does not give (ruled on build issue 22, F-F)", { skip: WINDOWS }, () => {
  const list = [
    { pid: 100, parent: 1, name: 'electron.exe', created: 1000 },
    { pid: 101, parent: 100, name: 'electron.exe', created: 2000 },
    // A protected process whose dead parent's ID the seed was given: its start time cannot be read.
    { pid: 200, parent: 100, name: 'wininit.exe', created: 0 },
    { pid: 201, parent: 200, name: 'svchost.exe', created: 500 },
    // A process that started before the seed, whose dead parent's ID the seed was given.
    { pid: 300, parent: 100, name: 'explorer.exe', created: 10 },
    { pid: 400, parent: 1, name: 'other.exe', created: 3000 },
  ];
  assert.deepEqual(getTree(list, { 100: null }), { tree: [100, 101], unread: [200] });
  assert.deepEqual(getTree(list, { 100: 1000, 101: 2000 }), { tree: [100, 101], unread: [200] });
});

test('the summary names each child not counted on its own line (re-check of build issue 22, L1)', { skip: WINDOWS }, () => {
  const lib = path.join(root, 'tools', 'lib', 'net-tree.ps1');
  const command = `. '${lib}'; $unread = @{ 200 = [pscustomobject] @{ Pid = 200; ParentPid = 100; Name = 'wininit.exe'; Created = [long] 0 } }; Get-UnreadLines $unread; Get-UnreadLines @{}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, 'not counted: wininit.exe (200), a child by ID of the tree whose start time Windows does not give.\r\n');
});

test('a tree that never empties stops at the bound, with a problem line and exit 1 (ruled on build issue 22, F-F)', { skip: WINDOWS }, (t) => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']));
  const out = path.join(tempDir(t), 'watch');
  const r = netWatch(['-WatchPid', String(p.pid), '-BoundSeconds', '2', '-Out', out]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const line = 'problem: the poll reached its bound of 2 s with the tree still running, so it stopped.';
  assert.ok(r.stdout.includes(line), r.stdout + r.stderr);
  assert.ok(fs.readFileSync(path.join(out, 'summary.txt'), 'utf8').includes(line));
  assert.match(fs.readFileSync(path.join(out, 'summary.txt'), 'utf8'), /^poll: fail/);
});

// The T5.6 harness, run by net-watch.ps1 in the pinned Electron with its net log.
let harnessRun;
function harness(t) {
  if (!harnessRun) {
    assert.equal(waitingReason(ELECTRON), null, 'CB_ELECTRON must be the pinned electron.exe');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-netwatch-'));
    const matter = path.join(dir, 'root', 'Matter 1');
    fs.mkdirSync(matter, { recursive: true });
    fs.mkdirSync(path.join(dir, 'local'));
    const env = { ...process.env, LOCALAPPDATA: path.join(dir, 'local') };
    delete env.ELECTRON_RUN_AS_NODE;
    const out = path.join(dir, 'watch');
    // The harness takes its arguments from the command line, which PowerShell's
    // -File passes no dash-led value through, so a wrapper sets them.
    const wrapper = path.join(dir, 'harness.js');
    fs.writeFileSync(wrapper, `process.argv.push(${JSON.stringify(`--result=${path.join(dir, 'result.json')}`)}, ${JSON.stringify(`--matter=${matter}`)});\nrequire(${JSON.stringify(path.join(root, 'test', 'app', 'electron-main.js'))});\n`);
    const r = netWatch(['-Electron', ELECTRON, '-App', wrapper, '-Out', out], { env });
    harnessRun = { r, dir, out };
  }
  return harnessRun;
}
test.after(() => {
  if (harnessRun) fs.rmSync(harnessRun.dir, { recursive: true, force: true });
});

test('in the pinned Electron, net-watch.ps1 launches the app with a new net log, polls its whole process tree, and checks the log once it closes', { skip: ELECTRON_SKIP }, (t) => {
  const { r, dir, out } = harness(t);
  t.diagnostic(r.stdout);
  assert.ok(fs.existsSync(path.join(dir, 'result.json')), r.stdout + r.stderr);
  assert.match(r.stdout, /^poll: pass$/m);
  // The main process, the GPU process, the network service and a renderer.
  assert.match(r.stdout, /^processes seen: ([4-9]|\d\d)/m);
  assert.ok(fs.statSync(path.join(out, 'net-log.json')).size > 1000);
  assert.match(r.stdout, /^net log: (pass|fail)$/m);
  assert.match(r.stdout, /^URL requests: \d+$/m);
});

// Without no-proxy-server, Chromium's proxy auto-detection looks up wpad through
// the system's resolver and asks each adapter's DHCP server for a PAC script
// (ruled on build issue 22, F-A). The DHCP lookup is a PAC script fetch whose source is
// "WPAD DHCP" in the log, so none of either means no DHCP proxy lookup. A load
// the session's filter cancels never reaches the network service, so the log
// holds no URL request for it (F-B).
test('in the pinned Electron, the T5.6 harness passes T5.1: no wpad lookup, no DHCP proxy lookup, no URL request, no remote connect', { skip: ELECTRON_SKIP }, (t) => {
  const { r } = harness(t);
  assert.match(r.stdout, /^host resolution events: 0$/m);
  assert.doesNotMatch(r.stdout, /wpad/i);
  assert.match(r.stdout, /^PAC script fetches: 0$/m);
  assert.doesNotMatch(r.stdout, /DHCP/);
  assert.match(r.stdout, /^URL requests: 0$/m);
  assert.match(r.stdout, /^connects to a remote host: 0$/m);
  assert.match(r.stdout, /^net log: pass$/m);
  assert.equal(r.status, 0, r.stdout);
});
