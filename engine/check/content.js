'use strict';

// Reads a page's content stream for the paint check: its bytes, decoded through
// pdf-lib, and its operators with their operands (ISO 32000-1 section 7.8.2).
// pdf-lib reads the page's objects but not the operators of its content, so a
// small lexer here does. Operands are numbers, booleans, names as { name } (still
// coded, as PDFName.of takes them), arrays, and dictionaries as Maps. A string
// comes as STRING, since the paint check reads none. An inline image (BI, its
// dictionary, ID, its data, EI) comes as the operator EI with its dictionary as
// its operand, as pdf.js gives it. Its data is skipped, and the operator
// carries where the lexer found it, as data: start, the offset just after
// the byte that follows ID, and end, the offset just after the last byte
// pdf.js 6.4.299 gives the image, which the lexer finds as pdf.js's own
// parser does (imageEnd). The page cap reads an inline image's own filters
// from those bytes (build issue 139). data also carries what pdf.js's search for that
// end costs beyond one pass over the data: reread, the bytes it read in
// search of a filter's end marker that the data has none of, which it then
// reads again, and judged, how many times it read the bytes after an EI as
// content to judge whether the EI ends the image. endless says that
// pdf.js's search never returns. The lexer builds a bounded part of a
// long word, of long operands and of a deep one (MOST_COMMAND, MOST_BUILT and
// MOST_DEEP), so that reading one costs no more than its bytes. An operator
// whose operands hold values the lexer passed over and did not build carries
// how many, as passed, and an inline image's data says whether any were of
// its dictionary, as cut, and whether its dictionary holds a reference, as
// referred. The lexer keeps each array it built that holds a reference or
// a value passed over, at any depth, as unread, since the page cap refuses
// a colour space array written in a glyph procedure that it has not read
// whole (build issue 139). The lexer also counts the bytes of the strings it
// passes, which operators sets in the counts a caller gives it, since the
// page cap counts what pdf.js keeps of the text a glyph procedure shows.

const { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream } = require('pdf-lib');
const predictor = require('./predictor');

const lookup = (dict, key) => dict.lookup(PDFName.of(key));
const number = (dict, ...keys) => {
  const v = keys.map((k) => lookup(dict, k)).find((x) => x !== undefined);
  return v instanceof PDFNumber ? v.asNumber() : undefined;
};

// The code of the error a stream throws when it decodes past its budget.
const OVER_CAP = 'DECODE_CAP';

// A content stream's bytes, decoded through each layer of its filters in turn,
// that layer's predictor undone after it, taken from budget.left, the bytes
// its page may still decode. Each layer is decoded to its end before the next
// layer reads what it gives. pdf-lib's decoders grow their buffers through
// ensureBuffer, so a guard there throws before a layer that decodes past the
// budget is held in full, and unpredict throws before a layer's predictor
// gives more than the budget has left. A layer pdf.js reads as empty before it
// reads a byte of it (readAsEmpty) gives no bytes here too, and its decoder is
// not made. Only the last layer's bytes are taken from the budget. budget.read
// is set to how many raw bytes the first layer's decoder read, also when a
// layer throws, and to 0 where there is no layer, the first one is read as
// empty or its decoder could not be made.
function streamBytes(stream, budget) {
  const over = () => Object.assign(new Error(`content decodes to more than ${budget.cap} bytes`), { code: OVER_CAP });
  let bytes;
  if (stream instanceof PDFRawStream) {
    bytes = stream.contents;
    budget.read = 0;
    for (const [i, dict] of layers(stream.dict).entries()) {
      if (readAsEmpty(dict)) {
        bytes = new Uint8Array(0);
        continue;
      }
      const decoded = decodePDFRawStream({ dict, contents: bytes });
      let raw = decoded;
      for (; raw && typeof raw.ensureBuffer === 'function'; raw = raw.stream) {
        const grow = raw.ensureBuffer;
        raw.ensureBuffer = function ensureBuffer(requested) {
          if (requested > budget.left) throw over();
          return grow.call(this, requested);
        };
      }
      try {
        bytes = unpredict(decoded.decode(), dict, budget.left);
      } finally {
        if (i === 0) budget.read = raw ? raw.pos - raw.start : 0;
      }
    }
  } else {
    bytes = stream.getUnencodedContents();
  }
  budget.left -= bytes.length;
  if (budget.left < 0) throw over();
  return bytes;
}

