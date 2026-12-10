'use strict';

// Which pinned hash a running exe is held to (build issue 233, ruling 1). tools/electron-pin.json holds two
// hashes of an exe. electronExeSha256 is the hash of electron.exe as Electron published it, which a
// clone is started with. courtBundlerExeSha256 is the hash of Court Bundler.exe as the portable build
// makes it: that same electron.exe with the app's icon written into it. The exe is told by its name,
// without regard to case as Windows compares names: Court Bundler.exe is held to the built exe's hash,
// and an exe of any other name to Electron's. So an electron.exe renamed by hand, or a zip put
// together without the build, does not pass as the built exe. The app's check (panel.js) picks the
// hash with heldTo. The portable build and the smoke driver read the two fields from PINS, and
// tools/net-watch.ps1, which is PowerShell, has a copy of the rule that test/tools/net-watch.test.js
// holds to this file.

const path = require('node:path');

const BUILT_EXE = 'Court Bundler.exe';
// field: the pin's field. words: the words the data panel and the Matter screen say the hash by.
const PINS = {
  built: { field: 'courtBundlerExeSha256', words: 'the pinned hash of Court Bundler.exe' },
  electron: { field: 'electronExeSha256', words: "the pinned hash of Electron's electron.exe" },
};

// The pinned hash the exe at exePath is held to, as one of PINS. The name is read with either slash.
const heldTo = (exePath) => (path.win32.basename(String(exePath)).toLowerCase() === BUILT_EXE.toLowerCase() ? PINS.built : PINS.electron);

module.exports = { BUILT_EXE, PINS, heldTo };
