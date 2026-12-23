'use strict';

// The Store package of build issue 254 (tools/build-msix and tools/lib/msix.js), on a synthetic app folder: a small
// program named Court Bundler.exe, the two entry points of an app in resources/app, and a pin that holds the hash of that
// program. The manifest template and the three images are the repository's own. A function stands in for MakeAppx and
// keeps a copy of the folder it is handed, so these cases hold that folder and the manifest in it. The last case packs
// with the real MakeAppx and reads the package back. It runs only on Windows with the Windows SDK.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root: REPO, tempDir, writeFile, filesUnder, runTool } = require('./helpers');
const { readXml } = require('../../tools/lib/svg');
const { readPng } = require('../../tools/lib/icon');
const { makeExe } = require('./pe-helper');

// Read when a case runs, so that each case fails by its own name where the module is missing.
const msix = () => require('../../tools/lib/msix');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const EXE = 'Court Bundler.exe';
const EXE_BYTES = makeExe();
const IDENTITY = { identityName: 'CourtBundler.TestValue', publisher: 'CN=Court Bundler test value', publisherDisplayName: 'Court Bundler test value' };
const OPTIONS = { identityName: '--identity-name', publisher: '--publisher', publisherDisplayName: '--publisher-display-name' };
const PACKAGE = 'Court Bundler 0.1.0 Windows.msix';

// A repository with a version, a pin and the committed template and images, an app folder, and an output path that does
// not exist yet, all in one temporary folder.
function setup(t, { version = '0.1.0' } = {}) {
  const base = tempDir(t);
  const root = path.join(base, 'repo');
  writeFile(path.join(root, 'package.json'), JSON.stringify({ version }));
  writeFile(path.join(root, 'tools', 'electron-pin.json'), JSON.stringify({ version: '44.5.1', zipSha256: '0'.repeat(64), electronExeSha256: '1'.repeat(64), courtBundlerExeSha256: sha256(EXE_BYTES) }));
  fs.cpSync(path.join(REPO, 'tools', 'msix'), path.join(root, 'tools', 'msix'), { recursive: true });
  const folder = path.join(base, 'app');
  writeFile(path.join(folder, EXE), EXE_BYTES);
  writeFile(path.join(folder, 'resources', 'app', 'app', 'main', 'main.js'), "require('electron');\n");
  writeFile(path.join(folder, 'resources', 'app', 'app', 'preload', 'preload.js'), "require('electron');\n");
  return { base, root, folder, output: path.join(base, 'msix') };
}

// Stands in for MakeAppx: it keeps a copy of the folder it is handed and writes the package file.
function standIn(s, result = { status: 0 }, { writes = true } = {}) {
  const calls = [];
  const packed = path.join(s.base, 'packed');
  const run = (command, args) => {
    calls.push({ command, args });
    fs.cpSync(args[args.indexOf('/d') + 1], packed, { recursive: true });
    if (writes) fs.writeFileSync(args[args.indexOf('/p') + 1], 'synthetic msix');
    return result;
  };
  return { calls, packed, run, makeAppx: path.join(s.base, 'makeappx.exe') };
}

const build = (s, fake, extra = {}) => msix().buildMsix({ folder: s.folder, output: s.output, root: s.root, identity: IDENTITY, makeAppx: fake.makeAppx, run: fake.run, ...extra });

// A refusal: one line that matches, no output folder left behind, and MakeAppx not called.
function assertRefused(s, pattern, extra = {}) {
  const fake = standIn(s);
  assert.throws(
    () => build(s, fake, extra),
    (e) => {
      assert.match(e.message, pattern);
      assert.doesNotMatch(e.message, /\n/, 'the refusal is one line');
      return true;
    },
  );
  assert.equal(fs.existsSync(s.output), false, 'the output folder was left behind');
  assert.equal(fake.calls.length, 0, 'MakeAppx was called');
}