// The dictionary of each layer of a stream's filters, as pdf.js reads them
// (Parser.filter). A stream whose /Filter is not an array is one layer, its
// own dictionary. A chain's layers are its filters in turn, each as a stream
// of that one filter, with the entry at its own place of an array of
// /DecodeParms, a reference followed, and with no parameters where they are
// not an array or the array has no entry there. A filter of a chain that is
// not a name throws, as pdf-lib's own reading of a chain does.
function layers(dict) {
  const filters = lookup(dict, 'Filter');
  if (!(filters instanceof PDFArray)) return [dict];
  const given = lookup(dict, 'DecodeParms');
  return filters.asArray().map((_, i) => dict.context.obj({ Filter: filters.lookup(i, PDFName), DecodeParms: given instanceof PDFArray && i < given.size() ? given.lookup(i) : undefined }));
}

// The names of the LZW filter, full and short.
const LZW = ['LZWDecode', 'LZW'];

// Whether pdf.js reads the layer of dict, the dictionary of a stream of one
// filter, as an empty stream before it reads a byte of it: an LZW filter whose
// parameters are not a dictionary and are not null, 0, false or an empty
// string. pdf.js asks them for /EarlyChange before it makes the layer's
// decoder, which throws, and gives an empty stream (Parser.makeFilter).
function readAsEmpty(dict) {
  const filter = lookup(dict, 'Filter');
  if (!(filter instanceof PDFName && LZW.includes(filter.decodeText()))) return false;
  const parms = lookup(dict, 'DecodeParms');
  return !(parms instanceof PDFDict) && Boolean(predictor.parameterOf(parms));
}

// Undoes the predictor of one layer as pdf.js undoes it (Parser.makeFilter),
// through the port in predictor.js. dict is the dictionary of a stream of one
// filter, as layers gives it. A predictor is undone after a Flate or an LZW
// filter only, and only where the parameters are a dictionary, each parameter
// read as pdf.js reads it and a null one kept, since pdf.js reads /BPC null in
// place of /BitsPerComponent. A layer pdf.js reads as empty (readAsEmpty)
// gives no bytes, whatever bytes it is given. Past cap it throws OVER_CAP's
// code before it allocates what the predictor gives. Parameters the port
// refuses throw its UNREADABLE_PARMS code, and a PNG row of a type pdf.js does
// not know its ROW_TYPE code, with the rows before it. A dictionary that holds
// a chain of filters throws a TypeError, since a chain's predictors are undone
// a layer at a time.
function unpredict(bytes, dict, cap = Infinity) {
  const filter = lookup(dict, 'Filter');
  if (filter instanceof PDFArray) throw new TypeError("unpredict reads one layer's dictionary, and this one holds a chain of filters");
  if (!(filter instanceof PDFName && predictor.FILTERS.includes(filter.decodeText()))) return bytes;
  if (readAsEmpty(dict)) return new Uint8Array(0);
  const parms = lookup(dict, 'DecodeParms');
  if (!(parms instanceof PDFDict)) return bytes;
  const params = {};
  for (const key of predictor.KEYS) params[key] = predictor.parameterOf(parms.context.lookup(parms.get(PDFName.of(key), true)));
  const shape = predictor.predictorOf(params);
  if (!shape) return bytes;
  const over = (length) => Object.assign(new Error(`content's predictor gives ${length} bytes, more than the ${cap} it may still decode`), { code: OVER_CAP });
  return predictor.unpredicted(bytes, shape, { cap, over });
}

// A pdf-lib page's content: its streams, read as one with a line break between each.
function pageContent(pdfLibPage, budget) {
  const contents = pdfLibPage.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => pdfLibPage.doc.context.lookup(ref)) : [contents];
  const parts = streams.filter((s) => s instanceof PDFStream).map((s) => streamBytes(s, budget));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    out[at + p.length] = 10;
    at += p.length + 1;
  }
  return out;
}

const isWhite = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelimiter = (c) => c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;
const isRegular = (c) => c !== undefined && !isWhite(c) && !isDelimiter(c);
const isDigit = (c) => c >= 0x30 && c <= 0x39;
// The white space of pdf.js's searches for the end of an inline image (its
// isWhiteSpace, pdf.worker.mjs line 6957): four of the six bytes its lexer
// passes over as white space.
const isSpace = (c) => c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;
// A brace, or a ")" or ">" that closes nothing, as the lexer gives each. No
// operator takes one, and operators passes over each, but pdf.js's parser
// takes one for a value where a dictionary's value starts, so the lexer
// must give it (build issue 139).
const STRAY = 'stray';

// A string or a hex string, as an operand: the paint check reads none.
const STRING = Object.freeze({ string: true });
// The most bytes of a word that is no number, name or string that pdf.js's
// lexer builds before it throws (build issue 139).
const MOST_COMMAND = 128;
// The most values the lexer builds of the operands of one operator, the
// elements of their arrays and the entries of their dictionaries together,
// and how deep it builds them (build issue 139). An inline image's dictionary has the
// bound to itself. pdf.js has neither bound. A real operator is far under
// both: the longest operands are the arrays of TJ and the dictionary of an
// inline image.
const MOST_BUILT = 1024;
const MOST_DEEP = 32;
// How many values v holds that are no array or dictionary: itself, or those
// of each element of an array and each entry of a dictionary.
const leavesOf = (v) => (Array.isArray(v) ? v.reduce((n, e) => n + leavesOf(e), 0) : v instanceof Map ? [...v.values()].reduce((n, e) => n + leavesOf(e), 0) : 1);

