'use strict';

// The app's entry point: electron.exe <repository folder>. The network block is
// loaded first, before any other module, then given Electron's module so
// Electron's own network calls are blocked too. Chromium's proxy service is set
// to direct before Electron is ready, so it runs no WPAD auto-detection, which
// looks up wpad on the network (spec 4.2). Then the shell starts (shell.js).

const block = require('./net-block');
const electron = require('electron');

block.blockElectron(electron);
electron.app.commandLine.appendSwitch(require('./start').NO_PROXY);

require('./shell')
  .startShell(electron)
  .catch((error) => {
    electron.dialog.showErrorBox('Court Bundler could not start', String(error && error.message));
    electron.app.exit(1);
  });
