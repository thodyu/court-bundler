'use strict';

// Rasterises a one-page PDF with Poppler's pdftoppm, for the fixtures' image-only
// scanned pages (spec section 4.5). Poppler is used on the build machine only and
// is never shipped (spec section 4.3).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let found;
function hasPdftoppm() {
  if (found === undefined) {
    const r = spawnSync('pdftoppm', ['-v'], { encoding: 'utf8' });
    found = !r.error && /pdftoppm version/.test(`${r.stdout}${r.stderr}`);
  }
  return found;
}

// Returns JPEG bytes of the first page scaled to exactly width by height pixels.
function rasterise(pdfBytes, width, height) {
  if (!hasPdftoppm()) throw new Error("Poppler's pdftoppm is needed for scanned pages and is not on the PATH");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-scan-'));
  try {
    const input = path.join(dir, 'page.pdf');
    fs.writeFileSync(input, pdfBytes);
    const args = ['-q', '-jpeg', '-jpegopt', 'quality=80', '-scale-to-x', String(width), '-scale-to-y', String(height), '-singlefile', input, path.join(dir, 'scan')];
    const r = spawnSync('pdftoppm', args, { encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error(`pdftoppm failed: ${r.error ? r.error.message : r.stderr}`);
    return fs.readFileSync(path.join(dir, 'scan.jpg'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { hasPdftoppm, rasterise };