class Lexer {
  constructor(bytes) {
    this.bytes = bytes;
    // The same bytes as a Buffer, with no copy made, for the text of a name,
    // made when the first name is read.
    this.text = null;
    this.at = 0;
    // What the searches for the end of inline image data have found
    // missing (imageEnd), made at the first inline image.
    this.missing = null;
    // The byte after an ID that is no white space, until the token it
    // starts is read (glued), or -1.
    this.glue = -1;
    // Whether an array or a dictionary read so far holds a BI where pdf.js
    // makes an inline image of it (value).
    this.nested = false;
    // The values built of the operands read since the last operator that
    // pdf.js knows, and the values passed over and not built since
    // operators last gave an operator (build issue 139).
    this.built = 0;
    this.passed = 0;
    // How many references the arrays, the dictionaries and the inline
    // images' dictionaries read so far hold between them (after, build issue 139).
    this.refs = 0;
    // The arrays built that do not hold all that pdf.js reads there (value,
    // build issue 139): one with a reference at any depth, which pdf.js looks up in
    // the file, and one with a value passed over. The page cap reads this
    // of an array alone, a colour space array that cs or CS sets.
    this.unread = new WeakSet();
    // The bytes of the strings passed, as they are written, a literal
    // string between its brackets and a hex string between its angle
    // brackets, the two delimiters among them (build issue 139).
    this.shown = 0;
  }

  // The next token: a number, a boolean, null, STRING, { name }, { op }, or one
  // of '[', ']', '<<', '>>' and STRAY. undefined at the end.
  token() {
    if (this.glue >= 0) return this.glued();
    const b = this.bytes;
    for (;;) {
      while (this.at < b.length && isWhite(b[this.at])) this.at++;
      if (this.at >= b.length) return undefined;
      const c = b[this.at];
      if (c === 0x25) {
        while (this.at < b.length && b[this.at] !== 10 && b[this.at] !== 13) this.at++;
      } else if (isDigit(c) || c === 0x2b || c === 0x2d || c === 0x2e) {
        return this.number();
      } else if (c === 0x28) {
        const from = this.at;
        this.skipString();
        this.shown += this.at - from;
        return STRING;
      } else if (c === 0x3c && b[this.at + 1] === 0x3c) {
        this.at += 2;
        return '<<';
      } else if (c === 0x3c) {
        const from = this.at;
        const end = b.indexOf(0x3e, this.at);
        this.at = end < 0 ? b.length : end + 1;
        this.shown += this.at - from;
        return STRING;
      } else if (c === 0x3e && b[this.at + 1] === 0x3e) {
        this.at += 2;
        return '>>';
      } else if (c === 0x5b || c === 0x5d) {
        this.at++;
        return c === 0x5b ? '[' : ']';
      } else if (c === 0x2f) {
        this.at++;
        return { name: this.word() };
      } else if (isDelimiter(c)) {
        // A brace, or a stray ")" or ">", which no operator takes.
        this.at++;
        return STRAY;
      } else {
        return this.command();
      }
    }
  }

  // A number as pdf.js's lexer reads it: a sign or two, digits with at most one
  // point, a minus among the digits passed over, and an end at the first other
  // byte, so "15re" is 15 and then re. A sign or point with no digit is 0.
  number() {
    const b = this.bytes;
    let sign = 1;
    let divideBy = 0;
    if (b[this.at] === 0x2d) {
      sign = -1;
      this.at++;
      if (b[this.at] === 0x2d) this.at++;
    } else if (b[this.at] === 0x2b) this.at++;
    while (b[this.at] === 10 || b[this.at] === 13) this.at++;
    if (b[this.at] === 0x2e) {
      divideBy = 10;
      this.at++;
    }
    if (!isDigit(b[this.at])) return 0;
    let value = b[this.at++] - 0x30;
    for (; this.at < b.length; this.at++) {
      const c = b[this.at];
      if (isDigit(c)) {
        if (divideBy) divideBy *= 10;
        value = value * 10 + (c - 0x30);
      } else if (c === 0x2e && !divideBy) divideBy = 1;
      else if (c !== 0x2d) break;
    }
    return sign * (divideBy ? value / divideBy : value);
  }

