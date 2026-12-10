'use strict';

// The shapes that broke the decode cap, or got past a test, in build issues 23, 33, 34,
// 35, 52, 68, 71 and 73, as one table (build issue 67). Each row builds its file in
// code and names the finding it came from by issue and finding id. The scan
// (refuseStreamsOverCap) must give the row's verdict, and the page cap
// (refuseOverCap) its own where the scan reads the file. For a file the scan
// reads, pdf.js itself then decodes every stream it finds, and no layer of any
// one may decode past the cap the scan used. A file the scan refuses is never
// given to pdf.js. A row whose fix has not merged is todo, naming its issue,
// and its verdict is the one the fix gives, so it fails at the scan and never
// reaches pdf.js. The PNG rows run the bundle's image path instead (R10 of
// build issue 67), since pdf.js never sees an image the user adds. The last part feeds
// values through pdf-lib's parser and pdf.js's (R8 of build issue 67).

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { PDFDocument } = require('pdf-lib');
const cap = require('../../engine/check/decode-cap');
const content = require('../../engine/check/content');
const { loadSource } = require('../../engine/bundle/documents');
const { lenient, readAhead, emptyBlocks } = require('../../fixtures/lib/flate-shapes');
const { LowMemoryError, checkFreeToStart } = require('../../fixtures/lib/memory');
const d = require('./differential');
const { stream, setResource, type3, withKept, NOTHING_KEPT } = require('./page-cap-objects');

const MIB = 2 ** 20;
// 3 MiB of content with text at its end, and the same deflated to a few KB.
const TEXT = Buffer.concat([Buffer.alloc(3 * MIB, 0x20), Buffer.from(' BT /F1 12 Tf 10 100 Td (HELLOBOMB) Tj ET', 'latin1')]);
const BOMB = zlib.deflateSync(TEXT);
const SMALL = Buffer.from('BT /F1 12 Tf 72 700 Td (HELLO) Tj ET', 'latin1');
// 0.6 MiB of content, deflated, for two streams on a page.
const PART = zlib.deflateSync(Buffer.concat([Buffer.alloc(0.6 * MIB, 0x20), Buffer.from(' BT ET ', 'latin1')]));
const hex = (bytes) => Buffer.from(`${bytes.toString('hex')}>`, 'latin1');
const one = (dict, data) => () => d.pageOf(dict, data);
// The floors the stream scan is charged for the one stream of such a page,
// read under one reading and one key set (build issue 136): the stream's, the
// reading's and the key set's, a layer floor for each of its `layers`
// filters, and the call floor of each decode call given, how many of each
// kind. The page cap is charged the same less the reading floor, since it
// reads no reading.
const oneStream = (layers, calls) => cap.STEPS_A_STREAM + cap.STEPS_A_READING + cap.STEPS_A_KEY_SET + layers * cap.STEPS_A_LAYER + Object.entries(calls).reduce((n, [kind, times]) => n + times * cap.STEPS_A_CALL[kind], 0);
// The entries the page cap is charged for d.pageOf's page, as the comment
// before the rows that have them lists them: 12 since build issues 103, 104 and the
// colour spaces of build issue 139, and the five lookups of its font's streams (build issue 139).
const WALKED = 12 + 5;
// What the page cap is charged for the count it makes once more of a page's
// content, for the bytes whose operators it reads (build issue 139): a key set floor
// and the floors of its layers, and no stream floor. It is given what the
// stream's one count held of the last layer, so it makes no decode call of
// that layer and is charged no call floor for it.
const again = (layers) => oneStream(layers, {}) - cap.STEPS_A_STREAM - cap.STEPS_A_READING;
const nest = (open, close, n, inner = '') => `${open.repeat(n)}${inner}${close.repeat(n)}`;
// The content of PART put in PNG rows of 4 bytes and deflated again, for a
// predictor between two Flate layers.
const PREDICTED = zlib.deflateSync(d.rowsOf(PART, 4));
// 3 MiB coded as LZW for each early change, and a few bytes that read the same
// under either.
const LZW_ZERO = d.lzw(TEXT, 0);
const LZW_ONE = d.lzw(TEXT, 1);
const LZW_SMALL = d.lzw(Buffer.from('q Q', 'latin1'), 1);
const LONG = '95856742788586415897161';
const ONE_DOT = `1.${'0'.repeat(400)}`;
// 3 bytes deflated, and a few PNG rows of 4 bytes deflated.
const THREE = zlib.deflateSync(Buffer.from([0, 1, 2]));
const ROWS4 = zlib.deflateSync(d.rowsOf(SMALL, 4));
// A predictor of rows of 60,000 bytes, one of rows of 4, and PNG rows of 4
// bytes that inflate to 5,000 with their row types.
const COLUMNS_60000 = '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 60000 >>';
const PREDICTOR_4 = '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>';
const ROWS_5000 = zlib.deflateSync(d.rowsOf(Buffer.alloc(4000, 0x41), 4));
// A first Flate layer just under 1 MiB that a Brotli layer reads as empty
// metadata blocks (0x0C, then 0x06 for each), and one of PNG rows all of type
// 4, Paeth, for any /Columns. The steps budget stood in for them lets one
// reading of either pass and not 16. On 78633a8 one reading of the Brotli
// file takes 4,335,221 steps and 16 take 6,301,301, at the factors of then. Each
// budget is what it was then, moved by the MiB the layer reads once times the
// change of its factor of STEPS_A_BYTE (build issue 142): Brotli from 3 to 19, the
// predictor from 4 to 16. The row's verdicts are the same, one reading read and
// 16 refused.
const BROTLI_EMPTY = zlib.deflateSync(Buffer.concat([Buffer.from([0x0c]), Buffer.alloc(MIB - 1, 0x06)]));
const PAETH = zlib.deflateSync(Buffer.alloc(MIB, 4));
const STEPS = 2 ** 24 + (16 - 4) * MIB;
const BROTLI_STEPS = 5200000 + (19 - 3) * MIB;
// Empty dynamic blocks the scan holds as a middle layer, as review-34's F1
// test builds them. About 4 MiB of text-like content, deflated by Node's zlib
// at level 6 as a real writer does, and the same in Brotli.
const HELD = emptyBlocks(64 * 1024).data;
const LINES = Buffer.from(Array.from({ length: 75000 }, (_, i) => `BT /F1 ${9 + (i % 4)} Tf ${72 + ((i * 37) % 400)} ${700 - (i % 60) * 11} Td (line ${i} of the text) Tj ET\n`).join(''), 'latin1');
const WRITTEN = zlib.deflateSync(LINES, { level: 6 });
const BROTLI_LINES = zlib.brotliCompressSync(LINES);
// Data for the rows that read a first layer of RunLength, ASCIIHex or ASCII85
// at a budget of exactly its charge (build issue 142), and the bytes it gives: 400 runs
// of a literal of 2 bytes then a repeat of 6 and the end byte, 1,000 bytes
// of 0x61 as hex digits and the end mark, and 500 groups of z, each of 4 zero
// bytes, and the end mark.
const RUN_LENGTH_DATA = { data: Buffer.concat([...Array.from({ length: 400 }, () => Buffer.from([1, 0x61, 0x62, 257 - 6, 0x63])), Buffer.from([128])]), gives: 3200 };
const ASCII_HEX_DATA = { data: Buffer.from(`${'61'.repeat(1000)}>`, 'latin1'), gives: 1000 };
const ASCII85_DATA = { data: Buffer.from(`${'z'.repeat(500)}~>`, 'latin1'), gives: 2000 };
// bytes as latin1 text, with the first from given changed to to.
const respell = (bytes, from, to) => Buffer.from(bytes.toString('latin1').replace(from, to), 'latin1');
// An encryption dictionary, object 6 of a file built by locked.
const ENC = `<< /Filter /Standard /V 1 /R 2 /Length 40 /O <${'00'.repeat(32)}> /U <${'00'.repeat(32)}> /P -4 >>`;
// A page with an encryption dictionary as object 6 and a trailer holding the
// entries given besides /Size and /Root, or the trailer text given, and pdfOf's
// other options.
const locked = (keys, options = {}) => () => d.pageOf('', SMALL, [ENC], '', { trailer: `trailer\n<< /Size 7 /Root 1 0 R ${keys} >>\n`, ...options });
// The same objects with a cross-reference stream holding the entries given.
const lockedStream = (keys) => () => d.xrefStreamOf(d.pageObjects('', SMALL, [ENC]), keys);
// A trailer after the end of the file, as a second one.
const second = (keys) => `trailer\n<< /Size 7 /Root 1 0 R ${keys} >>\nstartxref\n9\n%%EOF\n`;
// 10,320 bytes of RunLength literal runs, with no end byte, or with one.
const RUNS = Buffer.concat(Array.from({ length: 80 }, () => Buffer.concat([Buffer.from([127]), Buffer.alloc(128, 0x61)])));
// A page, a stream holding /W, or with marker '' one that does not, object 7
// the number 10,320, and n streams of RUNS whose /Length is object 7, under
// the filter entries given.
const runLengths = (filter, n, end = Buffer.alloc(0), marker = '/W [1 2 1] ') => () =>
  d.pageOf('', SMALL, [[`<< ${marker}/Length 4 >>`, Buffer.alloc(4)], String(RUNS.length + end.length), ...Array.from({ length: n }, () => [`<< ${filter} /Length 7 0 R >>`, Buffer.concat([RUNS, end])])]);
// A page with object 7 defined times times, as the numbers 1 on.
const redefined = (dict, data, times) => () => d.pageOf(dict, data, ['<< >>', '1'], '',{ between: Array.from({ length: times - 1 }, (_, k) => `7 0 obj\n${k + 2}\nendobj\n`).join('') });

