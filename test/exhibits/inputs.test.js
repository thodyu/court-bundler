'use strict';

// loadPdf, the one reader the bundle builder (through loadSource), the check
// report and the exhibit set share, on page trees that make pdf-lib throw a raw
// error when a later call climbs them (build issue 135). pdf-lib recurses once for each
// level of /Kids in its page count and once for each node of a page's /Parent
// chain in its reads of /Resources, rotation and size. Each broken shape is
// refused with the words for a file that cannot be read, before the file's
// inspect runs, and a page tree a real producer writes keeps its verdict. Build issue 149's
// tests, below the build issue 135 ones, add a /Rotate that frame.js has no map for, a chain
// of references that pdf-lib's copier cannot follow and a /Kids that is no array.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFContext, PDFDocument } = require('pdf-lib');
const { MOST_NESTED } = require('../../engine/check/decode-cap');
const { loadPdf, MOST_COPY_DEPTH } = require('../../engine/exhibits/inputs');
const { loadSource } = require('../../engine/bundle/documents');
const { mergeDocuments } = require('../../engine/bundle/output');
const { frame } = require('../../engine/bundle/frame');
const { Refusal } = require('../../engine/exhibits/refusal');
const { FIXTURES } = require('../../fixtures/lib/registry');
const { skipFor, tempDir, generate } = require('../fixtures/helpers');
const bundleTests = require('../bundle/helpers');
const exhibitTests = require('./helpers');

