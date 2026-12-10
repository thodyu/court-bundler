'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('./helpers');
const { makeZip } = require('./zip-helper');
const { ZipError, readEntries, extract, safeRelativePath, MAX_ENTRIES, MAX_TOTAL_BYTES, zipEntry, zipToBuffer, MAX_ZIP_ENTRIES, MAX_ZIP_BYTES } = require('../../tools/lib/zip');

const fileCount = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).length : 0);

test('safeRelativePath accepts plain relative names and refuses the rest', () => {
  assert.equal(safeRelativePath('a/b.txt'), 'a/b.txt');
  assert.equal(safeRelativePath('dir/'), 'dir');
  for (const name of ['/abs', 'C:/x', 'C:x', 'c:\\x', 'a\\b', 'a\0b', '../x', 'a/../b', './a', 'a/./b', '', '/', '//srv/share/x']) {
    assert.equal(safeRelativePath(name), undefined, JSON.stringify(name));
  }
});

test('safeRelativePath refuses a colon, which on NTFS names a stream of another file', () => {
  for (const name of ['electron.exe::$DATA', 'electron.exe:x', 'dir/a:b']) assert.equal(safeRelativePath(name), undefined, name);
});

test('safeRelativePath refuses a segment ending in a dot or a space, which Windows drops', () => {
  for (const name of ['electron.exe.', 'electron.exe ', 'dir./a', 'dir /a', 'a/b...']) assert.equal(safeRelativePath(name), undefined, JSON.stringify(name));
  assert.equal(safeRelativePath('a.b/c d.txt'), 'a.b/c d.txt');
});

test('safeRelativePath refuses a Windows device name, with or without an extension', () => {
  for (const name of ['aux', 'CON.txt', 'dir/nul', 'Prn.log', 'com1', 'COM9.dll', 'lpt1.txt', 'LPT0', 'conin$', 'CONOUT$.x', 'nul .txt', 'com¹', 'lpt²', 'COM³', 'lpt³.dll']) {
    assert.equal(safeRelativePath(name), undefined, name);
  }
  // Windows names a device for the superscript digits 1, 2 and 3 only.
  for (const name of ['console.txt', 'auxiliary', 'com10', 'nullable.js', 'resources/con-x.pak', 'com⁴', 'lpt¹0']) assert.equal(safeRelativePath(name), name);
});

for (const name of ['/abs.txt', 'C:/x.txt', 'a\\b.txt', 'a\0b.txt', '../x.txt', 'ok.txt::$DATA', 'aux', 'ok.txt.']) {
  test(`extract refuses the entry name ${JSON.stringify(name)} and writes nothing`, (t) => {
    const dest = path.join(tempDir(t), 'out');
    const zip = makeZip([{ name: 'ok.txt', data: 'x' }, { name, data: 'y' }]);
    assert.throws(() => extract(zip, dest), (e) => e instanceof ZipError && /unsafe/.test(e.message));
    assert.equal(fileCount(dest), 0);
  });
}

test('an encrypted entry is refused', () => {
  const zip = makeZip([{ name: 'a.txt', data: 'x', flags: 0x0801 }]);
  assert.throws(() => readEntries(zip), (e) => e instanceof ZipError && /encrypted/.test(e.message));
});

test('bytes that are not a zip are refused', () => {
  assert.throws(() => readEntries(Buffer.from('not a zip at all, just text')), (e) => e instanceof ZipError && /not a zip/.test(e.message));
});

test('an entry whose header claims a different size than its contents is refused', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const small = makeZip([{ name: 'a.txt', data: Buffer.alloc(1000, 1), method: 'deflate', declaredSize: 10 }]);
  assert.throws(() => extract(small, dest), ZipError);
  const big = makeZip([{ name: 'a.txt', data: Buffer.alloc(10, 1), declaredSize: 1000 }]);
  assert.throws(() => extract(big, dest), (e) => e instanceof ZipError && /size/.test(e.message));
});

test('an entry that inflates past its declared size is stopped, not inflated in full', () => {
  // 50 MB of zeros packs to about 50 KB. The header says 10 bytes.
  const zip = makeZip([{ name: 'bomb.bin', data: Buffer.alloc(50 * 1024 * 1024), method: 'deflate', declaredSize: 10 }]);
  const [entry] = readEntries(zip);
  assert.throws(() => entry.read(), (e) => e instanceof ZipError && /larger than/.test(e.message));
});

test('a corrupt deflate stream is a ZipError and not a raw zlib error', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const zip = makeZip([{ name: 'a.bin', data: Buffer.alloc(100), method: 'deflate', packed: Buffer.from('this is not deflate data') }]);
  assert.throws(() => extract(zip, dest), (e) => e instanceof ZipError && /a\.bin/.test(e.message));
});

