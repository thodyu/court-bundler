'use strict';

// A source as a build record holds it (spec section 1.2), one rule for the bundle
// builder and the exhibit set: its path relative to the matter folder, with
// forward slashes, and its SHA-256. A source outside the matter folder is held by
// its file name alone, so the record, which is filed or shared beside its output,
// never holds a path that climbs out of the matter or names another drive.

const path = require('node:path');

function sourceOf(matter, file, hash) {
  const rel = path.relative(path.resolve(matter), path.resolve(file));
  const outside = rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  return { path: (outside ? path.basename(file) : rel).split(path.sep).join('/'), sha256: hash };
}

module.exports = { sourceOf };
