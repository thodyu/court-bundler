'use strict';

// Everything checked before an exhibit set is built, so a refusal writes nothing:
// the inputs' shape, the matter folder, each character the sheets draw, each file
// as a PDF, and a body PDF that already carries page numbers (spec F2, open
// ruling 3).

const fsp = require('node:fs/promises');
const path = require('node:path');
const { PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef, PDFStream } = require('pdf-lib');
const reader = require('../check/pdf');
const areas = require('../check/areas');
const paint = require('../check/paint');
const decodeCap = require('../check/decode-cap');
const { frame } = require('../bundle/frame');
const { stampBox } = require('../bundle/stamp');
const { pageList } = require('../check/exhibit-record');
const { sha256 } = require('../bundle/output');
const { Refusal } = require('./refusal');
const { cleanName, cleanText, markInitials } = require('./initials');
const { undrawable } = require('./sheets');

const OATHS = ['sworn', 'affirmed'];
const filled = (v) => typeof v === 'string' && v.trim() !== '';

function isDay(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return Boolean(m) && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === v;
}

const input = (message) => new Refusal('input', message);

// The shape of the inputs. Returns them cleaned: the name with single spaces, the
// initials the marks use and the settings with their defaults.
function checkShape(i) {
  if (!filled(i.affidavit)) throw input('Name the affidavit, so its exhibits keep their marks between builds.');
  const deponent = cleanName(i.deponent);
  const initials = markInitials(i.deponent, i.initials);
  if (!OATHS.includes(i.oath)) throw input(`Choose "sworn" or "affirmed", not ${JSON.stringify(i.oath)}.`);
  if (i.date !== undefined && i.date !== null && !isDay(i.date)) throw input(`The date of swearing ${JSON.stringify(i.date)} is not a date. Enter it as YYYY-MM-DD, or leave it out.`);
  const body = i.body || {};
  if (!filled(body.file) && !(Number.isInteger(body.pageCount) && body.pageCount > 0)) throw input("Add the affidavit's body as a PDF, or enter its page count as a whole number from 1.");
  if (!Array.isArray(i.exhibits) || i.exhibits.length === 0) throw input('Add at least one exhibit.');
  const exhibits = i.exhibits.map((e, n) => {
    if (!e || !filled(e.file)) throw input(`Exhibit ${n + 1} has no file.`);
    if (!filled(e.nature)) throw input(`Exhibit ${n + 1} has no "Nature of exhibit".`);
    if (!filled(e.reference)) throw input(`Exhibit ${n + 1} has no "Reference in affidavit".`);
    return { file: e.file, nature: cleanText(e.nature), reference: cleanText(e.reference) };
  });
  const settings = { contents: Boolean(i.settings && i.settings.contents), sgd: Boolean(i.settings && i.settings.sgd) };
  return { deponent, initials, settings, date: i.date || null, exhibits };
}