test('more entries than the cap are refused before anything is written', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const zip = makeZip([1, 2, 3].map((n) => ({ name: `f${n}.txt`, data: 'x' })));
  assert.throws(() => extract(zip, dest, { maxEntries: 2 }), (e) => e instanceof ZipError && /too many entries/.test(e.message));
  assert.equal(fileCount(dest), 0);
});

test('a zip whose declared unpacked size is over the cap is refused before anything is written', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const zip = makeZip([
    { name: 'a.bin', data: Buffer.alloc(60), method: 'deflate' },
    { name: 'b.bin', data: Buffer.alloc(60), method: 'deflate' },
  ]);
  assert.throws(() => extract(zip, dest, { maxTotalBytes: 100 }), (e) => e instanceof ZipError && /unpacked size/.test(e.message));
  assert.equal(fileCount(dest), 0);
  extract(zip, dest, { maxTotalBytes: 120 });
  assert.equal(fileCount(dest), 2);
});

test('the default caps are well above a real Electron archive', () => {
  // A Windows Electron zip holds a few hundred entries and under 1 GiB unpacked.
  assert.ok(MAX_ENTRIES >= 10000);
  assert.ok(MAX_TOTAL_BYTES >= 2 * 1024 ** 3);
});

test('two entries with the same name are refused, in any case', (t) => {
  const dest = path.join(tempDir(t), 'out');
  for (const [a, b] of [
    ['electron.exe', 'electron.exe'],
    ['electron.exe', 'Electron.EXE'],
    ['dir/', 'DIR/'],
    ['dir/a.txt', 'dir/./a.txt'],
  ]) {
    const zip = makeZip([{ name: a, data: 'x' }, { name: b, data: 'y' }]);
    assert.throws(() => extract(zip, dest), (e) => e instanceof ZipError, `${a} and ${b}`);
    assert.equal(fileCount(dest), 0);
  }
});

test('a file entry and a folder of the same path are refused with a ZipError', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const zip = makeZip([{ name: 'a', data: 'x' }, { name: 'a/b', data: 'y' }]);
  assert.throws(() => extract(zip, dest), (e) => e instanceof ZipError && /conflict/.test(e.message));
  assert.equal(fileCount(dest), 0);
});

test('stored and deflated entries and folders unpack with their contents', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const body = Buffer.from('hello '.repeat(500));
  extract(
    makeZip([
      { name: 'dir/', data: '' },
      { name: 'dir/a.txt', data: body, method: 'deflate' },
      { name: 'b.txt', data: 'plain' },
    ]),
    dest,
  );
  assert.deepEqual(fs.readFileSync(path.join(dest, 'dir', 'a.txt')), body);
  assert.equal(fs.readFileSync(path.join(dest, 'b.txt'), 'utf8'), 'plain');
});