// A PDF of the objects given, numbered from 1, with a cross-reference table that
// states where each starts.
function pdfOfObjects(objects) {
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = [];
  let at = parts[0].length;
  objects.forEach((o, i) => {
    offsets.push(at);
    const part = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    parts.push(part);
    at += part.length;
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}

const CATALOG = '<< /Type /Catalog /Pages 2 0 R >>';
const ROOT = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
const NO_RESOURCES = '<< >>';
const pageOf = (keys) => `<< /Type /Page /MediaBox [0 0 10 10] ${keys} >>`;

// A page tree `depth` nodes deep: the root, object 2, holds a node that holds a
// node, down to the last, which holds the one page, so the page's /Parent chain
// is `depth` nodes long. The page holds its own /Resources, which pdf-lib still
// climbs past.
function nested(depth) {
  const nodes = Array.from({ length: depth }, (_, k) => `<< /Type /Pages ${k > 0 ? `/Parent ${k + 1} 0 R ` : ''}/Kids [${k + 3} 0 R] /Count 1 >>`);
  return pdfOfObjects([CATALOG, ...nodes, pageOf(`/Parent ${depth + 1} 0 R /Resources ${NO_RESOURCES}`)]);
}

// A page in the root's /Kids whose /Parent names a chain of `length` page tree
// nodes that are in no /Kids, each through the one before it, with the keys
// `top` on the last.
function chain(length, top = `/Resources ${NO_RESOURCES}`) {
  const nodes = Array.from({ length }, (_, k) => `<< /Type /Pages ${k + 1 < length ? `/Parent ${k + 5} 0 R` : top} >>`);
  return pdfOfObjects([CATALOG, ROOT, pageOf('/Parent 4 0 R'), ...nodes]);
}

// A page in the root's /Kids with the keys given, and objects from number 4 on.
const onePage = (keys, ...objects) => pdfOfObjects([CATALOG, ROOT, pageOf(keys), ...objects]);
// The same where the root holds the keys given and the page names it.
const underRoot = (rootKeys, pageKeys = '/Parent 2 0 R', ...objects) => pdfOfObjects([CATALOG, `<< /Type /Pages /Kids [3 0 R] /Count 1 ${rootKeys} >>`, pageOf(pageKeys), ...objects]);

const FILE = '/matter/odd.pdf';
const WORDS = 'odd.pdf cannot be read as a PDF';

const refusedAs = (e) => {
  assert.equal(e.name, 'Refusal');
  assert.equal(e.code, 'unreadable');
  assert.equal(e.message, WORDS);
  assert.equal(e.file, FILE);
  return true;
};

// Asserts that both loadSource, which the bundle builder calls, and loadPdf
// refuse `bytes` with the words for a file that cannot be read, and that
// loadPdf does so before it calls the inspect it is given.
async function assertRefused(bytes, what) {
  await assert.rejects(loadSource(bytes, FILE), refusedAs, `${what}, through loadSource`);
  let inspected = 0;
  await assert.rejects(loadPdf(bytes, FILE, async () => inspected++), refusedAs, `${what}, through loadPdf`);
  assert.equal(inspected, 0, `${what}: inspect ran`);
}

// Asserts that both read `bytes` as one page.
async function assertRead(bytes, what) {
  assert.equal((await loadSource(bytes, FILE)).pageCount, 1, `${what}, through loadSource`);
  assert.equal((await loadPdf(bytes, FILE)).pageCount, 1, `${what}, through loadPdf`);
}

test('build issue 135: a /Kids tree 8,000 deep is refused with the words for a file that cannot be read, and not as the RangeError pdf-lib throws', async () => {
  await assertRefused(nested(8000), 'a /Kids tree 8,000 deep');
});

test('build issue 135: a page whose /Parent chain is 20,000 nodes long, in no /Kids, is refused with the words for a file that cannot be read', async () => {
  await assertRefused(chain(20000), 'a /Parent chain 20,000 long');
});

test('build issue 135: a /Parent chain of MOST_NESTED nodes is read and one of MOST_NESTED plus one is refused, in the page tree and outside it', async () => {
  await assertRead(nested(MOST_NESTED), `a /Kids tree ${MOST_NESTED} deep`);
  await assertRead(chain(MOST_NESTED), `a /Parent chain ${MOST_NESTED} long`);
  await assertRefused(nested(MOST_NESTED + 1), `a /Kids tree ${MOST_NESTED + 1} deep`);
  await assertRefused(chain(MOST_NESTED + 1), `a /Parent chain ${MOST_NESTED + 1} long`);
});

test('build issue 135: a page whose /Parent is a number, written there or by a reference, is refused with the words for a file that cannot be read', async () => {
  await assertRefused(onePage('/Parent 7 /Resources << >>'), 'a /Parent written as a number');
  await assertRefused(onePage('/Parent 4 0 R /Resources << >>', '7'), 'a /Parent that is a reference to a number');
  await assertRefused(underRoot('/Parent 7'), 'a root whose /Parent is a number');
});

test('build issue 135: a page whose /Parent names no page tree node is refused with the words for a file that cannot be read', async () => {
  const resources = '/Resources << >>';
  await assertRefused(onePage(`/Parent << /Type /Font >> ${resources}`), 'a /Parent written as a dictionary that is no page tree node');
  await assertRefused(onePage(`/Parent 4 0 R ${resources}`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'), 'a /Parent that is a font');
  await assertRefused(onePage(`/Parent 4 0 R ${resources}`, '<< >>'), 'a /Parent that is a dictionary with no /Type');
  await assertRefused(onePage(`/Parent 4 0 R ${resources}`, '[1 2 3]'), 'a /Parent that is an array');
  await assertRefused(onePage(`/Parent 4 0 R ${resources}`, pageOf(resources)), 'a /Parent that is a page');
  await assertRefused(underRoot('/Parent 4 0 R', undefined, '<< /Type /Font >>'), 'a root whose /Parent is a font');
});

test('build issue 135: a page whose /Resources, its own or inherited, is a number or another object that is no dictionary is refused with the words for a file that cannot be read', async () => {
  await assertRefused(underRoot('', '/Parent 2 0 R /Resources 7'), 'a /Resources written as a number');
  await assertRefused(underRoot('', '/Parent 2 0 R /Resources 4 0 R', '7'), 'a /Resources that is a reference to a number');
  await assertRefused(underRoot('', '/Parent 2 0 R /Resources [1 2]'), 'a /Resources that is an array');
  await assertRefused(underRoot('', '/Parent 2 0 R /Resources (text)'), 'a /Resources that is a string');
  await assertRefused(underRoot('/Resources 7'), 'a /Resources of the root that is a number');
  await assertRefused(underRoot('/Resources 4 0 R', '/Parent 2 0 R', '7'), 'a /Resources of the root that is a reference to a number');
  await assertRefused(underRoot('/Resources 7', '/Parent 2 0 R /Resources null'), 'a page with a null /Resources under a root whose is a number');
  await assertRefused(underRoot('/Resources << >>', '/Parent 2 0 R /Resources 7'), 'a /Resources of the page that is a number, under a root whose is a dictionary');
  await assertRefused(chain(3, '/Resources 7'), 'a /Resources that is a number on the last node of a chain');
});

// A page of the keys given under a root of the keys given, and objects from
// number 4 on. Neither holds a /MediaBox, a /CropBox or a /Rotate unless the keys
// give it.
const bare = (rootKeys, pageKeys, ...objects) => pdfOfObjects([CATALOG, `<< /Type /Pages /Kids [3 0 R] /Count 1 ${rootKeys} >>`, `<< /Type /Page /Parent 2 0 R ${pageKeys} >>`, ...objects]);
const SQUARE = '[0 0 10 10]';

// Each way to write a box [value, the object 4 it names, if any]: the values
// pdf-lib reads as a rectangle, and the values it throws on.
const RECTANGLES = [
  ['an array of 4 numbers', SQUARE],
  ['reals', '[0 0 10.5 10.5]'],
  ['a reversed one', '[10 10 0 0]'],
  ['a negative one', '[-5 -5 10 10]'],
  ['numbers by reference', '[0 0 10 4 0 R]', '10'],
  ['an array by reference', '4 0 R', SQUARE],
];
const NOT_RECTANGLES = [
  ['a number', '7'],
  ['a name', '/A'],
  ['a string', '(abc)'],
  ['a dictionary', '<< >>'],
  ['a reference to a number', '4 0 R', '7'],
  ['an empty array', '[]'],
  ['an array of 3', '[0 0 10]'],
  ['an array of 5', '[0 0 10 10 5]'],
  ['an array with a string in it', '[0 0 10 (a)]'],
  ['an array with a name in it', '[0 0 10 /A]'],
  ['an array with a null in it', '[0 0 10 null]'],
  ['an array with an array in it', '[0 0 10 [1]]'],
  ['an array with a reference to a string in it', '[0 0 10 4 0 R]', '(a)'],
  ['an array with a reference to nothing in it', '[0 0 10 99 0 R]'],
];
// What pdf-lib reads as no box at all.
const NO_BOX = [
  ['a null', 'null'],
  ['a reference to a null', '4 0 R', 'null'],
  ['a reference to nothing', '99 0 R'],
];

// A page in which `key` holds the value, written on the page and on the root
// above it. The root and the page hold a good /MediaBox otherwise.
const boxed = (key, [, value, object]) => {
  const objects = object === undefined ? [] : [object];
  const media = key === 'MediaBox' ? '' : `/MediaBox ${SQUARE}`;
  return [
    ['on the page', bare(media, `/${key} ${value}`, ...objects)],
    ['on the root above it', bare(`${media} /${key} ${value}`, '', ...objects)],
  ];
};

test('build issue 135: a page whose /MediaBox, its own or inherited, is missing or is not an array of 4 numbers is refused with the words for a file that cannot be read', async () => {
  await assertRefused(bare('', ''), 'a page with no /MediaBox anywhere');
  for (const row of [...NOT_RECTANGLES, ...NO_BOX]) {
    for (const [where, bytes] of boxed('MediaBox', row)) await assertRefused(bytes, `a /MediaBox that is ${row[0]}, ${where}`);
  }
  await assertRefused(bare(`/MediaBox ${SQUARE}`, '/MediaBox 7'), 'a page whose own /MediaBox is a number, under a root whose is good');
  // Only a null written there is read as no entry, so that the page takes the
  // root's. A reference to a null or to nothing is the page's entry, and no array.
  await assertRefused(bare(`/MediaBox ${SQUARE}`, '/MediaBox 4 0 R', 'null'), 'a page whose own /MediaBox is a reference to a null, under a root whose is good');
  await assertRefused(bare(`/MediaBox ${SQUARE}`, '/MediaBox 99 0 R'), 'a page whose own /MediaBox is a reference to nothing, under a root whose is good');
});

test('build issue 135: a page whose /CropBox, its own or inherited, is not an array of 4 numbers is refused with the words for a file that cannot be read', async () => {
  for (const row of NOT_RECTANGLES) {
    for (const [where, bytes] of boxed('CropBox', row)) await assertRefused(bytes, `a /CropBox that is ${row[0]}, ${where}`);
  }
  await assertRefused(bare(`/MediaBox ${SQUARE} /CropBox ${SQUARE}`, '/CropBox 7'), 'a page whose own /CropBox is a number, under a root whose is good');
});

const ROTATIONS = [
  ['a string', '(a)'],
  ['a name', '/A'],
  ['an array', '[90]'],
  ['a dictionary', '<< >>'],
  ['a boolean', 'true'],
  ['a reference to a string', '4 0 R', '(a)'],
];

test('build issue 135: a page whose /Rotate, its own or inherited, is no number is refused with the words for a file that cannot be read', async () => {
  for (const row of ROTATIONS) {
    for (const [where, bytes] of boxed('Rotate', row)) await assertRefused(bytes, `a /Rotate that is ${row[0]}, ${where}`);
  }
  await assertRefused(bare(`/MediaBox ${SQUARE} /Rotate 90`, '/Rotate (a)'), 'a page whose own /Rotate is a string, under a root whose is a number');
});

test('build issue 135: a /MediaBox, /CropBox or /Rotate that pdf-lib reads is not refused, nor is a /CropBox or /Rotate it reads as none', async () => {
  for (const row of RECTANGLES) {
    for (const key of ['MediaBox', 'CropBox']) {
      for (const [where, bytes] of boxed(key, row)) await assertRead(bytes, `a /${key} that is ${row[0]}, ${where}`);
    }
  }
  for (const row of NO_BOX) {
    for (const [where, bytes] of boxed('CropBox', row)) await assertRead(bytes, `a /CropBox that is ${row[0]}, ${where}`);
    for (const [where, bytes] of boxed('Rotate', row)) await assertRead(bytes, `a /Rotate that is ${row[0]}, ${where}`);
  }
  await assertRead(bare(`/MediaBox ${SQUARE}`, '/MediaBox null'), "a page whose /MediaBox is a null, which takes the root's");
  for (const [label, value, object] of [['90', '90'], ['-90', '-90'], ['a reference to a number', '4 0 R', '90']]) {
    for (const [where, bytes] of boxed('Rotate', [label, value, object])) await assertRead(bytes, `a /Rotate of ${label}, ${where}`);
  }
  await assertRead(bare(`/MediaBox ${SQUARE} /CropBox 7 /Rotate (a)`, `/CropBox ${SQUARE} /Rotate 90`), 'a page whose own /CropBox and /Rotate are good, under a root whose are not');
  await assertRead(bare('/MediaBox 7', `/MediaBox ${SQUARE}`), 'a page whose own /MediaBox is good, under a root whose is a number');
});

test('build issue 135: a page whose /Parent chain leads round in a ring, or to the page tree node itself, is refused with the words for a file that cannot be read', async () => {
  await assertRefused(underRoot('/Parent 2 0 R'), 'a root whose /Parent is itself');
  await assertRefused(onePage('/Parent 4 0 R', '<< /Type /Pages /Parent 5 0 R >>', '<< /Type /Pages /Parent 4 0 R >>'), 'two nodes outside /Kids that name each other');
  await assertRefused(onePage('/Parent 4 0 R /Resources << >>', '<< /Type /Pages /Parent 4 0 R >>'), 'a node outside /Kids that names itself');
});

test('build issue 135: the climb is held to a few lookups of pdf-lib: a /Parent chain 20,000 long is refused after about MOST_NESTED of them, a ring after fewer, and pages that share a chain climb it once between them', async (t) => {
  const lookup = t.mock.method(PDFContext.prototype, 'lookup');
  const lookupsFor = async (bytes) => {
    lookup.mock.resetCalls();
    await assert.rejects(loadPdf(bytes, FILE), refusedAs);
    return lookup.mock.callCount();
  };
  assert.ok((await lookupsFor(chain(20000))) < 2 * MOST_NESTED, 'a chain 20,000 long');
  assert.ok((await lookupsFor(onePage('/Parent 4 0 R', '<< /Type /Pages /Parent 5 0 R >>', '<< /Type /Pages /Parent 4 0 R >>'))) < MOST_NESTED, 'a ring of two nodes');
  // 20 pages that name one chain of 200 nodes climb it once between them.
  const fan = (pages, top) => {
    const kids = Array.from({ length: pages }, (_, k) => `${k + 3} 0 R`).join(' ');
    const nodes = Array.from({ length: top }, (_, k) => `<< /Type /Pages ${k + 1 < top ? `/Parent ${pages + k + 4} 0 R` : `/Resources ${NO_RESOURCES}`} >>`);
    return pdfOfObjects([CATALOG, `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`, ...Array.from({ length: pages }, () => pageOf(`/Parent ${pages + 3} 0 R`)), ...nodes]);
  };
  lookup.mock.resetCalls();
  assert.equal((await loadPdf(fan(20, 200), FILE)).pageCount, 20);
  assert.ok(lookup.mock.callCount() < 5 * 200, 'pages that share a chain of 200');
});

// Two pages in the root's /Kids. The first, with the keys `firstKeys`, names a
// chain of `top` page tree nodes with `topResources` on the last. The second
// names `extra` nodes of its own, the first with the keys `extraKeys`, and the
// last of them names the first node of that chain.
function shared(top, extra, { topResources = `/Resources ${NO_RESOURCES}`, extraKeys = '', firstKeys = '' } = {}) {
  const topNodes = Array.from({ length: top }, (_, k) => `<< /Type /Pages ${k + 1 < top ? `/Parent ${k + 6} 0 R` : topResources} >>`);
  const extraNodes = Array.from({ length: extra }, (_, k) => `<< /Type /Pages ${k + 1 < extra ? `/Parent ${top + k + 6} 0 R` : '/Parent 5 0 R'} ${k === 0 ? extraKeys : ''} >>`);
  return pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', pageOf(`/Parent 5 0 R ${firstKeys}`), pageOf(`/Parent ${top + 5} 0 R`), ...topNodes, ...extraNodes]);
}

test('build issue 135: pages that share the nodes above them are each held to the whole chain and to the /Resources they meet first', async () => {
  const pages = async (bytes) => (await loadPdf(bytes, FILE)).pageCount;
  const refused = (bytes, what) => assert.rejects(loadPdf(bytes, FILE), refusedAs, what);
  assert.equal(await pages(shared(100, 100)), 2, 'two chains of 100 above one of 100 are 200 nodes');
  assert.equal(await pages(shared(MOST_NESTED - 5, 5)), 2, 'a second page whose chain is MOST_NESTED long');
  await refused(shared(MOST_NESTED - 5, 6), 'a second page whose chain is one over');
  await refused(shared(200, 100), 'a second page whose chain is 300 long, the first 200');
  await refused(shared(3, 2, { extraKeys: '/Resources 7' }), 'a second page whose nearest /Resources is a number, the first fine');
  assert.equal(await pages(shared(3, 2, { extraKeys: '/Resources << >>' })), 2, 'a second page whose nearest /Resources is a dictionary');
  // The first page holds a /Resources of its own, so it never meets the number
  // above the nodes both share, which the second page inherits.
  await refused(shared(3, 2, { topResources: '/Resources 7', firstKeys: '/Resources << >>' }), 'a second page that inherits a number the first page does not');
  assert.equal(await pages(shared(3, 2, { topResources: '/Resources 7', firstKeys: '/Resources << >>', extraKeys: '/Resources << >>' })), 2, 'a number above both pages that neither inherits');
});

test('build issue 135: a /Resources or a /Parent that pdf-lib reads as none is not refused, and a /Resources that is a dictionary is read where it is', async () => {
  await assertRead(onePage('/Parent null /Resources << >>'), 'a /Parent written as a null');
  await assertRead(onePage('/Parent 4 0 R /Resources << >>', 'null'), 'a /Parent that is a reference to a null');
  await assertRead(onePage('/Parent 99 0 R /Resources << >>'), 'a /Parent that is a reference to nothing');
  await assertRead(onePage('/Resources << >>'), 'a page with no /Parent');
  await assertRead(onePage('/Parent << /Type /Pages /Resources << >> >>'), 'a /Parent written as a page tree node');
  await assertRead(underRoot('', '/Parent 2 0 R /Resources null'), 'a /Resources written as a null, with none above');
  await assertRead(underRoot('', '/Parent 2 0 R /Resources 4 0 R', 'null'), 'a /Resources that is a reference to a null');
  await assertRead(underRoot('', '/Parent 2 0 R /Resources 99 0 R'), 'a /Resources that is a reference to nothing');
  await assertRead(underRoot('', '/Parent 2 0 R'), 'a page with no /Resources anywhere');
  await assertRead(underRoot('/Resources << /Font << >> >>'), 'a /Resources the page inherits');
  await assertRead(underRoot('/Resources 7', '/Parent 2 0 R /Resources << >>'), 'a /Resources of the page that is a dictionary, under a root whose is a number');
  await assertRead(underRoot('', '/Parent 2 0 R /Resources 4 0 R', '<< /Font << >> >>'), 'a /Resources that is a reference to a dictionary');
});

test('build issue 135: a tree of two levels whose pages share the nodes above them is read', async () => {
  // Two nodes under the root, each the /Parent of two pages: objects 2 root, 3 and
  // 4 nodes, 5 to 8 pages.
  const kids = (...n) => `/Kids [${n.map((k) => `${k} 0 R`).join(' ')}] /Count ${n.length}`;
  const bytes = pdfOfObjects([
    CATALOG,
    `<< /Type /Pages ${kids(3, 4)} /Count 4 /Resources ${NO_RESOURCES} >>`,
    `<< /Type /Pages /Parent 2 0 R ${kids(5, 6)} >>`,
    `<< /Type /Pages /Parent 2 0 R ${kids(7, 8)} >>`,
    ...[3, 3, 4, 4].map((p) => pageOf(`/Parent ${p} 0 R`)),
  ]);
  assert.equal((await loadSource(bytes, FILE)).pageCount, 4);
  assert.equal((await loadPdf(bytes, FILE)).pageCount, 4);
});

test('build issue 135: a page tree that pdf-lib itself writes is read', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 40; i++) doc.addPage([200, 200]);
  const bytes = Buffer.from(await doc.save());
  assert.equal((await loadPdf(bytes, FILE)).pageCount, 40);
});

test('build issue 135: any error from the page count but the one a page tree too deep for pdf-lib causes is thrown as itself and not refused', async (t) => {
  const bytes = nested(2);
  for (const error of [new Error('out of memory'), new RangeError('Invalid array length'), new TypeError('Maximum call stack size exceeded')]) {
    const mock = t.mock.method(PDFDocument.prototype, 'getPageCount', () => {
      throw error;
    });
    await assert.rejects(loadPdf(bytes, FILE), (e) => e === error, `${error.name}: ${error.message}`);
    mock.mock.restore();
  }
});

// Build issue 149: three files that loadPdf let through and that a later step threw a raw
// error on. A /Rotate that is a number and no multiple of 90, which frame.js has
// no map for (the TypeError in drawAt). A chain of references from a page deeper
// than pdf-lib's copier follows (the RangeError in copyPages, which mergeDocuments
// calls). A /Kids that is no array (the pdf-lib error in the page count). Each is
// refused with the words for a file that cannot be read, before inspect runs.

// The folded angle frame.js looks its map up by, and whether it has one.
const hasMap = async (bytes) => typeof frame((await PDFDocument.load(bytes, { updateMetadata: false })).getPage(0)).map === 'function';

const OFF_THE_QUARTERS = ['45', '90.5', '1', '360.5'];
const MEDIA_149 = `/MediaBox ${SQUARE}`;

test('build issue 149: a page whose /Rotate is 45 or 90.5 or 1 or 360.5 is refused written on the page or inherited from the node above it or reached by a reference', async () => {
  for (const value of OFF_THE_QUARTERS) {
    for (const row of [[value, value], [`a reference to ${value}`, '4 0 R', value]]) {
      for (const [where, bytes] of boxed('Rotate', row)) {
        // The refusal is warranted: frame() has no map for the page.
        assert.equal(await hasMap(bytes), false, `a /Rotate of ${row[0]}, ${where}: frame has a map`);
        await assertRefused(bytes, `a /Rotate of ${row[0]}, ${where}`);
      }
    }
  }
});

test('build issue 149: a page whose /Rotate is a multiple of 90 is read: 0 90 180 270 -90 360 -360 450 and 90.0', async () => {
  for (const value of ['0', '90', '180', '270', '-90', '360', '450', '90.0', '-360']) {
    for (const row of [[value, value], [`a reference to ${value}`, '4 0 R', value]]) {
      for (const [where, bytes] of boxed('Rotate', row)) {
        assert.equal(await hasMap(bytes), true, `a /Rotate of ${row[0]}, ${where}: frame has no map`);
        await assertRead(bytes, `a /Rotate of ${row[0]}, ${where}`);
      }
    }
  }
});

// What pdf-lib reads as no rotation is still read, as the build issue 135 test above holds it
// for the other guards: the page is read as unrotated.
test('build issue 149: a /Rotate that pdf-lib reads as none is read beside the guard for an angle with no map: a null and a reference to a null and to nothing', async () => {
  for (const row of NO_BOX) {
    for (const [where, bytes] of boxed('Rotate', row)) {
      assert.equal(await hasMap(bytes), true, `a /Rotate that is ${row[0]}, ${where}: frame has no map`);
      await assertRead(bytes, `a /Rotate that is ${row[0]}, ${where}`);
    }
  }
});

test('build issue 149: a page whose own /Rotate is a multiple of 90 is read under a node whose /Rotate is not and the other way round is refused', async () => {
  await assertRead(bare(`${MEDIA_149} /Rotate 45`, '/Rotate 90'), 'a page whose own /Rotate is 90, under a root whose is 45');
  await assertRefused(bare(`${MEDIA_149} /Rotate 90`, '/Rotate 45'), 'a page whose own /Rotate is 45, under a root whose is 90');
});

// The graph a copy follows, as the tests below make it. A page, object 3, names
// the first of `length` objects, from object 4, in the key given. Each names the
// next as `link` writes it, and the last is `last`. In the root's /Kids, so that
// loadPdf reads it as one page.
const DICT = (next) => `<< /N ${next} 0 R >>`;
const ARRAY = (next) => `[${next} 0 R]`;
const STREAM = (next) => `<< /Length 0 /N ${next} 0 R >>\nstream\n\nendstream`;
// The objects of such a chain, `length` of them from object number `first`.
const chainFrom = (length, first, link = DICT, last = '<< >>') => Array.from({ length }, (_, k) => (k + 1 < length ? link(first + k + 1, k) : last));
const reaching = (length, link = DICT, last = '<< >>', key = '/PieceInfo') => onePage(`${key} 4 0 R`, ...chainFrom(length, 4, link, last));

// Whether pdf-lib copies the file's pages to a document of its own, as the bundle
// builder and the exhibit set do.
async function copies(bytes) {
  await mergeDocuments(await PDFDocument.create(), [await PDFDocument.load(bytes, { updateMetadata: false })]);
}
const copyOverflows = (bytes) => assert.rejects(copies(bytes), (e) => e instanceof RangeError && e.message === 'Maximum call stack size exceeded');

test('build issue 149: a page whose /PieceInfo names the first of 20000 dictionaries each naming the next is refused and pdf-lib really overflows on it', async () => {
  await copyOverflows(reaching(20000));
  await assertRefused(reaching(20000), 'a chain of 20,000 dictionaries');
});

test('build issue 149: a chain of dictionaries from a page of MOST_COPY_DEPTH is read and copies and one of MOST_COPY_DEPTH plus one is refused', async () => {
  await assertRead(reaching(MOST_COPY_DEPTH), `a chain of ${MOST_COPY_DEPTH} dictionaries`);
  await copies(reaching(MOST_COPY_DEPTH));
  await assertRefused(reaching(MOST_COPY_DEPTH + 1), `a chain of ${MOST_COPY_DEPTH + 1} dictionaries`);
});

const CHAINS = [
  ['arrays', ARRAY, '[]'],
  ['streams through their dictionaries', STREAM, '<< /Length 0 >>\nstream\n\nendstream'],
  ['references that each name another reference', (next) => `${next} 0 R`, '<< >>'],
  ['dictionaries and arrays and streams in turn', (next, k) => [DICT, ARRAY, STREAM][k % 3](next), '<< >>'],
];
for (const [what, link, last] of CHAINS) {
  test(`build issue 149: a chain of ${what} from a page is measured as a chain of dictionaries is`, async () => {
    await assertRead(reaching(MOST_COPY_DEPTH, link, last), `a chain of ${MOST_COPY_DEPTH} ${what}`);
    await copies(reaching(MOST_COPY_DEPTH, link, last));
    await assertRefused(reaching(MOST_COPY_DEPTH + 1, link, last), `a chain of ${MOST_COPY_DEPTH + 1} ${what}`);
  });
}

// A page whose /Kids-tree entry, in the key given and no /Parent, names the root of
// a tree `levels` deep: each node's /Kids holds the next, and the last holds none.
function treeOf(levels, key = '/Tree') {
  const nodes = Array.from({ length: levels }, (_, k) => `<< /Type /Pages /Kids ${k + 1 < levels ? `[${k + 5} 0 R]` : '[]'} /Count 1 >>`);
  return onePage(`${key} 4 0 R`, ...nodes);
}

test('build issue 149: a page that names the root of a /Kids tree 5000 deep in an entry that is no /Parent is refused and pdf-lib really overflows on it', async () => {
  await copyOverflows(treeOf(5000));
  await assertRefused(treeOf(5000), 'a /Kids tree 5,000 deep in /Tree');
  await assertRefused(treeOf(5000, '/PieceInfo'), 'a /Kids tree 5,000 deep in /PieceInfo');
});

test('build issue 149: a /Kids tree from a page is measured by its nodes and their /Kids arrays: half MOST_COPY_DEPTH levels are read and one more is refused', async () => {
  // A node and its /Kids array are two objects the copy goes through.
  await assertRead(treeOf(MOST_COPY_DEPTH / 2), `a /Kids tree ${MOST_COPY_DEPTH / 2} deep`);
  await copies(treeOf(MOST_COPY_DEPTH / 2));
  await assertRefused(treeOf(MOST_COPY_DEPTH / 2 + 1), `a /Kids tree ${MOST_COPY_DEPTH / 2 + 1} deep`);
});

test('build issue 149: a chain of references is measured by the order pdf-lib copies in: a page that names each dictionary of a chain longer than MOST_COPY_DEPTH is refused', async () => {
  // Every dictionary is one step from the page, and the copy goes down the first
  // of them into the rest, as deep as the chain.
  const length = MOST_COPY_DEPTH + 1;
  const entries = Array.from({ length }, (_, k) => `/E${k} ${k + 4} 0 R`).join(' ');
  await assertRefused(onePage(entries, ...chainFrom(length, 4)), 'each dictionary of a chain named by the page');
});

test('build issue 149: a chain deep in direct arrays is measured by every array and dictionary the copy goes into not only by the references', async () => {
  // Each object holds its next inside 100 arrays written one in another, which the
  // scan allows, so it is 101 levels deep with the object, and two of them go 200
  // deep and eight of them 700. Eight references are far from the limit.
  const deep = (length) => reaching(length, (next) => `<< /N ${'['.repeat(100)}${next} 0 R${']'.repeat(100)} >>`);
  await assertRead(deep(2), 'two objects each 100 arrays deep');
  await assertRefused(deep(8), 'eight objects each 100 arrays deep');
});

test('build issue 149: what a page inherits is followed: a /Resources of a node above it that leads to a chain of MOST_COPY_DEPTH plus one is refused', async () => {
  const above = (length) => underRoot('/Resources 4 0 R', '/Parent 2 0 R', ...chainFrom(length, 4));
  await assertRead(above(MOST_COPY_DEPTH), `an inherited /Resources that leads to a chain of ${MOST_COPY_DEPTH}`);
  await assertRefused(above(MOST_COPY_DEPTH + 1), `an inherited /Resources that leads to a chain of ${MOST_COPY_DEPTH + 1}`);
});

// Pages in the root's /Kids, object 2, from object 3, each with the keys that
// `keys(k, first)` gives, k counted from 0 and first the number of the first object
// after the pages, and the objects from there on.
const pagesOf = (count, keys, ...objects) => pdfOfObjects([CATALOG, `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, k) => `${k + 3} 0 R`).join(' ')}] /Count ${count} >>`, ...Array.from({ length: count }, (_, k) => pageOf(`/Parent 2 0 R ${keys(k, count + 3)}`)), ...objects]);
const assertReadPages = async (bytes, count, what) => {
  assert.equal((await loadSource(bytes, FILE)).pageCount, count, `${what}, through loadSource`);
  assert.equal((await loadPdf(bytes, FILE)).pageCount, count, `${what}, through loadPdf`);
};

test('build issue 149: a page that names another page as a link does is read and a chain of pages that each name the next is held to the limit as any chain is', async () => {
  // The copy takes the named page without its /Parent, so the tree above it is not followed.
  await assertReadPages(pagesOf(2, (k) => (k === 0 ? '/Dest 4 0 R' : '')), 2, 'a page that names the page after it');
  const linked = (count) => pagesOf(count, (k) => (k + 1 < count ? `/Dest ${k + 4} 0 R` : ''));
  await assertReadPages(linked(MOST_COPY_DEPTH / 2), MOST_COPY_DEPTH / 2, 'half MOST_COPY_DEPTH pages that each name the next');
  // The last page of a chain holds a /MediaBox array, which is one level more, so a
  // chain of MOST_COPY_DEPTH pages is the longest that is read.
  await assertReadPages(linked(MOST_COPY_DEPTH), MOST_COPY_DEPTH, 'a chain of MOST_COPY_DEPTH pages that each name the next');
  await assertRefused(linked(MOST_COPY_DEPTH + 1), 'a chain of MOST_COPY_DEPTH plus one pages that each name the next');
});

// Pages as a hyperlinked document has them (build issue 149, review finding 1), each with real
// link annotations that hold the link to the next page in the way given: a /Dest
// array in the annotation, with a link to the previous page as well, or an /A
// action of /S /GoTo whose /D array names the page, with a link to the next page
// only. A link written so goes through four objects for each page (the page's
// /Annots array, the annotation, its /Dest array and the next page), or five with
// an action (the annotation, its action and the action's /D array).
const linkAnnot = (inner) => `<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] ${inner} >>`;
const DEST_LINKS = (count) => (k) => {
  const links = [];
  if (k + 1 < count) links.push(linkAnnot(`/Dest [${k + 4} 0 R /XYZ 0 0 0]`));
  if (k > 0) links.push(linkAnnot(`/Dest [${k + 2} 0 R /XYZ 0 0 0]`));
  return `/Annots [${links.join(' ')}]`;
};
const GOTO_LINKS = (count) => (k) => (k + 1 < count ? `/Annots [${linkAnnot(`/A << /S /GoTo /D [${k + 4} 0 R /XYZ 0 0 0] >>`)}]` : '');
const hyperlinked = (count, links) => pagesOf(count, links(count));

test('build issue 149: pages that each link to the next as a hyperlinked document does are read as far as the copy is safe and a chain past that is refused and really overflows', async () => {
  // A limit of 512 levels, four to each page of the first shape and five to each of
  // the second, and the last page's /MediaBox array one more.
  for (const [what, links, most] of [
    ['a /Dest array, with a link to the previous page too', DEST_LINKS, 128],
    ['a /GoTo action', GOTO_LINKS, 103],
  ]) {
    await assertReadPages(hyperlinked(most, links), most, `${most} pages linked by ${what}`);
    await copies(hyperlinked(most, links));
    await assertRefused(hyperlinked(most + 1, links), `${most + 1} pages linked by ${what}`);
  }
  // Far past it, pdf-lib's copy really overflows, which is what the refusal is for.
  await copyOverflows(hyperlinked(1500, DEST_LINKS));
  await assertRefused(hyperlinked(1500, DEST_LINKS), '1500 pages linked by /Dest arrays');
});

test('build issue 149: a page named by a page whose own /Parent chain leads round in a ring is refused since pdf-lib climbs it to copy the page', async () => {
  const ring = pdfOfObjects([CATALOG, ROOT, pageOf('/Parent 2 0 R /Dest 4 0 R'), pageOf('/Parent 5 0 R'), '<< /Type /Pages /Parent 6 0 R >>', '<< /Type /Pages /Parent 5 0 R >>']);
  await assertRefused(ring, 'a named page under two nodes that name each other');
});

test('build issue 149: a page named by a page is copied without its /Parent so a deep tree above it is not followed', async () => {
  // The root holds a first page and a chain of MOST_NESTED less 6 nodes, the last of
  // which holds a second page. The first names the second through a chain of
  // dictionaries, which with the page is a little over 300 deep. A walk that went up
  // from the second page by its /Parent would go up the chain of nodes, which is
  // 250 more, and one that does not stays at 300.
  const depth = MOST_NESTED - 6;
  const length = Math.ceil(MOST_COPY_DEPTH * 0.6);
  const nodes = Array.from({ length: depth }, (_, k) => `<< /Type /Pages /Parent ${k > 0 ? k + 3 : 2} 0 R /Kids ${k + 1 < depth ? `[${k + 5} 0 R]` : `[${depth + 4} 0 R]`} /Count 1 >>`);
  const first = pageOf(`/Parent 2 0 R /Extra ${depth + 5} 0 R`);
  const bytes = pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', first, ...nodes, pageOf(`/Parent ${depth + 3} 0 R`), ...chainFrom(length, depth + 5, DICT, DICT(depth + 4))]);
  await assertReadPages(bytes, 2, `a page that names a page under a deep tree through ${length} dictionaries`);
  await copies(bytes);
});

test('build issue 149: a page that names itself from deep in its own direct entries is read since the copier takes each dictionary and array once', async () => {
  // The page, object 3, holds 200 arrays one in another that end in a reference to
  // object 4, a dictionary that holds 200 more that end in a reference to the page.
  // The copier takes the page again by that reference and meets the same arrays,
  // which it has taken, so the walk is a little over 400 deep, and a walk that went
  // into them again would be 600 deep.
  const deep = 200;
  const arrays = (to) => `${'['.repeat(deep)}${to} 0 R${']'.repeat(deep)}`;
  const bytes = pdfOfObjects([CATALOG, ROOT, pageOf(`/Annots ${arrays(4)}`), `<< /N ${arrays(3)} >>`]);
  await assertRead(bytes, `a page that names itself ${2 * deep} arrays deep`);
  await copies(bytes);
});

test('build issue 149: a ring of references from a page is read and its load ends', async (t) => {
  const lookup = t.mock.method(PDFContext.prototype, 'lookup');
  const rings = [
    ['two dictionaries that name each other', onePage('/PieceInfo 4 0 R', '<< /N 5 0 R >>', '<< /N 4 0 R >>')],
    ['a dictionary that names itself', onePage('/PieceInfo 4 0 R', '<< /N 4 0 R >>')],
    ['a dictionary and an array', onePage('/PieceInfo 4 0 R', '<< /N 5 0 R >>', '[4 0 R]')],
    ['a dictionary that names the page', onePage('/PieceInfo 4 0 R', '<< /P 3 0 R >>')],
    ['a stream that names itself', onePage('/PieceInfo 4 0 R', '<< /Length 0 /N 4 0 R >>\nstream\n\nendstream')],
    ['two references that name each other', onePage('/PieceInfo 4 0 R', '5 0 R', '4 0 R')],
  ];
  for (const [what, bytes] of rings) {
    lookup.mock.resetCalls();
    await assertRead(bytes, `a ring of ${what}`);
    assert.ok(lookup.mock.callCount() < 100, `a ring of ${what}: ${lookup.mock.callCount()} lookups`);
  }
});

test('build issue 149: a chain of 20000 is refused after about MOST_COPY_DEPTH lookups and a wide graph costs about as many as the objects it holds', async (t) => {
  const lookup = t.mock.method(PDFContext.prototype, 'lookup');
  const lookupsFor = async (bytes, outcome) => {
    lookup.mock.resetCalls();
    if (outcome === 'refused') await assert.rejects(loadPdf(bytes, FILE), refusedAs);
    else await loadPdf(bytes, FILE);
    return lookup.mock.callCount();
  };
  assert.ok((await lookupsFor(reaching(20000), 'refused')) < 4 * MOST_COPY_DEPTH, 'a chain of 20,000');
  // A ladder of 14 rungs, each a dictionary that names two that both name the next
  // rung, has 2 to the 14th paths from the page to its last rung and 43 objects.
  const rungs = 14;
  const ladder = Array.from({ length: 3 * rungs + 1 }, (_, i) => {
    if (i === 3 * rungs) return '<< >>';
    if (i % 3 === 0) return `<< /A ${i + 5} 0 R /B ${i + 6} 0 R >>`;
    return DICT(i - (i % 3) + 7);
  });
  assert.ok((await lookupsFor(onePage('/PieceInfo 4 0 R', ...ladder), 'read')) < 10 * ladder.length, 'a ladder of 14 rungs');
  // 2,000 entries of the page and 2,000 of an array, all naming the same 2,000
  // dictionaries, each of which names a shared one.
  const wide = 2000;
  const dicts = Array.from({ length: wide + 1 }, (_, k) => (k < wide ? `<< /N ${wide + 5} 0 R >>` : '<< >>'));
  const keys = `${Array.from({ length: wide }, (_, k) => `/E${k} ${k + 5} 0 R`).join(' ')} /Wide [${Array.from({ length: wide }, (_, k) => `${k + 5} 0 R`).join(' ')}]`;
  assert.ok((await lookupsFor(onePage(keys, '<< >>', ...dicts), 'read')) < 10 * wide, 'a wide graph');
});

test('build issue 149: a page with a great many entries that are each shallow is read', async () => {
  const many = 3000;
  const keys = Array.from({ length: many }, (_, k) => `/E${k} ${k + 4} 0 R`).join(' ');
  await assertRead(onePage(keys, ...Array.from({ length: many }, () => '<< /A [1 2 3] >>')), `${many} entries that each name a dictionary`);
  await assertRead(onePage(`/Wide [${Array.from({ length: many }, (_, k) => `${k + 4} 0 R`).join(' ')}]`, ...Array.from({ length: many }, () => '<< >>')), `an array of ${many} references`);
});

test('build issue 149: pages that name one chain walk it once between them and each page is held to the chain it meets', async (t) => {
  const lookup = t.mock.method(PDFContext.prototype, 'lookup');
  // 200 pages that each name the first of one chain of 200 dictionaries.
  lookup.mock.resetCalls();
  await assertReadPages(pagesOf(200, () => '/PieceInfo 203 0 R', ...chainFrom(200, 203)), 200, '200 pages that name one chain of 200');
  assert.ok(lookup.mock.callCount() < 20 * 200 * 2, `${lookup.mock.callCount()} lookups`);
  // A second page that reaches the chain's first dictionary through as many of its
  // own, which is no more than the limit, goes through both together, which is
  // more. The copy stops at the dictionaries the first page's copy has taken, so it
  // goes only through its own, and the page is read.
  // Objects 3 and 4 are the pages, the chain is objects 5 to 4 plus its length, and
  // the page's own are the objects after it, the last naming the chain's first.
  const part = Math.ceil(MOST_COPY_DEPTH * 0.6);
  const twoPages = (kids) =>
    pdfOfObjects([
      CATALOG,
      `<< /Type /Pages /Kids [${kids}] /Count 2 >>`,
      pageOf('/Parent 2 0 R /PieceInfo 5 0 R'),
      pageOf(`/Parent 2 0 R /PieceInfo ${5 + part} 0 R`),
      ...chainFrom(part, 5),
      ...chainFrom(part, 5 + part, DICT, DICT(5)),
    ]);
  const second = twoPages('3 0 R 4 0 R');
  await assertReadPages(second, 2, 'a second page whose own dictionaries lead to a chain the first page walked');
  await copies(second);
  // The same two pages in the other order meet the long way first, through both, from the page that is first now.
  await assertRefused(twoPages('4 0 R 3 0 R'), 'the same pages in the other order');
});

// A root /Kids written as each form that pdf-lib's page count throws on. The
// reference is to the first object after the page, object 4, and holds `object`.
const KIDS_NO_ARRAY = [
  ['a number', '7'],
  ['a reference to a number', 'REF', '7'],
  ['a dictionary', '<< >>'],
  ['a reference to a dictionary', 'REF', '<< >>'],
  ['a string', '(a)'],
  ['a reference to a string', 'REF', '(a)'],
  ['a name', '/A'],
  ['a reference to a name', 'REF', '/A'],
  ['a boolean', 'true'],
  ['a null', 'null'],
  ['a reference to a null', 'REF', 'null'],
  ['a reference to nothing', '99 0 R'],
];
const withKids = ([, value, object], first) => [value.replace('REF', `${first} 0 R`), ...(object === undefined ? [] : [object])];

test('build issue 149: a root /Kids that is no array is refused as a number or a boolean or a string or a name or a dictionary or a null or a reference to one of them or to nothing or missing', async () => {
  for (const row of KIDS_NO_ARRAY) {
    const [value, ...objects] = withKids(row, 4);
    await assertRefused(pdfOfObjects([CATALOG, `<< /Type /Pages /Kids ${value} /Count 1 >>`, pageOf('/Parent 2 0 R'), ...objects]), `a root /Kids that is ${row[0]}`);
  }
  await assertRefused(pdfOfObjects([CATALOG, '<< /Type /Pages /Count 1 >>', pageOf('/Parent 2 0 R')]), 'a root with no /Kids');
});

test('build issue 149: a /Kids that is no array in a node below the root is refused at any depth the root reaches', async () => {
  // The root holds a node, which holds a page and the node given, at object 4.
  const below = (value, ...objects) => pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', pageOf('/Parent 4 0 R'), `<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 5 0 R] /Count 1 >>`, `<< /Type /Pages /Parent 4 0 R /Kids ${value} /Count 0 >>`, ...objects]);
  for (const row of KIDS_NO_ARRAY) {
    const [value, ...objects] = withKids(row, 6);
    await assertRefused(below(value, ...objects), `a /Kids that is ${row[0]}, in a node under the root`);
  }
  await assertRefused(pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', pageOf('/Parent 4 0 R'), '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 5 0 R] /Count 1 >>', '<< /Type /Pages /Parent 4 0 R /Count 0 >>']), 'a node under the root with no /Kids');
  // Three levels down, behind a /Kids that is a reference to an array.
  await assertRefused(
    pdfOfObjects([CATALOG, '<< /Type /Pages /Kids 4 0 R /Count 1 >>', pageOf('/Parent 5 0 R'), '[5 0 R]', '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 6 0 R] /Count 1 >>', '<< /Type /Pages /Parent 5 0 R /Kids [7 0 R 8 0 R] /Count 0 >>', '<< /Type /Pages /Parent 6 0 R /Kids 7 /Count 0 >>']),
    'a /Kids that is a number, in a node three levels down',
  );
});

test('build issue 149: a /Kids that is a reference to an array and a node that is no page tree node whose /Kids is a number are read as pdf-lib reads them', async () => {
  await assertRead(pdfOfObjects([CATALOG, '<< /Type /Pages /Kids 4 0 R /Count 1 >>', pageOf('/Parent 2 0 R'), '[3 0 R]']), 'a root /Kids that is a reference to an array');
  // pdf-lib's page count visits only the nodes of /Type /Pages, and takes this one
  // for neither a page nor a node.
  await assertRead(pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [4 0 R 3 0 R] /Count 1 >>', pageOf('/Parent 2 0 R'), '<< /Parent 2 0 R /Kids 7 /Count 0 >>']), 'a node with no /Type whose /Kids is a number');
});

test('build issue 149: a /Pages that is no page tree node written with no /Type is refused', async () => {
  await assertRefused(pdfOfObjects([CATALOG, '<< /Kids [3 0 R] /Count 1 >>', pageOf('/Parent 2 0 R')]), 'a root with no /Type');
});

test('build issue 149: a ring of /Kids is not walked for ever and a page tree of many nodes is read', async (t) => {
  // A node that names itself in its own /Kids makes pdf-lib's page count recurse for
  // ever, which is refused as the overflow it is. The count's own recursion to the
  // overflow takes most of the lookups, as it does for a tree 8,000 deep, so a walk
  // of the ring that is not held to the nodes it has seen takes many times more.
  const lookup = t.mock.method(PDFContext.prototype, 'lookup');
  lookup.mock.resetCalls();
  await assertRefused(nested(8000), 'a /Kids tree 8000 deep');
  const baseline = lookup.mock.callCount();
  lookup.mock.resetCalls();
  await assertRefused(pdfOfObjects([CATALOG, '<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 1 >>', pageOf('/Parent 2 0 R')]), 'a root that names itself in its /Kids');
  assert.ok(lookup.mock.callCount() < 4 * baseline, `${lookup.mock.callCount()} lookups for a ring, ${baseline} for a tree 8000 deep`);
  const nodes = 500;
  const kids = Array.from({ length: nodes }, (_, k) => `${k + 3} 0 R`).join(' ');
  const tree = pdfOfObjects([CATALOG, `<< /Type /Pages /Kids [${kids}] /Count ${nodes} >>`, ...Array.from({ length: nodes }, (_, k) => `<< /Type /Pages /Parent 2 0 R /Kids [${nodes + 3 + k} 0 R] /Count 1 >>`), ...Array.from({ length: nodes }, (_, k) => pageOf(`/Parent ${k + 3} 0 R`))]);
  await assertReadPages(tree, nodes, `${nodes} nodes that each hold a page`);
});

// The three files, each of which the bundle builder and the exhibit set refuse
// with the same words and code, and not with the error they threw before.
const UNREADABLE_149 = [
  ['a page whose /Rotate is 45', onePage('/Rotate 45')],
  ['a page that leads to a chain of 20000 dictionaries', reaching(20000)],
  ['a root /Kids that is a number', pdfOfObjects([CATALOG, '<< /Type /Pages /Kids 7 /Count 1 >>', pageOf('/Parent 2 0 R')])],
];
const isRefusal = (file) => (e) => {
  assert.ok(e instanceof Refusal, `${e.name}: ${e.message}`);
  assert.equal(e.code, 'unreadable');
  assert.equal(e.message, WORDS);
  assert.equal(e.file, file);
  return true;
};
for (const [what, bytes] of UNREADABLE_149) {
  test(`build issue 149: ${what} reaches the person through the bundle builder as a Refusal unreadable and writes nothing`, async (t) => {
    const file = path.join(tempDir(t), 'odd.pdf');
    fs.writeFileSync(file, bytes);
    const matter = bundleTests.newMatter(t);
    await assert.rejects(bundleTests.build(matter, bundleTests.plainInputs([file])), isRefusal(file));
    assert.deepEqual(bundleTests.listTree(matter), []);
  });
  test(`build issue 149: ${what} reaches the person through the exhibit set as a Refusal unreadable and writes nothing`, async (t) => {
    const file = path.join(tempDir(t), 'odd.pdf');
    fs.writeFileSync(file, bytes);
    const where = exhibitTests.newMatter(t);
    const inputs = { deponent: 'Test Deponent', oath: 'sworn', body: { pageCount: 3 }, exhibits: [{ file, nature: 'A letter', reference: 'paragraph 2' }] };
    const before = exhibitTests.listTree(where.root);
    await assert.rejects(exhibitTests.build(where, inputs), isRefusal(file));
    assert.deepEqual(exhibitTests.listTree(where.root), before);
  });
}

// A page tree a real producer writes keeps its verdict: every document of each
// fixture in the registry, the demo's five among them, is read, and the two
// that are refused for another reason keep that refusal. A fixture that needs
// Poppler, or is over 50 MB, is skipped as the fixture tests skip it.
const REFUSED = { 'encrypted.pdf': 'encrypted.pdf is password-protected', 'damaged.pdf': 'damaged.pdf cannot be read as a PDF' };
for (const fixture of FIXTURES) {
  test(`build issue 135: the documents of the ${fixture.name} fixture keep their verdict`, { skip: skipFor(fixture) }, async (t) => {
    const out = tempDir(t);
    generate(t, ['--out', out, fixture.name]);
    const files = fs.readdirSync(path.join(out, fixture.name)).filter((f) => f.endsWith('.pdf'));
    assert.ok(files.length > 0, 'no document made');
    for (const f of files) {
      const file = path.join(out, fixture.name, f);
      const bytes = fs.readFileSync(file);
      if (REFUSED[f]) await assert.rejects(loadPdf(bytes, file), { name: 'Refusal', message: REFUSED[f] }, f);
      else assert.ok((await loadPdf(bytes, file)).pageCount > 0, f);
    }
  });
}