  // An operator as pdf.js's lexer reads it: once the bytes so far make a known
  // operator, it ends where one more byte would not, so "ref" is re and then f.
  // A byte outside printable ASCII followed by one inside it is an operator alone.
  // pdf.js's lexer throws where a word would pass MOST_COMMAND bytes
  // (Lexer.getObj, pdf.worker.mjs lines 17719 to 17721), and reads no more of
  // the stream. This one builds no more of such a word either, so that a long
  // one costs no more than its bytes to pass over (build issue 139), and gives it as its
  // first MOST_COMMAND bytes, which make no operator. It reads on after the
  // word, where pdf.js stops, as it did before it had the bound.
  command() {
    const b = this.bytes;
    const first = b[this.at++];
    let word = String.fromCharCode(first);
    if ((first < 0x20 || first > 0x7f) && b[this.at] >= 0x20 && b[this.at] <= 0x7f) return { op: word };
    let known = KNOWN.has(word);
    while (isRegular(b[this.at])) {
      const longer = word + String.fromCharCode(b[this.at]);
      if (known && !KNOWN.has(longer)) break;
      if (word.length === MOST_COMMAND) {
        while (isRegular(b[this.at])) this.at++;
        break;
      }
      word = longer;
      known = KNOWN.has(word);
      this.at++;
    }
    if (word === 'true' || word === 'false') return word === 'true';
    if (word === 'null') return null;
    return { op: word };
  }

  word() {
    const start = this.at;
    while (isRegular(this.bytes[this.at])) this.at++;
    this.text ??= Buffer.from(this.bytes.buffer, this.bytes.byteOffset, this.bytes.length);
    return this.text.toString('latin1', start, this.at);
  }

  // The token that the byte this.glue starts, with the bytes at this.at
  // after it. pdf.js's lexer holds the byte after ID while its parser takes
  // the image's data, and reads on from that byte when the image is made
  // (Parser.makeInlineImage, pdf.worker.mjs lines 17110 to 17184, which
  // moves the stream and not the lexer's held byte), so a byte there that
  // is no white space is read twice: it is lost to the data, and it starts
  // the first token after the image, as the B of a BI or as a q. The token
  // is read from a copy of that byte and the bytes after the image, a copy
  // twice as long each time the token does not end inside it, so that the
  // copies cost no more than a pass over the token's own bytes.
  glued() {
    const b = this.bytes;
    const first = this.glue;
    this.glue = -1;
    for (let size = 256; ; size *= 2) {
      const joined = new Uint8Array(Math.min(size, b.length - this.at) + 1);
      joined[0] = first;
      joined.set(b.subarray(this.at, this.at + joined.length - 1), 1);
      const lexer = new Lexer(joined);
      const token = lexer.token();
      if (lexer.at === joined.length && this.at + size < b.length) continue;
      this.at += lexer.at - 1;
      this.shown += lexer.shown;
      return token;
    }
  }

  // A literal string, with its nested brackets and escapes, to its closing ")".
  skipString() {
    const b = this.bytes;
    let depth = 0;
    for (; this.at < b.length; this.at++) {
      const c = b[this.at];
      if (c === 0x5c) this.at++;
      else if (c === 0x28) depth++;
      else if (c === 0x29 && --depth === 0) {
        this.at++;
        return;
      }
    }
  }

  // The value a token starts: an array or a dictionary is read to its end.
  // What the lexer builds of the operands of one operator is bounded (build issue 139),
  // so that long ones or a deep one cost no more than their bytes to read:
  // at most MOST_BUILT values, the elements of their arrays and the entries
  // of their dictionaries together, as this.built counts them and operators
  // sets it back, and arrays and dictionaries MOST_DEEP deep, depth counting
  // those the value is in. A value past either bound is read and not built,
  // and each value in it that is no array or dictionary is counted in
  // this.passed. An array or a dictionary too deep is given as an empty one.
  // An array and a dictionary end where pdf.js's own parser ends each
  // (Parser.getObj, pdf.worker.mjs lines 16807 to 16873), so that the
  // tokens after one are those pdf.js reads there (build issue 139): an array ends at
  // its "]" alone. In a dictionary pdf.js passes over one token that is no
  // name and takes the next for a key, and takes whatever token follows a
  // key for its value, a closing bracket too, which is not kept here.
  // pdf.js makes an inline image of a BI in an array, or where a
  // dictionary's value starts, and reads its data as it does any image's.
  // This lexer reads such a BI as a word and says so in this.nested, for
  // the page cap to refuse, since no operator paints such an image.
  value(token, depth = 0) {
    if (depth > 0 && token && token.op === 'BI') this.nested = true;
    if (token !== '[' && token !== '<<') return token;
    if (depth === MOST_DEEP) {
      this.pass(token);
      return token === '[' ? [] : new Map();
    }
    let ints = 0;
    // Both counts only rise while one value is read, so a rise says that
    // an array holds a reference or a value passed over (this.unread).
    const before = this.refs + this.passed;
    if (token === '[') {
      const items = [];
      for (let t = this.token(); t !== undefined && t !== ']'; t = this.token()) {
        ints = this.after(ints, t);
        const v = this.value(t, depth + 1);
        if (v !== STRAY && this.kept(v)) items.push(v);
      }
      if (this.refs + this.passed > before) this.unread.add(items);
      return items;
    }
    const dict = new Map();
    for (let k = this.token(); k !== undefined && k !== '>>'; k = this.token()) {
      ints = this.after(ints, k);
      const key = k === null ? undefined : k.name;
      if (key === undefined) continue;
      const v = this.token();
      if (v === undefined) break;
      ints = this.after(ints, v);
      const held = this.value(v, depth + 1);
      if (typeof held !== 'string' && this.kept(held)) dict.set(key, held);
    }
    return dict;
  }

