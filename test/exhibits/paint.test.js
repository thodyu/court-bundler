'use strict';

// Build issue 13: the body check finds an image or a drawing where the stamp goes by walking
// each page's content stream, with no image decoded. Each case here is a page made
// with pdf-lib and read by checkBody, which lists it in `painted` when paint
// overlaps its stamp's box. Each case is also read with the paint check as build issue 12
// shipped it (paint-reference.js, from pdf.js's operator list), which must give
// the same pages, except where a test says the brief rules otherwise.
//
// On an unrotated A4 page the stamp of page 1 or 2 sits about 561 to 567 pt from
// the left and 23 to 31 pt down from the top, so IN covers it and OUT is far
// from it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const { PDFDocument, PDFDict, PDFName, StandardFonts, degrees } = require('pdf-lib');
const { checkBody } = require('../../engine/exhibits/inputs');
const { Refusal } = require('../../engine/exhibits/refusal');
const paint = require('../../engine/check/paint');
const { openPdf, closePdf } = require('../../engine/check/pdf');
const { frame, A4, MM } = require('../../engine/bundle/frame');
const { stampBox } = require('../../engine/bundle/stamp');
const reference = require('./paint-reference');
const { tempDir } = require('./helpers');

const IN = [550, 805, 20, 15];
const OUT = [100, 400, 20, 15];
const at = ([x, y, w, h]) => `${w} 0 0 ${h} ${x} ${y} cm`;
const rect = ([x, y, w, h]) => `${x} ${y} ${w} ${h} re`;

let font;
async function stampFont() {
  font = font || (await (await PDFDocument.create()).embedFont(StandardFonts.TimesRoman));
  return font;
}

const stream = (pdf, content, dict = {}) => pdf.context.register(pdf.context.stream(content, dict));

// Sets a page's content to one stream, or to an array of streams.
function setContents(pdf, page, ...parts) {
  const refs = parts.map((p) => (typeof p === 'string' || p instanceof Uint8Array ? stream(pdf, p) : p));
  page.node.set(PDFName.of('Contents'), refs.length === 1 ? refs[0] : pdf.context.obj(refs));
}

// Adds `ref` under `name` to the page's resources of `kind` (XObject, Pattern,
// Shading).
function addResource(pdf, page, kind, name, ref) {
  const res = page.node.Resources();
  let sub = res.lookupMaybe(PDFName.of(kind), PDFDict);
  if (!sub) {
    sub = pdf.context.obj({});
    res.set(PDFName.of(kind), sub);
  }
  sub.set(PDFName.of(name), ref);
}

const grey = (pdf, extra = {}) => stream(pdf, new Uint8Array([128, 128, 128, 128]), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...extra });
const form = (pdf, content, { matrix = [1, 0, 0, 1, 0, 0], resources = {} } = {}) => stream(pdf, content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 15], Matrix: matrix, Resources: resources });
const translate = ([x, y]) => [1, 0, 0, 1, x, y];

// A body of A4 pages, page n drawn by pages[n - 1](pdf, page), read by checkBody
// as it is now (`now`) and with the reference paint check (`before`).
async function painted(t, pages) {
  const file = await bodyFile(t, pages);
  return { now: await bodyCheck(file), before: await bodyCheck(file, reference.paintBoxes), file };
}

// The same body, written and not read.
async function bodyFile(t, pages) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const draw of pages) await draw(pdf, pdf.addPage(A4));
  const file = path.join(tempDir(t), 'body.pdf');
  fs.writeFileSync(file, await pdf.save());
  return file;
}

async function bodyCheck(file, standIn) {
  const bytes = fs.readFileSync(file);
  const doc = await openPdf({ data: bytes });
  const lib = await PDFDocument.load(bytes, { updateMetadata: false });
  const original = paint.paintBoxes;
  if (standIn) paint.paintBoxes = standIn;
  try {
    return (await checkBody(doc, await stampFont(), file, lib)).painted;
  } finally {
    paint.paintBoxes = original;
    await closePdf(doc);
  }
}

// Asserts the pages listed in `painted`, now and before.
async function expectPainted(t, pages, expected) {
  const { now, before } = await painted(t, pages);
  assert.deepEqual(now, expected, 'the content-stream walk');
  assert.deepEqual(before, expected, 'the reference, from the operator list');
}

// Page 1 paints inside the box, page 2 the same way outside it.
const insideAndOutside = (draw) => [(pdf, page) => draw(pdf, page, IN), (pdf, page) => draw(pdf, page, OUT)];

test('an image XObject inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
      setContents(pdf, page, `q ${at(box)} /Im0 Do Q`);
    }),
    [1],
  );
});

test('an image mask inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      addResource(pdf, page, 'XObject', 'Im0', stream(pdf, new Uint8Array([0x55, 0xaa]), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ImageMask: true }));
      setContents(pdf, page, `q ${at(box)} /Im0 Do Q`);
    }),
    [1],
  );
});

test('an inline image inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      // Binary data with "EI" inside it, so the end is found by the data's length.
      const data = Buffer.from([0x20, 0x45, 0x49, 0x20, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80]);
      setContents(pdf, page, Buffer.concat([Buffer.from(`q ${at(box)} BI /W 4 /H 3 /CS /G /BPC 8 ID `), data, Buffer.from(' EI Q')]));
    }),
    [1],
  );
});