// A character the reader cannot see, named in words: "a control character
// (U+0007)". Any other is shown as itself: "测" (U+6D4B).
function describe(ch) {
  const code = `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  if (/\p{Cc}/u.test(ch)) return `a control character (${code})`;
  if (/\p{Cf}/u.test(ch)) return `an invisible formatting character (${code})`;
  if (/[\p{Z}]/u.test(ch)) return `a space character (${code})`;
  if (/\p{M}/u.test(ch)) return `a combining mark with no letter it joins in this font (${code})`;
  return `"${ch}" (${code})`;
}

// Each text the sheets or the table draw, with where it came from.
function checkCharacters(fonts, { deponent, initials, exhibits }) {
  const texts = [
    ["the deponent's name", deponent],
    ['the initials', initials],
    ...exhibits.flatMap((e, n) => [
      [`the "Nature of exhibit" of exhibit ${n + 1}`, e.nature],
      [`the "Reference in affidavit" of exhibit ${n + 1}`, e.reference],
    ]),
  ];
  for (const [where, text] of texts) {
    const ch = undrawable(fonts, text);
    if (ch) {
      throw new Refusal('character', `${where.replace(/^./, (c) => c.toUpperCase())} holds ${describe(ch)}, a character the font of the dividing sheets and the contents table cannot draw. Court Bundler stops rather than print it as a box.`, { character: ch, field: where });
    }
  }
}

// Reads one PDF: its bytes, its SHA-256, pdf-lib's document and its page count,
// and what `inspect` finds with pdf.js's document and pdf-lib's, after which
// pdf.js's is closed. Refused as T1.10 words it, naming the file.
async function readPdf(file, inspect) {
  let bytes;
  try {
    bytes = await fsp.readFile(file);
  } catch (error) {
    throw new Refusal('unreadable', `${path.basename(file)} cannot be read (${error.code || error.message})`, { file });
  }
  return loadPdf(bytes, file, inspect);
}

const PARENT = PDFName.of('Parent');
const RESOURCES = PDFName.of('Resources');
const MEDIA_BOX = PDFName.of('MediaBox');
const CROP_BOX = PDFName.of('CropBox');
const ROTATE = PDFName.of('Rotate');
const KIDS = PDFName.of('Kids');
const PAGES = PDFName.of('Pages');

// What V8 throws when pdf-lib recurses past the stack, as the page count does
// down a tree of /Kids nested thousands deep.
const isStackOverflow = (error) => error instanceof RangeError && error.message === 'Maximum call stack size exceeded';

// What `node` names as its /Parent, read as pdf-lib reads it: undefined where it
// names none (no entry, a null, or a reference to a null or to nothing), the
// node it names, or null where that is no page tree node: a number, a page or
// any other object. pdf-lib's climb cannot go up through most of those, and it
// does go up through a page, which is refused all the same, since a /Parent
// that is no page tree node is a broken page tree.
function parentOf(context, node) {
  const parent = context.lookup(node.get(PARENT));
  if (parent === undefined || parent === PDFNull) return undefined;
  return parent instanceof PDFPageTree ? parent : null;
}

// Whether frame.js has a map for a page turned `angle` degrees: it folds an
// angle into 0 to 359 and holds a map for 0, 90, 180 and 270 only, so -90, 360 and
// 450 are read and 45, 90.5 and 1 leave drawAt with no map to call. frame.js is
// asked itself, with a stand-in for the page, so that the rule is held in one
// place.
const UNIT = { x: 0, y: 0, width: 1, height: 1 };
const isQuarterTurn = (angle) => typeof frame({ getCropBox: () => UNIT, getRotation: () => ({ angle }) }).map === 'function';

// A box as pdf-lib reads it into a rectangle: an array of 4 entries, each a
// number or a reference to one.
const isRectangle = (box) => box instanceof PDFArray && box.size() === 4 && [0, 1, 2, 3].every((i) => box.lookup(i) instanceof PDFNumber);
// What pdf-lib reads as no value: a null, a reference to a null or to nothing.
const isNone = (value) => value === undefined || value === PDFNull;

// The entries a page inherits from the nearest node that holds one, each with
// whether its value, looked up, is one that pdf-lib reads without a raw error:
// /Resources for the content walk (paint.js), /MediaBox for a page's size and
// its crop box, /CropBox for its crop box (frame.js) and /Rotate for its
// rotation (frame.js). A /MediaBox must be a rectangle, as pdf-lib needs one,
// and the others may be none. A /Rotate must also be one frame.js has a map for
// (isQuarterTurn), or the bundle builder and the exhibit set throw a TypeError
// where they draw on the page (build issue 149).
const INHERITED = [
  [RESOURCES, (value) => isNone(value) || value instanceof PDFDict],
  [MEDIA_BOX, isRectangle],
  [CROP_BOX, (value) => isNone(value) || isRectangle(value)],
  [ROTATE, (value) => isNone(value) || (value instanceof PDFNumber && isQuarterTurn(value.asNumber()))],
];

// The first of each entry of INHERITED that `page`, a page's dictionary, finds
// climbing its /Parent chain, as pdf-lib's own climb finds it (a page's own
// entry first), or null where pdf-lib cannot climb the chain. pdf-lib climbs by
// recursion, one level for each node, and its errors for a /Parent of the wrong
// kind are not refusals. This climbs in a loop instead, and stops at a node
// already on the chain or past decodeCap.MOST_NESTED ancestors of the page. It
// is null for a chain longer than that, a chain that leads round in a ring and
// a /Parent that is no page tree node. `known` holds each page tree node a climb
// has gone through, with the nodes from it up and the first of each entry it
// inherits, so that pages that share a chain climb it once. A climb that is
// refused ends the load, so `known` never holds a node of a chain that was
// refused.
function climb(context, page, known) {
  const chain = [];
  const onChain = new Set();
  let above = { nodes: 0, found: INHERITED.map(() => undefined) };
  for (let at = page; at !== undefined; at = parentOf(context, at)) {
    if (at === null || onChain.has(at) || chain.length > decodeCap.MOST_NESTED) return null;
    if (known.has(at)) {
      above = known.get(at);
      break;
    }
    onChain.add(at);
    chain.push(at);
  }
  // The page and its ancestors may be at most one more than MOST_NESTED, which
  // is the page and its MOST_NESTED ancestors.
  if (chain.length + above.nodes > decodeCap.MOST_NESTED + 1) return null;
  for (let i = chain.length - 1; i >= 0; i--) {
    // pdf-lib's own rule: the first of each entry it finds climbing from the page.
    above = { nodes: above.nodes + 1, found: INHERITED.map(([key], k) => chain[i].get(key) || above.found[k]) };
    if (i > 0) known.set(chain[i], above);
  }
  return above.found;
}

// Whether `page` has a /Parent chain that pdf-lib can climb to read the entries
// it inherits, as it does for a page's size, rotation and resources (frame.js,
// paint.js), and whether each of them is of a kind pdf-lib reads, and one that
// frame.js can draw on (INHERITED). The climb is a loop held to
// decodeCap.MOST_NESTED ancestors, and pages that share a chain climb it once
// (climb). An entry that pdf-lib reads as none is passed where INHERITED allows
// none.
function climbsReadably(context, page, known) {
  const found = climb(context, page, known);
  return found !== null && INHERITED.every(([, readable], k) => readable(context.lookup(found[k])));
}

// Whether the /Kids of every page tree node that pdf-lib's page count visits,
// the catalog's /Pages and each node it reaches through a /Kids, is an array,
// which pdf-lib's page count throws a raw error on where it is a number, a
// dictionary, a string, a name or a null, written there or reached by a
// reference, or is missing. pdf-lib visits a kid that is a page tree node, and
// takes any other for a page or for nothing, so a /Kids elsewhere is not read
// (build issue 149). It goes round in a loop with the nodes it has seen, so a tree
// thousands deep takes no stack, and a ring of /Kids ends. A /Pages that is no
// page tree node, as pdf-lib reads one, has no traverse to call, so it is false.
function kidsAreArrays(pdf) {
  const { context } = pdf;
  const root = context.lookup(pdf.catalog.get(PAGES));
  if (!(root instanceof PDFPageTree)) return false;
  const seen = new Set([root]);
  const todo = [root];
  while (todo.length > 0) {
    const kids = context.lookup(todo.pop().get(KIDS));
    if (!(kids instanceof PDFArray)) return false;
    for (let i = 0; i < kids.size(); i++) {
      const kid = context.lookup(kids.get(i));
      if (kid instanceof PDFPageTree && !seen.has(kid)) {
        seen.add(kid);
        todo.push(kid);
      }
    }
  }
  return true;
}

// What pdf-lib's copier (PDFObjectCopier, which copyPages uses) copies from `at`,
// an object it has reached: the values of the entries of a dictionary or of a
// stream's dictionary, in order, and the elements of an array. A page is copied
// without its /Parent and with the entries it inherits from the nodes above it,
// the first of each of INHERITED that climb finds, after its own: null for a page
// that climb cannot climb, since the copier climbs it by recursion to find
// them. Any other object has none, and is copied whole.
function copiedFrom(context, at, known) {
  if (at instanceof PDFPageLeaf) {
    const found = climb(context, at, known);
    if (found === null) return null;
    const own = at.entries().filter(([key]) => key !== PARENT).map(([, value]) => value);
    return [...own, ...INHERITED.flatMap(([key], k) => (!at.get(key) && found[k] ? [found[k]] : []))];
  }
  if (at instanceof PDFDict) return at.entries().map(([, value]) => value);
  if (at instanceof PDFArray) return at.asArray();
  if (at instanceof PDFStream) return at.dict.entries().map(([, value]) => value);
  return [];
}

// How many levels deep pdf-lib's copier may go from a page, as copiesWithinReach
// counts them. It is this walk's own limit and not decodeCap.MOST_NESTED, which
// holds a climb of a page's ancestors, one object for each level. This counts a
// dictionary, an array, a stream and a reference each as a level, so that a page
// links to the next page through four or five of them (its /Annots array, a link
// annotation, its /Dest array or its action and that action's /D array, and the
// next page), and a chain of linked pages is read to some hundred pages. The
// copier copies by recursion, a few calls for each level, and overflows Node's
// default stack at a depth that depends on the shape of the chain. The
// measurements are in the pull request of build issue 149: the shape that overflows soonest
// is pages that each name the next, and this limit is under half the depth at
// which that overflowed in the fewest of the runs, a margin that the stack a
// caller has used, or the difference from one run to the next, does not close. A
// change to it is held to the same measurement.
const MOST_COPY_DEPTH = 512;

// Whether pdf-lib's copier, as mergeDocuments in output.js runs it for the pages
// given in their order, goes no more than MOST_COPY_DEPTH objects deep from a
// page: the references it follows, and the dictionaries, arrays and streams it
// copies, each counted as one level, a reference and the object it names as one.
// A page 20,000 dictionaries deep, or a /Kids tree 5,000 deep, made
// mergeDocuments throw a RangeError (build issue 149), and a page that links to a page that
// links to a page, as many pages deep as MOST_COPY_DEPTH allows, is refused as
// the chain it is.
//
// This walks as the copier does, in a loop and not by recursion, depth first, in
// its order, and each reference or object once, as the copier takes each once
// (its traversedObjects) over all the pages given, so a ring ends and a wide
// graph, or pages that share a chain, cost no more than the objects they hold. It
// goes depth first because a page that names each of the dictionaries of a chain
// is as deep as the chain, when the first it names is the first of it, and a
// walk that went by the nearest route would find none of them deeper than one. It
// stops at the first level past the limit, so a chain of 20,000 costs about
// MOST_COPY_DEPTH steps. It is false there, and for a page that copiedFrom cannot
// climb. `known` is climb's.
function copiesWithinReach(context, pages, known) {
  const refs = new Set();
  const objects = new Set();
  // What the copier goes into on reaching `value`, as a frame of the entries it
  // goes through and how far it has got: undefined for a value it takes whole or
  // has taken, and null for a page to refuse.
  const enter = (value) => {
    let at = value;
    if (value instanceof PDFRef) {
      if (refs.has(value)) return undefined;
      refs.add(value);
      at = context.lookup(value);
      if (at === undefined) return undefined;
      if (at instanceof PDFRef) return { entries: [at], next: 0 };
    }
    // A number, a name or a string is copied whole, and is no level. The copier
    // copies a page afresh each time it is named, and any other dictionary, an
    // array or a stream once.
    if (!(at instanceof PDFDict || at instanceof PDFArray || at instanceof PDFStream)) return undefined;
    if (!(at instanceof PDFPageLeaf)) {
      if (objects.has(at)) return undefined;
      objects.add(at);
    }
    const entries = copiedFrom(context, at, known);
    return entries === null ? null : { entries, next: 0 };
  };
  for (const page of pages) {
    const entries = copiedFrom(context, page, known);
    if (entries === null) return false;
    const stack = [{ entries, next: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top.next === top.entries.length) {
        stack.pop();
        continue;
      }
      const next = enter(top.entries[top.next++]);
      if (next === null || (next !== undefined && stack.length > MOST_COPY_DEPTH)) return false;
      if (next !== undefined) stack.push(next);
    }
  }
  return true;
}

// Whether each page of pdf, pdf-lib's document, climbs readably and is copied
// within reach, the pages being those of the page count that has just read.
function pagesReadable(pdf) {
  const known = new Map();
  const nodes = pdf.getPages().map((page) => page.node);
  return nodes.every((node) => climbsReadably(pdf.context, node, known)) && copiesWithinReach(pdf.context, nodes, known);
}

// The same for bytes already read from file. The bundle builder and the check
// report read a file once, then load it here. Every stream is first counted
// within the decode cap, and an encrypted file refused as password-protected,
// marked encrypted, before pdf.js opens it. pdf.js and pdf-lib then read these
// same bytes, the ones the SHA-256 is taken from (pdf.js a copy, which it keeps).
// Bytes with no PDF header in their first 1,024 bytes, as the bundle builder
// knows a PDF, are refused first, since pdf.js takes some 40 times their size to
// say so. A file that would make pdf-lib or the drawing code throw a raw error
// later is refused last, here, before any of them throws it, with the words for
// a file that cannot be read: a /Kids that is no array (kidsAreArrays), which
// the page count throws on, a tree of /Kids nested so deep that the page count
// overflows the stack, and any page that pagesReadable refuses, which is a page
// whose /Parent chain pdf-lib cannot climb for its /Resources, size, crop box or
// rotation, whose /Rotate frame.js has no map for, or that pdf-lib's copier
// goes more than MOST_COPY_DEPTH references and objects deep in (build issue 149).
// An error that is not the file's, from the page count or anywhere else, is not
// refused and surfaces as itself.
async function loadPdf(bytes, file, inspect = async () => undefined) {
  const name = path.basename(file);
  const unreadable = () => new Refusal('unreadable', `${name} cannot be read as a PDF`, { file });
  if (!Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).subarray(0, 1024).includes('%PDF-')) throw unreadable();
  await decodeCap.refuseStreamsOverCap(bytes, file);
  let doc;
  try {
    doc = await reader.openPdf({ data: bytes });
  } catch (error) {
    if (error && error.name === 'PasswordException') throw new Refusal('unreadable', `${name} is password-protected`, { file, encrypted: true });
    throw unreadable();
  }
  try {
    let pdf;
    try {
      pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
    } catch {
      throw unreadable();
    }
    // pdf-lib's own error for an encrypted file loses its class, so the file
    // is loaded and then asked.
    if (pdf.isEncrypted) throw new Refusal('unreadable', `${name} is password-protected`, { file, encrypted: true });
    // The shape of /Kids is checked ahead of the page count, which throws a raw
    // error on one that is no array, and the catch below holds as it was.
    if (!kidsAreArrays(pdf)) throw unreadable();
    let pages;
    try {
      pages = pdf.getPageCount();
    } catch (error) {
      // Only the overflow a deep tree causes is the file's. Any other error is
      // a fault of the machine or the code, and surfaces as itself.
      if (isStackOverflow(error)) throw unreadable();
      throw error;
    }
    if (pages !== doc.numPages || doc.numPages === 0 || !pagesReadable(pdf)) throw unreadable();
    return { sha256: sha256(bytes), pdf, pageCount: doc.numPages, found: await inspect(doc, pdf) };
  } finally {
    await reader.closePdf(doc);
  }
}

// A page number as a body might carry one: "3", "- 3 -", "Page 3", "3 of 14".
const PAGE_NUMBER = /^(?:page\s*)?[-\u2013\u2014]?\s*\d{1,5}\s*[-\u2013\u2014]?(?:\s*(?:of|\/)\s*\d{1,5})?$/i;

// Whether two boxes, each { left, right, top, bottom } on the page as the reader
// sees it, share any area.
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// A text item's box: its width, and from its height above the baseline to a
// descender below it.
const textBox = (it) => ({ left: it.left, right: it.left + it.width, top: it.top - it.height, bottom: it.top + 0.25 * it.height });

// What the body check reads on page n: the page-like numbers in its top and
// bottom 15%, and, when it has none and so will be stamped, whether text or paint
// sits where its stamp goes. pdfLibPage is the page in pdf-lib, whose content
// stream the paint check walks. The readers are called through their modules, so
// a test can stand in for one, as the store does with fs.
async function readBodyPage(page, n, font, pdfLibPage) {
  const items = await areas.placedItems(page);
  const numbers = items.filter((it) => it.band !== 'middle' && PAGE_NUMBER.test(it.str.trim()));
  if (numbers.length) return { numbers };
  const box = stampBox(page.getViewport({ scale: 1 }).width, n, font);
  const stamp = { left: box.left, right: box.right, top: box.top, bottom: box.baseline };
  if ((await reader.pageItems(page)).some((it) => overlaps(textBox(it), stamp))) return { numbers, covered: true };
  return { numbers, painted: (await paint.paintBoxes(page, pdfLibPage)).some((b) => overlaps(b, stamp)) };
}

// Reads each body page's top 15% and bottom 15% (spec F2). A page whose numbers
// are all one bare number at the top right equal to its page keeps it and is not
// stamped. Any other page number refuses the body, naming its pages. Then, since
// the app never draws over the body's content, each page to be stamped is read
// where its stamp goes (the box the shared stamp draws in, for `font`): text
// there refuses the body, and an image or a drawing there is listed in `painted`
// for a warn, since the app cannot see whether that paint is content. A page that
// pdf.js cannot read, or whose content pdf-lib cannot decode within a cap, refuses
// `file`, naming the page. doc is the body in pdf.js and pdf the same in pdf-lib.
async function checkBody(doc, font, file, pdf) {
  const own = [];
  const problems = new Map();
  const covered = [];
  const painted = [];
  for (let n = 1; n <= doc.numPages; n++) {
    let read;
    try {
      read = await readBodyPage(await doc.getPage(n), n, font, pdf.getPage(n - 1));
    } catch (error) {
      throw new Refusal('unreadable', `${path.basename(file)} cannot be read as a PDF. Page ${n} could not be read.`, { file, pages: [n], cause: error.message });
    }
    const { numbers } = read;
    if (numbers.length === 0) {
      if (read.covered) covered.push(n);
      else if (read.painted) painted.push(n);
      continue;
    }
    // A number the page keeps: bare, at the top right, and equal to its page.
    const keeps = (it) => it.band === 'top' && it.side === 'right' && areas.isWhole(it.str.trim()) && Number(it.str) === n;
    const bad = numbers.find((it) => !keeps(it));
    if (!bad) {
      own.push(n);
      continue;
    }
    const where = bad.band === 'top' && bad.side === 'right' ? 'at the top right, not equal to the page number' : `at the ${bad.band} ${bad.side}`;
    if (!problems.has(where)) problems.set(where, []);
    problems.get(where).push(n);
  }
  if (problems.size) {
    const pages = [...problems.values()].flat().sort((a, b) => a - b);
    const where = [...problems].map(([w, ps]) => `${w} on ${pageList(ps)}`).join(', and ');
    throw new Refusal(
      'body-numbered',
      `The body PDF already carries page numbers on ${pageList(pages)} (${where}). Court Bundler never draws over the body. Export the body again without page numbers, then add it again.`,
      { ruleId: 'ST-EXH-PAGE', pages },
    );
  }
  if (covered.length) {
    throw new Refusal(
      'body-corner',
      `Text on the body PDF's ${pageList(covered)} sits where the page number goes, at the top right. Court Bundler never draws over the body. Export the body with a clear top-right corner, then add it again.`,
      { ruleId: 'ST-EXH-PAGE', pages: covered },
    );
  }
  return { own, painted };
}