  // How many integers in a row end at t, a token just read of an array, a
  // dictionary or an inline image's dictionary, up to two, from ints, how
  // many ended at the token before it. An R straight after two is a
  // reference (build issue 139), which this.refs then counts. pdf.js's parser makes
  // a reference of an integer, an integer and an R where it reads a value
  // (Parser.getObj, pdf.worker.mjs lines 16861 to 16869), which each
  // element of an array is, and looks it up in the file. In a dictionary it
  // makes none of the three where the first stands for a key, and they are
  // taken for a reference here all the same, since no file made to the
  // standard holds them there. An integer is a number with no fraction, as
  // it is to pdf.js, whose lexer reads a number as number does.
  after(ints, t) {
    if (ints === 2 && t && t.op === 'R') this.refs++;
    return Number.isInteger(t) ? Math.min(2, ints + 1) : 0;
  }

  // Whether v, a value just read, is one of the MOST_BUILT values that may
  // be built. One that is not is counted as passed over.
  kept(v) {
    if (this.built < MOST_BUILT) {
      this.built++;
      return true;
    }
    this.passed += leavesOf(v);
    return false;
  }

  // Reads to the end of the array or the dictionary that token, just read,
  // opened, without building it, and counts each token in it that opens or
  // closes nothing as a value passed over, a dictionary's keys among them.
  // Each array and dictionary inside it ends where value ends one, and a BI
  // where value would say so sets this.nested. open holds one byte for each
  // one open, so that a deep one costs no more than its bytes to pass:
  // ARRAY, or for a dictionary whether a key or a value comes next.
  pass(token) {
    const [ARRAY, KEY, VALUE] = [0, 1, 2];
    let open = new Uint8Array(64);
    let depth = 1;
    open[0] = token === '[' ? ARRAY : KEY;
    for (let t = this.token(); t !== undefined; t = this.token()) {
      const top = open[depth - 1];
      const closes = top === ARRAY ? t === ']' : top === KEY && t === '>>';
      if (closes) {
        if (--depth === 0) return;
        continue;
      }
      const bracket = typeof t === 'string';
      if (top === KEY) {
        if (t && t.name !== undefined) open[depth - 1] = VALUE;
        if (!bracket) this.passed++;
        continue;
      }
      if (top === VALUE) open[depth - 1] = KEY;
      if (t && t.op === 'BI') this.nested = true;
      if (t !== '[' && t !== '<<') {
        if (!bracket) this.passed++;
        continue;
      }
      if (depth === open.length) {
        const longer = new Uint8Array(2 * depth);
        longer.set(open);
        open = longer;
      }
      open[depth++] = t === '[' ? ARRAY : KEY;
    }
  }

  // An inline image's dictionary, read up to ID, after which its data is
  // skipped to where pdf.js reads on after it. this.data says where the
  // data lies, whether any value of the dictionary was passed over and not
  // built (cut), whether the dictionary holds a reference at any depth
  // (referred, build issue 139), and what imageEnd found of the search for the data's
  // end. A value passed over is not read for a reference, and cut says so.
  inlineImage() {
    const dict = new Map();
    const before = this.passed;
    const refs = this.refs;
    let ints = 0;
    for (let k = this.token(); k !== undefined && !(k && k.op === 'ID'); k = this.token()) {
      ints = this.after(ints, k);
      const v = this.token();
      if (v === undefined || (v && v.op === 'ID')) break;
      ints = this.after(ints, v);
      if (!k || k.name === undefined) continue;
      const held = this.value(v, 1);
      if (typeof held !== 'string' && this.kept(held)) dict.set(k.name, held);
    }
    // One byte separates ID from the data, white space in a file made to
    // the standard. One that is none starts the token after the image.
    const held = this.bytes[this.at];
    const start = Math.min(this.at + 1, this.bytes.length);
    this.missing ??= { finders: new Set(), lastDCT: undefined };
    const found = imageEnd(this.bytes, start, dict, this.missing);
    this.at = found.next;
    if (held !== undefined && !isWhite(held)) this.glue = held;
    this.data = { start, end: found.end, cut: this.passed > before, referred: this.refs > refs, reread: found.reread, judged: found.judged, endless: found.endless };
    return dict;
  }
}