// Each row: finding, name, bytes(), scan's verdict, the page cap's where the
// scan reads it ('read' if not given), the cap (1 MiB if not given), limits
// stood in, and todo naming the issue whose fix gives the verdict.
const ROWS = [
  // Build issue 23
  { finding: 'build issue 23 report R3 (Crypt)', name: '[/Crypt /FlateDecode] over 3 MiB in a file with no /Encrypt', bytes: one('/Filter [/Crypt /FlateDecode]', BOMB), scan: 'too-large' },
  ...['/F /FlateDecode', '/F /FlateDecode /Filter /DCTDecode', '/F [/FlateDecode]'].map((dict) => ({ finding: 'build issue 23 review B2 (Vuln 2)', name: `3 MiB under ${dict}`, bytes: one(dict, BOMB), scan: 'too-large' })),
  ...['/F /Fl /Filter /Bogus', '/F /DCTDecode /Filter /FlateDecode'].map((dict) => ({ finding: 'build issue 23 report B2 test', name: `3 MiB under ${dict}`, bytes: one(dict, BOMB), scan: 'too-large' })),
  { finding: 'build issue 23 report B2 test', name: '512 KiB under /F /FlateDecode, the control', bytes: one('/F /FlateDecode', zlib.deflateSync(Buffer.alloc(512 * 1024, 0x20))), scan: 'read' },
  ...['[/Bogus /FlateDecode]', '[/Crypt /Bogus /FlateDecode]', '[/flatedecode /Fl]', '[/FlateDecode /Bogus]'].map((filter) => ({ finding: 'build issue 23 review B3 (Vuln 3)', name: `3 MiB under ${filter}`, bytes: one(`/Filter ${filter}`, BOMB), scan: 'too-large' })),
  { finding: 'build issue 23 report B3 test', name: '3 MiB under [/Bogus /Bogus /ASCIIHexDecode /FlateDecode]', bytes: one('/Filter [/Bogus /Bogus /ASCIIHexDecode /FlateDecode]', hex(BOMB)), scan: 'too-large' },
  ...['DCTDecode', 'JPXDecode', 'CCITTFaxDecode', 'JBIG2Decode', 'DCT', 'JPX', 'CCF'].map((image) => ({ finding: 'build issue 23 report B3 test', name: `3 MiB deflated under [/${image} /FlateDecode], an image filter in front`, bytes: one(`/Filter [/${image} /FlateDecode]`, BOMB), scan: 'read', kind: 'null' })),
  { finding: 'build issue 23 report B3 test', name: 'a lone /Bogus over a few bytes', bytes: one('/Filter /Bogus', SMALL), scan: 'read', kind: 'raw' },
  { finding: 'build issue 23 review image note', name: '/CCITTFaxDecode /K -1 /Columns 80000 over 4,096 bytes of 0xFF', bytes: one('/Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 80000 >>', Buffer.alloc(4096, 0xff)), scan: 'read', kind: 'image' },
  { finding: 'build issue 23 review section 2', name: '3 MiB under /Filt#65r /Fl#61teDecode', bytes: one('/Filt#65r /Fl#61teDecode', BOMB), scan: 'too-large' },
  { finding: 'build issue 23 report J4, gate rulings R5', name: '65 objects, whose obj and endobj the scan counts as headers, past limits.mostHeaders stood in at 100', bytes: () => d.pageOf('', SMALL, Array.from({ length: 60 }, () => '<< >>')), scan: 'unreadable', limits: { mostHeaders: 100 } },
  ...['/Filter /FlateDecode', '/F /FlateDecode', '/F [/FlateDecode]', '/F /Fl /Filter /DCTDecode', '/F /DCTDecode /Filter /FlateDecode', '/Filter /Fl', '/Filter [/Fl]'].map((dict) => ({ finding: 'build issue 23 report P1', name: `two streams of 0.6 MiB on one page under ${dict}`, bytes: () => d.pageOf([dict, dict], PART), scan: 'read', page: 'too-large', kind: dict === '/F /DCTDecode /Filter /FlateDecode' ? 'image' : undefined })),
  { finding: 'build issue 23 report P1b', name: 'two streams of 0.45 MiB on one page, read alike under /Filter and /F', bytes: () => d.pageOf(Array(2).fill('/Filter /FlateDecode /F /FlateDecode'), zlib.deflateSync(Buffer.alloc(0.45 * MIB, 0x20))), scan: 'read' },
  ...['/Filter [7 0 R]', '/F 7 0 R'].map((dict) => ({ finding: 'build issue 23 re-check M-entries-unresolved', name: `two streams of 0.6 MiB on one page under ${dict}, object 7 /Fl`, bytes: () => d.pageOf([dict, dict], PART, ['/Fl']), scan: 'read', page: 'too-large' })),
  ...['', '/Type /XRef'].map((type) => ({ finding: 'build issue 23 report K1', name: `a cross-reference stream holding /W and /Encrypt${type ? ` and ${type}` : ', no /Type'}`, bytes: lockedStream(`${type} /Encrypt 6 0 R`), scan: 'password-protected' })),
  // The 2 MB file decodes past 1 MiB from one stream read to its end, so these
  // run at a cap of 16 MiB, where the read budget refuses it first.
  { finding: 'build issue 23 report R1, review Vuln 1', name: '200 RunLength streams with no end byte, /Length by reference, in a file with a /W stream, at a cap of 16 MiB', bytes: runLengths('/Filter /RunLengthDecode', 200), scan: 'unreadable', cap: 16 * MIB },
  ...[400, 800].map((n) => ({ finding: 'build issue 23 report R1, review Vuln 1', name: `${n} RunLength streams with no end byte, /Length by reference, in a file with a /W stream, at a cap of 16 MiB`, bytes: runLengths('/Filter /RunLengthDecode', n), scan: 'unreadable', cap: 16 * MIB })),
  { finding: 'build issue 23 report R1, review Vuln 1', name: 'the same 200 streams, each with its end byte, at a cap of 16 MiB', bytes: runLengths('/Filter /RunLengthDecode', 200, Buffer.from([128])), scan: 'read', cap: 16 * MIB },
  // 3,200 streams make the 32 MB file, whose first stream read to its end
  // decodes past 16 MiB, so it runs at the scan's own cap of 256 MiB, as the
  // source runs it. The source's control is the same file with no /W stream,
  // read. A process that runs the first took 213 MiB and the second 294 MiB.
  // The budget of steps stops the first before the readPast bound does, since
  // RunLength is charged STEPS_A_BYTE.runLength steps a byte read (build issue 55), and
  // reading to the bound takes more than the 2 ** 30 steps of the budget.
  { finding: 'build issue 23 report R1, review Vuln 1', name: "3200 RunLength streams with no end byte, /Length by reference, in a file with a /W stream, 33 MB (the source's 32 MB), at a cap of 256 MiB", bytes: runLengths('/Filter /RunLengthDecode', 3200), scan: 'too-much-work', cap: cap.MAX_DECODED, heavy: true },
  { finding: 'build issue 23 report R1, review Vuln 1', name: 'the same 3200 streams in a file with no /W stream, at a cap of 256 MiB', bytes: runLengths('/Filter /RunLengthDecode', 3200, undefined, ''), scan: 'read', cap: cap.MAX_DECODED, heavy: true },
  ...['/Filter [/Crypt /RunLengthDecode]', '/Filter [/Crypt /Crypt /RunLengthDecode]', '/Filter [/Bogus /RunLengthDecode]', '/Filter [/Bogus /Crypt /Bogus /RunLengthDecode]', '/F /RunLengthDecode'].flatMap((filter) => [200, 400, 800].map((n) => ({ finding: 'build issue 23 review B1, Vuln 1', name: `${n} RunLength streams with no end byte under ${filter}, at a cap of 16 MiB`, bytes: runLengths(filter, n), scan: 'unreadable', cap: 16 * MIB }))),
  ...[
    ['/RunLengthDecode', Buffer.from([2, 0x61, 0x62, 0x63, 128])],
    ['/ASCIIHexDecode', Buffer.from('616263>', 'latin1')],
    ['/ASCII85Decode', d.a85(Buffer.from('abcde', 'latin1'))],
    ['/LZWDecode', LZW_SMALL],
    ['/FlateDecode', zlib.deflateSync(SMALL)],
  ].map(([filter, data]) => ({ finding: 'build issue 23 report R1 control', name: `${filter} that ends with its end marker, read with nothing past endstream allowed`, bytes: one(`/Filter ${filter}`, data), scan: 'read', limits: { readPast: { times: 0, more: 0 } } })),
  {
    finding: 'build issue 23 report R1 control',
    name: 'a pdf-lib save with object streams, read with nothing past endstream allowed',
    bytes: async () => {
      const pdf = await PDFDocument.create({ updateMetadata: false });
      pdf.addPage().drawText('HELLO');
      return Buffer.from(await pdf.save({ useObjectStreams: true }));
    },
    scan: 'read',
    limits: { readPast: { times: 0, more: 0 } },
  },
  { finding: 'build issue 23 report R3, review Spec (c)1', name: '/BrotliDecode of 3 MiB', bytes: one('/Filter /BrotliDecode', zlib.brotliCompressSync(TEXT)), scan: 'too-large' },
  ...['/Filter 6 0 R', '/Filter [6 0 R]', '/F 6 0 R'].map((dict) => ({ finding: 'build issue 23 re-check section 1', name: `3 MiB under ${dict}, object 6 /Fl`, bytes: () => d.pageOf(dict, BOMB, ['/Fl']), scan: 'too-large' })),
  ...['/Filter [/Fl /Fl]', '/F [/Bogus /Fl /Crypt /Fl]'].map((dict) => ({ finding: 'build issue 23 re-check section 1', name: `3 MiB under ${dict}`, bytes: one(dict, zlib.deflateSync(BOMB)), scan: 'too-large' })),
  ...['/F 6 0 R', '/F (abc.bin)'].map((spec) => ({ finding: 'build issue 23 re-check section 2 (B2)', name: `3 MiB under /Filter /FlateDecode with ${spec}, a file specification`, bytes: () => d.pageOf(`/Filter /FlateDecode ${spec}`, BOMB, ['<< /Type /Filespec /F (abc.bin) >>']), scan: 'too-large' })),
  // Build issue 33
  ...['0 /Filter /FlateDecode', '/Filter /FlateDecode 0'].map((dict) => ({ finding: 'build issue 33 report shapes2, R1', name: `3 MiB under << ${dict} >>, a key that is not a name`, bytes: one(dict, BOMB), scan: 'unreadable' })),
  ...['/X junk /Filter /FlateDecode', '/Filter /FlateDecode /X junk'].map((dict) => ({ finding: 'build issue 33 report shapes2, R1', name: `3 MiB under << ${dict} >>, a bare word as a value`, bytes: one(dict, BOMB), scan: 'unreadable' })),
  ...[['[', ']', ''], ['<< /A ', '>>', '0 ']].flatMap(([open, close, inner]) => [
    { finding: 'build issue 33 rulings R4', name: `${open.trim()} nested 255 deep inside a stream's dictionary`, bytes: one(`/X ${nest(open, close, 255, inner)}`, SMALL), scan: 'read', kind: 'raw' },
    { finding: 'build issue 33 rulings R4', name: `${open.trim()} nested 256 deep, past MOST_NESTED`, bytes: one(`/X ${nest(open, close, 256, inner)}`, SMALL), scan: 'unreadable' },
    { finding: 'build issue 33 report R4', name: `${open.trim()} nested 5,000 deep over 3 MiB`, bytes: one(`/X ${nest(open, close, 5000, inner)} /Filter /FlateDecode`, BOMB), scan: 'unreadable' },
  ]),
  ...['/Filter /F#6cateDecode', '/Fi#6cter /FlateDecode', '/Fi#6cter /F#6cateDecode', '/Filter [ /F#6cateDecode ]'].map((dict) => ({ finding: 'build issue 33 review F1, p1 rows 16 to 18 and 21', name: `3 MiB under ${dict}, a lower-case # escape`, bytes: one(dict, BOMB), scan: 'unreadable' })),
  ...['/X#6e 1', '/X#e6 1'].map((dict) => ({ finding: 'build issue 33 re-check q1', name: `${dict} in a stream's dictionary`, bytes: one(dict, SMALL), scan: 'unreadable' })),
  ...['/Fi#6Cter /FlateDecode', '/Filter /Fl#61teDecode'].map((dict) => ({ finding: 'build issue 33 re-check q1 controls', name: `3 MiB under ${dict}, an upper-case # escape`, bytes: one(dict, BOMB), scan: 'too-large' })),
  ...['0 /X 1', '/X junk', '/X (abc'].map((keys) => ({ finding: 'build issue 33 report R3 test, shapes2', name: `an encrypted file whose trailer holds ${keys} before >>`, bytes: locked(`/Encrypt 6 0 R ${keys}`), scan: 'unreadable' })),
  { finding: 'build issue 33 report R3 test, shapes2', name: 'an encrypted file cut short at its trailer /ID', bytes: () => { const b = locked('/Encrypt 6 0 R /ID [<01> <01>]')(); return b.subarray(0, b.lastIndexOf('/ID') + 3); }, scan: 'unreadable' },
  { finding: 'build issue 33 report R1 and R3 test', name: 'a cross-reference stream holding /Encrypt and a key that is not a name', bytes: lockedStream('0 /X 1 /Encrypt 6 0 R'), scan: 'unreadable' },
  { finding: 'build issue 33 report c8609ed', name: '3 MiB whose /DecodeParms names a dictionary with a key that is not a name', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms 6 0 R', BOMB, ['<< 0 /Predictor 1 >>']), scan: 'unreadable' },
  ...[['a mix of [ and <<', '[<< /A ', '>>]', 127, '[]', 'read'], ['a mix of [ and <<', '[<< /A ', '>>]', 128, '0', 'unreadable']].map(([what, open, close, n, inner, scan]) => ({ finding: 'build issue 33 report R4, rulings R4', name: `${what} nested ${n * 2 + (inner === '[]' ? 1 : 0)} deep inside a stream's dictionary`, bytes: one(`/X ${nest(open, close, n, inner)}`, SMALL), scan, kind: 'raw' })),
  ...[[255, 'read'], [256, 'unreadable']].map(([n, scan]) => ({ finding: 'build issue 33 report R4, rulings R4', name: `[ nested ${n} deep inside a trailer`, bytes: locked(`/X ${nest('[', ']', n)}`), scan, kind: 'raw' })),
  // An object named by /Length is not inside a dictionary, so its own array
  // takes the level a stream's dictionary takes.
  ...[[256, 'read'], [257, 'unreadable']].map(([n, scan]) => ({ finding: 'build issue 33 report R4, rulings R4', name: `[ nested ${n} deep as an object named by /Length`, bytes: () => d.pageOf('/Length 6 0 R', SMALL, [nest('[', ']', n)]), scan, kind: 'raw' })),
  { finding: 'build issue 33 report R4', name: '[ nested 50,000 deep over 3 MiB', bytes: one(`/X ${nest('[', ']', 50000)} /Filter /FlateDecode`, BOMB), scan: 'unreadable' },
  { finding: 'build issue 33 review item 3', name: '5,000 arrays opened and never closed', bytes: one(`/X ${'['.repeat(5000)}`, SMALL), scan: 'unreadable' },
  { finding: 'build issue 33 review item 3', name: '[ nested 400,000 deep', bytes: one(`/X ${nest('[', ']', 400000)}`, SMALL), scan: 'unreadable' },
  ...[300, 5000, 20000].flatMap((n) => [
    { finding: 'build issue 33 rulings S3, report toplevel.js', name: `an array nested ${n} deep as its own object, unreferenced`, bytes: () => d.pageOf('', SMALL, [nest('[', ']', n)]), scan: 'read', kind: 'raw' },
    { finding: 'build issue 33 rulings S3, report toplevel.js', name: `an array nested ${n} deep as its own object, named by /Annots`, bytes: () => d.pageOf('', SMALL, [nest('[', ']', n)], '/Annots 6 0 R'), scan: 'read', kind: 'raw' },
  ]),
  ...['[0] ', '<< /K 0 >> '].flatMap((sibling) => [
    { finding: 'build issue 33 review F2', name: `300 sibling ${sibling.trim()} in a stream's dictionary`, bytes: one(`/X [${sibling.repeat(300)}]`, SMALL), scan: 'read', kind: 'raw' },
    { finding: 'build issue 33 review F2', name: `300 sibling ${sibling.trim()} in a trailer`, bytes: locked(`/X [${sibling.repeat(300)}]`), scan: 'read', kind: 'raw' },
    { finding: 'build issue 33 review F2', name: `300 sibling ${sibling.trim()} in a named object`, bytes: () => d.pageOf('/X 6 0 R', SMALL, [`[${sibling.repeat(300)}]`]), scan: 'read', kind: 'raw' },
  ]),
  { finding: 'build issue 33 review F2', name: '300 sibling [1 0 R /XYZ 0 0 0] in a stream\'s dictionary', bytes: one(`/X [${'[1 0 R /XYZ 0 0 0] '.repeat(300)}]`, SMALL), scan: 'read', kind: 'raw' },
  { finding: 'build issue 33 review F3', name: 'two trailers, the second 0 /Root 1 0 R', bytes: locked('', { after: second('0') }), scan: 'unreadable' },
  { finding: 'build issue 33 review F3', name: 'two trailers, the second /Root 1 0 R /Encrypt 1 0 R', bytes: locked('', { after: second('/Encrypt 1 0 R') }), scan: 'password-protected' },
  { finding: 'build issue 33 review F3', name: 'two well formed trailers', bytes: locked('', { after: second('') }), scan: 'read', kind: 'raw' },
  { finding: 'build issue 33 review F3', name: 'a decoy first trailer, /Encrypt only in the second', bytes: locked('', { after: second('/Encrypt 6 0 R') }), scan: 'password-protected' },
  { finding: 'build issue 33 report choices, rulings S4', name: 'a file of 20 headers each <</A(, a string unclosed to its end', bytes: () => Buffer.from(`%PDF-1.4\n${'1 0 obj<</A('.repeat(20)}`, 'latin1'), scan: 'read', page: 'not loaded', kind: 'not opened' },
  ...['obj<< junk >>', 'obj<< ... >>', 'trailer<< junk >>', 'trailer<< (unclosed', 'obj<< (x', '1 0 obj << 0 /Type /Page >>', '1 0 obj (trailer << x) endobj'].map((text) => ({ finding: 'build issue 33 rulings S2, S5, review p10', name: `uncompressed stream bytes holding ${text}`, bytes: one('', Buffer.from(text, 'latin1')), scan: 'unreadable' })),
  ...['obj<< /A 1 >>', 'object<< junk >>', 'obj<</A('].map((text) => ({ finding: 'build issue 33 review p10, F6', name: `uncompressed stream bytes holding ${text}`, bytes: one('', Buffer.from(text, 'latin1')), scan: 'read', kind: 'raw' })),
  ...['/BaseFont /MS Gothic', '/Interpolate True', '/X [1 0 R, 2 0 R]', '/X 1.5E-05', '/X >', '/X 1.2.3', '/X -', '/X (a) b)', '/X', '/X <41'].map((keys) => ({ finding: 'build issue 33 review F5, p8', name: `a page dictionary holding ${keys}`, bytes: () => d.pageOf('', SMALL, [], keys), scan: 'unreadable' })),
  { finding: 'build issue 33 review F5', name: 'an object /Title (a (b) never closed', bytes: () => d.pageOf('', SMALL, ['<< /Title (a (b) >>']), scan: 'read', kind: 'raw' },
  { finding: 'build issue 33 review p1 row 24', name: '3 MiB under a dictionary holding +5 and .5', bytes: one('/X +5 /Y .5 /Filter /FlateDecode', BOMB), scan: 'too-large' },
  ...['5 0 obj<<', '5  0  obj\n<<', '5 0obj\n<<', '05 0 obj\n<<', '5 00 obj\n<<', '5\n0\nobj\n<<', '5\x000\x00obj\n<<'].map((head) => ({ finding: 'build issue 33 review p1 rows 33 to 38 and 40', name: `3 MiB in an object headed ${JSON.stringify(head)}`, bytes: () => respell(d.pageOf('/Filter /FlateDecode', BOMB), '5 0 obj\n<<', head), scan: 'too-large' })),
  { finding: 'build issue 33 review p1 row 43', name: '3 MiB with stream then CR', bytes: () => respell(d.pageOf('/Filter /FlateDecode', BOMB), '>>\nstream\n', '>>\nstream\r'), scan: 'too-large' },
  ...['/X 5-3', '/X 1e5', '/X >', '/X truefoo', '/X [1 2'].map((keys) => ({ finding: 'build issue 33 review p1 rows 25 to 29', name: `3 MiB under a dictionary holding ${keys}`, bytes: one(`${keys} /Filter /FlateDecode`, BOMB), scan: 'unreadable' })),
  { finding: 'build issue 33 review p1 row 41', name: '3 MiB with a bad key after obj % c', bytes: () => respell(d.pageOf('0 /Filter /FlateDecode', BOMB), '5 0 obj\n', '5 0 obj % c\n'), scan: 'unreadable' },
  { finding: 'build issue 33 review p1 row 11', name: '3 MiB under a dictionary with a string unclosed to the end of the file', bytes: one('/X (abc /Filter /FlateDecode', BOMB), scan: 'read', kind: 'not opened' },
  { finding: 'build issue 33 review p1 row 23', name: '3 MiB under a duplicate /Filter, the good one first', bytes: one('/Filter /FlateDecode /Filter /Bogus', BOMB), scan: 'read', kind: 'raw' },
  { finding: 'build issue 33 review p1 row 44', name: '3 MiB with a junk word between >> and stream', bytes: () => respell(d.pageOf('/Filter /FlateDecode', BOMB), '>>\nstream\n', '>> junk\nstream\n'), scan: 'read', kind: 'not opened' },
  ...['/E#6ecrypt 6 0 R', '/E#6e#63rypt 6 0 R', '/X [ /E#6ecrypt ]'].map((keys) => ({ finding: 'build issue 33 review F1, re-check q1 and q2', name: `a trailer holding ${keys}`, bytes: locked(keys), scan: 'unreadable' })),
  { finding: 'build issue 33 review F1, re-check q2', name: 'the escape in the first of two trailers', bytes: locked('/E#6ecrypt 6 0 R', { after: second('') }), scan: 'unreadable' },
  { finding: 'build issue 33 review F1, re-check q2', name: 'the escape in the second of two trailers', bytes: locked('', { after: second('/E#6ecrypt 6 0 R') }), scan: 'unreadable' },
  ...['/E#6ecrypt 6 0 R', '/E#6e#63rypt 6 0 R'].map((keys) => ({ finding: 'build issue 33 review F1, re-check q1', name: `a cross-reference stream holding ${keys}`, bytes: lockedStream(keys), scan: 'unreadable' })),
  { finding: 'build issue 33 re-check q1', name: '3 MiB under /Filter /F#6Cate#44ec#6fde', bytes: one('/Filter /F#6Cate#44ec#6fde', BOMB), scan: 'unreadable' },
  // Build issue 33 review F4: the four dictionaries of 33.1 and 33.2 with the fault taken
  // out are each this one.
  { finding: 'build issue 33 review F4', name: '3 MiB under /Filter /FlateDecode, test 1 with its fault taken out', bytes: one('/Filter /FlateDecode', BOMB), scan: 'too-large' },
  ...['/F#6cateDecode', '[ /F#6cateDecode ]'].map((value) => ({ finding: 'build issue 33 re-check q1', name: `3 MiB under /Filter 6 0 R, object 6 ${value}`, bytes: () => d.pageOf('/Filter 6 0 R', BOMB, [value]), scan: 'unreadable' })),
  { finding: 'build issue 33 re-check q1', name: '/X#6e#6E 1 in a stream\'s dictionary', bytes: one('/X#6e#6E 1', SMALL), scan: 'unreadable' },
  { finding: 'build issue 33 re-check q1', name: 'a /DecodeParms object with the key /Predict#6fr', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms 6 0 R', zlib.deflateSync(SMALL), ['<< /Predict#6fr 1 >>']), scan: 'unreadable' },
  { finding: 'build issue 33 re-check q1 controls', name: '3 MiB under /Filter [ /Fl#61teDecode ]', bytes: one('/Filter [ /Fl#61teDecode ]', BOMB), scan: 'too-large' },
  { finding: 'build issue 33 re-check q1 controls', name: '3 MiB under /Filter 6 0 R, object 6 /Fl#61teDecode', bytes: () => d.pageOf('/Filter 6 0 R', BOMB, ['/Fl#61teDecode']), scan: 'too-large' },
  ...['/E#6Ecrypt', '/Encr#79pt', '/Encry#70t', '/Enc#72ypt', '/#45ncrypt', '/E#6E#63ryp#74', '/Enc#72#79pt'].map((key) => ({ finding: 'build issue 33 review item 2', name: `a trailer holding ${key} 6 0 R`, bytes: locked(`${key} 6 0 R`), scan: 'password-protected' })),
  { finding: 'build issue 33 review item 2', name: 'a cross-reference stream holding /E#6Ecrypt 6 0 R', bytes: lockedStream('/E#6Ecrypt 6 0 R'), scan: 'password-protected' },
  ...['/FlateDecode#', '/FlateDecode#6'].map((filter) => ({ finding: 'build issue 33 re-check q1', name: `3 MiB under /Filter ${filter}`, bytes: one(`/Filter ${filter}`, BOMB), scan: 'read', kind: 'raw' })),
  ...['/Encrypt#', '/Encrypt#6'].map((key) => ({ finding: 'build issue 33 re-check q1', name: `a trailer holding ${key} 6 0 R`, bytes: locked(`${key} 6 0 R`), scan: 'read', kind: 'raw' })),
  { finding: 'build issue 33 re-check q1, review-rulings S6', name: 'a trailer holding /Encrypt#6e 6 0 R', bytes: locked('/Encrypt#6e 6 0 R'), scan: 'unreadable' },
  ...['/Fi##6cter /FlateDecode', '/a##6e 1', '/a#4#6e 1'].map((keys) => ({ finding: 'build issue 33 re-check q1, review-rulings S6', name: `${keys} in a stream's dictionary`, bytes: one(keys, SMALL), scan: 'unreadable' })),
  ...[['a string', one('/X (/a#6e)', SMALL)], ['a hex string', one('/X <2f61236e>', SMALL)], ['a comment', one('% /a#6e\n', SMALL)], ['a trailer comment', locked('% /a#6e\n')], ['uncompressed stream bytes', one('', Buffer.from('/a#6e', 'latin1'))]].map(([where, bytes]) => ({ finding: 'build issue 33 report gate on F1', name: `a lower-case escape in ${where}`, bytes, scan: 'read', kind: 'raw' })),
  ...['/a#AB', '/a#6E', '/a#zz', '/a#6', '/a#'].map((key) => ({ finding: 'build issue 33 report gate on F1', name: `${key} 1 in a stream's dictionary`, bytes: one(`${key} 1`, SMALL), scan: 'read', kind: 'raw' })),
  { finding: 'build issue 33 report gate on F1', name: 'a trailer key /Foo#6e', bytes: locked('/Foo#6e 1'), scan: 'unreadable' },
  ...[
    ['a comment holding >> after trailer<<', 'trailer\n<< % >>\n/Size 7 /Root 1 0 R /Encrypt 6 0 R >>\n'],
    ['no space after trailer', 'trailer<</Size 7 /Root 1 0 R /Encrypt 6 0 R>>\n'],
    ['a comment before the trailer dictionary', 'trailer\n% c\n<< /Size 7 /Root 1 0 R /Encrypt 6 0 R >>\n'],
    ['a NUL after trailer', 'trailer\x00<< /Size 7 /Root 1 0 R /Encrypt 6 0 R >>\n'],
  ].map(([what, trailer]) => ({ finding: 'build issue 33 review item 2', name: `an encrypted file with ${what}`, bytes: locked('', { trailer }), scan: 'password-protected' })),
  { finding: 'build issue 33 review p5', name: '3 MiB whose /Length names an object with a bad key', bytes: () => d.pageOf('/Filter /FlateDecode /Length 6 0 R', BOMB, ['<< 0 /A 1 >>']), scan: 'unreadable' },
  { finding: 'build issue 33 review p5', name: '3 MiB whose /DecodeParms names a bad dictionary nested 300 deep', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms 6 0 R', BOMB, [nest('<< /A ', '>>', 300, '<< 0 >> ')]), scan: 'unreadable' },
  // Build issue 34
  ...['empty stored', 'far distance'].map((shape) => ({ finding: 'build issue 34 rulings R1 (B4 of build issue 23)', name: `an ${shape} block, then 3 MiB, which zlib stops on`, bytes: one('/Filter /FlateDecode', lenient(TEXT, shape)), scan: 'too-large' })),
  ...['[/Fl /Fl]', '[/Fl /Bogus /Fl]', '[/Fl /Crypt /Fl]', '[/Fl /Bogus /Bogus /Fl]'].map((filter) => ({ finding: 'build issue 34 re-check N2', name: `3 MiB under ${filter}`, bytes: one(`/Filter ${filter}`, zlib.deflateSync(BOMB)), scan: 'too-large' })),
  { finding: 'build issue 34 rulings R3, edge 5 (P2 of build issue 23)', name: 'two streams of 0.6 MiB on one page, a predictor between two Flate layers', bytes: () => d.pageOf(Array(2).fill('/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 10 /Columns 4 >> null]'), PREDICTED), scan: 'read', page: 'too-large' },
  ...['/Filter [/Bogus /Fl]', '/Filter [/Crypt /Fl]', '/Filter [/Fl /Bogus]', '/F [/Bogus /Fl]'].map((dict) => ({ finding: 'build issue 34 rulings R3, edge 6 (P3 of build issue 23)', name: `two streams of 0.6 MiB on one page under ${dict}`, bytes: () => d.pageOf([dict, dict], PART), scan: 'read', page: 'too-large' })),
  ...[1, 5].map((k) => ({ finding: 'build issue 34 report, build-rulings 1a', name: `readAhead of 3 MiB with k ${k}, which pdf.js's own loop stops on`, bytes: one('/Filter /FlateDecode', readAhead(TEXT, k)), scan: 'too-large' })),
  { finding: 'build issue 34 brief edge 9, M10', name: 'a Flate stream of 100,000 bytes with no final block', bytes: one('/Filter /FlateDecode', zlib.deflateSync(Buffer.alloc(100000, 0x20), { finishFlush: zlib.constants.Z_SYNC_FLUSH })), scan: 'read' },
  { finding: 'build issue 34 Standards items 1 and 7', name: '3 MiB deflated behind a zlib header of 79 18, a method that is not deflate, which neither decodes', bytes: one('/Filter /FlateDecode', Buffer.concat([Buffer.from([0x79, 0x18]), BOMB.subarray(2)])), scan: 'read', kind: 'null' },
  { finding: 'build issue 34 review F2', name: 'readAhead with k 1 of 1,000 spaces deflated, under [/Fl /Fl]', bytes: one('/Filter [/Fl /Fl]', readAhead(zlib.deflateSync(Buffer.alloc(1000, 0x20)), 1)), scan: 'unreadable' },
  ...['[/Fl /DCTDecode]', '[/Fl /Bogus]', '[/Fl /Crypt]'].map((filter) => ({ finding: 'build issue 34 review F2 table', name: `readAhead of 1,000 spaces with k 1 under ${filter}`, bytes: one(`/Filter ${filter}`, readAhead(Buffer.alloc(1000, 0x20), 1)), scan: 'read' })),
  { finding: 'build issue 34 review F2 note, fixes edge 5', name: '3 MiB under [/Fl /Fl] whose /DecodeParms is object 8, held in an object stream', bytes: () => d.pageOf('/Filter [/Fl /Fl] /DecodeParms 8 0 R', zlib.deflateSync(BOMB), [d.objectStreamOf([[8, '[null null]']])]), scan: 'unreadable' },
  // Each stream's data differs, since the scan counts a layer it has seen
  // once, and each has two layers, since the bytes budget charges what the
  // decoders give past a first Flate layer.
  { finding: 'build issue 34 R4, edge 7', name: 'four other streams of 0.6 MiB under [/Fl /Fl], past limits.decodedMost stood in at 2 MiB', bytes: () => d.pageOf('', SMALL, [1, 2, 3, 4].map((k) => { const data = zlib.deflateSync(zlib.deflateSync(Buffer.concat([Buffer.alloc(0.6 * MIB, 0x20), Buffer.from(` ${k}`, 'latin1')]))); return [`<< /Filter [/FlateDecode /FlateDecode] /Length ${data.length} >>`, data]; })), scan: 'too-large', limits: { decodedMost: 2 * MIB } },
  { finding: 'build issue 34 review F1', name: 'empty dynamic blocks under [/Fl /Fl], past limits.stepsMost stood in at 2^16', bytes: one('/Filter [/Fl /Fl]', zlib.deflateSync(emptyBlocks(2 ** 20).data)), scan: 'too-much-work', limits: { stepsMost: 2 ** 16 } },
  { finding: 'build issue 34 fixes edge 2', name: 'one Flate layer of empty dynamic blocks, past limits.stepsMost stood in at 2^16', bytes: one('/Filter /FlateDecode', emptyBlocks(2 ** 20).data), scan: 'too-much-work', limits: { stepsMost: 2 ** 16 } },
  ...[[16, 'too-much-work'], [1, 'read']].map(([times, scan]) => ({ finding: 'build issue 34 re-check N1', name: `[/Fl /BrotliDecode] over empty metadata blocks, object 7 defined ${times} times, limits.stepsMost stood in at ${BROTLI_STEPS}`, bytes: redefined('/Filter [/FlateDecode /BrotliDecode] /DecodeParms [<< /Columns 7 0 R >> null]', BROTLI_EMPTY, times), scan, limits: { stepsMost: BROTLI_STEPS }, twice: true })),
  ...[[16, 'too-much-work'], [1, 'read']].map(([times, scan]) => ({ finding: 'build issue 34 re-check N1', name: `a Paeth predictor on a held layer, object 7 defined ${times} times, limits.stepsMost stood in at ${STEPS}`, bytes: redefined('/Filter [/FlateDecode /FlateDecode] /DecodeParms [<< /Predictor 15 /Columns 7 0 R >> null]', PAETH, times), scan, limits: { stepsMost: STEPS }, kind: 'null' })),
  // The budget of steps set from the steps the scan is counted to take, as the
  // sources do, then one step less. A held layer is charged its SHA-256 too,
  // and each row the floors of its one stream, oneStream, with a call floor
  // for each count stepsOf gives (build issue 136).
  // A row whose page cap takes the scan's steps, or all but a few, has
  // walked: WALKED, for the entries the page cap is charged for d.pageOf's
  // page (build issue 103): the page itself, whose own /Resources it reads, the six
  // keys of that dictionary, /ExtGState the fifth (build issue 104) and /ColorSpace the
  // sixth (build issue 139), the font there, the font's /Subtype, the five lookups of
  // the font's streams (build issue 139), its /DescendantFonts, its /FontDescriptor,
  // and its /ToUnicode, /Encoding and /CIDToGIDMap, the page's /Annots, the
  // page's /Contents and the one element of the array there. Such a row
  // has sought too, the bytes its content decodes to, which hold no BI,
  // where the page cap seeks it in them, at STEPS_A_SOUGHT_BYTE steps a
  // byte (build issue 139). Each such row that the scan reads is also refused by the page
  // cap as too much work at one step less than the page cap takes (ruling
  // 13 of build issue 104).
  ...[[0, 'read'], [1, 'too-much-work']].map(([less, scan]) => ({ finding: 'build issue 34 review F1, edge 3', name: `empty dynamic blocks held under [/Fl /Fl] at a budget of steps of its counts and its SHA-256${less ? ', less one' : ''}`, bytes: one('/Filter [/FlateDecode /FlateDecode]', zlib.deflateSync(HELD)), scan, cap: cap.MAX_DECODED, steps: (counts) => sum(counts) + Math.ceil(HELD.length * cap.STEPS_A_BYTE.hash) + oneStream(2, { flate: counts.length }) - less, twice: true })),
  ...[['both counts', (c) => sum(c) + oneStream(1, { flate: c.length }), 'read'], ['both counts less one', (c) => sum(c) + oneStream(1, { flate: c.length }) - 1, 'too-much-work'], ['the first count alone', (c) => c[0] + oneStream(1, { flate: c.length }), 'too-much-work']].map(([what, steps, scan]) => ({ finding: 'build issue 34 re-check N4', name: `readAhead of 1,000 spaces with k 1, counted twice at a cap of 4,096, at a budget of steps of ${what}`, bytes: one('/Filter /FlateDecode', readAhead(Buffer.alloc(1000, 0x20), 1)), scan, cap: 4096, steps, walked: WALKED, again: again(1) })),
  // Known limits, at budgets stood in: a real writer's Flate is charged every
  // step it takes, a file's images count toward its budget of bytes, and
  // Brotli is charged STEPS_A_BYTE.brotli steps a byte, so the budget of 2^30
  // steps refuses Brotli data of more than 2^30 / STEPS_A_BYTE.brotli bytes.
  ...[[0, 'read'], [1, 'too-much-work']].map(([less, scan]) => ({ finding: 'build issue 34 re-check N3', name: `4 MiB of text-like content from Node's zlib at level 6, at a budget of steps of its count${less ? ' less one' : ''}`, bytes: one('/Filter /FlateDecode', WRITTEN), scan, cap: 16 * MIB, steps: (counts) => sum(counts) + oneStream(1, { flate: counts.length }) - less, walked: WALKED, sought: LINES.length, again: again(1) })),
  ...[[2 ** 18, 'read'], [200000, 'too-large']].map(([most, scan]) => ({ finding: 'build issue 34 review section 6', name: `four other grey images of 61,440 bytes deflated, at a cap of 65,536 and limits.decodedMost stood in at ${most}`, bytes: () => d.pageOf('', SMALL, [1, 2, 3, 4].map((k) => { const data = zlib.deflateSync(Buffer.alloc(61440, k)); return [`<< /Type /XObject /Subtype /Image /Width 240 /Height 256 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`, data]; })), scan, cap: 65536, limits: { decodedMost: most } })),
  // The scan's data for the stream runs to its endstream, so it holds the line
  // end before it as well. A first Brotli layer is charged no SHA-256 of its
  // data, since its key needs none, and a step for each byte it gives (build issue 89).
  // The page cap's data ends at the stream's /Length, without that line end,
  // so it takes the Brotli steps of one byte less, the row's spare.
  ...[[0, 'read'], [1, 'too-much-work']].map(([less, scan]) => ({ finding: 'build issue 34 cb-34c known limits, N1', name: `4 MiB of text-like content in Brotli at a budget of ${cap.STEPS_A_BYTE.brotli} steps a byte of its data and a step a byte it gives${less ? ', less one' : ''}`, bytes: one('/Filter /BrotliDecode', BROTLI_LINES), scan, cap: 16 * MIB, limits: { stepsMost: cap.STEPS_A_BYTE.brotli * (BROTLI_LINES.length + 1) + LINES.length * cap.STEPS_A_BYTE.output + oneStream(1, { brotli: 1 }) - less }, walked: WALKED, sought: LINES.length, again: again(1), spare: cap.STEPS_A_BYTE.brotli })),
  // The same for a first layer of RunLength, ASCIIHex or ASCII85 (review-142's
  // finding 6): the budget is its floors, the factor of the module for
  // each byte of its data up to the stream's end and a step a byte it gives,
  // and one step less refuses. Where the factor the code charges differs from
  // the module's by one, a row is red whichever way it differs.
  ...[['runLength', 'RunLengthDecode', RUN_LENGTH_DATA], ['asciiHex', 'ASCIIHexDecode', ASCII_HEX_DATA], ['ascii85', 'ASCII85Decode', ASCII85_DATA]].flatMap(([kind, filter, { data, gives }]) => [[0, 'read'], [1, 'too-much-work']].map(([less, scan]) => ({ finding: 'build issue 142 review-142 finding 6', name: `a first layer of ${filter} of ${data.length} bytes at a budget of ${cap.STEPS_A_BYTE[kind]} steps a byte of its data and a step a byte it gives${less ? ', less one' : ''}`, bytes: one(`/Filter /${filter}`, data), scan, limits: { stepsMost: cap.STEPS_A_BYTE[kind] * (data.length + 1) + gives * cap.STEPS_A_BYTE.output + oneStream(1, { [kind]: 1 }) - less }, walked: WALKED, sought: gives, again: again(1), spare: cap.STEPS_A_BYTE[kind] }))),
  // Build issue 52
  ...[['<< /Predictor 12 /Columns 2 /BitsPerComponent 16 >>', 4], ['<< /Predictor 12 /Columns 2 /BPC 16 >>', 4], ['<< /Predictor 12 /Colors 99 >>', 99]].map(([parms, row]) => ({ finding: 'build issue 52 issue rows', name: `3 MiB inside [/Fl /Fl] behind ${parms}`, bytes: one(`/Filter [/FlateDecode /FlateDecode] /DecodeParms [${parms} null]`, zlib.deflateSync(d.rowsOf(BOMB, row))), scan: 'too-large' })),
  ...['/Predictor 12', '/Predictor 2'].map((p) => ({ finding: 'build issue 52 rulings', name: `3 bytes behind ${p} /Columns 2000000`, bytes: one(`/Filter /FlateDecode /DecodeParms << ${p} /Columns 2000000 >>`, THREE), scan: 'too-large' })),
  { finding: 'build issue 52 cb-52b Spec 1', name: 'a /DecodeParms of /Columns 1048577 held in an object stream', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms 8 0 R', THREE, [d.objectStreamOf([[8, '<< /Predictor 12 /Columns 1048577 >>']])]), scan: 'unreadable' },
  { finding: 'build issue 52 review F3', name: 'an indirect /DecodeParms in a file with an object stream', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms 7 0 R', ROWS4, [d.objectStreamOf([[8, '0']]), '<< /Predictor 12 /Columns 4 >>']), scan: 'unreadable' },
  // The budget of bytes for the file at a cap of 64 KiB, as the source varies
  // it, and then the cap of one stream with no budget stood in.
  ...[[60000, 'read'], [59999, 'too-large']].map(([most, scan]) => ({ finding: 'build issue 52 R13 F2', name: `3 bytes behind /Predictor 12 /Columns 60000 at a cap of 65,536 and limits.decodedMost stood in at ${most}`, bytes: one(COLUMNS_60000, THREE), scan, cap: 65536, limits: { decodedMost: most } })),
  ...[[60000, 'read'], [59999, 'too-large']].map(([most, scan]) => ({ finding: 'build issue 52 R13 F2', name: `3 bytes behind /Predictor 12 /Columns 60000 at a per-stream cap of ${most}`, bytes: one(COLUMNS_60000, THREE), scan, cap: most, edge: scan === 'read' })),
  { finding: 'build issue 52 cb-52 Spec 1', name: '3 MiB as hex under [/ASCIIHexDecode /FlateDecode] with /Predictor 12 on the ASCIIHex layer, which neither undoes', bytes: one('/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [<< /Predictor 12 >> null]', hex(BOMB)), scan: 'too-large' },
  // pdf.js undoes a predictor only on a Flate or LZW layer, and so does the scan.
  ...['/Predictor 12 /Columns 2000000', '/Predictor 12 /Columns 4 /Colors -1'].map((parms) => ({ finding: 'build issue 52 cb-52 Spec 1', name: `${parms} on the ASCIIHex layer of [/ASCIIHexDecode /FlateDecode], no predictor undone`, bytes: one(`/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [<< ${parms} >> null]`, hex(THREE)), scan: 'read' })),
  ...[['/Columns (0)', 'unreadable', ', pinned to main'], ['/Columns <>', 'read', ', pinned to main'], ['/Columns true', 'unreadable', ', pinned to main'], ['/Colors 1048577 /Columns 1048577', 'unreadable', '']].map(([parms, scan, pinned]) => ({ finding: 'build issue 52 review, checked clean 1', name: `3 bytes behind /Predictor 12 ${parms}${pinned}`, bytes: one(`/Filter /FlateDecode /DecodeParms << /Predictor 12 ${parms} >>`, THREE), scan })),
  { finding: 'build issue 52 review, checked clean 1', name: '3 bytes behind /Predictor 12 /Columns 6 0 R, a reference to a reference to 2000000', bytes: () => d.pageOf('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 6 0 R >>', THREE, ['7 0 R', '2000000']), scan: 'unreadable' },
  { finding: 'build issue 52 R14 F4', name: '3 bytes behind /Predictor 12 /Columns 100000 at a cap of 65,536', bytes: one('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 100000 >>', THREE), scan: 'too-large', cap: 65536 },
  // PNG rows of 4,000 bytes inflate to 5,000, the most of either layer, read
  // at a budget of bytes of 5,001 and refused at 4,999 at a cap of 64 KiB, as
  // the source does, and then at a per-stream cap of each. 5,000 itself is in
  // no source.
  ...[[5001, 'read'], [5000, 'read'], [4999, 'too-large']].map(([most, scan]) => ({ finding: 'build issue 52 R13 F2', name: `PNG rows that inflate to 5,000 bytes at a cap of 65,536 and limits.decodedMost stood in at ${most}${most === 5000 ? ', pinned to main' : ''}`, bytes: one(PREDICTOR_4, ROWS_5000), scan, cap: 65536, limits: { decodedMost: most } })),
  ...[[5001, 'read'], [5000, 'read'], [4999, 'too-large']].map(([most, scan]) => ({ finding: 'build issue 52 R13 F2', name: `PNG rows that inflate to 5,000 bytes at a per-stream cap of ${most}${most === 5000 ? ', pinned to main' : ''}`, bytes: one(PREDICTOR_4, ROWS_5000), scan, cap: most, edge: scan === 'read' })),
  // 52.3's bytes in 52.9's chain, which neither source states.
  { finding: 'build issue 52 rulings', name: '3 bytes as hex behind /Predictor 12 /Columns 2000000 on the Flate layer of [/ASCIIHexDecode /FlateDecode], pinned to main', bytes: one('/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null << /Predictor 12 /Columns 2000000 >>]', hex(THREE)), scan: 'too-large' },
  ...['/Predictor 3', '/Predictor 16'].map((p) => ({ finding: 'build issue 52 R2, edge 5', name: `${p} before an inner Flate layer of 3 MiB`, bytes: one(`/Filter [/Fl /Fl] /DecodeParms [<< ${p} /Columns 4 >> null]`, zlib.deflateSync(BOMB)), scan: 'read', kind: 'null' })),
  ...['/Predictor /Foo', '/Predictor (12)', '/Predictor [12]'].map((p) => ({ finding: 'build issue 52 R8', name: `PNG rows under ${p} /Columns 4`, bytes: one(`/Filter /FlateDecode /DecodeParms << ${p} /Columns 4 >>`, ROWS4), scan: 'unreadable' })),
  { finding: 'build issue 52 R8', name: 'PNG rows under /Predictor null /Columns 4', bytes: one('/Filter /FlateDecode /DecodeParms << /Predictor null /Columns 4 >>', ROWS4), scan: 'read' },
  ...['/BPC false', '/BPC ()', '/Columns 0', '/Colors 0'].map((p) => ({ finding: p.startsWith('/BPC') ? 'build issue 52 fix round 1' : 'build issue 52 R5', name: `PNG rows under /Predictor 12 /Columns 4 ${p}`, bytes: one(`/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 ${p} >>`, ROWS4), scan: 'read' })),
  { finding: 'build issue 52 R6', name: 'a PNG row type pdf.js does not know', bytes: one('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>', zlib.deflateSync(Buffer.from([0, 1, 2, 3, 4, 5, 1, 2, 3, 4, 0, 1, 2, 3, 4]))), scan: 'read' },
  { finding: 'build issue 52 R10, R12', name: 'a row of 4 colours of 16 bits by 1,000,000,000 columns, past 2^31 - 1', bytes: one('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 1000000000 /Colors 4 /BitsPerComponent 16 >>', THREE), scan: 'unreadable' },
  ...['/Colors -1', '/Colors 1.5', '/BitsPerComponent 32'].map((p) => ({ finding: 'build issue 52 R2, edge 6', name: `PNG rows under /Predictor 12 /Columns 4 ${p}`, bytes: one(`/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 ${p} >>`, ROWS4), scan: 'unreadable' })),
  // Build issue 68
  ...['null', 'false', '()', '[]'].map((v) => ({ finding: 'build issue 52 review2 F1, build issue 68 test 1', name: `3 MiB coded for early change 0 under /EarlyChange ${v}`, bytes: one(`/Filter /LZWDecode /DecodeParms << /EarlyChange ${v} >>`, LZW_ZERO), scan: 'unreadable' })),
  ...['(0)', '(1)', '<30>', '[0]', '[1]', '<< >>', '/Foo'].map((v) => ({ finding: 'build issue 68 R1', name: `/EarlyChange ${v} on a few bytes of LZW`, bytes: one(`/Filter /LZWDecode /DecodeParms << /EarlyChange ${v} >>`, LZW_SMALL), scan: 'unreadable' })),
  ...['0', '1', '2', '-1', '1.5', 'true'].map((v) => ({ finding: 'build issue 68 R1, test 4', name: `/EarlyChange ${v} on a few bytes of LZW`, bytes: one(`/Filter /LZWDecode /DecodeParms << /EarlyChange ${v} >>`, LZW_SMALL), scan: 'read' })),
  { finding: 'build issue 68 test 1', name: '3 MiB coded for early change 0 under /EarlyChange 0', bytes: one('/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >>', LZW_ZERO), scan: 'too-large' },
  { finding: 'build issue 68 test 2', name: '/EarlyChange /Foo on the LZW layer of [/Fl /LZW]', bytes: one('/Filter [/FlateDecode /LZWDecode] /DecodeParms [null << /EarlyChange /Foo >>]', zlib.deflateSync(LZW_SMALL)), scan: 'unreadable' },
  { finding: 'build issue 68 test 2', name: '/EarlyChange /Foo under /DP', bytes: one('/Filter /LZWDecode /DP << /EarlyChange /Foo >>', LZW_SMALL), scan: 'unreadable' },
  { finding: 'build issue 68 test 2', name: '/EarlyChange /Foo on a Flate layer', bytes: one('/Filter /FlateDecode /DecodeParms << /EarlyChange /Foo >>', zlib.deflateSync(SMALL)), scan: 'read' },
  { finding: 'build issue 68 R2, test 5', name: '/EarlyChange by a lost reference', bytes: one('/Filter /LZWDecode /DecodeParms << /EarlyChange 9 0 R >>', LZW_SMALL), scan: 'unreadable' },
  ...[['[]', 'unreadable'], ['true', 'unreadable'], ['0', 'read']].map(([value, scan]) => ({ finding: 'build issue 68 test 6, R7', name: `/EarlyChange 6 0 R, object 6 ${value}`, bytes: () => d.pageOf('/Filter /LZWDecode /DecodeParms << /EarlyChange 6 0 R >>', LZW_SMALL, [value]), scan })),
  { finding: 'build issue 68 review F3', name: '/EarlyChange /Foo with LZW at place 0 of [/LZW /Fl]', bytes: one('/Filter [/LZWDecode /FlateDecode] /DecodeParms [<< /EarlyChange /Foo >> null]', d.lzw(zlib.deflateSync(SMALL), 1)), scan: 'unreadable' },
  { finding: 'build issue 68 review F3', name: '/EarlyChange /Foo with LZW at place 2 of three layers', bytes: one('/Filter [/Fl /Fl /LZW] /DecodeParms [null null << /EarlyChange /Foo >>]', zlib.deflateSync(zlib.deflateSync(LZW_SMALL))), scan: 'unreadable' },
  { finding: 'build issue 68 review F3', name: '/EarlyChange /Foo under the abbreviations /F /LZW and /DP', bytes: one('/F /LZW /DP << /EarlyChange /Foo >>', LZW_SMALL), scan: 'unreadable' },
  ...[['/EarlyChange /Foo /EarlyChange 0', 'read'], ['/EarlyChange 0 /EarlyChange /Foo', 'unreadable'], ['/Early#43hange /Foo', 'unreadable'], ['/Early#43hange 0', 'read']].map(([keys, scan]) => ({ finding: 'build issue 68 review section 1', name: `<< ${keys} >> on a few bytes of LZW${keys === '/Early#43hange 0' ? ', pinned to main' : ''}`, bytes: one(`/Filter /LZWDecode /DecodeParms << ${keys} >>`, LZW_SMALL), scan })),
  { finding: 'build issue 68 review section 1', name: 'a /DecodeParms array shorter than [/Fl /LZW]', bytes: one('/Filter [/FlateDecode /LZWDecode] /DecodeParms [null]', zlib.deflateSync(LZW_SMALL)), scan: 'read' },
  ...[
    ['/Filter [/ASCII85Decode /LZWDecode] /DecodeParms [null << /EarlyChange 1 >>]', d.a85(LZW_SMALL)],
    ['/F [/A85 /LZW] /DP [null << /EarlyChange 0 >>]', d.a85(d.lzw(Buffer.from('q Q', 'latin1'), 0))],
    ['/Filter /LZWDecode /DecodeParms << /EarlyChange 1 /Predictor 2 /Columns 100 /Colors 3 /BitsPerComponent 8 >>', d.lzw(Buffer.alloc(300, 0x41), 1)],
    ['/Filter /LZWDecode /DecodeParms << /EarlyChange 0 /Predictor 15 /Columns 4 >>', d.lzw(d.rowsOf(SMALL, 4), 0)],
    ['/Filter /LZWDecode /DecodeParms << /EarlyChange 1.0 >>', LZW_SMALL],
  ].map(([dict, data]) => ({ finding: 'build issue 68 review section 2', name: `a real writer's ${dict}`, bytes: one(dict, data), scan: 'read' })),
  { finding: 'build issue 68 review section 2', name: "a real writer's /DecodeParms as an indirect dictionary", bytes: () => d.pageOf('/Filter /LZWDecode /DecodeParms 6 0 R', LZW_SMALL, ['<< /EarlyChange 1 >>']), scan: 'read' },
  // Build issues 71 and 73, which 98eade0 fixed
  ...[LONG, ONE_DOT].flatMap((v) => [
    { finding: 'build issue 68 report blocker 1 (build issue 71)', name: `/EarlyChange ${v.slice(0, 12)}, ${v.length} characters`, bytes: one(`/Filter /LZWDecode /DecodeParms << /EarlyChange ${v} >>`, LZW_SMALL), scan: 'unreadable' },
    // The long numeral as /Columns makes a row past 2^31 - 1, which build issue 52 refuses too.
    { finding: 'build issue 68 report blocker 1 (build issue 71)', name: `/Columns ${v.slice(0, 12)}, ${v.length} characters`, bytes: one(`/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns ${v} >>`, THREE), scan: 'unreadable' },
  ]),
  ...['/DP null /DecodeParms << /EarlyChange 0 >>', '/DecodeParms << /EarlyChange 0 >> /DP null'].map((keys) => ({ finding: 'build issue 68 review F1 (build issue 73)', name: `3 MiB coded for early change 1 under ${keys}`, bytes: one(`/Filter /LZWDecode ${keys}`, LZW_ONE), scan: 'too-large' })),
];

// The scan's verdict on bytes, or the page cap's, as 'read' or the refusal's
// code, with 'password-protected' and 'too-much-work' told apart from the
// codes they share. The page cap's is 'not loaded' where pdf-lib cannot load
// the file for it.
const verdict = (error) => (error.encrypted ? 'password-protected' : /more work to read/.test(error.message) ? 'too-much-work' : error.code || String(error));
async function scanOf(bytes, maxDecoded) {
  return cap.refuseStreamsOverCap(bytes, 'row.pdf', { maxDecoded }).then(() => 'read', verdict);
}
async function pageCapOf(bytes, maxDecoded) {
  let pdf;
  try {
    pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    return 'not loaded';
  }
  try {
    cap.refuseOverCap(pdf, 'row.pdf', { maxDecoded });
    return 'read';
  } catch (error) {
    return verdict(error);
  }
}

// cap.limits with those given stood in for the test t.
function standIn(t, limits = {}) {
  const was = { ...cap.limits };
  Object.assign(cap.limits, limits);
  t.after(() => Object.assign(cap.limits, was));
}

// The steps of each Flate count the scan makes of bytes at the cap, in order,
// as build issue 34's tests count them: watched on a second scan, after a stream of many
// fixed codes and a first scan have made the code tables every count shares
// keep their entries, so the counts are the same each time. With read given
// as pageCapOf they are the counts the page cap makes, which differ from the
// scan's where the page cap holds a layer's bytes that the scan does not
// (build issue 139), since a count that holds its bytes takes more steps. The list's
// held is how many bytes each count held that it did not copy from a match
// or a stored block, in the same order.
const FIXED = zlib.deflateSync(Buffer.from(Array.from({ length: 4096 }, (_, i) => 0x41 + ((i * 7919) % 26))), { strategy: zlib.constants.Z_FIXED });
async function stepsOf(bytes, maxDecoded, read = scanOf) {
  const flate = require('../../engine/check/flate-count');
  flate.flateCount(FIXED, cap.MAX_DECODED);
  await read(bytes, maxDecoded);
  const was = flate.flateCount;
  const counts = Object.assign([], { held: [] });
  flate.flateCount = (...args) => {
    const got = was(...args);
    counts.push(got.steps);
    counts.held.push(got.bytes ? Math.max(0, got.bytes.length - got.copied) : 0);
    return got;
  };
  try {
    await read(bytes, maxDecoded);
  } finally {
    flate.flateCount = was;
  }
  return counts;
}
const sum = (counts) => counts.reduce((a, b) => a + b, 0);

// A row's kind is 'differential' if not given: a layer pdf.js decodes of the
// file gives at least one byte. Any other names what pdf.js makes of a file
// none of whose layers gives a byte, as decodedBy names it, or 'not opened'
// where it fetches no stream, so a row that starts to decode is red. A row with edge set sits at the cap, so pdf.js must
// decode at least the cap less one byte of it. A row with steps has its budget
// of steps set from the counts stepsOf gives of it. A row's budget of steps,
// set so or stood in by its limits, is the scan's. A row with walked has its
// page cap run at that budget and STEPS_AN_ENTRY steps more for each of that
// many entries, those the page cap is charged for the row's page (build issue 103), and
// fails where STEPS_AN_ENTRY is no whole number, as where the engine has
// none. Where the row has steps too, the budget its page cap starts from is
// what those steps give of the page cap's own Flate counts, in place of
// the scan's, since the page cap's one count of a page's content holds the
// bytes of its last layer for the count for them, which it reads the
// operators of (build issue 139), and a count that holds its bytes takes more steps
// than the scan's of the same data. To that budget is added
// STEPS_A_HELD_BYTE for each byte each of those counts held and did not
// copy, which in such
// a row, of one Flate layer, is held for that count alone, and the row
// fails where STEPS_A_HELD_BYTE is no number above nought. A row
// with again has its page cap run at that many steps more, what the count
// for the bytes is charged: its floors, since it decodes no layer the
// first held. A row with
// twice, which pins no exact budget of the page cap, has its page cap run
// at twice the budget, for that second count. A row with sought has its
// page cap run at STEPS_A_SOUGHT_BYTE steps more for each of that many
// bytes, those its content decodes to, which the page cap seeks BI in and
// the scan does not (build issue 139), and fails where STEPS_A_SOUGHT_BYTE is no
// number above nought. Such a row that the scan reads also has its page cap run at what the
// page cap takes, which is that budget less the row's spare, the steps the
// scan takes of the file that the page cap does not, and less the scan's
// reading floor, which the page cap is not charged (build issue 136), and at one step less,
// and asserts that it reads the file at the first and refuses it as too much
// work at the second, so the row fails where the page cap charges the page
// one entry less (ruling 13 of build issue 104). A row with heavy needs about 200 MB,
// so it starts only past the build issue 26 memory guard, and is skipped with the
// guard's words where memory is short, except on GitHub's runner.
for (const row of ROWS) {
  test(`${row.finding}: ${row.name}`, { todo: row.todo }, async (t) => {
    const limit = row.cap || MIB;
    if (row.heavy) {
      try {
        checkFreeToStart('a heavy row');
      } catch (error) {
        if (!(error instanceof LowMemoryError) || process.env.GITHUB_ACTIONS) throw error;
        return t.skip(error.message);
      }
    }
    const bytes = await row.bytes();
    const steps = row.steps ? { stepsMost: row.steps(await stepsOf(bytes, limit)) } : {};
    // The budget the row's steps give of the page cap's own counts, for a
    // row that has its page cap run at an exact budget.
    let counted = null;
    if (row.steps && row.walked) {
      assert.ok(cap.STEPS_A_HELD_BYTE > 0, `STEPS_A_HELD_BYTE is ${cap.STEPS_A_HELD_BYTE}`);
      const counts = await stepsOf(bytes, limit, pageCapOf);
      counted = row.steps(counts) + counts.held.reduce((n, held) => n + Math.ceil(held * cap.STEPS_A_HELD_BYTE), 0);
    }
    standIn(t, { ...row.limits, ...steps });
    assert.equal(await scanOf(bytes, limit), row.scan, 'the scan');
    if (row.scan !== 'read') return;
    if (row.walked) {
      assert.ok(Number.isInteger(cap.STEPS_AN_ENTRY), `STEPS_AN_ENTRY is ${cap.STEPS_AN_ENTRY}`);
      if (counted !== null) cap.limits.stepsMost = counted;
      cap.limits.stepsMost += row.walked * cap.STEPS_AN_ENTRY;
    }
    if (row.sought) {
      assert.ok(cap.STEPS_A_SOUGHT_BYTE > 0, `STEPS_A_SOUGHT_BYTE is ${cap.STEPS_A_SOUGHT_BYTE}`);
      cap.limits.stepsMost += Math.ceil(row.sought * cap.STEPS_A_SOUGHT_BYTE);
    }
    if (row.again) cap.limits.stepsMost += row.again;
    if (row.twice) cap.limits.stepsMost *= 2;
    assert.equal(await pageCapOf(bytes, limit), row.page || 'read', 'the page cap');
    if (row.walked) {
      const read = cap.limits.stepsMost;
      // The scan's reading floor is among what the page cap does not take.
      assert.ok(Number.isInteger(cap.STEPS_A_READING) && cap.STEPS_A_READING > 0, `STEPS_A_READING is ${cap.STEPS_A_READING}`);
      const spare = (row.spare || 0) + cap.STEPS_A_READING;
      cap.limits.stepsMost = read - spare;
      assert.equal(await pageCapOf(bytes, limit), 'read', `the page cap at a budget of ${cap.limits.stepsMost} steps, what it takes`);
      cap.limits.stepsMost = read - spare - 1;
      assert.equal(await pageCapOf(bytes, limit), 'too-much-work', `the page cap at a budget of ${cap.limits.stepsMost} steps, one under what it takes`);
      cap.limits.stepsMost = read;
    }
    const { most: decoded, made } = await d.decodedBy(bytes, limit);
    assert.ok(decoded <= limit, `pdf.js decodes ${decoded} bytes of one layer, past the cap of ${limit}`);
    if (row.edge) assert.ok(decoded >= limit - 1, `pdf.js decodes ${decoded} bytes of one layer, short of the cap of ${limit} less one`);
    const kind = row.kind || 'differential';
    if (kind === 'differential') assert.ok(made.includes('decoded'), `pdf.js decodes no layer of the file: it makes ${made.join(', ') || 'no stream'} of it`);
    else if (kind === 'not opened') assert.deepEqual(made, [], 'pdf.js fetches no stream of the file');
    else assert.ok(made.includes(kind) && !made.includes('decoded'), `pdf.js makes ${made.join(', ')} of the file, where the row says ${kind} and no decoded layer`);
  });
}

// Build issue 33 re-check q3: every spelling of /Encrypt in a trailer, each letter plain,
// as an upper-case # escape or as a lower-case one. Only n's escape has a
// letter in it (6E), so a third of them are read two ways and refused as
// unreadable, and none is read.
test('build issue 33 re-check q3: all 3^7 spellings of /Encrypt in a trailer, 1,458 password-protected and 729 unreadable', async () => {
  const spellings = [...'Encrypt'].reduce((all, c) => {
    const code = c.charCodeAt(0).toString(16);
    return all.flatMap((s) => [s + c, `${s}#${code.toUpperCase()}`, `${s}#${code.toLowerCase()}`]);
  }, ['']);
  const verdicts = {};
  for (const s of spellings) {
    const got = await scanOf(locked(`/${s} 6 0 R`)(), MIB);
    verdicts[got] = (verdicts[got] || 0) + 1;
  }
  assert.deepEqual(verdicts, { 'password-protected': 1458, unreadable: 729 });
});

// Build issue 35: PNG shapes, run through loadSource as the bundle builder adds a source,
// with pdf-lib's embedPng watched. It is given only a PNG that holds no more
// than the cap once decoded. One that holds more than 16 MiB is measured and
// not decoded, and the watch gives pdf-lib's width and height from its IHDR.
const PNG_CAP = cap.MAX_DECODED;
const gray = (width, height, extra = []) => () => d.png(d.chunk('IHDR', d.ihdr(width, height)), ...extra, d.chunk('IDAT', zlib.deflateSync(Buffer.alloc((width + 1) * height))), d.chunk('IEND', Buffer.alloc(0)));
const pic = (...chunks) => () => d.png(...chunks);
// A 1 by 1 grey IHDR and its IDAT, an IEND, a 1 by 1 colour type 3 IHDR and a
// PLTE of one colour.
const HEAD = d.chunk('IHDR', d.ihdr(1, 1));
const IDAT = d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(2)));
const IEND = d.chunk('IEND', Buffer.alloc(0));
const INDEXED = d.chunk('IHDR', d.ihdr(1, 1, 8, 3));
const PLTE = d.chunk('PLTE', Buffer.alloc(3));
const text = (data) => d.chunk('tEXt', Buffer.from(data, 'latin1'));
// A chunk's length and type alone, declaring a length the file does not hold.
const declared = (type, length) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(length, 0);
  head.write(type, 4, 'latin1');
  return head;
};
const PNG_ROWS = [
  { finding: 'build issue 35 rulings R1, review F1', name: "review-23's PNG, 10,000 by 10,000 of zeros", bytes: gray(10000, 10000), verdict: 'too-large' },
  // 7 pixels wide holds 9 * 7 + 1 = 64 bytes a row, so 2^22 rows hold the cap.
  { finding: 'build issue 35 report edges', name: 'a PNG that holds the cap exactly', bytes: gray(7, 2 ** 22), verdict: 'read', edge: true },
  { finding: 'build issue 35 report edges', name: 'a PNG one row under the cap', bytes: gray(7, 2 ** 22 - 1), verdict: 'read' },
  { finding: 'build issue 35 report edges', name: 'a PNG one row over the cap', bytes: gray(7, 2 ** 22 + 1), verdict: 'too-large' },
  { finding: 'build issue 35 review F1', name: 'a 1 by 1 IHDR, then a 2000 by 2000 IHDR, over 2000 rows of zeros', bytes: pic(HEAD, d.chunk('IHDR', d.ihdr(2000, 2000)), d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(2001 * 2000))), IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 review section 2', name: 'a 1 by 1 IHDR over an IDAT that inflates to 10 MB', bytes: pic(HEAD, d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(10e6))), IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 build-rulings S2', name: 'an animated PNG with an fcTL of 4e9 by 4e9', bytes: gray(1, 1, [d.chunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0])), d.chunk('fcTL', Buffer.concat([Buffer.alloc(4), Buffer.from('ee6b2800ee6b2800', 'hex'), Buffer.alloc(14)]))]), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check2', name: 'an animated PNG of acTL, fcTL of 4e9 by 4e9, IDAT, fdAT, fcTL', bytes: pic(HEAD, d.chunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])), d.chunk('fcTL', Buffer.concat([Buffer.alloc(4), Buffer.from('ee6b2800ee6b2800', 'hex'), Buffer.alloc(14)])), IDAT, d.chunk('fdAT', Buffer.concat([Buffer.from([0, 0, 0, 1]), zlib.deflateSync(Buffer.alloc(2))])), d.chunk('fcTL', Buffer.concat([Buffer.from([0, 0, 0, 2]), Buffer.from('0000000100000001', 'hex'), Buffer.alloc(14)])), IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 rulings R3', name: 'a width of 0', bytes: gray(0, 1), verdict: 'unreadable' },
  { finding: 'build issue 35 rulings R3', name: 'a tEXt chunk before the IHDR', bytes: pic(text('a\0b'), HEAD, IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 rulings R3', name: 'an IHDR of 14 bytes', bytes: pic(d.chunk('IHDR', Buffer.concat([d.ihdr(1, 1), Buffer.alloc(1)])), IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 rulings R3', name: 'a width of 2^31, past 2^31 - 1', bytes: pic(d.chunk('IHDR', d.ihdr(2 ** 31, 1)), IDAT, IEND), verdict: 'unreadable' },
  ...[[7, 0, [0, 0, 0], 'a depth of 7'], [8, 1, [0, 0, 0], 'a colour type of 1'], [8, 0, [1, 0, 0], 'a compression byte of 1'], [8, 0, [0, 1, 0], 'a filter byte of 1'], [8, 0, [0, 0, 2], 'an interlace byte of 2']].map(([depth, colour, rest, what]) => ({ finding: 'build issue 35 rulings R3, build-rulings S2', name: what, bytes: pic(d.chunk('IHDR', d.ihdr(1, 1, depth, colour, rest)), IDAT, IEND), verdict: 'unreadable' })),
  { finding: 'build issue 35 re-check F1', name: 'a second IHDR after the IDAT', bytes: pic(HEAD, IDAT, HEAD, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check F1', name: 'a second IHDR after an acTL', bytes: pic(HEAD, d.chunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0])), HEAD, IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check F1', name: 'a second IHDR and no IEND', bytes: pic(HEAD, HEAD, IDAT), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check F1', name: 'a second IHDR of length 0', bytes: pic(HEAD, d.chunk('IHDR', Buffer.alloc(0)), IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check F1', name: 'a second IHDR declaring 0xFFFFFFFF bytes, last', bytes: pic(HEAD, IDAT, declared('IHDR', 0xffffffff)), verdict: 'unreadable' },
  ...['IHDx', 'xHDR', 'iHDR'].map((type) => ({ finding: 'build issue 35 report cb-35b edge 3', name: `a chunk ${type} of 13 bytes`, bytes: pic(HEAD, d.chunk(type, d.ihdr(2000, 2000)), IDAT, IEND), verdict: 'read' })),
  { finding: 'build issue 35 report cb-35b edge 3', name: 'an IHDR of 2000 by 2000 after the IEND', bytes: pic(HEAD, IDAT, IEND, d.chunk('IHDR', d.ihdr(2000, 2000))), verdict: 'read' },
  { finding: 'build issue 35 re-check N1', name: 'a PLTE declaring 30,000,000 bytes past the end, 45 B', bytes: pic(INDEXED, declared('PLTE', 30000000)), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check N1', name: 'a tEXt of 4 bytes with no NUL, 49 B', bytes: pic(HEAD, text('abcd')), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check2', name: 'an IDAT declaring 4,000,000,000 bytes as a tail', bytes: pic(HEAD, declared('IDAT', 4e9)), verdict: 'unreadable' },
  ...['a\0bc', 'a\0bc\0d'].map((data) => ({ finding: 'build issue 35 re-check2', name: `an iTXt with ${data.split('\0').length - 1} NUL`, bytes: pic(HEAD, d.chunk('iTXt', Buffer.from(data, 'latin1')), IDAT, IEND), verdict: 'unreadable' })),
  { finding: 'build issue 35 re-check2 N1', name: 'the last chunk, an IDAT, lacks only its CRC', bytes: () => pic(HEAD, IDAT)().subarray(0, -4), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check2 N1', name: 'the IEND lacks only its CRC', bytes: () => pic(HEAD, IDAT, IEND)().subarray(0, -4), verdict: 'read' },
  { finding: 'build issue 35 re-check2 N2', name: 'a 32 by 32 RGB IDAT holding only the first 8 bytes of its zlib stream', bytes: pic(d.chunk('IHDR', d.ihdr(32, 32, 8, 2)), d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(97 * 32, 0x41)).subarray(0, 8)), IEND), verdict: 'unreadable' },
  ...[[1, 'one byte fewer'], [3, 'one byte more']].map(([n, what]) => ({ finding: 'build issue 35 cb-35c edge 2', name: `a 1 by 1 IDAT that inflates to ${what}`, bytes: pic(HEAD, d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(n))), IEND), verdict: 'unreadable' })),
  { finding: 'build issue 35 re-check3 F2', name: 'a PLTE of 769 bytes', bytes: pic(INDEXED, d.chunk('PLTE', Buffer.alloc(769)), IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check3 F2', name: 'a tRNS of 257 bytes on colour type 3', bytes: pic(INDEXED, PLTE, d.chunk('tRNS', Buffer.alloc(257)), IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 re-check3 F2', name: 'a PLTE of 11 MiB', bytes: pic(INDEXED, d.chunk('PLTE', Buffer.alloc(11 * MIB)), IDAT, IEND), verdict: 'unreadable' },
  { finding: 'build issue 35 cb-35d edge 5', name: 'two PLTE, the last valid', bytes: pic(INDEXED, d.chunk('PLTE', Buffer.alloc(4)), PLTE, IDAT, IEND), verdict: 'read' },
  ...[[4, 2], [6, 4]].map(([colour, bytes]) => ({ finding: 'build issue 35 cb-35d gate', name: `a tRNS on colour type ${colour}`, bytes: pic(d.chunk('IHDR', d.ihdr(1, 1, 8, colour)), d.chunk('tRNS', Buffer.alloc(2)), d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(1 + bytes))), IEND), verdict: 'read' })),
  { finding: 'build issue 35 re-check3', name: 'colour type 3 with no PLTE', bytes: pic(INDEXED, IDAT, IEND), verdict: 'unreadable' },
  ...[
    ['a zlib preset dictionary', zlib.deflateSync(Buffer.alloc(2), { dictionary: Buffer.from('abc') })],
    ['gzip', zlib.gzipSync(Buffer.alloc(2))],
    ['raw deflate', zlib.deflateRawSync(Buffer.alloc(2))],
    ['a bad check value', Buffer.concat([zlib.deflateSync(Buffer.alloc(2)).subarray(0, -1), Buffer.from([0x55])])],
  ].map(([what, data]) => ({ finding: 'build issue 35 re-check3 section 1', name: `an IDAT of ${what}`, bytes: pic(HEAD, d.chunk('IDAT', data), IEND), verdict: 'unreadable' })),
  { finding: 'build issue 35 re-check3 F1', name: '1,000 empty IDAT chunks before the data', bytes: pic(HEAD, ...Array(1000).fill(d.chunk('IDAT', Buffer.alloc(0))), IDAT, IEND), verdict: 'read' },
  { finding: 'build issue 35 re-check4', name: 'a 1 by 1 IHDR over 32 MiB of zeros', bytes: pic(HEAD, d.chunk('IDAT', zlib.deflateSync(Buffer.alloc(32 * MIB))), IEND), verdict: 'unreadable' },
];

