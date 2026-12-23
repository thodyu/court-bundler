'use strict';

// The Store package of build issue 254: an MSIX of the app folder that portable.js builds, so that the package and the
// portable zip hold the same Court Bundler.exe. It refuses a folder whose Court Bundler.exe is not at the pinned hash,
// copies the folder, adds AppxManifest.xml, filled from the committed template tools/msix/AppxManifest.xml, and the
// three committed images, and packs the copy with MakeAppx of the Windows SDK. The folder itself is only read. The
// package is not signed: the Microsoft Store signs what is uploaded to it. Nothing is downloaded.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { BuildError, appVersion, readPin, listTree, copyTree, inNewFolder, checkAppFolder, appFolderFor, hashFile } = require('./portable');

const REPO = path.join(__dirname, '..', '..');
// The Windows SDK whose MakeAppx packs, as GitHub's windows-latest runner holds it.
const SDK = '10.0.26100.0';
const SOURCE = 'tools/msix';
const TEMPLATE = `${SOURCE}/AppxManifest.xml`;
const MANIFEST = 'AppxManifest.xml';
const ASSETS = 'Assets';
// The package logo, the 150 by 150 tile and the 44 by 44 icon, rendered once from docs/logo/icon.svg.
const IMAGES = ['StoreLogo.png', 'Square150x150Logo.png', 'Square44x44Logo.png'];

// The identity inputs: each one's key here, its option on the command line, and its name in the template.
const IDENTITY = [
  { key: 'identityName', option: '--identity-name', placeholder: 'IdentityName' },
  { key: 'publisher', option: '--publisher', placeholder: 'Publisher' },
  { key: 'publisherDisplayName', option: '--publisher-display-name', placeholder: 'PublisherDisplayName' },
];

const refuse = (message) => {
  throw new BuildError(message);
};

const msixName = (version) => `Court Bundler ${version} Windows.msix`;

// The Store package's version for the app's version x.y.z, as the manifest holds it: (x+1).y.z.0. Microsoft's package
// rules say the first section of a Windows 10 or 11 package version cannot be 0. The package's file name and everything
// else keep the app's own version.
function storeVersion(version) {
  const [major, minor, patch] = version.split('.');
  return `${Number(major) + 1}.${minor}.${patch}.0`;
}

// Refused unless identity holds each input as text with something in it and no control character, and nothing else.
function checkIdentity(identity) {
  for (const key of Object.keys(identity)) {
    if (!IDENTITY.some((input) => input.key === key)) refuse(`${key} is not an identity input`);
  }
  for (const { key, option } of IDENTITY) {
    const value = identity[key];
    if (typeof value !== 'string') refuse(`${option} is missing`);
    if (value.trim() === '') refuse(`${option} is empty`);
    if (/[\x00-\x1f\x7f]/.test(value)) refuse(`${option} holds a control character`);
  }
}

const XML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (text) => text.replace(/[&<>"']/g, (c) => XML[c]);

// The template with each {{name}} replaced by its value, escaped for XML. One pass, so a value is never read for
// names of its own. A template that holds double braces other than a {{name}}, which would be packed as it stands, is
// refused.
function fillManifest(template, values) {
  if (/\{\{|\}\}/.test(template.replace(/\{\{\w+\}\}/g, ''))) refuse('the manifest template holds double braces that are not a placeholder');
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name) => {
    if (!Object.hasOwn(values, name)) refuse(`the manifest template holds ${whole}, which the build has no value for`);
    return escapeXml(values[name]);
  });
}

// makeappx.exe of the pinned Windows SDK, for x64, refused when it is not there.
function findMakeAppx(env = process.env) {
  const programs = env['ProgramFiles(x86)'];
  if (!programs) refuse('the variable ProgramFiles(x86) is not set, so the Windows SDK that holds MakeAppx cannot be found');
  const file = path.join(programs, 'Windows Kits', '10', 'bin', SDK, 'x64', 'makeappx.exe');
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) refuse(`MakeAppx is not at ${file}. It comes with the Windows SDK ${SDK}`);
  return file;
}

// A file of the repository at root that the package needs.
function needed(root, name) {
  const file = path.join(root, name);
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) refuse(`the package needs ${name}, and ${root} holds no such file`);
  return file;
}

// Builds the package. folder is the app folder that buildAppFolder made, output a folder that does not exist yet, and
// identity the three values Partner Center gives, as { identityName, publisher, publisherDisplayName }. A refusal
// throws a BuildError of one line and leaves no output folder. MakeAppx writes to this process's own output. makeAppx
// and run stand in for MakeAppx and its start in the tests.
function buildMsix({ folder, output, identity, root = REPO, pinPath = path.join(root, 'tools', 'electron-pin.json'), makeAppx, run = spawnSync }) {
  checkIdentity(identity);
  const version = appVersion(root);
  const pin = readPin(pinPath);
  const from = appFolderFor(folder, output);
  const values = { Version: storeVersion(version) };
  for (const { key, placeholder } of IDENTITY) values[placeholder] = identity[key];
  const manifest = fillManifest(fs.readFileSync(needed(root, TEMPLATE), 'utf8'), values);
  const images = IMAGES.map((name) => [name, needed(root, `${SOURCE}/${ASSETS}/${name}`)]);
  const { exeSha256 } = checkAppFolder(from, pin, pinPath);
  // Windows compares names without regard to case, so these are too.
  const taken = fs.readdirSync(from).find((name) => [MANIFEST, ASSETS].some((added) => added.toLowerCase() === name.toLowerCase()));
  if (taken) refuse(`the app folder already holds ${taken}, which the package adds`);
  const tool = makeAppx ?? findMakeAppx();

  return inNewFolder(output, (out) => {
    const stage = path.join(out, 'staging');
    copyTree(from, stage, listTree(from, { what: 'the app folder' }));
    fs.writeFileSync(path.join(stage, MANIFEST), manifest);
    fs.mkdirSync(path.join(stage, ASSETS));
    for (const [name, file] of images) fs.copyFileSync(file, path.join(stage, ASSETS, name));

    const msixPath = path.join(out, msixName(version));
    const ended = run(tool, ['pack', '/h', 'SHA256', '/d', stage, '/p', msixPath], { stdio: 'inherit' });
    if (ended.error) refuse(`MakeAppx did not start: ${ended.error.message}`);
    if (ended.status !== 0) refuse(`MakeAppx ended with ${ended.status === null ? `signal ${ended.signal}` : `exit ${ended.status}`}`);
    if (!fs.existsSync(msixPath)) refuse('MakeAppx ended with exit 0 and wrote no package');
    fs.rmSync(stage, { recursive: true });
    return { msixPath, msixSha256: hashFile(msixPath), version: values.Version, exeSha256 };
  });
}

module.exports = { IDENTITY, checkIdentity, findMakeAppx, buildMsix };