// An inline image's entry under its short or its long key ("W" or "Width").
const entry = (dict, short, long) => (dict.has(short) ? dict.get(short) : dict.get(long));

// Where pdf.js 6.4.299 ends the data of an inline image, and where it reads
// on after it, are found below as its own parser finds them
// (Parser.makeInlineImage and the four searches it calls, pdf.worker.mjs
// lines 16875 to 17184), step for step, since an image that ends at another
// byte here would leave the page cap reading other operators than pdf.js
// makes (build issue 139). pdf.js takes no size from the image's dictionary. Each
// search below gives the offset just after the data, or NO_MARKER.
const NO_MARKER = -1;
// What the search under DCT gives where pdf.js's own never returns.
const ENDLESS = -2;
const E = 0x45;
const I = 0x49;

// The JPEG markers that pdf.js's search reads a segment's length after.
const hasLength = (m) => (m >= 0xc0 && m <= 0xcf && m !== 0xc8) || (m >= 0xda && m <= 0xef) || m === 0xfe;
const EOI = Buffer.from([0xff, 0xd9]);
// Whether the bytes end with such a marker, where a search under DCT that
// reaches it is ENDLESS.
const endsAtMarker = (b) => b.length >= 2 && b[b.length - 2] === 0xff && hasLength(b[b.length - 1]);

// The end of data under DCT, just after its EOI marker, as pdf.js seeks it
// (findDCTDecodeInlineStreamEnd): each FF and the byte after it are a
// marker, and after a marker that has a length it passes that many bytes,
// or reads the two bytes of a length under 3 as data. ENDLESS where the
// bytes end just after such a marker: pdf.js finds no length there, steps
// back two bytes all the same, to the marker's FF, and reads the marker
// again without end.
function dctEnd(b, start) {
  let pos = start;
  while (pos < b.length) {
    if (b[pos++] !== 0xff || pos >= b.length) continue;
    const marker = b[pos++];
    if (marker === 0xff) pos--;
    else if (marker === 0xd9) return pos;
    else if (hasLength(marker)) {
      if (pos === b.length) return ENDLESS;
      // With one byte left pdf.js finds no length either, and steps back to
      // the marker's second byte, so it passes nothing.
      const length = pos + 1 < b.length ? (b[pos] << 8) + b[pos + 1] : 0;
      pos += length > 2 ? length : 0;
    }
  }
  return NO_MARKER;
}

// The end of data under ASCII85, as pdf.js seeks it
// (findASCII85DecodeInlineStreamEnd): just after the ">" of a tilde, any
// white space and a ">", or just after the white space of a tilde, white
// space and EI.
function a85End(b, start) {
  for (let pos = start; pos < b.length; ) {
    if (b[pos++] !== 0x7e) continue;
    const tilde = pos;
    while (pos < b.length && isSpace(b[pos])) pos++;
    if (b[pos] === 0x3e) return pos + 1;
    if (pos > tilde && b[pos] === E && b[pos + 1] === I) return pos;
  }
  return NO_MARKER;
}

// The end of data under ASCIIHex, just after its first ">", as pdf.js seeks
// it (findASCIIHexDecodeInlineStreamEnd).
function hexEnd(b, start) {
  const at = b.indexOf(0x3e, start);
  return at < 0 ? NO_MARKER : at + 1;
}

const FINDERS = new Map(Object.entries({ DCT: dctEnd, DCTDecode: dctEnd, A85: a85End, ASCII85Decode: a85End, AHx: hexEnd, ASCIIHexDecode: hexEnd }));

// Where pdf.js reads on after data that ends at its filter's marker
// (inlineStreamSkipEI): one byte after the first E and I it meets, whatever
// that byte is, or at the end of the bytes. An E after an E starts no EI.
function pastEI(b, from) {
  let state = 0;
  for (let pos = from; pos < b.length; ) {
    const c = b[pos++];
    if (state === 2) return pos;
    state = state === 0 ? (c === E ? 1 : 0) : c === I ? 2 : 0;
  }
  return b.length;
}