for (const row of PNG_ROWS) {
  test(`${row.finding}: ${row.name}`, async (t) => {
    const given = [];
    const original = PDFDocument.prototype.embedPng;
    t.mock.method(PDFDocument.prototype, 'embedPng', async function embedPng(bytes) {
      const held = d.pngHolds(Buffer.from(bytes), PNG_CAP);
      given.push(held.holds);
      if (held.holds <= 16 * MIB) return original.call(this, bytes);
      return { width: held.width, height: held.height };
    });
    const got = await loadSource(row.bytes(), 'row.png').then(() => 'read', verdict);
    assert.equal(got, row.verdict, 'the image path');
    if (row.verdict === 'read') assert.ok(given.length > 0, 'pdf-lib is given the PNG');
    for (const holds of given) assert.ok(holds <= PNG_CAP, `pdf-lib is given a PNG that holds ${holds} bytes, past the cap of ${PNG_CAP}`);
    if (row.edge) assert.ok(Math.max(...given) >= PNG_CAP - 1, `pdf-lib is given a PNG that holds ${Math.max(...given)} bytes, short of the cap of ${PNG_CAP} less one`);
  });
}

// The two counts the rows compare against the cap can pass it: pdf.js's own
// decode of 3 MiB of content, and the watch's reading of review-23's PNG.
test('pdf.js decodes past the cap the 3 MiB a row of the table holds', async () => {
  const { most } = await d.decodedBy(one('/Filter /FlateDecode', BOMB)(), MIB);
  assert.ok(most > MIB, `pdf.js decodes ${most} bytes of one layer, not past the cap of ${MIB}`);
});
// Build issue 67 review F1: a Flate layer of 3 MiB of hex digits under an ASCIIHex layer
// that halves it, at a cap of 2 MiB, so only the inner layer passes the cap.
test('pdf.js decodes past the cap in an inner layer the last layer shrinks', async () => {
  const bytes = one('/Filter [/FlateDecode /ASCIIHexDecode]', zlib.deflateSync(Buffer.alloc(3 * MIB, 0x30)))();
  const { most } = await d.decodedBy(bytes, 2 * MIB);
  assert.ok(most > 2 * MIB, `pdf.js decodes ${most} bytes of one layer, not past the cap of ${2 * MIB}`);
});
// A zlib header, then a block of type 3, which pdf.js throws on, so its Flate
// layer gives no byte: a differential row that stops decoding is red.
test('a Flate layer pdf.js throws on before it gives a byte is named decoded nothing', async () => {
  const { made } = await d.decodedBy(one('/Filter /FlateDecode', Buffer.from([0x78, 0x9c, 0xff, 0xff]))(), MIB);
  assert.deepEqual(made, ['decoded nothing']);
});
test("the watch on embedPng reads review-23's PNG as holding more than the cap", () => {
  const { holds } = d.pngHolds(gray(10000, 10000)(), PNG_CAP);
  assert.ok(holds > PNG_CAP, `the watch reads ${holds} bytes, not past the cap of ${PNG_CAP}`);
});