test('an inline image with a filter is read to its EI, and what follows it still counts', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      const data = zlib.deflateSync(Buffer.alloc(16, 0x80));
      const image = Buffer.concat([Buffer.from(`q ${at(OUT)} BI /W 4 /H 4 /CS /G /BPC 8 /F /Fl ID `), data, Buffer.from('\nEI Q\n')]);
      setContents(pdf, page, Buffer.concat([image, Buffer.from(`${rect(box)} f`)]));
    }),
    [1],
  );
});

test('a filled rectangle inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => setContents(pdf, page, `0.9 g ${rect(box)} f`)),
    [1],
  );
});

test('a stroked line through the box gives its page, and one elsewhere does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, [x, y]) => setContents(pdf, page, `1 w ${x - 10} ${y + 10} m ${x + 40} ${y + 10} l S`)),
    [1],
  );
});

test('every path-painting operator counts, and a path ended with n does not', async (t) => {
  const paints = ['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'W f', 'W* S'];
  const pages = paints.map((op) => (pdf, page) => setContents(pdf, page, `${rect(IN)} ${op}`));
  pages.push((pdf, page) => setContents(pdf, page, `${rect(IN)} n`));
  await expectPainted(
    t,
    pages,
    paints.map((_, i) => i + 1),
  );
});

test('a curve is taken by its own extent, not by its control points', async (t) => {
  // Control points at y 815, inside the box's height, but the curve itself rises
  // only to 790 + 0.75 x 25, about 809, below the box. The second rises into it.
  // v and y each leave out one control point, so each curve below reaches about
  // x 561.6, just into the box, read the right way, and about 559.3 read as the
  // other.
  const curves = ['540 790 m 563 815 565 815 590 790 c S', '540 790 m 563 830 565 830 590 790 c S', '400 800 m 600 830 555 830 v S', '555 800 m 600 830 400 830 v S', '555 800 m 600 830 400 830 y S', '400 800 m 600 830 555 830 y S'];
  await expectPainted(
    t,
    curves.map((c) => (pdf, page) => setContents(pdf, page, c)),
    [2, 3, 5],
  );
});

test('an operator given more operands than it takes uses the last ones, as pdf.js does', async (t) => {
  await expectPainted(
    t,
    [(pdf, page) => setContents(pdf, page, `0 0 ${rect(IN)} f`), (pdf, page) => setContents(pdf, page, `0 0 ${rect(OUT)} f`)],
    [1],
  );
});

test('each paint ends its path, so a later cm does not move it into the box', async (t) => {
  // Were the first path kept, 450 by 405 would move it over the box.
  await expectPainted(t, [(pdf, page) => setContents(pdf, page, `${rect(OUT)} f 1 0 0 1 450 405 cm 0 0 m 0 0 l S`)], []);
});

test("a path's box is kept in 32-bit floats as pdf.js keeps it, so a path ending a fraction past the box's edge is outside it", async (t) => {
  // The box's left edge on page 1, and an edge just past it that rounds back to
  // or below it in 32 bits.
  const { left } = stampBox(A4[0], 1, await stampFont());
  let below = Math.fround(left);
  if (below > left) below -= 2 ** -14;
  const edge = (left + (below + 2 ** -15)) / 2;
  assert.ok(edge > left && Math.fround(edge) <= left);
  await expectPainted(t, [(pdf, page) => setContents(pdf, page, `500 812 ${(edge - 500).toFixed(9)} 5 re f`)], []);
});

test('a form XObject holding an image inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      const f = form(pdf, 'q 20 0 0 15 0 0 cm /Im0 Do Q', { matrix: translate(box), resources: { XObject: { Im0: grey(pdf) } } });
      addResource(pdf, page, 'XObject', 'Fm0', f);
      setContents(pdf, page, '/Fm0 Do');
    }),
    [1],
  );
});

test('a form inside a form gives its page by both matrices, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, [x, y]) => {
      const inner = form(pdf, '20 0 0 15 0 0 cm /Im0 Do', { matrix: translate([30, 5]), resources: { XObject: { Im0: grey(pdf) } } });
      const outer = form(pdf, '/Fm1 Do', { matrix: translate([x - 30, y - 5]), resources: { XObject: { Fm1: inner } } });
      addResource(pdf, page, 'XObject', 'Fm0', outer);
      setContents(pdf, page, '/Fm0 Do');
    }),
    [1],
  );
});

test('a form with no resources of its own finds its image in the page resources', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
      const f = stream(pdf, `q ${at(box)} /Im0 Do Q`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] });
      addResource(pdf, page, 'XObject', 'Fm0', f);
      setContents(pdf, page, '/Fm0 Do');
    }),
    [1],
  );
});

const shading = (pdf) => pdf.context.register(pdf.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } }));

test('a shading pattern filling a shape inside the box gives its page, and outside does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => {
      addResource(pdf, page, 'Pattern', 'P0', pdf.context.register(pdf.context.obj({ PatternType: 2, Shading: shading(pdf) })));
      setContents(pdf, page, `/Pattern cs /P0 scn ${rect(box)} f`);
    }),
    [1],
  );
});

test('a shading painted with sh is taken as the whole page, even clipped away from the box', async (t) => {
  await expectPainted(
    t,
    [
      (pdf, page) => {
        addResource(pdf, page, 'Shading', 'Sh0', shading(pdf));
        setContents(pdf, page, `q ${rect(OUT)} W n /Sh0 sh Q`);
      },
    ],
    [1],
  );
});

// A box that covers the stamp's box on the page as the reader sees it, or the
// same size at the visible top left, in user space through the page's frame.
function visibleBox(page, where) {
  const f = frame(page);
  const [u0, u1] = where === 'top right' ? [f.width - 25 * MM, f.width - 5 * MM] : [5 * MM, 25 * MM];
  const [x0, y0] = f.map(u0, 5 * MM);
  const [x1, y1] = f.map(u1, 15 * MM);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)];
}

