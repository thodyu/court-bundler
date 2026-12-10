'use strict';

// Command-line values and the data folder for the spike's Electron entry points.

const path = require('node:path');

// The value of --name=value on the command line, or '' when it is absent.
function arg(name) {
  return (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3);
}

// Points Electron's own data, crash dumps and logs at --data, a temporary folder,
// so nothing lands in the user's profile. --data is required.
function useDataFolder(app) {
  const data = arg('data');
  if (!data || !path.isAbsolute(data)) throw new Error('--data=<absolute temporary folder> is required');
  app.setPath('userData', path.join(data, 'user-data'));
  app.setPath('crashDumps', path.join(data, 'crash-dumps'));
  app.setAppLogsPath(path.join(data, 'logs'));
  return data;
}

module.exports = { arg, useDataFolder };
