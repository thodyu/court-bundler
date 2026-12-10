'use strict';

// The local cache (spec section 4.6, T5.2): one JSON file per folded folder, in
// %LOCALAPPDATA%\CourtBundler\cache\ on each PC. It only makes a matter open
// faster. It can be deleted at any time, and the next open rebuilds it from the
// events. Plain JSON for now, behind get and put, so a later ticket can put
// node:sqlite behind the same two calls.

const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { writeAtomic } = require('./files');

function defaultCacheDir(env = process.env) {
  if (!env.LOCALAPPDATA) throw new Error('LOCALAPPDATA is not set, so the store has no folder for its cache.');
  return path.join(env.LOCALAPPDATA, 'CourtBundler', 'cache');
}

// A cache in `dir`. get resolves with { status: 'ok', value }, { status: 'missing' }
// or { status: 'unreadable' }. put writes the value whole, or throws.
function createJsonCache(dir) {
  const fileOf = (key) => path.join(dir, `${crypto.createHash('sha256').update(key).digest('hex')}.json`);
  return {
    async get(key) {
      let text;
      try {
        text = await fsp.readFile(fileOf(key), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return { status: 'missing' };
        return { status: 'unreadable' };
      }
      try {
        return { status: 'ok', value: JSON.parse(text) };
      } catch {
        return { status: 'unreadable' };
      }
    },
    async put(key, value) {
      await fsp.mkdir(dir, { recursive: true });
      await writeAtomic(fileOf(key), JSON.stringify(value), { replace: true });
    },
  };
}

module.exports = { defaultCacheDir, createJsonCache };