test('on each of the four rotations, paint at the visible top right gives its page, and at the visible top left does not', async (t) => {
  const pages = [];
  for (const angle of [0, 90, 180, 270]) {
    for (const where of ['top right', 'top left']) {
      pages.push((pdf, page) => {
        page.setRotation(degrees(angle));
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, `q ${at(visibleBox(page, where))} /Im0 Do Q`);
      });
    }
  }
  await expectPainted(t, pages, [1, 3, 5, 7]);
});

test('with a CropBox, paint at the visible top right gives its page, and at the MediaBox top right does not', async (t) => {
  await expectPainted(
    t,
    [
      (pdf, page) => {
        page.setCropBox(30, 40, 400, 600);
        setContents(pdf, page, `${rect(visibleBox(page, 'top right'))} f`);
      },
      (pdf, page) => {
        page.setCropBox(30, 40, 400, 600);
        setContents(pdf, page, `${rect(IN)} f`);
      },
    ],
    [1],
  );
});

test('a cm that scales and moves an image into the box gives its page, in the order the transforms apply', async (t) => {
  await expectPainted(
    t,
    [
      // Moved, then scaled: the scale applies first, so the image sits at (550, 805).
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, '1 0 0 1 550 805 cm 20 0 0 15 0 0 cm /Im0 Do');
      },
      // Scaled, then moved: the move is scaled too, so 27.5 by 53.7 lands at (550, 805.5).
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, '20 0 0 15 0 0 cm 1 0 0 1 27.5 53.7 cm /Im0 Do');
      },
      // The same numbers as the first page, read the other way round, land elsewhere.
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, '20 0 0 15 0 0 cm 1 0 0 1 550 805 cm /Im0 Do');
      },
    ],
    [1, 2],
  );
});

test('q and Q undo a cm before the paint, and a page split across content streams is read as one', async (t) => {
  await expectPainted(
    t,
    [
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, `q 1 0 0 1 550 805 cm Q ${at([0, 0, 20, 15])} /Im0 Do`);
      },
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, `q 1 0 0 1 550 805 cm q Q`, `20 0 0 15 0 0 cm /Im0 Do Q`);
      },
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, 'q 1 0 0 1 300 300 cm Q Q Q', `${at(IN)} /Im0 Do`);
      },
    ],
    [2, 3],
  );
});

test('a clip over the box with no paint gives no page, and paint inside the clip does', async (t) => {
  await expectPainted(
    t,
    [(pdf, page) => setContents(pdf, page, `q 540 800 50 30 re W n Q q 540 800 50 30 re W* n ${rect(OUT)} f Q`), (pdf, page) => setContents(pdf, page, `q 540 800 50 30 re W n ${rect(IN)} f Q`)],
    [2],
  );
});

