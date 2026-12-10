'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

// Limits on what extract will unpack. A real Electron zip for Windows holds a few hundred
// entries and under 1 GiB unpacked, so these are far above it and only stop a hostile archive.
const MAX_ENTRIES = 10000;
const MAX_TOTAL_BYTES = 2 * 1024 ** 3;

class ZipError extends Error {}

// Inflates one entry and never produces more bytes than its header declares, so a
// small archive cannot expand into memory without bound.
function inflate(entry, packed) {
  try {
    return zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, entry.size) });
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new ZipError(`${entry.name}: inflates to something larger than the ${entry.size} bytes its header declares`);
    }
    throw new ZipError(`${entry.name}: cannot be unpacked (${error.message})`);
  }
}

// Reads the entries of a zip held in a buffer. Handles stored and deflated
// entries, and refuses encrypted entries, zip64 and anything it cannot read.
function readEntries(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('not a zip file: no end-of-archive record');
  const count = buf.readUInt16LE(end + 10);
  let pos = buf.readUInt32LE(end + 16);
  if (count === 0xffff || pos === 0xffffffff) throw new ZipError('zip64 archives are not supported');

  const entries = [];
  for (let n = 0; n < count; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CENTRAL) throw new ZipError('bad central directory');
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const compressed = buf.readUInt32LE(pos + 20);
    const size = buf.readUInt32LE(pos + 24);
    const nameLength = buf.readUInt16LE(pos + 28);
    const extraLength = buf.readUInt16LE(pos + 30);
    const commentLength = buf.readUInt16LE(pos + 32);
    const mode = buf.readUInt32LE(pos + 38) >>> 16;
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLength);
    pos += 46 + nameLength + extraLength + commentLength;

    if (flags & 1) throw new ZipError(`${name}: encrypted entries are not supported`);
    if (compressed === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      throw new ZipError('zip64 archives are not supported');
    }
    entries.push({ name, method, crc, compressed, size, mode, localOffset });
  }

  return entries.map((entry) => ({
    ...entry,
    isDirectory: entry.name.endsWith('/'),
    isSymlink: (entry.mode & 0o170000) === 0o120000,
    read() {
      const at = entry.localOffset;
      if (at + 30 > buf.length || buf.readUInt32LE(at) !== LOCAL) throw new ZipError(`${entry.name}: bad local header`);
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const packed = buf.subarray(start, start + entry.compressed);
      let data;
      if (entry.method === 0) data = packed;
      else if (entry.method === 8) data = inflate(entry, packed);
      else throw new ZipError(`${entry.name}: compression method ${entry.method} is not supported`);
      if (data.length !== entry.size) throw new ZipError(`${entry.name}: wrong size`);
      if (zlib.crc32(data) !== entry.crc) throw new ZipError(`${entry.name}: checksum does not match its contents`);
      return data;
    },
  }));
}

// The Windows device names, which open a device in place of a file, with or
// without an extension.
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

// A zip entry name is safe when it is relative and stays inside the folder, and
// when Windows writes it as the file it names. A colon names an NTFS stream of
// another file (electron.exe::$DATA is electron.exe itself), Windows drops a dot
// or a space at the end of a segment, and a device name is no file at all.
function safeRelativePath(name) {
  if (name.includes('\\') || name.includes('\0') || name.includes(':') || name.startsWith('/')) return undefined;
  const parts = name.split('/').filter((p) => p !== '');
  if (parts.length === 0) return undefined;
  if (parts.some((p) => /[. ]$/.test(p) || DEVICE.test(p.split('.')[0].trimEnd()))) return undefined;
  return parts.join('/');
}

// Unpacks every entry into dest, which must not exist yet or must be empty.
// Throws ZipError before writing anything for too many entries, too large a declared size,
// an unsafe or repeated name, a name that is both a file and a folder, or a symbolic link.
// An entry that cannot be unpacked fails while writing, and the caller removes the folder.
function extract(buf, dest, { maxEntries = MAX_ENTRIES, maxTotalBytes = MAX_TOTAL_BYTES } = {}) {
  const entries = readEntries(buf);
  if (entries.length > maxEntries) throw new ZipError(`too many entries: ${entries.length}, the limit is ${maxEntries}`);
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  if (total > maxTotalBytes) throw new ZipError(`unpacked size ${total} bytes is over the limit of ${maxTotalBytes}`);

  const seen = new Set();
  const files = new Set();
  const plan = entries.map((entry) => {
    const rel = safeRelativePath(entry.name);
    if (rel === undefined) throw new ZipError(`unsafe entry name: ${entry.name}`);
    if (entry.isSymlink) throw new ZipError(`symbolic link entries are not supported: ${entry.name}`);
    // Windows treats names that differ only in case as one file.
    const key = rel.toLowerCase();
    if (seen.has(key)) throw new ZipError(`two entries have the same name: ${entry.name}`);
    seen.add(key);
    if (!entry.isDirectory) files.add(key);
    return { entry, rel, key };
  });
  for (const { entry, key } of plan) {
    const parts = key.split('/');
    for (let n = 1; n < parts.length; n++) {
      if (files.has(parts.slice(0, n).join('/'))) {
        throw new ZipError(`conflicting entries, a file and a folder share a path: ${entry.name}`);
      }
    }
  }
  fs.mkdirSync(dest, { recursive: true });
  const root = path.resolve(dest);
  for (const { entry, rel } of plan) {
    const target = path.resolve(root, ...rel.split('/'));
    if (target !== root && !target.startsWith(root + path.sep)) throw new ZipError(`unsafe entry name: ${entry.name}`);
    if (entry.isDirectory) {
      fs.mkdirSync(target, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.read());
    }
  }
}