// R8 of build issue 67: values as pdf-lib's parser and pdf.js's read them. Each is put in
// a stream's dictionary under /X, and where the scan reads the file, which it
// reads through pdf-lib, pdf.js must read the value alike, but for the
// numerals NUMERALS_71 names, which the two read as different numbers and no
// other. The scan takes no number from /X, so it reads those (R2 of build issue 71), and
// the two must read them as different numbers. A value the scan refuses is
// skipped, saying so, as 1 and 309 zeros is, which pdf-lib reads as Infinity
// and so cannot read. The values are numerals and names only, since the scan
// takes no decode from a string's bytes (R13 and R15 of build issue 67).
const NUMERALS_71 = [LONG, ONE_DOT, `1${'0'.repeat(308)}`, '0.1234567890123456789'];
const VALUES = {
  numerals: ['0', '-0', '+5', '.5', '-.5', '1.', '00012', '1.5', '12345678901234', '123456789012345', '1234567890123456', LONG, ONE_DOT, `1${'0'.repeat(308)}`, `1${'0'.repeat(309)}`, '0.1234567890123456789', `0.${'0'.repeat(30)}1`, '1-1', '--1', '+-1', '-+1', '1+', '1e5', '1.5.5', '-', '-\n5', '+\r5', '- 5'],
  names: ['/A#41', '/A#4A', '/A#4a', '/A#', '/A#4', '/#20', '/A#00', '/F#6cate', '/A#zz', '/', '/A/B'],
};