// The elements of the manifest MakeAppx was handed, read by the repository's XML reader, which takes no declaration.
function manifestOf(fake) {
  const text = fs.readFileSync(path.join(fake.packed, 'AppxManifest.xml'), 'utf8');
  const { elements, problems } = readXml(text.replace(/^<\?xml [^>]*\?>\s*/, ''));
  assert.deepEqual(problems, []);
  const all = (name) => elements.filter((e) => e.name === name);
  const one = (name) => {
    assert.equal(all(name).length, 1, `one <${name}>`);
    return all(name)[0];
  };
  return { elements, all, one };
}

// The manifest of one build.
function built(t, options, identity) {
  const s = setup(t, options);
  const fake = standIn(s);
  build(s, fake, identity ? { identity } : {});
  return manifestOf(fake);
}

// Ruling 11 of build issue 254: the first section of a package version cannot be 0, so the Store's is the app's plus 1.
test('the manifest holds the version of package.json with 1 added to its first part and .0 at the end', (t) => {
  for (const [app, store] of [['0.1.0', '1.1.0.0'], ['0.2.0', '1.2.0.0'], ['1.0.0', '2.0.0.0'], ['2.3.4', '3.3.4.0']]) {
    const s = setup(t, { version: app });
    const fake = standIn(s);
    const result = build(s, fake);
    assert.equal(manifestOf(fake).one('Identity').attrs.Version, store, `the manifest's version for ${app}`);
    assert.equal(result.version, store, `the version the build reports for ${app}`);
  }
});

