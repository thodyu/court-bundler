'use strict';

// Loaded into a child process with NODE_OPTIONS=--require. It writes the line in
// CB_DECOY to stderr before the generator starts, so a test can give the generator a
// failure (an unknown option, exit 2) whose output holds words like the guard's.

process.stderr.write(`${process.env.CB_DECOY}\n`);