for (const [kind, values] of Object.entries(VALUES)) {
  for (const value of values) {
    const twoWays = kind === 'numerals' && NUMERALS_71.includes(value);
    test(`R8 of build issue 67, ${kind}: ${JSON.stringify(value)} is read ${twoWays ? 'by the scan under /X, and as two numbers by the two parsers' : 'alike by both parsers where the scan reads it'}`, async (t) => {
      const scan = await scanOf(d.pageOf(`/X ${value}`, SMALL), MIB);
      if (twoWays) assert.equal(scan, 'read', 'the scan');
      else if (scan !== 'read') return t.skip(`the scan refuses it as ${scan}`);
      const [js, lib] = [await d.pdfjsValue(value), d.pdfLibValue(value)];
      if (twoWays) assert.notDeepEqual(js, lib);
      else assert.deepEqual(js, lib);
    });
  }
}

// R5 of build issue 71: the numerals NUMERALS_71 names under a key the scan takes a
// number from, /Colors, refused by the scan and the page cap as unreadable.
for (const value of NUMERALS_71) {
  test(`R5 of build issue 71: /Colors ${value.slice(0, 24)}, ${value.length} characters, which the two parsers read as two numbers, is refused by the scan and the page cap as unreadable`, async () => {
    const bytes = one(`/Filter /FlateDecode /DecodeParms << /Colors ${value} >>`, zlib.deflateSync(SMALL))();
    assert.equal(await scanOf(bytes, MIB), 'unreadable', 'the scan');
    assert.equal(await pageCapOf(bytes, MIB), 'unreadable', 'the page cap');
  });
}