test('a package.json version that is not x.y.z is refused for the package', (t) => {
  assertRefused(setup(t, { version: '1.2.3-beta' }), /^package\.json's version "1\.2\.3-beta" is not of the form x\.y\.z$/);
  assertRefused(setup(t, { version: '' }), /^package\.json's version "" is not of the form x\.y\.z$/);
});

test('the manifest declares the runFullTrust capability and no other and no extension', (t) => {
  const { elements } = built(t);
  assert.deepEqual(elements.filter((e) => /Capability$/.test(e.name)).map((e) => [e.name, e.attrs.Name]), [['rescap:Capability', 'runFullTrust']]);
  assert.deepEqual(elements.filter((e) => e.parent?.name === 'Capabilities').map((e) => e.name), ['rescap:Capability']);
  assert.equal(elements.find((e) => e.name === 'Package').attrs['xmlns:rescap'], 'http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities');
  assert.deepEqual(elements.filter((e) => /Extension/.test(e.name)), [], 'no file type or protocol or startup entry');
});

test('the manifest targets Windows.Desktop alone with MinVersion 10.0.22000.0', (t) => {
  const family = built(t).one('TargetDeviceFamily').attrs;
  assert.deepEqual(family, { Name: 'Windows.Desktop', MinVersion: '10.0.22000.0', MaxVersionTested: '10.0.26100.0' });
});

test('the manifest names x64 and the display name Court Bundler and the language en-SG', (t) => {
  const { all, one } = built(t);
  assert.equal(one('Identity').attrs.ProcessorArchitecture, 'x64');
  assert.deepEqual(all('DisplayName').map((e) => [e.parent.name, e.text]), [['Properties', 'Court Bundler']]);
  assert.equal(one('uap:VisualElements').attrs.DisplayName, 'Court Bundler');
  assert.deepEqual(one('Resource').attrs, { Language: 'en-SG' });
});

test('the manifest starts Court Bundler.exe as a packaged classic app at medium integrity', (t) => {
  const { one } = built(t);
  assert.deepEqual(one('Application').attrs, { Id: 'CourtBundler', Executable: EXE, 'uap10:RuntimeBehavior': 'packagedClassicApp', 'uap10:TrustLevel': 'mediumIL' });
  assert.equal(one('Package').attrs['xmlns:uap10'], 'http://schemas.microsoft.com/appx/manifest/uap/windows10/10');
});

test('the manifest takes each identity value from its input and escapes it for XML', (t) => {
  const identity = { identityName: 'Name.From-Input', publisher: 'CN="Tom & Jerry\'s <Co>", O={{Version}} $1 $&', publisherDisplayName: 'A & B <c>' };
  const { one } = built(t, {}, identity);
  const decoded = (text) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
  assert.equal(one('Identity').attrs.Name, 'Name.From-Input');
  assert.equal(decoded(one('Identity').attrs.Publisher), identity.publisher);
  assert.equal(decoded(one('PublisherDisplayName').text), identity.publisherDisplayName);
});

for (const [key, option] of Object.entries(OPTIONS)) {
  test(`a ${option} that is missing or empty or blank is refused before anything is written`, (t) => {
    for (const [value, how] of [[undefined, 'missing'], [null, 'missing'], ['', 'empty'], ['  ', 'empty']]) {
      assertRefused(setup(t), new RegExp(`^${option} is ${how}$`), { identity: { ...IDENTITY, [key]: value } });
    }
  });
}

test('an identity value that holds a line break or another control character is refused', (t) => {
  for (const value of ['CN=a\nb', 'CN=a\x00', 'CN=a\x7f']) assertRefused(setup(t), /^--publisher holds a control character$/, { identity: { ...IDENTITY, publisher: value } });
});

test('an identity input the build does not know is refused', (t) => {
  assertRefused(setup(t), /^publisherId is not an identity input$/, { identity: { ...IDENTITY, publisherId: 'x' } });
  assertRefused(setup(t), /^--identity-name is missing$/, { identity: {} });
});

test('the folder MakeAppx packs holds Court Bundler.exe at the pinned hash beside the manifest and every file of the app folder', (t) => {
  const s = setup(t);
  const fake = standIn(s);
  const result = build(s, fake);
  const pin = JSON.parse(fs.readFileSync(path.join(s.root, 'tools', 'electron-pin.json'), 'utf8'));
  assert.equal(sha256(fs.readFileSync(path.join(fake.packed, EXE))), pin.courtBundlerExeSha256);
  assert.equal(result.exeSha256, pin.courtBundlerExeSha256);
  assert.deepEqual(filesUnder(fake.packed), [...filesUnder(s.folder), 'AppxManifest.xml', 'Assets/Square150x150Logo.png', 'Assets/Square44x44Logo.png', 'Assets/StoreLogo.png'].sort());
});

test('each image the manifest names is in the packed folder at its size: the logo at 50 px and the tile at 150 px and the icon at 44 px', (t) => {
  const s = setup(t);
  const fake = standIn(s);
  build(s, fake);
  const { one } = manifestOf(fake);
  const named = [one('Logo').text, one('uap:VisualElements').attrs.Square150x150Logo, one('uap:VisualElements').attrs.Square44x44Logo];
  const sizes = named.map((name) => {
    const { width, height } = readPng(fs.readFileSync(path.join(fake.packed, ...name.split('\\'))));
    return [name, width, height];
  });
  assert.deepEqual(sizes, [['Assets\\StoreLogo.png', 50, 50], ['Assets\\Square150x150Logo.png', 150, 150], ['Assets\\Square44x44Logo.png', 44, 44]]);
});

test('MakeAppx is asked to pack that folder with /h SHA256 and the package is named for the version', (t) => {
  const s = setup(t);
  const fake = standIn(s);
  const result = build(s, fake);
  assert.equal(result.msixPath, path.join(s.output, PACKAGE));
  assert.deepEqual(fake.calls, [{ command: fake.makeAppx, args: ['pack', '/h', 'SHA256', '/d', path.join(s.output, 'staging'), '/p', result.msixPath] }]);
  assert.deepEqual(fs.readdirSync(s.output), [PACKAGE], 'the staging folder is gone');
  assert.equal(result.msixSha256, sha256(fs.readFileSync(result.msixPath)));
});

test('the app folder the zip is made from is left as it was', (t) => {
  const s = setup(t);
  const snapshot = () => fs.readdirSync(s.folder, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(s.folder, f)).isFile() ? sha256(fs.readFileSync(path.join(s.folder, f))) : null]);
  const before = snapshot();
  build(s, standIn(s));
  assert.deepEqual(snapshot(), before);
});

test('an app folder whose Court Bundler.exe is not at the pinned hash is refused', (t) => {
  const s = setup(t);
  fs.appendFileSync(path.join(s.folder, EXE), 'x');
  assertRefused(s, /^Court Bundler\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64} for it$/);
});