// The warn for body pages whose stamp sits over an image or a drawing.
const paintedLine = (pages) => ({
  ruleId: 'ST-EXH-PAGE',
  status: 'warn',
  pages,
  detail: `The stamp on the body's ${pageList(pages)} sits over an image or a drawing at the top right. Court Bundler cannot see whether that is content, so a person checks those pages.`,
});

// Checks the inputs and reads every file. Resolves with what the build needs, or
// rejects with a Refusal. Nothing is written.
async function preflight(i, fonts) {
  const shape = checkShape(i);
  checkCharacters(fonts, shape);
  const stat = await fsp.stat(i.matter).catch(() => null);
  if (!stat || !stat.isDirectory()) throw new Refusal('matter', `The matter folder ${i.matter} does not exist. Choose the matter folder again.`);

  let body = { file: null, pageCount: i.body.pageCount, own: [], painted: [] };
  if (filled(i.body.file)) {
    // The page cap runs first, as the bundle builder and the check report
    // run it, so a body it refuses is refused before pdf.js is asked for a
    // page's text or annotations (build issue 134).
    const { found, ...r } = await readPdf(i.body.file, (doc, pdf) => {
      decodeCap.refuseOverCap(pdf, i.body.file);
      return checkBody(doc, fonts.regular, i.body.file, pdf);
    });
    body = { file: i.body.file, ...r, ...found };
  }
  const exhibits = [];
  for (const [n, e] of shape.exhibits.entries()) exhibits.push({ ...e, ...(await readPdf(i.exhibits[n].file)) });
  return { ...shape, body, exhibits };
}

module.exports = { preflight, loadPdf, checkBody, paintedLine, PAGE_NUMBER, MOST_COPY_DEPTH };