// R3 of build issue 71: the numerals pdf.js and pdf-lib read two ways, found by reading
// generated numerals with pdf.js's own Lexer and pdf-lib's own parser: long
// integers, many decimals, more than 308 digits, signs, line ends, leading
// zeros and points, and a minus or a point after them. For each, the scan's
// port of Lexer.getNumber must give the number and the end that pdf.js's own
// gives, and the scan and the page cap, where /EarlyChange is the numeral by a
// reference, must refuse as unreadable in the words of a name read two ways
// those the two read as different numbers or end at different bytes, refuse
// those pdf-lib cannot read as one whose decoded length cannot be worked out,
// and read the rest. Those words are the scan's for any file it cannot read,
// so the files differ only in the numeral, and the numeral 1 among them is read.
function numerals() {
  // A seeded generator, so each run reads the same numerals.
  let seed = 71;
  const random = (n) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % n;
  };
  const digits = (n, first = 1) => Array.from({ length: n }, (_, i) => String(i === 0 ? first + random(10 - first) : random(10))).join('');
  const out = new Set();
  for (let n = 1; n <= 25; n++) {
    out.add('9'.repeat(n)).add(`1${'0'.repeat(n - 1)}`);
    for (let k = 0; k < 6; k++) out.add(digits(n));
  }
  for (const n of [2 ** 53 - 1, 2 ** 53, 2 ** 53 + 1, 2 ** 53 + 3]) out.add(BigInt(n).toString());
  out.add('9007199254740993').add('18014398509481985').add('123456789012345').add('1234567890123456').add(LONG);
  for (const n of [306, 307, 308, 309, 310, 400]) out.add(`1${'0'.repeat(n - 1)}`).add('9'.repeat(n)).add(digits(n));
  for (let n = 0; n <= 30; n++) out.add(`0.${'0'.repeat(n)}1`).add(`1.${'0'.repeat(n)}`);
  for (let k = 0; k < 120; k++) out.add(`${digits(1 + random(12), 0)}.${digits(1 + random(20), 0)}`);
  for (const n of [306, 307, 308, 309, 310, 400]) out.add(`1.${'0'.repeat(n)}`).add(`0.${'0'.repeat(n)}`).add(`.${'0'.repeat(n)}1`).add(`${'0'.repeat(n)}1`);
  for (let n = 1; n <= 20; n++) out.add(`${'0'.repeat(n)}12`).add(`-${'0'.repeat(n)}.5`);
  const bodies = ['5', '.5', '1.5', '0', '1.', '.', '', '123456789012345678', `1.${'0'.repeat(400)}`];
  for (const sign of ['', '+', '-', '--', '+-', '-+', '++', '---', '-\n', '+\r', '-\r\n', '--\n', '-\n\n', '+\n.']) for (const body of bodies) out.add(sign + body);
  for (const body of ['1', '1.5', '0.0', '15', '.5', '1.']) for (const after of ['-', '-1', '-3', '.', '.5', '+1', 'e5', '-.5', '--3', '.-1']) out.add(body + after);
  out.delete('');
  return [...out];
}

test('R3 of build issue 71: generated numerals read by the port as by pdf.js\'s own Lexer, and refused by the scan and the page cap in the words of a file that cannot be read exactly where pdf.js and pdf-lib read them two ways', async (t) => {
  const words = (error) => (/cannot be read as a PDF$/.test(error.message) ? 'two ways' : /cannot work out/.test(error.message) ? 'uncounted' : error.message);
  const ports = [];
  const got = {};
  const want = {};
  const counts = { 'two ways': 0, uncounted: 0, read: 0 };
  for (const numeral of numerals()) {
    // The numeral is followed by a line end, as in the object that holds it.
    const text = `${numeral}\n`;
    const js = await d.pdfjsNumeral(text);
    const port = cap.pdfjsNumber((k) => (k < text.length ? text.charCodeAt(k) : -1), 0);
    try {
      assert.deepStrictEqual(port, js);
    } catch {
      ports.push(JSON.stringify(numeral));
    }
    const lib = d.pdfLibNumeral(text);
    const expected = lib === null ? 'uncounted' : js === null || js.end !== lib.end || js.number !== lib.number ? 'two ways' : 'read';
    counts[expected]++;
    const bytes = d.pageOf('/Filter /LZWDecode /DecodeParms << /EarlyChange 6 0 R >>', LZW_SMALL, [numeral]);
    const scan = await cap.refuseStreamsOverCap(bytes, 'row.pdf', { maxDecoded: MIB }).then(() => 'read', words);
    let page = 'read';
    try {
      cap.refuseOverCap(await PDFDocument.load(bytes, { updateMetadata: false }), 'row.pdf', { maxDecoded: MIB });
    } catch (error) {
      page = words(error);
    }
    got[JSON.stringify(numeral)] = { scan, page };
    want[JSON.stringify(numeral)] = { scan: expected, page: expected };
  }
  t.diagnostic(`${Object.keys(got).length} numerals: ${counts['two ways']} read two ways, ${counts.uncounted} that pdf-lib cannot read, ${counts.read} read alike`);
  assert.deepEqual(ports, [], 'the port and pdf.js read these otherwise');
  assert.deepEqual(got, want);
  for (const numeral of [LONG, ONE_DOT, '1.5-3', '0.0-1']) assert.equal(want[JSON.stringify(numeral)].scan, 'two ways', numeral);
  for (const numeral of ['1', '123456789012345', '1.5', '-.5', '00012', `0.${'0'.repeat(30)}1`]) assert.equal(want[JSON.stringify(numeral)].scan, 'read', numeral);
});

// Build issue 134: the frame the page cap sizes of a DCT layer against the arrays
// pdf.js's own JpegStream allocates of the same bytes (d.pdfjsFrameBytes).

// What the page cap's port sizes of bytes: its size, or 'unreadable'.
function portFrameBytes(bytes) {
  try {
    return cap.pdfjsFrames(bytes).size;
  } catch (error) {
    if (error.code !== 'UNREADABLE') throw error;
    return 'unreadable';
  }
}

test('build issue 134: the port sizes the frame pdf.js allocates, through each kind of segment pdf.js walks to a frame header, sizes nothing where pdf.js ends its walk before one, and refuses a frame header it cannot size', async () => {
  const { jpeg, segment, DQT, frameHeader, huffman, scanHeader } = d;
  const frame = frameHeader(8, 8);
  const three = [[1, 1], [1, 1], [1, 1]];
  // Each row: what it is, its bytes, and what pdf.js allocates of it.
  const sized = [
    ['a frame header alone', jpeg(DQT, frame), 256],
    ['a progressive frame header', jpeg(DQT, frameHeader(8, 8, [[1, 1]], 0xc2)), 256],
    ['an extended frame header', jpeg(DQT, frameHeader(8, 8, [[1, 1]], 0xc1)), 256],
    ['a JFIF segment first', jpeg(segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), DQT, frame), 256],
    ['an Adobe segment and a comment first', jpeg(segment(0xee, [0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 1]), segment(0xfe, [1, 2, 3]), DQT, frame), 256],
    // From the start of an APP0 of length 6 pdf.js seeks the next marker, and finds a comment (FF FE) whose length passes over the bytes after it to the quantisation table.
    ['an application segment whose length is wrong, so that pdf.js finds a comment marker', jpeg([0xff, 0xe0, 0x00, 0x06], [0xff, 0xfe, 0x00, 0x06, 0xaa, 0xbb, 0xff, 0xd9], DQT, frameHeader(1024, 1024)), 2113536],
    ['a segment whose length is too short', jpeg([0xff, 0xe1, 0x00, 0x02, 9, 9, 9, 9], DQT, frame), 256],
    ['a segment whose length runs into the next segments', jpeg([0xff, 0xe1, 0x00, 0x30, 9, 9], DQT, frame), 256],
    ['a 16-bit quantisation table', jpeg(segment(0xdb, [0x10, ...new Array(128).fill(1)]), frame), 256],
    ['two quantisation tables in one segment', jpeg(segment(0xdb, [0, ...new Array(64).fill(1), 1, ...new Array(64).fill(1)]), frame), 256],
    // The table's 64 bytes take in a frame header of 64 by 64, which is not read.
    ['a quantisation table that runs past its length', jpeg([0xff, 0xdb, 0x00, 0x04, 0, 1], frameHeader(64, 64), new Array(80).fill(0), frame), 256],
    ['Huffman tables first', jpeg(DQT, huffman(0), huffman(1), frame), 256],
    ['a restart interval first', jpeg(DQT, segment(0xdd, [0, 4]), frame), 256],
    ['a DNL marker before the frame header', jpeg(DQT, [0xff, 0xdc, 0x00, 0x04, 0x00, 0x40], frame), 256],
    ['fill bytes before the frame header', jpeg(DQT, [0xff, 0xff, 0xff], frame), 256],
    ['bytes that are no marker before the frame header', jpeg(DQT, [0x00, 0x01, 0x02], frame), 256],
    ['a frame header whose marker follows the FF that ends a restart interval', jpeg(DQT, [0xff, 0xdd, 0x00, 0x04, 0x00, 0xff, 0xc0, ...frame.slice(2)]), 256],
    ['four bytes before the SOI', Buffer.concat([Buffer.from('junk', 'latin1'), jpeg(DQT, frame)]), 256],
    ['a second frame header, which pdf.js throws at', jpeg(DQT, frame, frameHeader(64, 64)), 256],
    ['no quantisation table', jpeg(frame), 256],
    ['no EOI', jpeg(DQT, frame).subarray(0, -2), 256],
    ['9 by 9', jpeg(DQT, frameHeader(9, 9)), 768],
    ['16 by 16 of three components', jpeg(DQT, frameHeader(16, 16, three)), 2304],
    ['the first of three components sampled 2 by 2', jpeg(DQT, frameHeader(16, 16, [[2, 2], [1, 1], [1, 1]])), 1280],
    ['components sampled 2 by 1 and 1 by 2', jpeg(DQT, frameHeader(17, 17, [[2, 1], [1, 2]])), 2816],
    // One unit of 15 by 15 blocks and one block column more, 30,720 bytes, and one block and one more, 256.
    ['components sampled 15 by 15 and 1 by 1', jpeg(DQT, frameHeader(100, 60, [[15, 15], [1, 1]])), 30976],
    // Two units across and three down: 3,456, 4,608, 5,376 and 1,152 bytes.
    ['four components sampled 4 by 1, 1 by 4, 3 by 2 and 1 by 1', jpeg(DQT, frameHeader(33, 65, [[4, 1], [1, 4], [3, 2], [1, 1]])), 14592],
    ['no width', jpeg(DQT, frameHeader(0, 8)), 128],
    ['no lines', jpeg(DQT, frameHeader(8, 0)), 0],
    ['a scan of every block', jpeg(DQT, frame, huffman(0), huffman(1), scanHeader([1]), [0x00]), 256],
    ['a scan with a DNL marker for 32 lines', jpeg(DQT, frame, huffman(0), huffman(1), scanHeader([1]), [0xff, 0xdc, 0x00, 0x04, 0x00, 0x20]), 1280],
  ];
  for (const [what, bytes, size] of sized) {
    assert.equal(await d.pdfjsFrameBytes(bytes), size, `pdf.js, ${what}`);
    assert.equal(portFrameBytes(bytes), size, `the port, ${what}`);
  }
  // pdf.js ends its walk on each of these before any frame header, so it
  // allocates nothing, and the port sizes nothing.
  const none = [
    ['no data', Buffer.alloc(0)],
    ['one byte', Buffer.from([0xff])],
    ['text', Buffer.from('not a JPEG', 'latin1')],
    // pdf.js throws at the missing SOI, so the frame header of 4,096 by 4,096 at byte 2 is not read.
    ['no SOI and a frame header at byte 2', Buffer.from([0x00, 0x00, ...frameHeader(4096, 4096), 0xff, 0xd9])],
    ['an SOI and an EOI', jpeg()],
    ['tables, then the EOI', jpeg(DQT, huffman(0))],
    ['tables, then the end of the data', jpeg(DQT).subarray(0, -2)],
    ['a scan before the frame header', jpeg(DQT, huffman(0), huffman(1), scanHeader([1]), frame)],
    ['a marker pdf.js does not know before the frame header', jpeg(DQT, segment(0xc3, [1, 2]), frame)],
    ['a quantisation table of a kind pdf.js does not know', jpeg(segment(0xdb, [0x20, ...new Array(64).fill(1)]), frame)],
    ['a 16-bit quantisation table cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x83, 0x10, 1, 2, 3])],
    ['a Huffman table cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xc4, 0x00, 0x40, 0x00, 1, 2])],
    ['a restart interval cut short by the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xdd, 0x00, 0x04, 0x00])],
    ['a comment whose length runs past the end of the data', Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0x40, 0x00, 1, 2, 3, 4])],
  ];
  for (const [what, bytes] of none) {
    assert.equal(portFrameBytes(bytes), 0, `the port, ${what}`);
    assert.equal(await d.pdfjsFrameBytes(bytes), 0, `pdf.js, ${what}`);
  }
  // pdf.js reaches the frame header of each of these, and the port refuses it
  // as one it cannot size. Each row has what pdf.js allocates of it with no
  // scan after it.
  const header = jpeg(DQT, frame);
  const refused = [
    ['a frame header cut short before its width', header.subarray(0, 79), 0],
    ['a frame header cut short before its count of components', header.subarray(0, 80), 0],
    ['a frame header cut short before its component', header.subarray(0, 81), 0],
    ['a frame header of no component', jpeg(DQT, frameHeader(8, 8, [])), 0],
    ['a component sampled 0 across', jpeg(DQT, frameHeader(8, 8, [[0, 1]])), 0],
    ['a component sampled 0 down', jpeg(DQT, frameHeader(8, 8, [[1, 0]])), 0],
    // pdf.js sizes the first component, and the second by a block row of the
    // one block column more.
    ['the second of two components sampled 0 across', jpeg(DQT, frameHeader(8, 8, [[1, 1], [0, 1]])), 384],
    // From two fill bytes at the end of the data pdf.js steps back to seek a
    // marker, and finds the FF C0 that the restart interval before them holds.
    ["fill bytes at the end of the data, after a restart interval that holds a frame header's marker", Buffer.from([0xff, 0xd8, 0xff, 0xdd, 0x00, 0x04, 0xff, 0xc0, 0xff, 0xff]), 0],
  ];
  for (const [what, bytes, size] of refused) {
    assert.equal(portFrameBytes(bytes), 'unreadable', `the port, ${what}`);
    assert.equal(await d.pdfjsFrameBytes(bytes), size, `pdf.js, ${what}`);
  }
});