test('an app folder with no Court Bundler.exe is refused and so is a folder that is not there', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.folder, EXE));
  assertRefused(s, /^the app folder .* holds no Court Bundler\.exe$/);
  fs.rmSync(s.folder, { recursive: true });
  assertRefused(s, /^the app folder .*app is not a folder$/);
});

test('an app folder that holds Court Bundler demo is refused since no release holds a demo', (t) => {
  const s = setup(t);
  writeFile(path.join(s.folder, 'Court Bundler demo', 'a.pdf'), 'x');
  assertRefused(s, /^the app folder .* holds Court Bundler demo, and no release holds a demo$/);
});

test('an app folder with no app in resources/app is refused', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.folder, 'resources'), { recursive: true });
  assertRefused(s, /^resources\/app fails the require check at 2 places, the first app\/main\/main\.js, an entry point, is missing$/);
});

test('an app folder that already holds AppxManifest.xml or Assets is refused and nothing of it is overwritten', (t) => {
  for (const [name, top] of [['AppxManifest.xml', 'AppxManifest.xml'], ['Assets/a.png', 'Assets'], ['appxmanifest.XML', 'appxmanifest.XML']]) {
    const s = setup(t);
    writeFile(path.join(s.folder, name), 'x');
    assertRefused(s, new RegExp(`^the app folder already holds ${top}, which the package adds$`));
    assert.equal(fs.readFileSync(path.join(s.folder, name), 'utf8'), 'x', `${name} is as it was`);
  }
});

test('an output folder for the package that exists is refused and left as it was', (t) => {
  const s = setup(t);
  writeFile(path.join(s.output, 'keep.txt'), 'mine');
  assert.throws(() => build(s, standIn(s)), /^Error: the output folder .* already exists\. Name a new one\.$/);
  assert.deepEqual(fs.readdirSync(s.output), ['keep.txt']);
});

test('an output folder for the package inside the app folder is refused', (t) => {
  const s = setup(t);
  s.output = path.join(s.folder, 'out');
  assertRefused(s, /^the output folder .* lies inside the app folder$/);
});

test('a MakeAppx that fails or cannot be started or writes no package is refused and leaves no output folder', (t) => {
  for (const [result, writes, pattern] of [
    [{ status: 1 }, true, /^MakeAppx ended with exit 1$/],
    [{ status: null, signal: 'SIGKILL' }, false, /^MakeAppx ended with signal SIGKILL$/],
    [{ status: null, error: new Error('spawn ENOENT') }, false, /^MakeAppx did not start: spawn ENOENT$/],
    [{ status: 0 }, false, /^MakeAppx ended with exit 0 and wrote no package$/],
  ]) {
    const s = setup(t);
    assert.throws(() => build(s, standIn(s, result, { writes })), (e) => pattern.test(e.message), String(pattern));
    assert.equal(fs.existsSync(s.output), false, 'the output folder was left behind');
  }
});

test('a template with a placeholder the build has no value for is refused', (t) => {
  const s = setup(t);
  fs.appendFileSync(path.join(s.root, 'tools', 'msix', 'AppxManifest.xml'), '<!-- {{Other}} -->\n');
  assertRefused(s, /^the manifest template holds \{\{Other\}\}, which the build has no value for$/);
});

test('a template with double braces that are not a placeholder is refused', (t) => {
  for (const stray of ['{{ Publisher }}', '{{}}', '{{Identity-Name}}', '{{Version}', '{Version}}']) {
    const s = setup(t);
    fs.appendFileSync(path.join(s.root, 'tools', 'msix', 'AppxManifest.xml'), `<!-- ${stray} -->\n`);
    assertRefused(s, /^the manifest template holds double braces that are not a placeholder$/);
  }
});

test('a committed image that is missing is refused', (t) => {
  const s = setup(t);
  fs.rmSync(path.join(s.root, 'tools', 'msix', 'Assets', 'StoreLogo.png'));
  assertRefused(s, /^the package needs tools\/msix\/Assets\/StoreLogo\.png, and .* holds no such file$/);
});