// Whether pdf.js takes the bytes at `at`, which follow an EI and a white
// space, for content, so that the EI ends an image (the inner part of
// findDefaultInlineStreamEnd). The next 15 bytes must be printable ASCII, a
// line end, or a NUL with no NUL after it among them. Then pdf.js reads the
// next 75 bytes with a lexer of their own, up to the first operator that
// has the operands it takes before it: a word that is no operator, a
// bracket, a brace or the end of the 75 bytes ends the search with no, and
// an operator with other operands than its own sets the count back to
// nought. found.judged counts each time that lexer is made. Where pdf.js's
// lexer would throw, on a ")" or on a sign with no digit, this says no, or
// reads the sign as a number, and reads on, where pdf.js stops reading
// the stream.
function startsContent(b, at, found) {
  const near = Math.min(at + 15, b.length);
  for (let i = at; i < near; i++) {
    const c = b[i];
    if (c === 0 && (i + 1 === near || b[i + 1] !== 0)) continue;
    if (c !== 10 && c !== 13 && (c < 0x20 || c > 0x7f)) return false;
  }
  found.judged++;
  const lexer = new Lexer(b.subarray(at, at + 75));
  let operands = 0;
  for (;;) {
    const t = lexer.token();
    if (t === undefined || typeof t === 'string') return false;
    if (t === null || t.op === undefined) {
      operands++;
      continue;
    }
    const most = ANY_NUMBER_MOST.get(t.op);
    const n = t.op === 'BI' ? 0 : OPERANDS.get(t.op);
    if (most === undefined && n === undefined) return false;
    if (most === undefined ? operands === n : operands <= most) return true;
    operands = 0;
  }
}

// Where the data of an inline image ends and where pdf.js reads on, as
// { end, next }, for data that starts at start under the dictionary given.
// Under DCT, ASCII85 or ASCIIHex, as the image's /F or /Filter or the first
// of its array names it, pdf.js seeks the filter's own end marker. With no
// such filter, or no marker, the data ends before the first EI that a
// space, a line feed or a carriage return follows, and then either the end
// of the bytes or bytes that startsContent takes for content
// (findDefaultInlineStreamEnd). An I after an EI starts no EI. With no such
// EI the data runs to the last EI that one of those three bytes follows,
// or to the end of the bytes. pdf.js takes the EI and the byte after it,
// and one white-space byte before it, for no data, so data that ends with
// the bytes has three or four bytes fewer, and none where it is shorter.
// reread counts the bytes of a search for a marker that found none, each
// of which the second search reads again, and judged each call of
// startsContent that read the bytes as content. missing holds, for the
// stream, the searches that found no marker, none of which finds one later,
// and the last offset at which a search under DCT can end: that of the
// last EOI in the bytes, or of a marker that has a length where the bytes
// end with one. So a search that fails costs this lexer a pass over the
// rest of the bytes once for ASCII85 and for ASCIIHex, and under DCT each
// time such an end lies ahead that the search passes inside a segment.
// pdf.js makes that pass each time, which is what reread is for.
function imageEnd(b, start, dict, missing) {
  const found = { end: start, next: start, reread: 0, judged: 0, endless: false };
  let filter = entry(dict, 'F', 'Filter');
  if (Array.isArray(filter)) filter = filter[0];
  const finder = FINDERS.get(filter && filter.name);
  if (finder) {
    let at = NO_MARKER;
    if (finder === dctEnd) {
      missing.lastDCT ??= endsAtMarker(b) ? b.length - 2 : Buffer.from(b.buffer, b.byteOffset, b.length).lastIndexOf(EOI);
      if (missing.lastDCT >= start) at = dctEnd(b, start);
    } else if (!missing.finders.has(finder)) {
      at = finder(b, start);
      if (at === NO_MARKER) missing.finders.add(finder);
    }
    if (at === ENDLESS) return Object.assign(found, { end: b.length, next: b.length, endless: true });
    if (at !== NO_MARKER) return Object.assign(found, { end: at, next: pastEI(b, at) });
    found.reread = b.length - start;
  }
  let state = 0;
  let last = 0;
  let pos = start;
  let ended = false;
  while (pos < b.length && !ended) {
    const c = b[pos++];
    if (state !== 2) state = state === 0 ? (c === E ? 1 : 0) : c === I ? 2 : 0;
    else {
      state = 0;
      if (c !== 0x20 && c !== 10 && c !== 13) continue;
      last = pos;
      ended = pos === b.length || startsContent(b, pos, found);
    }
  }
  if (!ended) pos = last || b.length;
  found.next = pos;
  found.end = Math.max(start, pos - (isSpace(b[pos - 4]) ? 4 : 3));
  return found;
}

