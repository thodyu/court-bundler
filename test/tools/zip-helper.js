'use strict';

const zlib = require('node:zlib');
const { zipToBuffer } = require('../../tools/lib/zip');

// Builds a small zip in memory for the tests, through the writer of tools/lib/zip.js. entries is
// [{name, data, method}], method 'stored' (default) or 'deflate'. A name ending in "/" is a folder.
// For the tests that need a damaged zip: flags sets the general flags, declaredSize the size the
// headers claim, packed the stored bytes in place of the real ones.
function makeZip(entries) {
  return zipToBuffer(
    entries.map(({ name, data = Buffer.alloc(0), method = 'stored', mode, flags = 0x0800, declaredSize, packed }) => {
      const raw = Buffer.from(data);
      return {
        name,
        method: method === 'deflate' ? 8 : 0,
        crc: zlib.crc32(raw),
        size: declaredSize === undefined ? raw.length : declaredSize,
        packed: packed || (method === 'deflate' ? zlib.deflateRawSync(raw) : raw),
        flags,
        mode,
      };
    }),
  );
}

module.exports = { makeZip };