// A Square annotation with an appearance stream, at `box` in page space.
function annotation(pdf, page, [x, y, w, h], extra = {}) {
  const ap = stream(pdf, `0 0 1 rg 0 0 ${w} ${h} re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h] });
  const annot = pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [x, y, x + w, y + h], F: 4, AP: { N: ap }, ...extra }));
  page.node.set(PDFName.of('Annots'), pdf.context.obj([annot]));
}

test('an annotation whose rectangle is in the box gives its page, and one elsewhere does not', async (t) => {
  await expectPainted(
    t,
    insideAndOutside((pdf, page, box) => annotation(pdf, page, box)),
    [1],
  );
});

test('an annotation pdf.js would not draw, hidden or with no appearance, gives no page', async (t) => {
  await expectPainted(
    t,
    [(pdf, page) => annotation(pdf, page, IN, { F: 2 }), (pdf, page) => page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [550, 805, 570, 820], Border: [0, 0, 0] }))]))],
    [],
  );
});

test('a form that draws itself stops, and its page is taken as painted', async (t) => {
  // pdf.js ignores such a form, so the reference finds no paint. The brief for build issue 13
  // rules that the walk takes the whole page instead, so it is never missed.
  const pages = [
    (pdf, page) => {
      const ref = pdf.context.nextRef();
      pdf.context.assign(ref, pdf.context.stream('/Fm0 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 15], Matrix: translate(OUT), Resources: { XObject: { Fm0: ref } } }));
      addResource(pdf, page, 'XObject', 'Fm0', ref);
      setContents(pdf, page, '/Fm0 Do');
    },
    (pdf, page) => {
      // Two forms that draw each other.
      const [a, b] = [pdf.context.nextRef(), pdf.context.nextRef()];
      pdf.context.assign(a, pdf.context.stream('/B Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 15], Matrix: translate(OUT), Resources: { XObject: { B: b } } }));
      pdf.context.assign(b, pdf.context.stream('/A Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 15], Resources: { XObject: { A: a } } }));
      addResource(pdf, page, 'XObject', 'Fm0', a);
      setContents(pdf, page, '/Fm0 Do');
    },
    (pdf, page) => {
      // One form drawn twice in a row is not drawing itself.
      const f = form(pdf, '0 0 20 15 re f', { matrix: translate(OUT) });
      addResource(pdf, page, 'XObject', 'Fm0', f);
      setContents(pdf, page, '/Fm0 Do /Fm0 Do');
    },
  ];
  const { now, before } = await painted(t, pages);
  assert.deepEqual(now, [1, 2]);
  assert.deepEqual(before, []);
});

test('a content stream coded with a PNG or TIFF predictor is read through it', async (t) => {
  // Columns of 8 bytes. PNG: each row starts with its filter type, 2 (Up). TIFF:
  // each byte is coded as the difference from the byte before it in its row.
  const text = Buffer.from(`q ${at(IN)} /Im0 Do Q `.padEnd(48, ' '));
  const rows = [];
  for (let i = 0; i < text.length; i += 8) rows.push(text.subarray(i, i + 8));
  const png = Buffer.concat(rows.map((row, r) => Buffer.from([2, ...row.map((b, i) => (b - (r ? rows[r - 1][i] : 0)) & 255)])));
  const tiff = Buffer.concat(rows.map((row) => Buffer.from(row.map((b, i) => (b - (i ? row[i - 1] : 0)) & 255))));
  const coded = (pdf, page, data, Predictor) => {
    addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
    setContents(pdf, page, stream(pdf, zlib.deflateSync(data), { Filter: 'FlateDecode', DecodeParms: { Predictor, Columns: 8 } }));
  };
  await expectPainted(t, [(pdf, page) => coded(pdf, page, png, 12), (pdf, page) => coded(pdf, page, tiff, 2)], [1, 2]);
});

test('a content stream under two Flate layers, the first coded with a PNG predictor of every row type, is read through both, with a null for the second layer and with no entry for it', async (t) => {
  // The first layer gives the second layer's deflated bytes in PNG rows of 8
  // bytes, the last padded with spaces, which pdf.js undoes before the second
  // layer reads them.
  const coded = (parms) => (pdf, page) => {
    addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
    const second = zlib.deflateSync(Buffer.from(`q ${at(IN)} /Im0 Do Q`)).toString('latin1');
    setContents(pdf, page, stream(pdf, zlib.deflateSync(pngCoded(second, { colors: 1, columns: 8, types: [0, 1, 2, 3, 4] })), { Filter: ['FlateDecode', 'FlateDecode'], DecodeParms: parms }));
  };
  const predictor = { Predictor: 15, Columns: 8 };
  await expectPainted(t, [coded([predictor, null]), coded([predictor])], [1, 2]);
});

test('a page whose content stream has a Flate layer damaged past what the ASCIIHex layer after it reads is refused as unreadable, naming the page, where pdf.js paints it', async (t) => {
  // The Flate layer is two blocks: the ASCIIHex layer's bytes to their ">" with
  // 8192 spaces after them, and 64 KB of spaces with its end cut off. pdf.js's
  // ASCIIHex decoder asks the Flate layer for 8000 bytes and ends at the ">",
  // so pdf.js never reads the second block. The walk decodes each layer to its
  // end (build issue 64).
  const hex = Buffer.from(`${Buffer.from(`q ${at(IN)} /Im0 Do Q`).toString('hex')}>`, 'latin1');
  const read = zlib.deflateRawSync(Buffer.concat([hex, Buffer.alloc(8192, 0x20)]), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  const spaces = zlib.deflateRawSync(Buffer.alloc(64 * 1024, 0x20));
  const first = Buffer.concat([Buffer.from([0x78, 0x9c]), read, spaces.subarray(0, spaces.length - 8)]);
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage(A4);
  const page = pdf.addPage(A4);
  addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
  setContents(pdf, page, stream(pdf, first, { Filter: ['FlateDecode', 'ASCIIHexDecode'] }));
  const out = path.join(tempDir(t), 'damaged-layer.pdf');
  fs.writeFileSync(out, await pdf.save());
  assert.deepEqual(await bodyCheck(out, reference.paintBoxes), [2]);
  await assert.rejects(bodyCheck(out), (e) => {
    assert.ok(e instanceof Refusal, String(e));
    assert.equal(e.code, 'unreadable');
    assert.deepEqual(e.pages, [2]);
    assert.equal(e.message, 'damaged-layer.pdf cannot be read as a PDF. Page 2 could not be read.');
    assert.equal(e.cause, 'Bad encoding in flate stream');
    return true;
  });
});

test('a page whose content stream cannot be decoded is refused as unreadable, naming the page', async (t) => {
  const bad = (pdf) => stream(pdf, Buffer.from('this is not deflate data at all'), { Filter: 'FlateDecode' });
  for (const [label, draw] of [
    ['the page', (pdf, page) => setContents(pdf, page, bad(pdf))],
    [
      'a form it draws',
      (pdf, page) => {
        const f = pdf.context.register(pdf.context.stream(Buffer.from('this is not deflate data at all'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 15], Filter: 'FlateDecode' }));
        addResource(pdf, page, 'XObject', 'Fm0', f);
        setContents(pdf, page, '/Fm0 Do');
      },
    ],
  ]) {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    pdf.addPage(A4);
    await draw(pdf, pdf.addPage(A4));
    const out = path.join(tempDir(t), 'damaged-body.pdf');
    fs.writeFileSync(out, await pdf.save());
    // pdf.js reads past it, so the reference builds. The walk refuses.
    assert.deepEqual(await bodyCheck(out, reference.paintBoxes), [], label);
    await assert.rejects(bodyCheck(out), (e) => {
      assert.ok(e instanceof Refusal, String(e));
      assert.equal(e.code, 'unreadable');
      assert.deepEqual(e.pages, [2]);
      assert.equal(e.message, 'damaged-body.pdf cannot be read as a PDF. Page 2 could not be read.');
      return true;
    }, label);
  }
});

test('the walk reads the body without changing it', async (t) => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage(A4);
  addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
  setContents(pdf, page, `q ${at(IN)} /Im0 Do Q`);
  const bytes = await pdf.save();
  const lib = await PDFDocument.load(bytes, { updateMetadata: false });
  const before = Buffer.from(await lib.save({ useObjectStreams: false }));
  const doc = await openPdf({ data: bytes });
  try {
    await checkBody(doc, await stampFont(), 'body.pdf', lib);
  } finally {
    await closePdf(doc);
  }
  assert.ok(Buffer.from(await lib.save({ useObjectStreams: false })).equals(before));
});

test('text whose strings or comments read like paint operators is not paint', async (t) => {
  await expectPainted(
    t,
    [
      (pdf, page) => {
        addResource(pdf, page, 'Font', 'F1', pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' })));
        setContents(pdf, page, 'BT /F1 12 Tf 100 700 Td (0 0 600 850 re f \\) (0 0 600 850 re f) ) Tj [(a) -5 (sh)] TJ <30> Tj <0 0 600 850 600 850 c f> Tj ET\n% 0 0 600 850 re f\n');
      },
    ],
    [],
  );
});

// The lexer alone: each operator of a content stream with its operands.
const { operators, streamBytes, STRING } = require('../../engine/check/content');
const ops = (text) => [...operators(Buffer.from(text, 'latin1'))].map(({ op, args }) => [op, args]);

test('the lexer reads numbers, names, arrays and dictionaries as operands, and skips strings and comments', () => {
  assert.deepEqual(ops('-.5 +3 5. 12 0 0 cm /A#20B Do [1 (x) /N] <</K [2] /S (y)>> BDC % 1 2 m\n(a\\)b (c) d) Tj'), [
    ['cm', [-0.5, 3, 5, 12, 0, 0]],
    ['Do', [{ name: 'A#20B' }]],
    ['BDC', [[1, STRING, { name: 'N' }], new Map([['K', [2]], ['S', STRING]])]],
    ['Tj', [STRING]],
  ]);
});

test('an unfiltered inline image ends at the first EI that pdf.js takes for its end, whatever size its dictionary gives', () => {
  // The dictionary says 4 by 3 grey bytes, " EI 0 0 9 9 ". pdf.js takes no
  // size from it, and ends the image at the first EI, since content
  // follows it. The second EI is then an operator, which takes the 9.
  assert.deepEqual(ops('q BI /W 4 /H 3 /CS /G /BPC 8 ID  EI 0 0 9 9 EI Q'), [
    ['q', []],
    ['EI', [new Map([['W', 4], ['H', 3], ['CS', { name: 'G' }], ['BPC', 8]])]],
    ['EI', [9]],
    ['Q', []],
  ]);
});

test('an inline image in ASCII85 is read to its end marker, then to its EI', () => {
  assert.deepEqual(ops('BI /W 1 /H 1 /CS /G /BPC 8 /F /A85 ID a EI 0 0 9 9 re f~> EI S'), [
    ['EI', [new Map([['W', 1], ['H', 1], ['CS', { name: 'G' }], ['BPC', 8], ['F', { name: 'A85' }]])]],
    ['S', []],
  ]);
});

test('an inline image ends at an EI followed by text, not at one followed by binary data', () => {
  assert.deepEqual(ops('BI /W 1 /H 1 /F /Fl ID \x01EI \x80 1 2 m EI S'), [['EI', [new Map([['W', 1], ['H', 1], ['F', { name: 'Fl' }]])]], ['S', []]]);
});

test('operands are counted as pdf.js counts them: spare ones wait for an operator short of them, and an unknown operator passes its own on', () => {
  assert.deepEqual(ops('1 2 3 g 4 5 6 re 8 9 zz 10 11 m S 12 l'), [
    ['g', [3]],
    ['re', [2, 4, 5, 6]],
    ['m', [10, 11]],
    ['S', []],
    ['l', [9, 12]],
  ]);
  // g leaves 1 and 2 spare, and re takes 2. zz is unknown, so 8 and 9 pass to m,
  // which keeps 10 and 11 and leaves 8 and 9 spare for l. An operator short of
  // operands with none spare is skipped.
  assert.deepEqual(ops('1 m 2 3 4 l'), [['l', [3, 4]]]);
});

test('an inline image with no EI runs to the end of the stream', () => {
  assert.deepEqual(ops('BI /W 1 /H 1 /F /Fl ID \x80\x81 0 0 9 9 re f'), [['EI', [new Map([['W', 1], ['H', 1], ['F', { name: 'Fl' }]])]]]);
});

test('an operand that is not a number spoils its path or its transform, as in pdf.js', async (t) => {
  await expectPainted(
    t,
    [
      (pdf, page) => setContents(pdf, page, `${rect(IN)} /x 0 l f`),
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
        setContents(pdf, page, `q 20 0 0 15 550 (x) cm /Im0 Do Q`);
      },
      (pdf, page) => setContents(pdf, page, `${rect(OUT)} f ${rect(IN)} f`),
    ],
    [3],
  );
});

test('a Q in a form undoes a q made outside it, and a q a form leaves open is undone at its end, as in pdf.js', async (t) => {
  const formAt = (pdf, page, content) => {
    addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
    addResource(pdf, page, 'XObject', 'Fm0', form(pdf, content, { resources: { XObject: { Im0: grey(pdf) } } }));
  };
  await expectPainted(
    t,
    [
      // The form's two Qs undo the state saved for the form, then the page's q, so
      // the page's move away is undone and the form's image lands in the box.
      (pdf, page) => {
        formAt(pdf, page, `Q Q ${at(IN)} /Im0 Do`);
        setContents(pdf, page, 'q 1 0 0 1 -400 -400 cm /Fm0 Do Q');
      },
      // The form's own q is undone at its end, so the page's Q then undoes the move.
      (pdf, page) => {
        formAt(pdf, page, 'q');
        setContents(pdf, page, `q 1 0 0 1 -400 -400 cm /Fm0 Do Q ${at(IN)} /Im0 Do`);
      },
      // A Q with no q of its stream's own counts for nothing at the stream's end:
      // the form's q is undone there, and then the state saved for the form is
      // restored, which keeps the page's move away.
      (pdf, page) => {
        formAt(pdf, page, 'Q 1 0 0 1 400 400 cm q');
        setContents(pdf, page, `q 1 0 0 1 -400 -400 cm q /Fm0 Do ${at(IN)} /Im0 Do`);
      },
      // Without a Q in the form, the move away stands.
      (pdf, page) => {
        formAt(pdf, page, `${at(IN)} /Im0 Do`);
        setContents(pdf, page, 'q 1 0 0 1 -400 -400 cm /Fm0 Do Q');
      },
    ],
    [1, 2],
  );
});

// An annotation with no appearance stream, at IN, of the given entries.
function bareAnnotation(pdf, page, entries) {
  const annot = pdf.context.register(pdf.context.obj({ Type: 'Annot', Rect: [550, 805, 570, 820], F: 4, ...entries }));
  page.node.set(PDFName.of('Annots'), pdf.context.obj([annot]));
}

test('an annotation with no appearance that pdf.js draws anyway gives its page, and one it does not draw gives none', async (t) => {
  const quad = [550, 820, 570, 820, 550, 805, 570, 805];
  const drawnAnyway = [
    { Subtype: 'Line', L: [550, 810, 570, 815] },
    { Subtype: 'Polygon', Vertices: [550, 805, 570, 805, 560, 820] },
    { Subtype: 'PolyLine', Vertices: [550, 805, 570, 805, 560, 820] },
    { Subtype: 'Ink', InkList: [[550, 805, 570, 820]] },
    { Subtype: 'Highlight', QuadPoints: quad },
    { Subtype: 'Underline', QuadPoints: quad },
    // pdf.js draws a squiggle along the bottom of its quad, so this one sits higher.
    { Subtype: 'Squiggly', QuadPoints: [550, 830, 570, 830, 550, 814, 570, 814] },
    { Subtype: 'StrikeOut', QuadPoints: quad },
    { Subtype: 'Square', BS: { W: 0 }, IC: [0, 1, 0] },
    { Subtype: 'Circle', BS: { W: 2 } },
    { Subtype: 'Text' },
  ];
  const notDrawn = [{ Subtype: 'Square', C: [1, 0, 0] }, { Subtype: 'Circle', IC: [] }, { Subtype: 'Highlight' }, { Subtype: 'Stamp' }, { Subtype: 'Caret' }, { Subtype: 'Popup' }, { Subtype: 'Link' }];
  await expectPainted(
    t,
    [...drawnAnyway, ...notDrawn].map((entries) => (pdf, page) => bareAnnotation(pdf, page, entries)),
    drawnAnyway.map((_, i) => i + 1),
  );
});

// The independent review of build issue 13: bodies made to hang the walk, to make it take
// quadratic time or to make it hold too much, and branches no test pinned.

// How long a check run in a worker may take. A check that never ends would hold
// this file's only thread past any timeout, so it runs in a worker, stopped then.
const HANG = 30000;

// The body check on file in a worker thread: { painted }, or the refusal's code,
// pages and cause.
function checkInWorker(file) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'paint-worker.js'), { workerData: { file } });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`the check did not end within ${HANG} ms`));
    }, HANG);
    worker.once('message', (result) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    });
    worker.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

const blank = () => {};
const flate = (pdf, text, dict = {}) => stream(pdf, zlib.deflateSync(Buffer.from(text, 'latin1')), { Filter: 'FlateDecode', ...dict });

test('a predictor whose Columns or Colors is -1 is refused as unreadable, one whose Columns is 0 reads it as 1, as pdf.js does, so the page is read, and none loops', { timeout: 4 * HANG }, async (t) => {
  const predicted = (parms) => bodyFile(t, [blank, (pdf, page) => setContents(pdf, page, flate(pdf, 'q Q', { DecodeParms: { Predictor: 2, ...parms } }))]);
  for (const parms of [{ Columns: -1 }, { Colors: -1 }]) {
    const result = await checkInWorker(await predicted(parms));
    assert.equal(result.code, 'unreadable', JSON.stringify(parms));
    assert.deepEqual(result.pages, [2]);
  }
  assert.deepEqual(await checkInWorker(await predicted({ Columns: 0 })), { painted: [] });
});

// Reading every operator of text, as the faster of two timings, in ms.
function lexTime(text) {
  const bytes = Buffer.from(text, 'latin1');
  let best = Infinity;
  for (let i = 0; i < 2; i++) {
    const start = process.hrtime.bigint();
    Array.from(operators(bytes));
    best = Math.min(best, Number(process.hrtime.bigint() - start) / 1e6);
  }
  return best;
}
// A stream built to be slow may take at most this many times a plain one of as
// many tokens. One read in quadratic time takes many times more.
const LEX_LIMIT = 4;

test('a long run of operands is read in time linear in its length', { timeout: 4 * HANG }, (t) => {
  const count = 200000;
  const run = `${'1 '.repeat(count)}q`;
  // As many tokens, with an operator after each number.
  const plain = '1 q '.repeat(count / 2);
  assert.deepEqual(ops(run), [['q', []]]);
  lexTime(plain);
  const [base, ms] = [lexTime(plain), lexTime(run)];
  t.diagnostic(`${count} numbers then q ${ms.toFixed(0)} ms, numbers and q in turn ${base.toFixed(0)} ms`);
  assert.ok(ms < LEX_LIMIT * base, `${ms.toFixed(0)} ms, over ${LEX_LIMIT} times the ${base.toFixed(0)} ms of the plain stream`);
});

test('a long run of spare operands keeps its last ones, in order, for an operator short of them', () => {
  const run = Array.from({ length: 5000 }, (_, i) => i + 1).join(' ');
  assert.deepEqual(ops(`${run} q re`), [
    ['q', []],
    ['re', [4997, 4998, 4999, 5000]],
  ]);
  // Two runs of 1,024 leave 2,048 spare, so the third q's four pass that and spare
  // is cut back for the first time with them in it.
  const short = Array.from({ length: 1024 }, (_, i) => i + 1).join(' ');
  assert.deepEqual(ops(`${short} q ${short} q 5001 5002 5003 5004 q re`), [
    ['q', []],
    ['q', []],
    ['q', []],
    ['re', [5001, 5002, 5003, 5004]],
  ]);
});

test('a long run of operands is read in bounded memory', { timeout: 2 * HANG }, () => {
  // 12 million numbers, then an operator, in a node of its own with a 64 MB heap.
  // Held all at once they need more than that, so the node runs out of memory.
  const code = `
    const { operators } = require(${JSON.stringify(require.resolve('../../engine/check/content'))});
    const bytes = Buffer.concat([Buffer.alloc(24000000, '1 '), Buffer.from('q 9 9 9 9 re')]);
    console.log(JSON.stringify([...operators(bytes)].map((o) => o.op)));
  `;
  const run = spawnSync(process.execPath, ['--max-old-space-size=64', '-e', code], { encoding: 'utf8', timeout: HANG });
  assert.equal(run.status, 0, run.stderr.split('\n').find((l) => /FATAL|Error/.test(l)) || `stopped by ${run.signal}`);
  assert.deepEqual(JSON.parse(run.stdout), ['q', 're']);
});

test('inline images whose end marker is missing are read in time linear in the stream', { timeout: 4 * HANG }, (t) => {
  const count = 100000;
  const images = (filter) => `BI /W 1 /H 1 /F /${filter} ID x EI `.repeat(count);
  assert.equal(ops(images('A85')).length, count);
  // Flate has no end marker, so each of its images ends at its EI.
  lexTime(images('Fl'));
  const base = lexTime(images('Fl'));
  for (const filter of ['A85', 'DCT']) {
    const ms = lexTime(images(filter));
    t.diagnostic(`${count} images in ${filter} ${ms.toFixed(0)} ms, in Flate ${base.toFixed(0)} ms`);
    assert.ok(ms < LEX_LIMIT * base, `${filter}: ${ms.toFixed(0)} ms, over ${LEX_LIMIT} times the ${base.toFixed(0)} ms in Flate`);
  }
});

// A chain of forms, the page drawing the first: each draws the next `times`
// times, and the last paints outside the box.
const formChain = (length, times = 1) => (pdf, page) => {
  let next = form(pdf, `${rect(OUT)} f`);
  for (let k = 1; k < length; k++) next = form(pdf, '/N Do '.repeat(times), { resources: { XObject: { N: next } } });
  addResource(pdf, page, 'XObject', 'Fm0', next);
  setContents(pdf, page, '/Fm0 Do');
};

test('forms that each draw the next twice stop after 10,000 draws, and take the whole page', { timeout: 2 * HANG }, async (t) => {
  // 21 forms deep, about two million draws in all.
  const result = await checkInWorker(await bodyFile(t, [formChain(21, 2)]));
  assert.deepEqual(result.painted, [1]);
});

test('a chain of forms more than 32 deep stops and takes the whole page, and one 32 deep is read through', async (t) => {
  const { now, before } = await painted(t, [formChain(32), formChain(33), formChain(40)]);
  assert.deepEqual(now, [2, 3]);
  assert.deepEqual(before, []);
});

test('a large form drawn many times stops once 256 MB of forms are walked, and takes the whole page', { timeout: 2 * HANG }, async (t) => {
  const file = await bodyFile(t, [
    (pdf, page) => {
      // 1 MB a draw, 10,000 draws.
      addResource(pdf, page, 'XObject', 'Fm0', form(pdf, `${' '.repeat(2 ** 20)}${rect(OUT)} f`));
      setContents(pdf, page, '/Fm0 Do\n'.repeat(10000));
    },
  ]);
  assert.deepEqual((await checkInWorker(file)).painted, [1]);
});

test("a page whose content decodes past the cap, forms included, is refused as unreadable, and the cap is each page's own", async (t) => {
  const real = paint.paintBoxes;
  const capped = (page, pdfLibPage) => real(page, pdfLibPage, { maxDecoded: 4096 });
  const filler = (n) => `${' '.repeat(n)}\n${rect(OUT)} f`;
  const cases = [
    ['a Flate stream', (pdf, page) => setContents(pdf, page, flate(pdf, filler(5000)))],
    ['a stream with no filter', (pdf, page) => setContents(pdf, page, filler(5000))],
    ['two streams', (pdf, page) => setContents(pdf, page, filler(2500), filler(2500))],
    [
      'a form',
      (pdf, page) => {
        addResource(pdf, page, 'XObject', 'Fm0', form(pdf, filler(3000)));
        setContents(pdf, page, `${filler(2000)} /Fm0 Do`);
      },
    ],
  ];
  for (const [label, draw] of cases) {
    // Page 1 decodes to about 3,000 bytes, under the cap alone but not with page 2.
    const file = await bodyFile(t, [(pdf, page) => setContents(pdf, page, filler(3000)), draw]);
    await assert.rejects(bodyCheck(file, capped), (e) => {
      assert.equal(e.code, 'unreadable', label);
      assert.deepEqual(e.pages, [2], label);
      assert.match(e.cause, /more than 4096 bytes/, label);
      return true;
    });
    assert.deepEqual(await bodyCheck(file), [], label);
  }
});

test('decoding stops at the cap, before the rest of the stream is read', async () => {
  // 64 KB of spaces in one Flate block, its end cut off, so it fails only when
  // read in full. pdf.js refuses it too, as text, so it is read here alone.
  const whole = zlib.deflateSync(Buffer.alloc(64 * 1024, 0x20));
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const cut = pdf.context.stream(whole.subarray(0, whole.length - 8), { Filter: 'FlateDecode' });
  const budget = (cap) => ({ cap, left: cap });
  assert.throws(() => streamBytes(cut, budget(4096)), /more than 4096 bytes/);
  assert.throws(() => streamBytes(cut, budget(2 ** 20)), /Bad encoding/);
});

test('operands are read as pdf.js reads them: null dropped, a minus inside a number, glued operators, no inherited names, a one-item array', async (t) => {
  const contents = ['550 805 20 null 15 re f', '550 805 20 15-3 re f', '550 805 20 15- re f', '550 805 20 15 ref', '550 805 20 toString 15 re f', '[550] 805 20 15 re f'];
  await expectPainted(
    t,
    contents.map((c) => (pdf, page) => setContents(pdf, page, c)),
    contents.map((_, i) => i + 1),
  );
});

test('an inline image whose filter is named like a property of every object is read as an unknown filter', async (t) => {
  await expectPainted(t, [(pdf, page) => setContents(pdf, page, `q ${at(IN)} BI /W 1 /H 1 /CS /G /BPC 8 /F /constructor ID x EI Q`)], [1]);
});

// text, each character one byte, coded with a PNG predictor of `colors` bytes a
// pixel and `columns` pixels a row, row r of row type types[r % types.length],
// the last row padded with spaces.
function pngCoded(text, { colors, columns, types }) {
  const row = colors * columns;
  const raw = Buffer.from(text.padEnd(Math.ceil(text.length / row) * row, ' '), 'latin1');
  const byte = (r, i) => (r < 0 || i < 0 ? 0 : raw[r * row + i]);
  const out = [];
  for (let r = 0; r * row < raw.length; r++) {
    const type = types[r % types.length];
    out.push(type);
    for (let i = 0; i < row; i++) {
      const [left, up, corner] = [byte(r, i - colors), byte(r - 1, i), byte(r - 1, i - colors)];
      const p = left + up - corner;
      const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
      const paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      out.push((byte(r, i) - [0, left, up, (left + up) >> 1, paeth][type]) & 255);
    }
  }
  return Buffer.from(out);
}

test('a content stream coded with each PNG row type, at three bytes a pixel, is read through it', async (t) => {
  const coded = (types) => (pdf, page) => {
    addResource(pdf, page, 'XObject', 'Im0', grey(pdf));
    setContents(pdf, page, stream(pdf, zlib.deflateSync(pngCoded(`q ${at(IN)} /Im0 Do Q`, { colors: 3, columns: 4, types })), { Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 3, Columns: 4 } }));
  };
  await expectPainted(t, [coded([1]), coded([3]), coded([4]), coded([0, 1, 2, 3, 4])], [1, 2, 3, 4]);
});

test('a PNG predictor row of an unknown row type throws', async () => {
  // Read here, not through the build, as pdf.js's own text reading refuses such a
  // page before the paint check runs.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const coded = (type) => pdf.context.stream(zlib.deflateSync(Buffer.from(`${type}q Q     `, 'latin1')), { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 8 } });
  const budget = { cap: 4096, left: 4096 };
  assert.equal(Buffer.from(streamBytes(coded('\x00'), budget)).toString('latin1'), 'q Q     ');
  assert.throws(() => streamBytes(coded('\x07'), budget), /row type 7/);
});

test('an image XObject of no width or height, and an inline image with no size, paint nothing', async (t) => {
  const image = (extra) => (pdf, page) => {
    addResource(pdf, page, 'XObject', 'Im0', grey(pdf, extra));
    setContents(pdf, page, `q ${at(IN)} /Im0 Do Q`);
  };
  await expectPainted(t, [image({ Width: 0 }), image({ Height: 0 }), (pdf, page) => setContents(pdf, page, Buffer.from(`q ${at(IN)} BI /CS /G /BPC 8 ID \x80 EI Q`, 'latin1'))], []);
});

test('an inline image in JPEG is read to its end marker, then to its EI', () => {
  // Read without the marker, the image would end at the first EI, followed by text.
  assert.deepEqual(ops('BI /W 1 /H 1 /F /DCT ID \xff\xd8 EI 0 0 9 9 re f q Q q \xff\xd9 EI S'), [
    ['EI', [new Map([['W', 1], ['H', 1], ['F', { name: 'DCT' }]])]],
    ['S', []],
  ]);
});