// The writer's limits. A zip without zip64 records holds a count of entries in 16 bits and each size
// and offset in 32, and a reader takes the largest value of each, 0xffff or 0xffffffff, to mean that
// zip64 records hold the real figure, as readEntries does. So the writer stops one below each.
const MAX_ZIP_ENTRIES = 0xfffe;
const MAX_ZIP_BYTES = 0xfffffffe;
const MAX_NAME_BYTES = 0xffff;

const UTF8_NAMES = 0x0800;
// 1 January 1980 at 00:00, the earliest time a zip header holds, for every entry, so two builds
// of the same files give the same bytes.
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;
const MADE_BY_UNIX = 0x031e;
const NEEDS_VERSION = 20;
const DOS_FOLDER = 0x10;

// One entry, ready for writeZip: its bytes deflated, or stored when deflate does not make them
// smaller. A name ending in "/" is a folder. mode is the Unix mode the central record holds.
function zipEntry(name, data = Buffer.alloc(0), { mode } = {}) {
  const raw = Buffer.from(data);
  const folder = name.endsWith('/');
  const deflated = folder || raw.length === 0 ? null : zlib.deflateRawSync(raw);
  const deflate = deflated !== null && deflated.length < raw.length;
  return {
    name,
    method: deflate ? 8 : 0,
    crc: zlib.crc32(raw),
    size: raw.length,
    packed: deflate ? deflated : raw,
    flags: UTF8_NAMES,
    mode: mode === undefined ? (folder ? 0o040755 : 0o100644) : mode,
  };
}

// Writes a zip of records, each { name, method, crc, size, packed, flags, mode } as zipEntry makes
// it, by calling write with each piece in order. records may be any iterable, so a caller can make
// each entry only when it is written. Throws ZipError, before writing the piece that would need it,
// when the zip would need zip64 records, that is more entries than maxEntries or a size or offset
// over maxBytes, and when a name is longer than a header holds. Returns { entries, bytes }.
function writeZip(records, write, { maxEntries = MAX_ZIP_ENTRIES, maxBytes = MAX_ZIP_BYTES } = {}) {
  const fits = (what, value) => {
    if (value > maxBytes) throw new ZipError(`${what} is ${value} bytes, over the limit of ${maxBytes} for a zip without zip64 records`);
  };
  const centrals = [];
  let count = 0;
  let offset = 0;
  for (const record of records) {
    if (count + 1 > maxEntries) throw new ZipError(`${count + 1} entries is over the limit of ${maxEntries} for a zip without zip64 records`);
    const name = Buffer.from(record.name, 'utf8');
    if (name.length > MAX_NAME_BYTES) throw new ZipError(`an entry's name is ${name.length} bytes, over the limit of ${MAX_NAME_BYTES}`);
    fits(`${record.name}'s size`, record.size);
    fits(`${record.name}'s packed size`, record.packed.length);
    fits(`${record.name}'s offset`, offset);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(NEEDS_VERSION, 4);
    local.writeUInt16LE(record.flags, 6);
    local.writeUInt16LE(record.method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(record.crc, 14);
    local.writeUInt32LE(record.packed.length, 18);
    local.writeUInt32LE(record.size, 22);
    local.writeUInt16LE(name.length, 26);
    write(local);
    write(name);
    write(record.packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(MADE_BY_UNIX, 4);
    central.writeUInt16LE(NEEDS_VERSION, 6);
    central.writeUInt16LE(record.flags, 8);
    central.writeUInt16LE(record.method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(record.crc, 16);
    central.writeUInt32LE(record.packed.length, 20);
    central.writeUInt32LE(record.size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((((record.mode || 0) << 16) | (record.name.endsWith('/') ? DOS_FOLDER : 0)) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    count++;
    offset += local.length + name.length + record.packed.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  fits("the central directory's offset", offset);
  fits("the central directory's size", centralSize);
  for (const piece of centrals) write(piece);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  write(end);
  return { entries: count, bytes: offset + centralSize + end.length };
}

// writeZip into one buffer.
function zipToBuffer(records, limits) {
  const pieces = [];
  writeZip(records, (piece) => pieces.push(piece), limits);
  return Buffer.concat(pieces);
}

module.exports = {
  ZipError,
  MAX_ENTRIES,
  MAX_TOTAL_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_BYTES,
  readEntries,
  extract,
  safeRelativePath,
  zipEntry,
  writeZip,
  zipToBuffer,
};