// CRC-32 bit by bit, with no table and no zlib, as the zip format defines it.
function crc32ByHand(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test('the writer lays out one stored entry byte for byte as worked out by hand, with its CRC-32', () => {
  // 0xcbf43926 is the published CRC-32 check value of "123456789".
  assert.equal(crc32ByHand(Buffer.from('123456789')), 0xcbf43926);
  const crc = [0x26, 0x39, 0xf4, 0xcb];
  const size = [0x09, 0x00, 0x00, 0x00];
  const name = [...Buffer.from('a.txt')];
  const expected = Buffer.from([
    // Local header: signature, version 2.0, UTF-8 names, stored, time 00:00, date 1 January 1980.
    ...[0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x21, 0x00],
    ...crc, ...size, ...size,
    ...[0x05, 0x00, 0x00, 0x00],
    ...name,
    ...Buffer.from('123456789'),
    // Central record: made by Unix 3.0, then as the local header, then a regular file of mode 644 at offset 0.
    ...[0x50, 0x4b, 0x01, 0x02, 0x1e, 0x03, 0x14, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x21, 0x00],
    ...crc, ...size, ...size,
    ...[0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xa4, 0x81, 0x00, 0x00, 0x00, 0x00],
    ...name,
    // End record: one entry, a central directory of 51 bytes at offset 44.
    ...[0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x33, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x00],
  ]);
  assert.deepEqual(zipToBuffer([zipEntry('a.txt', '123456789')]), expected);
});

test('what the writer makes, extract unpacks: folders, deflated, stored, empty and non-ASCII entries', (t) => {
  const dest = path.join(tempDir(t), 'out');
  const text = Buffer.from('hello '.repeat(500));
  // SHA-256 output, which deflate cannot make smaller.
  const noise = Buffer.concat(Array.from({ length: 128 }, (_, i) => crypto.createHash('sha256').update(String(i)).digest()));
  const zip = zipToBuffer([
    zipEntry('docs/'),
    zipEntry('docs/a.txt', text),
    zipEntry('b.bin', noise),
    zipEntry('empty.txt', ''),
    zipEntry('Court Bundler demo/ünïcödé.txt', 'x'),
  ]);
  const methods = Object.fromEntries(readEntries(zip).map((e) => [e.name, e.method]));
  assert.equal(methods['docs/a.txt'], 8, 'text that deflate shrinks is deflated');
  assert.equal(methods['b.bin'], 0, 'bytes that deflate does not shrink are stored');
  extract(zip, dest);
  assert.ok(fs.statSync(path.join(dest, 'docs')).isDirectory());
  assert.deepEqual(fs.readFileSync(path.join(dest, 'docs', 'a.txt')), text);
  assert.deepEqual(fs.readFileSync(path.join(dest, 'b.bin')), noise);
  assert.equal(fs.readFileSync(path.join(dest, 'empty.txt')).length, 0);
  assert.equal(fs.readFileSync(path.join(dest, 'Court Bundler demo', 'ünïcödé.txt'), 'utf8'), 'x');
});

test('the writer marks a folder entry as a folder for Windows and for Unix', () => {
  const zip = zipToBuffer([zipEntry('docs/')]);
  const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const attributes = zip.readUInt32LE(central + 38);
  assert.equal(attributes & 0x10, 0x10, 'the MS-DOS folder bit');
  assert.equal(attributes >>> 16, 0o040755);
});

test('the writer stops one below the figures that mean zip64: 65,534 entries and 4 GiB less 2 bytes', () => {
  // A reader, extract among them, takes 0xffff entries or 0xffffffff bytes to mean zip64 records hold the real figure.
  assert.equal(MAX_ZIP_ENTRIES, 0xfffe);
  assert.equal(MAX_ZIP_BYTES, 0xfffffffe);
  const names = Array.from({ length: 0xffff }, (_, n) => `f${n}`);
  assert.equal(readEntries(zipToBuffer(names.slice(0, 0xfffe).map((n) => zipEntry(n)))).length, 0xfffe);
  assert.throws(
    () => zipToBuffer(names.map((n) => zipEntry(n))),
    (e) => e instanceof ZipError && e.message === '65535 entries is over the limit of 65534 for a zip without zip64 records',
  );
  const declaring = (size) => ({ ...zipEntry('huge.bin', 'x'), size });
  assert.doesNotThrow(() => zipToBuffer([declaring(0xfffffffe)]));
  assert.throws(() => zipToBuffer([declaring(0xffffffff)]), (e) => e instanceof ZipError && /huge\.bin's size is 4294967295 bytes, over the limit of 4294967294/.test(e.message));
});

// Each figure a header holds in 32 bits, broken past a small limit with the others under it.
// Two entries named "a" and "b" of 4 bytes each, stored: offsets 0 and 35, the central directory
// at 70 and 94 bytes long.
const four = (name) => ({ ...zipEntry(name, 'abcd'), method: 0, packed: Buffer.from('abcd') });
for (const [what, records, maxBytes] of [
  ["b's size", [four('a'), { ...four('b'), size: 50 }], 49],
  ["b's packed size", [four('a'), { ...four('b'), packed: Buffer.alloc(50) }], 49],
  ["b's offset", [four('a'), four('b')], 34],
  ["the central directory's offset", [four('a'), four('b')], 69],
  ["the central directory's size", [four('a'), four('b')], 93],
]) {
  test(`the writer refuses a zip where ${what} passes the limit, as zip64 would need`, () => {
    assert.throws(
      () => zipToBuffer(records, { maxBytes }),
      (e) => e instanceof ZipError && e.message.startsWith(`${what} is `) && e.message.endsWith(`bytes, over the limit of ${maxBytes} for a zip without zip64 records`),
    );
    assert.doesNotThrow(() => zipToBuffer(records));
  });
}

test('the writer refuses an entry name longer than a header holds', () => {
  assert.throws(
    () => zipToBuffer([zipEntry('a'.repeat(0x10000))]),
    (e) => e instanceof ZipError && /name is 65536 bytes, over the limit of 65535/.test(e.message),
  );
  assert.doesNotThrow(() => zipToBuffer([zipEntry('a'.repeat(0xffff))]));
});

test('the writer refuses more entries than a lowered limit, naming the count and the limit', () => {
  const records = ['a', 'b', 'c'].map((n) => zipEntry(n));
  assert.throws(() => zipToBuffer(records, { maxEntries: 2 }), (e) => e instanceof ZipError && e.message === '3 entries is over the limit of 2 for a zip without zip64 records');
  assert.equal(readEntries(zipToBuffer(records, { maxEntries: 3 })).length, 3);
});
