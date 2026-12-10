'use strict';

// A writer killed after it writes a temporary file and before the rename (T0.8).
// It replaces the rename with a kill of its own process. In `event` mode it is
// writing an event. In `cache` mode it is writing the cache of a matter it opens.
//
// Usage: node killed-writer.js event <matter folder>
//        node killed-writer.js cache <matter folder> <cache folder>

const fsp = require('node:fs/promises');
const store = require('../../engine/store');

const [mode, matter, cacheDir] = process.argv.slice(2);
fsp.rename = async () => {
  process.kill(process.pid, 'SIGKILL');
};
if (mode === 'cache') store.openMatter(matter, { cacheDir });
else store.recordMatterEvent(matter, { type: 'field.set', field: 'title', value: 'from the killed writer' }, { pc: 'PC-K', user: 'test-user-k' });
