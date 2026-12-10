'use strict';

// The fixtures written with the streaming writer: limits-pages, limits-size,
// encrypted and damaged (spec section 5.2).

const fs = require('node:fs');
const path = require('node:path');
const { Rng, byteStream, keyFor } = require('../rng');
const c = require('../content');
const { PdfWriter, memorySink, fileSink, standardSecurity, pdfString, hex, textContent } = require('../pdfwriter');

const A4_BOX = '[0 0 595.28 841.89]';
const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

// Seeded lines of text, at most about 85 characters each.
function textLines(rng, count) {
  const lines = [];
  let current = '';
  while (lines.length < count) {
    for (const word of c.sentence(rng).split(' ')) {
      if (current.length + word.length + 1 > 85) {
        lines.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
  }
  return lines.slice(0, count);
}

function pageDict(parent, content, resources, box = A4_BOX) {
  return `<< /Type /Page /Parent ${parent} 0 R /MediaBox ${box} /Resources ${resources} /Contents ${content} 0 R >>`;
}

// limits-pages: one PDF of 10,000 pages, each with the marker. The pages share
// one content stream and one font.
function limitsPages({ dir, manifest }) {
  const [doc] = manifest.documents;
  const sink = fileSink(path.join(dir, doc.file));
  try {
    const w = new PdfWriter(sink);
    const catalog = w.alloc();
    const pages = w.alloc();
    const font = w.alloc();
    const content = w.alloc();
    const kids = Array.from({ length: doc.pages }, () => w.alloc());
    w.object(catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`);
    w.object(pages, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
    w.object(font, FONT);
    w.stream(content, '', textContent(['This page is intentionally left blank (synthetic).'], { marker: c.MARKER }));
    const resources = `<< /Font << /F1 ${font} 0 R >> >>`;
    for (const k of kids) w.object(k, pageDict(pages, content, resources));
    w.end(`/Root ${catalog} 0 R`);
  } finally {
    sink.close();
  }
}

// limits-size: one file of 420 MB (1 MB taken as 1,000,000 bytes), made of A4
// pages that each carry a full-page 300 DPI greyscale image of seeded noise,
// which no compression can shrink. The last image is cut short so the file ends
// a little over the stated size. The image bytes are streamed to disk in 1 MB
// chunks and never held whole.
const NOISE_W = 2480;
const NOISE_H = 3507;
function limitsSize({ seed, dir, manifest }) {
  const [doc] = manifest.documents;
  const target = manifest.sizeMb * 1e6 + 500000;
  const noise = byteStream(seed, `${manifest.name}/${doc.file}`);
  const sink = fileSink(path.join(dir, doc.file));
  try {
    const w = new PdfWriter(sink);
    const catalog = w.alloc();
    const pages = w.alloc();
    const font = w.alloc();
    const perPage = NOISE_W * NOISE_H;
    // Each page costs its image plus under 1 KB of objects, and the xref under 1 KB more.
    const count = Math.ceil((target - 4096) / (perPage + 1024));
    const kids = [];
    const pageObjects = [];
    for (let i = 0; i < count; i++) {
      const objs = { image: w.alloc(), content: w.alloc(), page: w.alloc() };
      kids.push(objs.page);
      pageObjects.push(objs);
    }
    w.object(catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`);
    w.object(pages, `<< /Type /Pages /Count ${count} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
    w.object(font, FONT);
    pageObjects.forEach((objs, i) => {
      let rows = NOISE_H;
      if (i === count - 1) {
        const left = target - w.offset - 2048 - (count * 3 + 4) * 20;
        rows = Math.max(1, Math.min(NOISE_H, Math.floor(left / NOISE_W)));
      }
      const length = NOISE_W * rows;
      w.stream(objs.image, `/Type /XObject /Subtype /Image /Width ${NOISE_W} /Height ${rows} /ColorSpace /DeviceGray /BitsPerComponent 8`, {
        length,
        write(put) {
          for (let done = 0; done < length; ) {
            const n = Math.min(1 << 20, length - done);
            put(noise.read(n));
            done += n;
          }
        },
      });
      const drawn = (841.89 * rows) / NOISE_H;
      const ops = [
        `q 595.28 0 0 ${drawn.toFixed(2)} 0 ${(841.89 - drawn).toFixed(2)} cm /Im0 Do Q`,
        '1 g 150 795 295.28 26 re f 0 g',
        `BT /F1 12 Tf 222 803 Td ${pdfString(c.MARKER)} Tj ET`,
      ];
      w.stream(objs.content, '', Buffer.from(`${ops.join('\n')}\n`, 'latin1'));
      w.object(objs.page, pageDict(pages, objs.content, `<< /Font << /F1 ${font} 0 R >> /XObject << /Im0 ${objs.image} 0 R >> >>`));
    });
    w.end(`/Root ${catalog} 0 R`);
  } finally {
    sink.close();
  }
}

// encrypted: a short letter under a user password, read with pdf.js by giving it.
function encrypted({ seed, dir, manifest }) {
  const [doc] = manifest.documents;
  const id = keyFor(seed, `${manifest.name}/${doc.file}/id`).subarray(0, 16);
  const sec = standardSecurity({ userPassword: manifest.userPassword, ownerPassword: manifest.ownerPassword, id });
  const sink = memorySink();
  const w = new PdfWriter(sink, { encryptionKey: sec.key });
  const catalog = w.alloc();
  const pages = w.alloc();
  const font = w.alloc();
  const encrypt = w.alloc();
  const kids = [];
  const contents = [];
  for (let i = 0; i < doc.pages; i++) {
    contents.push(w.alloc());
    kids.push(w.alloc());
  }
  w.object(catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`);
  w.object(pages, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
  w.object(font, FONT);
  w.object(encrypt, `<< /Filter /Standard /V 2 /R 3 /Length 128 /O ${hex(sec.O)} /U ${hex(sec.U)} /P ${sec.P} >>`);
  const resources = `<< /Font << /F1 ${font} 0 R >> >>`;
  kids.forEach((k, i) => {
    const rng = new Rng(seed, `${manifest.name}/${doc.file}/page ${i + 1}`);
    const head = i === 0 ? [c.CLAIMANT, c.longDate(doc.date), `To: ${c.DEFENDANT}`, 'Dear Sirs,', ''] : [];
    w.stream(contents[i], '', textContent([...head, ...textLines(rng, 30)], { marker: c.MARKER }));
    w.object(k, pageDict(pages, contents[i], resources));
  });
  w.end(`/Root ${catalog} 0 R /Encrypt ${encrypt} 0 R /ID [${hex(id)} ${hex(id)}]`);
  fs.writeFileSync(path.join(dir, doc.file), sink.bytes());
}

// The whole PDF damaged.pdf is cut from. Its page contents come first and its
// page tree and catalogue last, so the cut leaves no catalogue to read.
async function damagedInput({ seed, manifest }) {
  const [doc] = manifest.documents;
  const sink = memorySink();
  const w = new PdfWriter(sink);
  const font = w.alloc();
  const contents = Array.from({ length: doc.pages }, () => w.alloc());
  const kids = Array.from({ length: doc.pages }, () => w.alloc());
  const pages = w.alloc();
  const catalog = w.alloc();
  w.object(font, FONT);
  contents.forEach((num, i) => {
    const rng = new Rng(seed, `${manifest.name}/${doc.file}/page ${i + 1}`);
    w.stream(num, '', textContent(textLines(rng, 40), { marker: c.MARKER }));
  });
  const resources = `<< /Font << /F1 ${font} 0 R >> >>`;
  kids.forEach((k, i) => w.object(k, pageDict(pages, contents[i], resources)));
  w.object(pages, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
  w.object(catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`);
  w.end(`/Root ${catalog} 0 R`);
  return sink.bytes();
}

async function damaged({ seed, dir, manifest }) {
  const input = await damagedInput({ seed, manifest });
  fs.writeFileSync(path.join(dir, manifest.documents[0].file), input.subarray(0, Math.floor(input.length * manifest.keepFraction)));
}

module.exports = { limitsPages, limitsSize, encrypted, damaged, damagedInput };