test('MakeAppx is taken from Windows SDK 10.0.26100.0 for x64 and a PC that lacks it is refused', (t) => {
  const programs = tempDir(t);
  const env = { 'ProgramFiles(x86)': programs };
  const wanted = path.join(programs, 'Windows Kits', '10', 'bin', '10.0.26100.0', 'x64', 'makeappx.exe');
  assert.throws(() => msix().findMakeAppx(env), /^Error: MakeAppx is not at .*makeappx\.exe\. It comes with the Windows SDK 10\.0\.26100\.0$/);
  assert.throws(() => msix().findMakeAppx({}), /^Error: the variable ProgramFiles\(x86\) is not set, so the Windows SDK that holds MakeAppx cannot be found$/);
  writeFile(wanted, 'x');
  assert.equal(msix().findMakeAppx(env), wanted);
});

const USAGE = 'usage: node tools/build-msix <app folder> <output folder> --identity-name <Package/Identity/Name> --publisher <Publisher> --publisher-display-name <PublisherDisplayName>';
const ARGS = ['--identity-name', 'CourtBundler.TestValue', '--publisher', 'CN=Court Bundler test value', '--publisher-display-name', 'Court Bundler test value'];
const without = (option) => ARGS.filter((a, i) => a !== option && ARGS[i - 1] !== option);
const withValue = (option, value) => ARGS.map((a, i) => (ARGS[i - 1] === option ? value : a));

// A usage error: exit 2, one line that says what is wrong and names every input, and nothing built.
function assertUsage(t, args, message) {
  const output = path.join(tempDir(t), 'msix');
  const r = runTool('build-msix', args(output));
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr, `build-msix: ${message} (${USAGE})\n`);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(output), false);
}

for (const option of Object.values(OPTIONS)) {
  test(`tools/build-msix refuses a missing or empty ${option} with one line`, (t) => {
    assertUsage(t, (out) => ['app', out, ...without(option)], `${option} is missing`);
    assertUsage(t, (out) => ['app', out, ...withValue(option, '')], `${option} is empty`);
    assertUsage(t, (out) => ['app', out, ...without(option), option], `${option} is missing`);
    assertUsage(t, (out) => ['app', out, option, ...without(option)], `${option} is missing`);
  });
}

test('tools/build-msix refuses an input it does not know with one line', (t) => {
  assertUsage(t, (out) => ['app', out, ...ARGS, '--makeappx', 'x'], 'unknown input --makeappx');
  assertUsage(t, (out) => ['app', out, ...ARGS, '--publisher=CN=x'], 'unknown input --publisher=CN=x');
});

test('tools/build-msix refuses an identity input given twice with one line', (t) => {
  assertUsage(t, (out) => ['app', out, ...ARGS, '--publisher', 'CN=other'], '--publisher is given twice');
});

test('tools/build-msix needs the app folder and the output folder and no third', (t) => {
  assertUsage(t, () => ARGS, 'needs 2 folders, and was given 0');
  assertUsage(t, (out) => ['app', out, 'extra', ...ARGS], 'needs 2 folders, and was given 3');
});

test('tools/build-msix refuses an app folder whose exe is not the pinned one with exit 1 and one line', (t) => {
  const s = setup(t);
  const r = runTool('build-msix', [s.folder, s.output, ...ARGS]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /^build-msix: Court Bundler\.exe has SHA-256 [0-9a-f]{64}, and the pin in .* names [0-9a-f]{64} for it\n$/);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(s.output), false);
});

const noSdk = () => {
  if (process.platform !== 'win32') return 'needs MakeAppx of the Windows SDK, on Windows';
  try {
    msix().findMakeAppx();
    return false;
  } catch (error) {
    return error.message;
  }
};

test('on Windows MakeAppx packs the folder and Court Bundler.exe read back from the package is at the pinned hash', { skip: noSdk() }, (t) => {
  const s = setup(t);
  const result = msix().buildMsix({ folder: s.folder, output: s.output, root: s.root, identity: IDENTITY });
  const unpacked = path.join(s.base, 'unpacked');
  const r = spawnSync(msix().findMakeAppx(), ['unpack', '/p', result.msixPath, '/d', unpacked], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.equal(sha256(fs.readFileSync(path.join(unpacked, EXE))), sha256(EXE_BYTES));
  assert.ok(fs.existsSync(path.join(unpacked, 'AppxManifest.xml')));
});