// How many operands each operator takes, as pdf.js 6.4.299 reads them (its
// EvaluatorPreprocessor.opMap). SC, SCN, sc and scn take any number.
const OPERANDS = new Map(
  [
    ['q Q h S s f F f* B B* b b* n W W* BT ET T* ID EMC BX EX', 0],
    ["w J j M ri i gs Tc Tw Tz TL Tr Ts Tj TJ ' CS cs G g sh EI Do MP BMC", 1],
    ['d m l Tf Td TD d0 DP BDC', 2],
    ['" RG rg', 3],
    ['v y re K k', 4],
    ['cm c Tm d1', 6],
  ].flatMap(([ops, n]) => ops.split(' ').map((op) => [op, n])),
);
const ANY_NUMBER = new Set(['SC', 'SCN', 'sc', 'scn']);
// The most operands pdf.js's opMap gives each of them, which only its
// search for the end of an inline image holds an operator to
// (startsContent).
const ANY_NUMBER_MOST = new Map([['SC', 4], ['SCN', 33], ['sc', 4], ['scn', 33]]);
// Every word pdf.js's lexer knows, for where an operator ends: the operators, BI,
// and the beginnings of BMC, BDC, true, false and null.
const KNOWN = new Set([...OPERANDS.keys(), ...ANY_NUMBER, 'BI', 'BM', 'BD', 'true', 'fa', 'fal', 'fals', 'false', 'nu', 'nul', 'null']);
// Spare operands kept for a later operator short of them. pdf.js keeps them all,
// but it stops a stream at 34 operands in a row, where the walk reads on, so only
// the last of them are kept here, more than a real stream leaves.
const SPARE = 1024;
// The most values the spare operands may hold between them, as leavesOf
// counts them (build issue 139). pdf.js stops at 34 operands in a row, so the few that
// a real stream leaves over are far under it.
const MOST_SPARED = 2 * MOST_BUILT;

// Each operator of a content stream in turn, as { op, args }, with its operands
// counted as pdf.js counts them: an operator given too many keeps the last ones
// and leaves the rest for a later operator given too few, an operator still short
// of operands is skipped, and an unknown operator leaves its operands for the next.
// Where counts is given, its shown is set, as each operator is given and at
// the end, to the bytes of the strings the lexer has passed so far (build issue 139),
// which the page cap counts of a glyph procedure, its nested to whether
// an operand read so far holds a BI that pdf.js makes an inline image of
// (Lexer.value), and its unread to the set of the arrays built that hold a
// reference or a value passed over, which says so of an operand whichever
// operator takes it. What is given is the same with it
// as without.
function* operators(bytes, counts = null) {
  const lexer = new Lexer(bytes);
  const tell = () => {
    counts.shown = lexer.shown;
    counts.nested = lexer.nested;
    counts.unread = lexer.unread;
  };
  let args = [];
  let spare = [];
  // How many values the spare operands hold between them, as leavesOf counts
  // them (build issue 139).
  let spared = 0;
  // Moves the first count operands to spare in one pass, as moving them one at a
  // time would make a long run of operands quadratic. The oldest are dropped
  // where there are too many, and until those left hold at most MOST_SPARED
  // values between them, so that operands left over cost no more to keep
  // than a few operators build (build issue 139).
  const spill = (count) => {
    for (let i = Math.max(0, count - SPARE); i < count; i++) {
      spare.push(args[i]);
      spared += leavesOf(args[i]);
    }
    args = args.slice(count);
    let dropped = 0;
    const most = spare.length > 2 * SPARE ? SPARE : spare.length;
    while (spare.length - dropped > most || (spared > MOST_SPARED && dropped < spare.length)) spared -= leavesOf(spare[dropped++]);
    if (dropped) spare = spare.slice(dropped);
  };
  for (let t = lexer.token(); t !== undefined; t = lexer.token()) {
    // pdf.js drops the keyword null, and a stray close of an array or a dictionary.
    if (t === null || t === ']' || t === '>>' || t === STRAY) continue;
    if (t.op === undefined) {
      args.push(lexer.value(t));
      // An operator takes only the last few, so a long run is cut as it grows.
      if (args.length > 2 * SPARE) spill(args.length - SPARE);
      continue;
    }
    let op = t.op;
    // Where an inline image's data lies, for the EI that its BI makes.
    let data = null;
    if (op === 'BI') {
      lexer.built = 0;
      args.push(lexer.inlineImage());
      op = 'EI';
      data = lexer.data;
    }
    const n = OPERANDS.get(op);
    if (n === undefined && !ANY_NUMBER.has(op)) continue;
    if (n !== undefined && args.length > n) spill(args.length - n);
    if (n !== undefined) {
      while (args.length < n && spare.length) {
        const back = spare.pop();
        spared -= leavesOf(back);
        args.unshift(back);
      }
    }
    if (n === undefined || args.length === n) {
      const found = { op, args };
      if (data) found.data = data;
      if (lexer.passed) found.passed = lexer.passed;
      lexer.passed = 0;
      if (counts) tell();
      yield found;
    }
    args = [];
    lexer.built = 0;
  }
  if (counts) tell();
}

module.exports = { operators, pageContent, streamBytes, unpredict, entry, leavesOf, STRING, OVER_CAP, KNOWN };