test('build issue 134: of 2,000 seeded JPEGs of mixed segments, some cut short, the port sizes none at less than pdf.js allocates, so it sizes nothing of one only where pdf.js allocates nothing', async (t) => {
  const { Rng } = require('../../fixtures/lib/rng');
  const { DEFAULT_SEED } = require('../../fixtures/lib/generate');
  const { segment, DQT, frameHeader, huffman, scanHeader } = d;
  // The label is built from parts so its bytes, and so this stream's fixtures, stay as before while the guard holds.
  const rng = new Rng(DEFAULT_SEED, '#' + '134 frames');
  const bytesOf = (n, most = 0xfe) => Array.from({ length: n }, () => rng.int(most + 1));
  // Parts that may come before a frame header, some of them wrong.
  const before = [
    () => DQT,
    () => segment(0xdb, [0x10, ...bytesOf(128)]),
    () => huffman(rng.int(2)),
    () => segment(0xc4, [rng.int(4), ...bytesOf(16, 2), ...bytesOf(rng.int(12))]),
    () => segment(0xe0 + rng.int(16), bytesOf(rng.int(20))),
    () => segment(0xfe, bytesOf(rng.int(8))),
    () => [0xff, 0xe0 + rng.int(16), 0x00, rng.int(60), ...bytesOf(rng.int(10))],
    () => segment(0xdd, [0, rng.int(8)]),
    () => [0xff, 0xdc, 0x00, 0x04, 0x00, rng.int(200)],
    () => new Array(1 + rng.int(3)).fill(0xff),
    () => bytesOf(1 + rng.int(4)),
    () => [0xff, 0xdd, 0x00, 0x04, 0x00],
  ];
  let exact = 0;
  let nothing = 0;
  let refused = 0;
  let more = 0;
  for (let i = 0; i < 2000; i++) {
    const comps = Array.from({ length: rng.between(1, 4) }, () => [rng.between(1, 4), rng.between(1, 4)]);
    const parts = Array.from({ length: rng.int(5) }, () => rng.pick(before)());
    parts.push(frameHeader(rng.int(41), rng.int(41), comps, rng.pick([0xc0, 0xc1, 0xc2])));
    // Scans of a few bytes with no FF among them but a DNL marker for under
    // 256 lines now and then, so no frame pdf.js sizes takes it long.
    for (let s = rng.int(3); s > 0; s--) {
      parts.push(huffman(0), huffman(1), scanHeader(Array.from({ length: rng.between(1, 4) }, () => rng.between(1, comps.length))), bytesOf(rng.int(6)));
      if (rng.int(4) === 0) parts.push([0xff, 0xdc, 0x00, 0x04, 0x00, rng.int(256)], bytesOf(rng.int(3)));
    }
    let bytes = Buffer.from([...bytesOf(rng.int(3)), 0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]);
    const cut = rng.int(5) === 0;
    if (cut) bytes = bytes.subarray(0, rng.int(bytes.length + 1));
    const js = await d.pdfjsFrameBytes(bytes);
    const port = portFrameBytes(bytes);
    const row = `row ${i}, ${bytes.toString('hex')}`;
    if (port === 'unreadable') {
      // A frame header the port cannot size, such as one a cut left short of
      // a component's sampling factors, which pdf.js reads as 0 and allocates
      // the other components by. The port refuses it, whatever pdf.js
      // allocates.
      refused++;
      continue;
    }
    assert.ok(port >= js, `the port sizes ${port} bytes and pdf.js allocates ${js}: ${row}`);
    if (port > js) more++;
    else if (js > 0) exact++;
    else nothing++;
  }
  t.diagnostic(`2,000 JPEGs: ${exact} sized as pdf.js allocates, ${nothing} where neither sizes anything, ${more} sized larger, ${refused} refused`);
  // Many rows are sized exactly and many are sized nothing by both, so the
  // comparison is of frames, and of walks that end before one.
  assert.ok(exact > 500, `${exact} rows sized exactly`);
  assert.ok(nothing > 200, `${nothing} rows where neither sizes anything`);
});

// The points the page cap counts for a mesh shading in the own /Resources
// of the one Type 3 font, of one empty glyph procedure, that the one page
// of a document names (build issue 139), where a glyph procedure may paint it, or
// null where it refuses the mesh as one that cannot be read. The page
// counts the stream as the page reaches it and once more at a parse, each
// as its longest layer, and BYTES_A_VERTEX for each point, so the points
// are what is left of the least cap the page is read at. The font is only
// the way to the mesh, and the least cap is under the floor one font counts
// to the sum for the document (build issue 139), at which each document would be
// refused for its font, so each read stands in no charge to that sum.
async function pageCapPoints(entries, bytes, longest) {
  const made = await PDFDocument.create({ updateMetadata: false });
  const font = type3(made, { g0: stream(made, Buffer.alloc(0)) }, made.context.obj({ Shading: { Sh0: stream(made, bytes, entries) } }));
  setResource(made, made.addPage([200, 200]).node.Resources(), 'Font', 'T3', font);
  const pdf = await PDFDocument.load(await made.save(), { updateMetadata: false });
  let [under, at] = [-1, 2 ** 40];
  while (at - under > 1) {
    const mid = Math.floor((under + at) / 2);
    let over;
    try {
      over = withKept(NOTHING_KEPT, () => cap.overCap(pdf, { maxDecoded: mid }));
    } catch (error) {
      if (error.code !== 'UNREADABLE') throw error;
      return null;
    }
    if (over === 0) at = mid;
    else under = mid;
  }
  const points = (at - longest * (1 + cap.BYTES_A_PARSED_BYTE)) / cap.BYTES_A_VERTEX;
  assert.ok(Number.isInteger(points), `${at} bytes are a stream of ${longest} and a whole count of points`);
  return points;
}

test("build issue 139: of 1,584 mesh shadings of the four types, of flags, coordinates and components of 1 to 32 bits, in two colour spaces, over data of noughts, of ones and mixed, with a filter and with none, the page cap counts no mesh at fewer points than pdf.js's own MeshShading makes of it, pdf.js ends on every mesh the page cap reads, with its points or with a throw of its own, before it has read past the end of the stream as often as pdfjsMesh lets it, and the meshes pdf.js reads without end are among those the page cap refuses, of both kinds it refuses for that", async (t) => {
  // Flags, coordinates and components: whole bytes, the least of each, a
  // flag of 2 bits with an odd and with an even component, parts of a byte,
  // and reads of 32 bits.
  const BITS = [[8, 8, 8], [2, 1, 1], [2, 1, 2], [1, 1, 1], [3, 1, 1], [4, 12, 12], [8, 32, 8], [8, 32, 32], [2, 5, 3], [8, 16, 16], [7, 3, 5]];
  let seed = 20261125;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const datas = (n) => [Buffer.alloc(n), Buffer.alloc(n, 0xff), Buffer.from(Array.from({ length: n }, () => (next() < 0.7 ? 0 : Math.floor(next() * 256))))];
  let [cases, read, within, exact] = [0, 0, 0, 0];
  const endless = { lattice: 0, patch: 0 };
  for (const type of [4, 5, 6, 7]) {
    for (const [flag, coordinate, component] of BITS) {
      for (const space of ['DeviceGray', 'DeviceRGB']) {
        for (const n of [1, 13, 37]) {
          for (const data of datas(n)) {
            for (const filtered of [false, true]) {
              cases++;
              const what = `type ${type}, bits ${flag}, ${coordinate} and ${component}, ${space}, ${n} bytes of ${data[0]} first${filtered ? ', under a Flate layer' : ''}`;
              const own = await d.pdfjsMesh({ type, flag, coordinate, component, space, data, filtered });
              const bytes = filtered ? zlib.deflateSync(data) : data;
              const entries = { ShadingType: type, ColorSpace: space, BitsPerFlag: flag, BitsPerCoordinate: coordinate, BitsPerComponent: component, ...(filtered ? { Filter: 'FlateDecode' } : {}) };
              const counted = await pageCapPoints(entries, bytes, Math.max(bytes.length, n));
              if (counted === null) {
                if (own.endless) endless[type === 5 ? 'lattice' : 'patch']++;
                continue;
              }
              read++;
              assert.ok(!own.endless, `pdf.js reads without end a mesh the page cap reads: ${what}`);
              if (own.points === undefined) continue;
              within++;
              assert.ok(own.points <= counted, `pdf.js makes ${own.points} points and the page cap counts ${counted}: ${what}`);
              if (own.points === counted) exact++;
            }
          }
        }
      }
    }
  }
  t.diagnostic(`${cases} meshes: ${read} read by the page cap, ${within} of them made by pdf.js, ${exact} at exactly the points counted, and pdf.js read ${endless.lattice} lattices and ${endless.patch} patch meshes without end, each refused`);
  assert.equal(cases, 1584);
  assert.ok(within > 300, `${within} meshes that both read`);
  assert.ok(exact > 20, `${exact} meshes counted at exactly the points pdf.js makes`);
  assert.ok(endless.lattice > 0, 'pdf.js reads a lattice of 32 bits a read without end');
  assert.ok(endless.patch > 0, 'pdf.js reads a patch mesh of a flag of 2 bits and an odd component without end');
});

// What content.operators reads of bytes, in the words of d.pdfjsContent:
// each operator by the word named gives it, where each inline image's data
// starts and ends, whether it says of any that pdf.js reads it without
// end, and whether it says that an operand holds a BI pdf.js makes an
// image of (nested).
function ownContent(bytes, named) {
  const out = { ops: [], images: [], endless: false, nested: false };
  const counts = { shown: 0, nested: false };
  for (const { op, data } of content.operators(bytes, counts)) {
    out.ops.push(named(op));
    if (!data) continue;
    out.images.push([data.start, data.end]);
    if (data.endless) out.endless = true;
  }
  out.nested = counts.nested;
  return out;
}

// Asserts that content.operators reads bytes as pdf.js's own parser does:
// the same operators and the same inline images, each with its data at the
// same bytes. Where pdf.js throws, or reads an image without end, it has
// read only part of the stream, and content.operators, which reads on,
// must hold all of that part first. Gives how pdf.js's read ended, or
// 'nested' where content.operators says an operand holds a BI that pdf.js
// makes an image of: it reads such a stream another way than pdf.js, and
// the page cap refuses it.
async function readsAsPdfjs(bytes, what) {
  const theirs = await d.pdfjsContent(bytes);
  const own = ownContent(bytes, theirs.named);
  if (own.nested) return 'nested';
  const ended = theirs.endless ? 'endless' : theirs.threw ? 'threw' : 'read';
  if (ended === 'read') {
    assert.deepEqual(own.ops, theirs.ops, `the operators of ${what}`);
    assert.equal(own.images.length, theirs.images.length, `how many inline images ${what} holds`);
    assert.ok(!own.endless, `pdf.js reads ${what} to its end`);
  } else {
    assert.deepEqual(own.ops.slice(0, theirs.ops.length), theirs.ops, `the operators pdf.js gave of ${what}`);
    assert.ok(own.images.length >= theirs.images.length, `${own.images.length} inline images of ${what}, and pdf.js made ${theirs.images.length}`);
  }
  if (theirs.endless) assert.ok(own.endless, `pdf.js reads ${what} without end`);
  theirs.images.forEach((image, i) => {
    if (image) assert.deepEqual(own.images[i], image, `where the data of image ${i + 1} of ${what} starts and ends`);
  });
  return ended;
}

const latin = (text) => Buffer.from(text, 'latin1');
// A content stream of one inline image: its dictionary, its data, and what
// follows the data.
const inline = (dict, data, after = '\nEI Q\n', id = ' ID ') => Buffer.concat([latin(`q BI ${dict}${id}`), Buffer.isBuffer(data) ? data : latin(data), latin(after)]);
const GRAY = '/W 2 /H 2 /CS /G /BPC 8';
// A baseline frame of one component between an SOI and an EOI, and the same
// after an APP0 segment whose payload holds the bytes of an EOI.
const FRAME = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 8, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9]);
const FRAME_AFTER_EOI = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 6, 0xff, 0xd9, 0x20, 0x20]), FRAME.subarray(2)]);
const DEFLATED = zlib.deflateSync(Buffer.alloc(64, 7));

