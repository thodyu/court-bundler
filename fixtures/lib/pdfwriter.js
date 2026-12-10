'use strict';

// A small PDF writer that streams objects to a sink as it goes, for the fixtures
// pdf-lib cannot make or would hold whole in memory: the 10,000-page and 420 MB
// fixtures, the encrypted file and the damaged file. It writes a classic xref
// table. With an encryption key it applies the standard security handler (RC4,
// 128-bit, revision 3) to every stream.

const crypto = require('node:crypto');
const fs = require('node:fs');

// A sink that collects the bytes in memory.
function memorySink() {
  const parts = [];
  return {
    write: (buf) => parts.push(buf),
    bytes: () => Buffer.concat(parts),
    close() {},
  };
}

// A sink that writes to a file, without holding the bytes.
function fileSink(file) {
  const fd = fs.openSync(file, 'w');
  return {
    write: (buf) => {
      let off = 0;
      while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
    },
    close: () => fs.closeSync(fd),
  };
}

function rc4(key, data) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

const md5 = (...parts) => crypto.createHash('md5').update(Buffer.concat(parts)).digest();

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const padded = (password) => Buffer.concat([Buffer.from(password, 'latin1'), PAD]).subarray(0, 32);

// The standard security handler, revision 3 with a 128-bit key (PDF 1.7,
// section 7.6.3, algorithms 2, 3 and 5). Returns the Encrypt dictionary's
// values and the file key.
function standardSecurity({ userPassword, ownerPassword, id, permissions = -4 }) {
  let ownerKey = md5(padded(ownerPassword));
  for (let i = 0; i < 50; i++) ownerKey = md5(ownerKey);
  let O = rc4(ownerKey, padded(userPassword));
  for (let i = 1; i <= 19; i++) O = rc4(ownerKey.map((b) => b ^ i), O);

  const p = Buffer.alloc(4);
  p.writeInt32LE(permissions, 0);
  let key = md5(padded(userPassword), O, p, id);
  for (let i = 0; i < 50; i++) key = md5(key);

  let U = rc4(key, md5(PAD, id));
  for (let i = 1; i <= 19; i++) U = rc4(key.map((b) => b ^ i), U);
  U = Buffer.concat([U, Buffer.alloc(16)]);
  return { O, U, P: permissions, key };
}

class PdfWriter {
  constructor(sink, { encryptionKey } = {}) {
    this.sink = sink;
    this.offset = 0;
    this.offsets = [];
    this.count = 0;
    this.key = encryptionKey;
    this.emit('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  }

  emit(data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    this.sink.write(buf);
    this.offset += buf.length;
  }

  // Reserves an object number, so objects can point at each other before they
  // are written.
  alloc() {
    return ++this.count;
  }

  object(num, body) {
    this.offsets[num] = this.offset;
    this.emit(`${num} 0 obj\n${body}\nendobj\n`);
  }

  // A stream object. data is a Buffer, or a length and a function that writes
  // exactly that many bytes through write(), for data too large to hold.
  stream(num, dict, data) {
    const { length } = data;
    this.offsets[num] = this.offset;
    this.emit(`${num} 0 obj\n<< ${dict} /Length ${length} >>\nstream\n`);
    if (Buffer.isBuffer(data)) {
      this.emit(this.key ? rc4(this.objectKey(num), data) : data);
    } else {
      if (this.key) throw new Error('streamed data cannot be encrypted');
      let written = 0;
      data.write((buf) => {
        written += buf.length;
        this.emit(buf);
      });
      if (written !== length) throw new Error(`stream ${num} wrote ${written} bytes, not ${length}`);
    }
    this.emit('\nendstream\nendobj\n');
  }

  objectKey(num) {
    const extra = Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0]);
    return md5(this.key, extra).subarray(0, Math.min(this.key.length + 5, 16));
  }

  // Writes the xref table and trailer. trailer holds the entries after /Size.
  end(trailer) {
    const xref = this.offset;
    const lines = [`xref\n0 ${this.count + 1}\n`, '0000000000 65535 f \n'];
    for (let n = 1; n <= this.count; n++) {
      if (this.offsets[n] === undefined) throw new Error(`object ${n} was allocated but not written`);
      lines.push(`${String(this.offsets[n]).padStart(10, '0')} 00000 n \n`);
    }
    this.emit(lines.join(''));
    this.emit(`trailer\n<< /Size ${this.count + 1} ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`);
  }
}

// A PDF literal string, with its special characters escaped.
const pdfString = (text) => `(${text.replace(/[\\()]/g, (ch) => `\\${ch}`)})`;
const hex = (buf) => `<${buf.toString('hex')}>`;

// A content stream that writes lines of text from the top of an A4 page down,
// inside the bands, with the marker at the top centre.
function textContent(lines, { marker, font = 'F1', top = 700 } = {}) {
  const ops = [];
  if (marker) ops.push(`BT /${font} 9 Tf ${(595.28 - marker.length * 5.5) / 2} ${841.89 - 33} Td ${pdfString(marker)} Tj ET`);
  ops.push(`BT /${font} 10.5 Tf 14 TL 72 ${top} Td`);
  for (const l of lines) ops.push(`${pdfString(l)} '`);
  ops.push('ET');
  return Buffer.from(`${ops.join('\n')}\n`, 'latin1');
}

module.exports = { PdfWriter, memorySink, fileSink, standardSecurity, rc4, pdfString, hex, textContent };
