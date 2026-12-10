'use strict';

// The licences screen (spec F5, T5.3): an entry for every package in the shipped
// tree, each with its name, version, the licence expression from its
// package.json and the full text of its licence files, and the option the app
// takes where a package offers a choice. Then the fonts of the interface, each
// with the full text of the licence that sits beside it (build issue 201, ruling 4). Then
// Electron's LICENSE in full, and
// Chromium's credits file, LICENSES.chromium.html, served on app:// (protocol.js)
// because it is too large to send to the page whole.
//
// The app cannot run npm, so the shipped tree is read from package-lock.json: each
// package that is not a dev dependency and is installed, as `npm ls --omit=dev
// --all` lists it. The licence rules are tools/check-licences' own
// (tools/lib/licences.js), so the screen and THIRD_PARTY_NOTICES.txt agree.

const fs = require('node:fs');
const path = require('node:path');
const { checkPackages, loadPackage, shippedFonts } = require('../../tools/lib/licences');
const { CREDITS_URL } = require('./protocol');

const CREDITS = 'LICENSES.chromium.html';

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The installed packages the lockfile does not mark dev, each once, in name order.
function shippedPackages(root) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const found = new Map();
  for (const [key, entry] of Object.entries(lock.packages || {})) {
    if (!key || entry.dev || entry.link) continue;
    const dir = path.join(root, ...key.split('/'));
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {
      continue; // an optional package left out, so not shipped
    }
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const id = `${name}@${manifest.version}`;
    if (!found.has(id)) found.set(id, { name, version: manifest.version, path: dir });
  }
  return [...found.values()].sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version));
}

function electronFiles(electronDir) {
  const licence = path.join(electronDir, 'LICENSE');
  const credits = path.join(electronDir, CREDITS);
  return {
    licence: fs.existsSync(licence) ? { file: 'LICENSE', text: fs.readFileSync(licence, 'utf8') } : null,
    credits: fs.existsSync(credits) ? { file: CREDITS, url: CREDITS_URL, size: fs.statSync(credits).size } : null,
  };
}

// root: the folder holding package-lock.json and node_modules. electronDir: the
// folder of the running electron.exe. Resolves with { packages, failures,
// fonts, fontFailures, electron }, where failures are the packages whose
// licence the rules refuse, fonts are the fonts of the interface, each with its
// files and the text of the licence beside them, and fontFailures are the font
// folders that hold no such licence (tools/lib/licences.js's shippedFonts).
function licenceScreen({ root, electronDir }) {
  const loaded = shippedPackages(root).map(loadPackage);
  const texts = new Map(loaded.map((p) => [`${p.name}@${p.version}`, p.texts]));
  const { entries, failures } = checkPackages(loaded);
  const { fonts, failures: fontFailures } = shippedFonts(root);
  return {
    packages: entries.map((e) => ({ ...e, texts: texts.get(`${e.name}@${e.version}`) })),
    failures,
    fonts,
    fontFailures,
    electron: electronFiles(electronDir),
  };
}

// The credits file's path, for protocol.js to serve.
const creditsFile = (electronDir) => path.join(electronDir, CREDITS);

module.exports = { licenceScreen, shippedPackages, creditsFile, CREDITS_URL };