test("build issue 139: content.operators ends each inline image where pdf.js's own parser ends it, and reads the same operators after it: at its filter's end marker and the EI after that, at the EI pdf.js takes where the image has no such filter or no marker, whatever size its dictionary gives, and with the byte after ID read again after the image", async () => {
  const shapes = {
    'no filter, 4 bytes as its dictionary says': inline(GRAY, 'abcd'),
    'no filter, a dictionary that sizes the data, which is "EI q"': inline('/W 4 /H 1 /CS /G /BPC 8', 'EI q'),
    'no filter, a dictionary that sizes the data, which holds an EI, q, a cm and a second image under /AHx': inline('/W 58 /H 1 /CS /G /BPC 8', ` EI q 1 0 0 1 0 0 cm BI ${GRAY} /F /AHx ID 61626364>\nEI Q `),
    'no filter, a dictionary that says 2 bytes more than there are': inline('/W 6 /H 1 /CS /G /BPC 8', 'abcd'),
    'no filter, a dictionary that says 2 bytes fewer': inline('/W 2 /H 1 /CS /G /BPC 8', 'abcd'),
    'no filter, no size': inline('', 'abcd'),
    'no filter, an EI before binary bytes in the data': inline('', Buffer.concat([latin('ab EI '), Buffer.from([0x80, 0x81, 0x82, 0x83, 0x84, 0x85]), latin('cd')])),
    'no filter, an EI before words pdf.js does not know': inline('', 'ab EI zz yy xx ww vv uu tt ss rr qq pp oo'),
    'no filter, an EI before five operators': inline('', 'ab EI q Q q Q q '),
    'no filter, an EI before an array, which pdf.js takes for no operand': inline('', 'ab EI [1 2] 0 d q '),
    'no filter, an EI before an operator with an operand too many and then one with its own': inline('', 'ab EI 5 Q 1 w '),
    'no filter, an EI before an operator with an operand too many and then a word pdf.js does not know': inline('', 'ab EI 5 Q zz 1 w '),
    'no filter, an EI before a name and gs': inline('', 'ab EI /N gs q '),
    'no filter, an EI before a string and Tj': inline('', 'ab EI (EI q) Tj q '),
    'no filter, an EI before three operands and sc': inline('', 'ab EI 1 0 0 sc q '),
    'no filter, an EI before five operands and sc': inline('', 'ab EI 1 0 0 1 0 sc xx yy '),
    'no filter, an EI before a brace': inline('', 'ab EI { q } Q q '),
    'no filter, an EI before the start of BMC alone': inline('', 'ab EI BM q Q q '),
    'no filter, an EI before BI': inline('', `ab EI BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'no filter, an EI before a NUL and an operator': inline('', 'ab EI \0q Q '),
    'no filter, an EI before two NULs': inline('', 'ab EI \0\0q Q '),
    'no filter, an EI and a tab': inline('', 'ab EI\tq Q q '),
    'no filter, an EI and a carriage return': inline('', 'ab EI\rq Q q '),
    'no filter, EEI in the data': inline('', 'ab EEI q Q q '),
    'no filter, EIEI in the data': inline('', 'ab EIEI q Q q '),
    'no filter, an operator that ends past the 75 bytes pdf.js reads after an EI': inline('', `ab EI ${'1 '.repeat(36)}0 scn q `),
    // An operator that takes any number of operands is content with the
    // most pdf.js lets it have and is none with one more, where a word
    // that pdf.js does not know follows it.
    'no filter, an EI before scn with its most operands, 33': inline('', `ab EI ${'1 '.repeat(33)}scn zz `),
    'no filter, an EI before scn with 34 operands': inline('', `ab EI ${'1 '.repeat(34)}scn zz `),
    'no filter, an EI before SCN with its most operands, 33': inline('', `ab EI ${'1 '.repeat(33)}SCN zz `),
    'no filter, an EI before SCN with 34 operands': inline('', `ab EI ${'1 '.repeat(34)}SCN zz `),
    'no filter, an EI before sc with its most operands, 4': inline('', 'ab EI 1 1 1 1 sc zz '),
    'no filter, an EI before sc with 5 operands': inline('', 'ab EI 1 1 1 1 1 sc zz '),
    'no filter, an EI before SC with its most operands, 4': inline('', 'ab EI 1 1 1 1 SC zz '),
    'no filter, an EI before SC with 5 operands': inline('', 'ab EI 1 1 1 1 1 SC zz '),
    'no filter, an EI before 14 printable bytes and one that is not': inline('', 'ab EI q Q q Q q Q q \x80 cd'),
    'no filter, an EI before 15 printable bytes and one that is not': inline('', 'ab EI q Q q Q q Q q Q\x80 cd'),
    'no filter, an EI before two operators and a control byte': inline('', 'ab EI q Q \x01 q cd'),
    '/F [/AHx /DCT], EIQ after its end marker, of which pdf.js passes the Q': inline(`${GRAY} /F [/AHx /DCT]`, '6162>', 'EIQ q \nEI Q '),
    'no filter, a brace and then w, which so has no operand':inline('', 'abcd', '\nEI } w Q\n'),
    'no filter, EI with no white space before it': inline('', 'abcd', 'EI Q\n'),
    'no filter, EI with a form feed before it, which pdf.js gives the data': inline('', 'abcd', '\fEI Q\n'),
    'no filter, EI at the end of the stream': inline('', 'abcd', '\nEI'),
    'no filter, EI and one white-space byte at the end of the stream': inline('', 'abcd', '\nEI\n'),
    'no filter, EIQ': inline('', 'abcd', '\nEIQ q\n'),
    'no filter, no EI': inline('', 'abcd', ' Q\n'),
    'no filter, no EI, and an EI before unknown words in the data': inline('', 'ab EI zz yy cd', ' Q\n'),
    'no data and no EI': inline('', '', ''),
    'no ID': latin(`q BI ${GRAY}`),
    '/F /Fl': inline(`${GRAY} /F /Fl`, DEFLATED),
    '/F /Fl, an EI and operators after the Flate data': inline(`${GRAY} /F /Fl`, Buffer.concat([DEFLATED, latin(' EI q Q q Q q ')])),
    '/F /DCT': inline(`${GRAY} /F /DCT`, FRAME),
    '/F /DCT, an EOI inside a segment': inline(`${GRAY} /F /DCT`, FRAME_AFTER_EOI),
    '/F /DCT, an EOI inside a segment and an EI before the frame': inline(`${GRAY} /F /DCT`, Buffer.concat([FRAME_AFTER_EOI.subarray(0, 10), latin(' EI q Q q '), FRAME.subarray(2)])),
    '/F /DCT, no EOI': inline(`${GRAY} /F /DCT`, FRAME.subarray(0, FRAME.length - 2)),
    '/F /DCT, EI q after the SOI and before the frame': inline(`${GRAY} /F /DCT`, Buffer.concat([FRAME.subarray(0, 2), latin(' EI q Q q Q q '), FRAME.subarray(2)])),
    '/F /DCT, EIQ after the EOI, of which pdf.js passes the Q': inline(`${GRAY} /F /DCT`, FRAME, `EIQ BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    '/F /DCT, EEI after the EOI': inline(`${GRAY} /F /DCT`, FRAME, ' EEI q EI Q q '),
    '/F /DCT, no EI after the EOI': inline(`${GRAY} /F /DCT`, FRAME, ' q Q q '),
    '/F /DCT, a segment whose length passes the end of the stream': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x7f, 0xff, 1, 2]), '\nEI Q q '),
    '/F /DCT, a marker with one byte after it at the end of the stream': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x45]), ''),
    '/F /DCT, a marker with a length of 1 and then an EOI': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 1, 0xff, 0xd9])),
    '/F /DCT, a fill byte before the EOI': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0x00, 0xff, 0xff, 0xd9])),
    '/F /DCT, the marker C8, which pdf.js takes no length after, before the EOI': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xc8, 0, 11, 0xff, 0xd9]), '\nEI Q q \xff\xd9\nEI Q '),
    '/F /DCT, an SOS segment whose payload holds an EOI': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 6, 0xff, 0xd9, 0x20, 0x20, 0xff, 0xd9])),
    '/F /DCT, the stream ends at a marker that has a length':inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xc0]), ''),
    '/F /DCT, the stream ends at a marker that has a length, after two fill bytes': inline(`${GRAY} /F /DCT`, Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xfe]), ''),
    '/F /A85': inline(`${GRAY} /F /A85`, '9jqo^~>'),
    '/F /A85, white space in its end marker': inline(`${GRAY} /F /A85`, '9jqo^~ \n>'),
    '/F /A85, a form feed in its end marker, which pdf.js takes for none': inline(`${GRAY} /F /A85`, '9jqo^~\f>', 'EIQ q \nEI Q '),
    '/F /A85, a tilde, white space and EI': inline(`${GRAY} /F /A85`, '9jqo^~ ', 'EI Q q '),
    '/F /A85, a tilde and EI with no white space between': inline(`${GRAY} /F /A85`, '9jqo^~', 'EI Q q EI Q '),
    '/F /A85, no end marker': inline(`${GRAY} /F /A85`, '9jqo^'),
    '/F /A85, EI q before its end marker': inline(`${GRAY} /F /A85`, '9j EI q Q q Q q qo^~>'),
    '/F /A85, EIQ after its end marker, of which pdf.js passes the Q': inline(`${GRAY} /F /A85`, '9jqo^~>', `EIQ BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    '/F /AHx': inline(`${GRAY} /F /AHx`, '61626364>'),
    '/F /AHx, no end marker': inline(`${GRAY} /F /AHx`, '61626364'),
    '/F /AHx, EI q before its end marker': inline(`${GRAY} /F /AHx`, '6162 EI q Q q Q q 6364>'),
    '/F /AHx, its end marker and no EI': inline(`${GRAY} /F /AHx`, '61626364>', ' q Q q '),
    '/F [/A85 /Fl]': inline(`${GRAY} /F [/A85 /Fl]`, '9jqo^~>'),
    '/F [/Fl /A85], a ~> in the data': inline(`${GRAY} /F [/Fl /A85]`, Buffer.concat([DEFLATED, latin('~>')])),
    '/F [/Fl /DCT]': inline(`${GRAY} /F [/Fl /DCT]`, DEFLATED),
    '/Filter /DCTDecode': inline(`${GRAY} /Filter /DCTDecode`, FRAME),
    '/Filter /ASCII85Decode': inline(`${GRAY} /Filter /ASCII85Decode`, '9jqo^~>', 'EIQ q '),
    '/Filter /ASCIIHexDecode': inline(`${GRAY} /Filter /ASCIIHexDecode`, '6162>', 'EIQ q '),
    '/F null and /Filter /AHx, of which pdf.js takes the null': inline(`${GRAY} /F null /Filter /AHx`, '6162>', 'EIQ q \nEI Q '),
    '/F /LZW': inline(`${GRAY} /F /LZW`, Buffer.from([0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01])),
    '/F /RL': inline(`${GRAY} /F /RL`, Buffer.from([3, 0x61, 0x62, 0x63, 0x64, 0x80])),
    'two images, the first with no filter': Buffer.concat([inline(GRAY, 'abcd'), inline(`${GRAY} /F /AHx`, '61626364>')]),
    'ID then B, and after the EI an I and the dictionary of a second image': inline(`${GRAY} /F /AHx`, '61>', `EI I /W 4 /H 4 /CS /G /BPC 8 /F /AHx ID 6162>\nEI Q\n`, ' IDB'),
    'ID then q': inline(`${GRAY} /F /AHx`, '61>', '\nEI \nQ\n', ' IDq'),
    'ID then q, and after the EI a Q with no white space before it': inline(`${GRAY} /F /AHx`, '61>', '\nEI Q\n', ' IDq'),
    'ID then the start of a string': inline(`${GRAY} /F /AHx`, '61>', '\nEI q Q q ) Q\n', ' ID('),
    'ID then the start of a comment': inline(`${GRAY} /F /AHx`, '61>', '\nEI q Q q\nQ\n', ' ID%'),
    'ID then the start of a name': inline(`${GRAY} /F /AHx`, '61>', '\nEI N gs Q\n', ' ID/'),
    'ID then a digit': inline(`${GRAY} /F /AHx`, '61>', '\nEI 5 w Q\n', ' ID1'),
    'ID then the start of a word of 300 bytes': inline(`${GRAY} /F /AHx`, '61>', `\nEI ${'1 '.repeat(150)}w Q\n`, ' ID1'),
    'ID then the start of a string of 600 bytes': inline(`${GRAY} /F /AHx`, '61>', `\nEI ${'q '.repeat(300)}) Tj Q\n`, ' ID('),
    'ID then a byte that is no ASCII character': inline(`${GRAY} /F /AHx`, '61>', '\nEI Q\n', ' ID\x80'),
    'ID then a NUL': inline(`${GRAY} /F /AHx`, '61>', '\nEI Q\n', ' ID\0'),
    'ID at the end of the stream': latin(`q BI ${GRAY} ID`),
    'a dictionary with a key that is no name, a dictionary as a value and a BI where a key would be, and then an image': latin(`<< 5 /A << /B 1 >> BI /C 2 >> q BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'a dictionary whose value is its closing bracket, a BI where a key would be, and then an image': latin(`<< /A >> BI /C 2 >> q BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'a dictionary whose value is a brace, and then an EI, a Q and an image': latin(`<< /N } >> EIQ q BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'a dictionary 40 deep with the closing bracket of an array in it, and then an image': latin(`${'<< /A '.repeat(40)}1 ] BI /C 2${' >>'.repeat(40)} q BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'an array 200 deep with a dictionary in it, and then an image': latin(`${'['.repeat(200)} << /A [ ] /B 1 >> ${']'.repeat(200)} 0 d BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'an array 40 deep with the closing bracket of a dictionary in it, and then an image': latin(`${'['.repeat(40)} >> (BI) ${']'.repeat(40)} 0 d BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    // Past the depth the lexer builds, a closing bracket of the other kind,
    // or one where a dictionary's value would be, closes nothing. So after
    // one closing bracket fewer than were opened the q is still inside the
    // outermost array, or where a key of the outermost dictionary would be,
    // and is no operator.
    'an array 40 deep with the closing bracket of a dictionary in it, 39 closed, and then a q inside the outermost': latin(`${'['.repeat(40)} >> ${']'.repeat(39)} q ] 0 d BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'a dictionary 40 deep with the closing bracket of an array where a key would be, 39 closed, and then a q where a key of the outermost would be': latin(`${'<< /A '.repeat(40)}1 ] ${'>> '.repeat(39)}q /C 2 >> 0 w BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
    'a dictionary 40 deep whose innermost value is its closing bracket, 39 closed, and then a q where a key of the outermost would be': latin(`${'<< /A '.repeat(40)}>> ${'>> '.repeat(39)}q /C 2 >> 0 w BI ${GRAY} /F /AHx ID 6162>\nEI Q `),
  };
  const ended = { read: 0, threw: 0, endless: 0, nested: 0 };
  for (const [what, bytes] of Object.entries(shapes)) {
    const how = await readsAsPdfjs(bytes, what);
    assert.notEqual(how, 'nested', `${what} holds no BI where pdf.js makes an image of one in an operand`);
    ended[how]++;
  }
  assert.equal(ended.endless, 2, 'pdf.js reads two of the shapes without end');
  assert.ok(ended.read >= 70, `pdf.js read ${ended.read} of the shapes to the end`);
  // pdf.js makes an image of a BI in an array, where a dictionary's value
  // starts, and where the value of an inline image's own dictionary starts,
  // however deep, and content.operators says so of each.
  const nested = {
    'an array': `[ BI ${GRAY} ID ab\nEI ] 0 d`,
    'an array in an array 40 deep': `${'['.repeat(40)} BI ${GRAY} ID ab\nEI ${']'.repeat(40)} 0 d`,
    'a dictionary': `/P << /K BI ${GRAY} ID ab\nEI >> DP`,
    'a dictionary in a dictionary 40 deep': `/P ${'<< /A '.repeat(40)}BI ${GRAY} ID ab\nEI ${' >>'.repeat(40)} DP`,
    "an inline image's own dictionary": `BI /W BI ${GRAY} ID ab\nEI /H 2 ID cd\nEI`,
  };
  for (const [where, text] of Object.entries(nested)) {
    const theirs = await d.pdfjsContent(latin(`q ${text} Q `));
    assert.ok(theirs.images.length > 0, `pdf.js makes an image of a BI in ${where}`);
    assert.ok(ownContent(latin(`q ${text} Q `), theirs.named).nested, `a BI in ${where}`);
  }
});

// Whether content.operators says of each inline image of bytes that its
// dictionary holds a reference, or that it passed a value of it over.
const ownReferred = (bytes) => [...content.operators(bytes)].filter(({ op, data }) => op === 'EI' && data).map(({ data }) => data.referred || data.cut);

test("build issue 139: content.operators says that an inline image's dictionary holds a reference wherever pdf.js's own parser makes one in it, in hand-made dictionaries and in 5,000 seeded ones, and in an array it says so nowhere else", async (t) => {
  const image = (dict) => latin(`q BI ${dict} ID ab\nEI Q `);
  // Each with whether pdf.js makes a reference in it.
  const made = {
    [`${GRAY} /F 9 0 R`]: true,
    [`/F 9 0 R ${GRAY}`]: true,
    [`${GRAY} /F [9 0 R]`]: true,
    [`${GRAY} /F [/Fl 9 0 R /AHx]`]: true,
    [`${GRAY} /DP << /K 9 0 R >>`]: true,
    [`${GRAY} /DP [<< /K [[9 0 R]] >>]`]: true,
    [`${GRAY} /K -9 0 R`]: true,
    [`${GRAY} /K 9. 0 R`]: true,
    [`${GRAY} /K 9.0 +0 R`]: true,
    [`${GRAY} /K [1 2 3 R]`]: true,
    [`${GRAY} /K 9%\n0%\nR`]: true,
    [`${GRAY} /K ${'['.repeat(40)}9 0 R${']'.repeat(40)}`]: true,
    [GRAY]: false,
    [`${GRAY} /K [R]`]: false,
    [`${GRAY} /K [9 R]`]: false,
    [`${GRAY} /K [9.5 0 R]`]: false,
    [`${GRAY} /K [9 0.5 R]`]: false,
    [`${GRAY} /K [9 0 /R]`]: false,
    [`${GRAY} /K [9 0 (R)]`]: false,
    [`${GRAY} /K [9 0 RG]`]: false,
    [`${GRAY} /K [9 0 null R]`]: false,
    [`${GRAY} /K [9 [0] R]`]: false,
    [`${GRAY} /K [[9 0] R]`]: false,
    [`${GRAY} /K [9 0] /J [R]`]: false,
    [`${GRAY} /DP << /K 9 /J 0 R >>`]: false,
  };
  const theyMake = async (bytes) => (await d.pdfjsReferred(bytes)).made > 0;
  for (const [dict, refers] of Object.entries(made)) {
    assert.equal(await theyMake(image(dict)), refers, `pdf.js, of ${dict}`);
    assert.deepEqual(ownReferred(image(dict)), [refers], dict);
  }
  // pdf.js makes no reference of three that stand where a dictionary's
  // keys do, and content.operators takes them for one all the same.
  const asKeys = image(`${GRAY} /DP << /K /N 9 0 R >>`);
  assert.equal(await theyMake(asKeys), false);
  assert.deepEqual(ownReferred(asKeys), [true]);

  // A seeded generator, so each run reads the same dictionaries.
  let seed = 59;
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const pick = (from) => from[random(from.length)];
  const BRACKETS = ['[', '[', '] ', '] ', '<< ', '>> '];
  const FLAT = ['0 ', '0 ', '0 ', '7 ', '7 ', '7 ', '9', '12 ', '12 ', '-3 ', '2. ', '+0 ', '65535 ', '1.5 ', '.5 ', 'R ', 'R ', 'R ', 'R ', 'R\n', 'R', 'RG ', 'r ', '/N ', '/R ', 'null ', 'true ', '(R) ', '<52> ', '%R\n'];
  const tokens = (from, most) => Array.from({ length: random(most + 1) }, () => pick(from)).join('');
  const found = { both: 0, neither: 0, ownAlone: 0, threw: 0, arrays: 0 };
  for (let i = 0; i < 5000; i++) {
    // Half of the dictionaries hold one array for a value and no
    // dictionary, where the two must say the same.
    const flat = i % 2 === 0;
    const dict = flat ? `/K [${tokens(FLAT, 12)}] /J ${i}` : `/K ${i} /J ${tokens([...FLAT, ...BRACKETS], 12)}`;
    const bytes = image(dict);
    const theirs = await d.pdfjsReferred(bytes);
    const own = ownReferred(bytes);
    assert.equal(own.length, 1, `one image of ${JSON.stringify(dict)}`);
    if (theirs.made) assert.equal(own[0], true, `pdf.js makes a reference in ${JSON.stringify(dict)}`);
    if (flat) {
      assert.ok(!theirs.threw, `pdf.js reads the array of ${JSON.stringify(dict)} to its end`);
      assert.equal(own[0], theirs.made > 0, `the array of ${JSON.stringify(dict)}`);
      if (own[0]) found.arrays++;
    }
    if (theirs.threw) found.threw++;
    found[theirs.made ? 'both' : own[0] ? 'ownAlone' : 'neither']++;
  }
  t.diagnostic(`pdf.js made a reference in ${found.both} of the dictionaries, ${found.arrays} of them in an array alone, and none in ${found.neither + found.ownAlone}, of which content.operators took ${found.ownAlone} to hold one or passed a value of over. pdf.js threw in ${found.threw}`);
  assert.ok(found.both > 250, `pdf.js made a reference in ${found.both} of the dictionaries`);
  assert.ok(found.arrays > 150, `pdf.js made a reference in the array of ${found.arrays} of the dictionaries`);
  assert.ok(found.neither > 1000, `pdf.js made no reference in ${found.neither} of the dictionaries that content.operators says hold none`);
});

test("build issue 139: of 20,000 seeded content streams of inline images, content.operators reads each as pdf.js's own parserreads it to its end, holds first what pdf.js read of each that pdf.js stops in, and says of each image pdf.js reads without end that it does", async (t) => {
  // A seeded generator, so each run reads the same streams.
  let seed = 139;
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const pick = (from) => from[random(from.length)];
  const DICTS = ['', `${GRAY} `, '/W 3 /H 1 /CS /G /BPC 8 ', '/W 9 /H 1 /IM true ', '/W 1 /H 1 /CS /RGB /BPC 8 '];
  const FILTERS = ['', '', '', '/F /DCT ', '/F /A85 ', '/F /AHx ', '/F /Fl ', '/F [/AHx /DCT] ', '/Filter /DCTDecode ', '/F null /Filter /A85 '];
  const IDS = ['ID ', 'ID ', 'ID ', 'ID\n', 'ID', 'IDB', 'IDq', 'ID(', 'ID%', 'ID/', 'ID1', 'ID\0', 'ID\x80', 'ID<', 'ID['];
  const PARTS = ['EI', 'EI', 'EI ', 'EI\n', ' EI ', '\nEI ', 'EIQ', 'EEI', ' ', ' ', '\n', '\r', '\t', '\f', '\0', 'q ', 'Q ', 'q', 'Q', '1 ', '0 0 m ', '/N ', 'gs ', '(s) ', '<41> ', 'Tj ', '[', '] ', '<< ', '>> ', '~', '>', '~>', '~ >', 'E', 'I', 'I ', 'B', 'x', 'ab', '\x80', '\xff', '\xff\xd9', '\xff\xd8', '\xff\xc0', '\xff\xe0', '\xff\xfe', '\0\x05', '\0\x02', 'cm ', 'sc ', 'scn ', 'true ', 'null ', '% c\n', '{', '}', '+', '-', '.', 'BM', 'fa', 'w ', 'BI ', '/F /AHx ', '/F /DCT ', 'ID ', 'ID'];
  const parts = (most) => Array.from({ length: random(most + 1) }, () => pick(PARTS)).join('');
  const ended = { read: 0, threw: 0, endless: 0, nested: 0 };
  for (let i = 0; i < 20000; i++) {
    let text = parts(2);
    // Each image's dictionary holds a number of its own, so pdf.js gives
    // few of them from its cache.
    for (let image = 0, images = 1 + random(3); image < images; image++) text += `BI /K ${i * 4 + image} ${pick(DICTS)}${pick(FILTERS)}${pick(IDS)}${parts(12)}${pick(['', '', '\nEI ', ' EI\n', 'EI'])}${parts(4)}`;
    ended[await readsAsPdfjs(latin(text), `stream ${i}, ${JSON.stringify(text)}`)]++;
  }
  t.diagnostic(`pdf.js read ${ended.read} of the streams to the end, threw in ${ended.threw} and read ${ended.endless} without end, and ${ended.nested} hold a BI in an operand`);
  assert.ok(ended.read > 10000, `pdf.js read ${ended.read} of the streams to the end`);
  assert.ok(ended.threw > 1000, `pdf.js threw in ${ended.threw} of the streams`);
  assert.ok(ended.endless > 20, `pdf.js read ${ended.endless} of the streams without end`);
  assert.ok(ended.nested > 200, `${ended.nested} of the streams hold a BI in an operand`);
});
