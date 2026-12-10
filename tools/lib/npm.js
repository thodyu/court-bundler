'use strict';

const { execFileSync } = require('node:child_process');

// Runs npm and returns its stdout. npm is a .cmd file on Windows, so it goes
// through cmd.exe there. Callers pass fixed arguments or names already checked
// against a plain-name pattern.
function runNpm(args, cwd) {
  const [file, fileArgs] =
    process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', 'npm', ...args]] : ['npm', args];
  return execFileSync(file, fileArgs, { encoding: 'utf8', cwd, maxBuffer: 64 * 1024 * 1024 });
}

module.exports = { runNpm };
