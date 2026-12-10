'use strict';

// The decode cap on a source (F9 of the review of build issue 17, and F1 and F2 of the
// review of build issue 19), the cap the exhibit set's paint check keeps: MAX_DECODED bytes.
// A stream that inflates past what the machine holds would stop the app, so a
// source is refused, naming the file, before it is read past the cap. There are
// two parts.
//
// Every stream. Before pdf-lib loads a source and before pdf.js opens it,
// refuseStreamsOverCap finds each stream object in the file's bytes, holding
// none after it is counted, and counts what each layer of its filters decodes
// to, holding none of it past the cap, and refuses a stream that decodes past
// the cap: an object stream that pdf-lib decodes as it loads, a font's ToUnicode
// map that pdf.js decodes as it reads text, an image, or any other. Object
// streams count between them, since pdf-lib keeps what each holds. All the
// streams' layers may decode to at most limits.decodedMost between them, and
// their Flate counts, Brotli layers, layers pdf-lib decodes, predictors and
// hashes may take at most limits.stepsMost steps between them, since a layer
// can read much and give nothing (F1 of review-34), or read little and give
// much (build issue 55). Each stream is also charged a floor of steps as the scan finds
// it, and so is each reading of its references, each reader's key set, each
// filter of its chain under each key set and each decode call, each before
// its work (build issue 136), so a file of many streams of no data is refused as too
// much work before they are read. An encrypted file is refused first, as
// password-protected, also where the floors of its streams pass the budget
// before the scan has found them all, as far as scan's encryptedFrom finds
// its /Encrypt. loadPdf, the one reader the bundle builder, the check report
// and the exhibit set share, runs it first.
//
// Each page. Its content streams, each counted as often as /Contents lists it,
// since the reader reads it that often, every form under /XObject, tiling
// pattern, shading stream, Type 3 glyph procedure and soft mask group form
// (build issue 104) its resources reach, those inside them included, and every stream
// of its annotations' appearances, each of these once, may decode to at most
// the cap between them. These count whether or not pdf.js on the app's path
// decodes each of them (build issue 53). What pdf.js parses beside those streams, for
// each content stream it reads with a /Resources dictionary, counts to the
// same cap (build issue 139): each function, a floor, its stream and each element of
// its arrays of numbers, each sample of a sampled function's table, a
// PostScript function's instance, its code and the nodes pdf.js's compile
// of it makes, each tint transform, each
// Indexed colour space's lookup stream and palette, each point of a
// function based shading's grid and each point of a mesh shading that a
// Type 3 font's own /Resources lead to (paintedIn), each as
// often as pdf.js parses it, and each ICC profile once (parsedIn). What
// pdf.js keeps of those parses for the whole document, under each colour
// space it is handed by a reference (colourOf) and of each shading that a
// Type 3 font's glyph procedures may send out (overCap), counts once more,
// to one sum for the document, which may be at most the cap too. The same
// sum holds what pdf.js keeps of each Type 3 font a page reaches: a floor
// for the font, each entry of its /CharProcs, each operator, each operand
// and each byte of a string of its glyph procedures, and the decoded size
// of each image that a glyph procedure draws, or that a stream it reaches
// is taken to draw, and of each inline image of a glyph procedure and of a
// stream it reaches (overCap and paintedBy).
// Each is counted through the layers of its filters as the scan counts a stream
// (P2 and P3 of build issue 23, R3 of build issue 34), so a predictor between two layers, and a filter
// pdf.js passes over, are read where pdf.js reads them. The pages' Flate
// counts, Brotli layers, layers pdf-lib decodes, predictors and hashes have a
// budget of limits.stepsMost steps of their own, and the walk that finds each
// page's streams is charged to it for each entry it reads, since a resources
// dictionary that the pages share is read once for each page (build issue 103). A page
// may be walked twice: where the path of the walk passes MOST_NESTED the
// page is walked once more, and each entry of both walks is charged (build issue 140).
// So is what the page cap itself reads of each page: each page tree node it
// climbs to a /Resources the page inherits, and each element of its
// /Contents. Each stream the page cap counts is charged the stream's floor
// of steps before each count of it, one count for each of the ways pages
// reach it that overCap names, and its key sets, layers and decode calls
// theirs, as in the scan (build issue 136). Each parse of a function and each sample of
// a table is charged steps too, and so is what a parse decodes, copies,
// compiles and evaluates, as the charges after STEPS_A_TABLE_SAMPLE price it
// (build issue 139). The bundle builder refuses such a file
// when it is added, the check report before it reads it, and the exhibit set
// before it reads a page of its body. Images are not content here, and none
// is decoded as an image. An image's own streams, a font's and an inline
// image's data are counted as streams the page reaches are, and what pdf.js
// keeps of a Type 3 font, and of the images its glyph procedures draw,
// counts to the sum for the document (build issue 139). Each parse beyond the first
// that the operators of a page's content streams make of a form, a tiling
// pattern, a soft mask's group form and a glyph procedure counts the
// stream once more, with each image that parse fetches again and each
// font it loads again (drawnBy). Each parse of a stream that a glyph
// procedure reaches counts what the dictionary it is read with holds once
// more, each shading its operators paint again, each colour space array
// its operators set, the /CS written as an array in the /Group of each
// form its Do operators build and of each soft mask's group form its gs
// operators build, with the mask's /TR, once for each build, the decoded
// sizes of its inline images, and to the sum for the document what pdf.js
// keeps of the parse (repaintedBy). A colour space array that a cs or a CS
// operator of such a stream sets, which holds a reference or a value the
// lexer passed over, makes the file unreadable, since the page cap has not
// read all that pdf.js parses there (repaintedBy). The sum for the
// document counts each load beyond the first of a font written in a form,
// a Type 3 font by the factor of a later load and any other by the floor
// of a kept load and a charge for each byte of its streams (overCap).
//
// A DCT layer's frame (build issue 134). pdf.js decodes a DCT layer of a stream it reads
// as content, and allocates the whole frame the layer's header declares
// first. The page cap decodes no such layer. It reads the frame header,
// counts the bytes pdf.js would allocate for the frame as a layer's length,
// refuses as unreadable a frame that alone is past the cap, or whose header
// it cannot size, and charges the pages' budget of steps for the frame's
// samples on each page that reaches the stream (overCap and pdfjsFrames).
//
// A stream, or a page's content, whose decoded length the scan cannot work out
// is refused as unreadable, with words that say so (F2 of review-34), and so
// is one with a chain of more than MOST_LAYERS filters, and a stream with more
// than MOST_READINGS readings of its references, none of the first
// MOST_READINGS past the cap (build issue 54). A file with a number the scan takes that
// pdf.js reads as another number than pdf-lib is refused as one that cannot be
// read (build issue 71), and so is one in which a page reaches a stream or a Type 3 font
// more than MOST_NESTED deep (build issue 103) by its nearest route (build issue 140), a ring of
// functions, a chain of more than MOST_NESTED functions or colour spaces, a
// sampled function whose table alone is past the cap or cannot be sized, a
// function with an element that is no number in one of the arrays of
// numbers the page cap charges by the element, or a PostScript function
// whose code the page cap cannot read as pdf.js reads it or whose blocks
// nest more than MOST_NESTED deep, a mesh shading that a glyph procedure
// may paint and that pdf.js would read without end or whose bytes the page
// cap cannot read as pdf.js reads them, an inline image whose dictionary
// holds a reference or a value the page cap's lexer passed over, an inline
// image under DCT whose data pdf.js would read without end, a content
// stream with a BI inside an operand, a Type 0 font whose first descendant
// is a Type 3 font,
// or in which the colour spaces, the shadings, the Type 3 fonts and the
// images their glyph procedures draw that pdf.js keeps for the document
// hold more than the cap between them (build issue 139).
//
// The file's sections, in its order, each with the declaration of the function,
// constant or class it starts at, to search for as it is written here:
//   The scan's limits, and the charges of the step budget: const MOST_HEADERS
//   The page cap's walk of a page's streams, and of what pdf.js parses beside them (build issue 139): const RESOURCES
//   The page cap's count of a page's streams, and its refusal: function pageStreamLength
//   The number pdf.js reads from a numeral, and the byte tests the header index shares: const isWhite
//   The filters the decoders know, and the most a Flate layer gives: const FLATE_MOST
//   The index of the object headers: const MOST_DIGITS
//   The errors thrown, the words of their refusals and the step budget's spend: const UNREADABLE
//   A number read two ways, and the wrap of pdf-lib's own parsers that marks them: class NumberReadTwoWays
//   The stream scan, its constants and its parser: const LOWER_CASE_ESCAPE
//   The readings of a stream's references: const MOST_READINGS
//   The Flate, Brotli and predictor counts, and the answers kept: function inflated
//   A DCT layer's frame, as pdf.js sizes it: const DCT =
//   A stream's filters and their parameters: const PARMS
//   A stream's decoded length: function* decodedSteps
//   The stream scan's refusal: async function refuseStreamsOverCap
//   The exports: module.exports

const crypto = require('node:crypto');
const path = require('node:path');
const zlib = require('node:zlib');
const { PDFArray, PDFBool, PDFContext, PDFDict, PDFName, PDFNumber, PDFNull, PDFObjectParser, PDFObjectStreamParser, PDFParser, PDFRawStream, PDFRef, PDFStream } = require('pdf-lib');
const content = require('./content');
const { streamBytes, OVER_CAP } = content;
const flate = require('./flate-count');
const predictor = require('./predictor');
const { compileCount } = require('./ps-compile-count');
const { MAX_DECODED } = require('./paint');
const { Refusal } = require('../exhibits/refusal');
const { count } = require('./numbers');

const FORM = PDFName.of('Form');
const LENGTH = PDFName.of('Length');

// The most object headers the scan reads in one file (J4 of build issue 23). Each object
// has two, its own and its "endobj", so this is about a million objects, and
// the scan's arrays hold 32 bytes for each header, at most 64 MiB.
const MOST_HEADERS = 2 ** 21;
// The most the scan's parses read between them, as times the file's length.
const PARSED_MOST = 4;
// The most the decoders read past the streams' first "endstream" between them
// (R1 of the gate of build issue 23), as times the file's length and bytes more.
const READ_PAST = { times: PARSED_MOST, more: 2 ** 20 };
// The most the scan's decoders give between them, over every layer of every
// stream of one file, counted as they decode (R4 of build issue 34). Each stream is held
// to the cap, but a file of many streams each under it could keep the scan
// decoding for as long as it has streams. Sixteen caps is far more than a
// court document's streams decode to. It bounds what the decoders give, not
// the work a Flate count does, since a Flate layer can read much and give
// nothing: STEPS_MOST bounds that.
const DECODED_MOST = 16 * MAX_DECODED;
// The most steps the counts of one scan take between them, over every layer of
// every stream: each Flate layer, the first and the later ones, as
// flate-count.js counts them (F1 of review-34), and each Brotli layer, layer
// pdf-lib decodes, predictor and hash, as STEPS_A_BYTE charges them, and in
// the page cap each entry it reads of a page, in its walk of the page's
// resources and annotations and before it, as STEPS_AN_ENTRY charges it
// (build issue 103), and each parse of a function and each sample of a sampled
// function's table that pdf.js makes, as STEPS_A_FUNCTION and
// STEPS_A_TABLE_SAMPLE charge them, with what the charges after those two
// price of a parse (build issue 139). Each stream a scan counts is
// charged a floor of steps too, and so
// is each reading of its references, each reader's key set, each filter of
// its chain under each key set and each decode call, as STEPS_A_STREAM,
// STEPS_A_READING, STEPS_A_KEY_SET, STEPS_A_LAYER and STEPS_A_CALL charge
// them (build issue 136).
// Each scan of a file, the stream scan and the page cap, has this budget of
// its own. It is far more than a court document takes, and little enough that
// a scan at the slowest step measured passes it in seconds, not minutes.
const STEPS_MOST = 2 ** 30;
// The steps the budget is charged for each byte read by the work outside the
// Flate counts, which a reading of a stream's references or a reader's keys
// can repeat: a Brotli layer decoded, a predictor undone, the SHA-256 by
// which a layer's answer is kept, and a layer of LZW, ASCIIHex, ASCII85 or
// RunLength decoded by pdf-lib (build issue 55). The Flate step is the unit, so each of
// those factors but LZW's is set (build issue 142) so that a step of its work takes no
// longer than the slowest Flate step. A factor is the steps a byte read (for
// the predictor, a byte of the larger of what it reads and what it gives) of
// its filter's slowest point, over the time of an empty dynamic Flate block,
// the step of F1 of review-34, timed in the same process, rounded up to a
// whole number. A point is timed in at least nine fresh processes, its figure
// is the median of them, and the factor is the largest of the figures of three
// such runs on the code as it ships. The slowest point is the one of the
// highest median in a sweep of the filter's parameters over their ranges (build issue 97)
// and in the points that sweep timed once (build issue 142), among the points that give at
// most four bytes for each byte they read, since the output charge below pays
// for the rest.
// The slowest points are these. Brotli: many tiny compressed meta-blocks of a
// few literals each, with one block type and a prefix code of one symbol for
// each of literals, commands and distances, in a stream of a window of 2^17,
// which cost by the meta-block and not by the byte, so they cost more a byte
// than empty metadata blocks. The predictor: TIFF rows at 1 bit a component
// with 4 colours and 2 columns, which pdf.js undoes a bit at a time. ASCIIHex:
// a filler byte after each digit pair, 0xb2 or 0x9f, which time alike. ASCII85:
// the character z in every place of a group, which gives four bytes for each
// byte read. RunLength: a literal run of 2 bytes and then a repeat run of 6,
// since pdf-lib reads each run by a call of its own. LZW's slowest point is a
// clear code every 17 codes, /EarlyChange 0, and each code naming the newest
// entry of the table. Its factor is not set from that point, which measured
// above the factor. A factor at that point refused scanned bundles of LZW
// images that were read before, so LZW stays at 5 as it was before build issue 142, and
// build issue 157 charges LZW by its work. A layer of LZW, ASCIIHex, ASCII85 or RunLength
// is also charged output steps for each byte it gives, as a Flate count
// charges a step for each byte it gives, since LZW and RunLength can give far
// more than they read: LZW codes that each name the longest entry of the table
// give some 2,500 bytes for each byte read, and no charge on what a layer
// reads bounds that. A Brotli layer is charged them too (build issue 89), since 64 MiB of
// spaces at the largest window come from under 100 bytes of it, and 4 GiB of a
// block repeated, which decodedMost lets through, took the stream scan alone
// longer than its whole budget of steps. The SHA-256 is charged half a step a
// byte (build issue 90), set on a Linux Skylake Xeon under Node 24.22.1, where it runs
// slower than on the PC build issue 34 set it on: the slowest of its runs on 1, 16 and 64
// MiB, against an empty dynamic Flate block step timed there, rounded up.
const STEPS_A_BYTE = { brotli: 19, predictor: 16, hash: 1 / 2, lzw: 5, asciiHex: 2, ascii85: 5, runLength: 15, output: 1 };
// The key of STEPS_A_BYTE for each layer pdf-lib decodes other than Flate.
const STEPS_OF = { LZWDecode: 'lzw', ASCIIHexDecode: 'asciiHex', ASCII85Decode: 'ascii85', RunLengthDecode: 'runLength' };
// The steps the budget is charged for each entry the page cap reads of a
// page (build issue 103). In its walk of the page's resources and annotations an entry
// is each value of a dictionary whose values it reads, each element of
// /Annots, the first element of a graphics state's /Font, and each
// lookup it makes on a dictionary, as streamsOf and appearancesOf name
// them, and each element it reads of a colour space's array, of an array of
// functions, of a function's arrays of numbers and of a function based
// shading's /Domain and /Matrix (build issue 139), as parsedIn, colourOf, parsesOf,
// parseOf, numbersOf, numberOf and gridPoints name them.
// Before the walk it is each
// page tree node read for the page's /Resources, as resourcesOf names them,
// and after it the lookup of the page's /Contents and each element of an
// array there. It is set as the
// SHA-256's charge was (build issue 90). A run times the page cap on files written
// for it, and an empty dynamic Flate block step. The files hold the
// kinds of entry the page cap is slowest on, shading patterns, shading
// streams and annotations with appearances, in one dictionary or array of
// them and in as many as a file may hold objects, with their objects in the
// order the dictionaries list them and shuffled against it, and besides
// them a deep page tree, a long chain of /Parent entries and long /Contents
// arrays. Each file is timed as the page cap meets it at the budget, over
// the entries a budget of steps lets through, the first page's among them,
// on which each stream is also counted for the first time. The run gives
// each file's time a charged entry over the time of the step. The charge is
// the slowest file's figure in the run where it is largest, of three runs,
// rounded up, so that in each run the entries timed of each file took no
// longer than the Flate steps they are charged. The entries of a file
// faster than the slowest are so charged more steps than they take.
// The entries build issue 139 added were in none of those files, and the charge was not
// set again for them. They were checked apart: the page cap was timed at the
// budget, against the step in the same process, on files of each kind of
// them, colour space arrays written in /ColorSpace and named by a reference,
// chains of names there, an array of functions, long /Functions arrays and
// long /Size arrays, each with its objects in order and shuffled, in three
// runs of fresh processes. Each file took less time than the Flate steps it
// was charged, so the charge stays.
const STEPS_AN_ENTRY = 610;
// The floors of steps the budget is charged for the work on a stream that no
// charge by the byte prices, since a stream of no data takes it too (build issue 136).
// Each is charged before the work it stands for, so a file of many streams
// is refused before they are read. STEPS_A_STREAM: each stream the stream
// scan finds, as its first pass finds it, and each stream the page cap
// counts, before each count of it, one count for each of the ways pages
// reach it that overCap names (build issue 134). STEPS_A_READING: each reading of a
// stream's references, as mostReading reads them. STEPS_A_KEY_SET: each
// reader's key set a stream is counted under, as decodedSteps takes them, in
// both scans. STEPS_A_LAYER: each filter of a chain under each key set,
// before layerDict reads its dictionary, and each filter a lone lost filter
// is tried as. STEPS_A_CALL: each decode call by its kind, a Flate count, a
// Brotli layer, a layer of each of the four filters pdf-lib decodes and a
// predictor whose rows are held, beside what STEPS_A_BYTE charges the call
// by the byte. A predictor takes its floor before those rows are read for
// their length, so one whose length is past the cap takes it and is not
// undone.
// They are set as STEPS_AN_ENTRY was. A run times the stream scan on files
// written for it, each of many streams of no data or of a few bytes, and an
// empty dynamic Flate block step in the same process. The files differ in
// one thing at a time: no filter, one image filter or a chain of 32, one
// reading or MOST_READINGS, one key set or two, one run of data or two, one
// layer or a chain of 32 of each filter the scan decodes, a Brotli, an LZW
// or an ASCIIHex layer before a Flate layer, and two Flate layers with a
// predictor between them and without, each with its objects in order and
// shuffled. The floor of a stream, a reading, a key set and a layer is the
// time of one of them over the time of the step, from two files that differ
// in how many they hold. A call floor is the larger of that figure and the
// least at which no file that makes the call took longer than the steps it
// is charged. Each is the largest of three runs, in either order, rounded
// up to two figures, so that in each of those runs the streams of each file
// took no longer than the Flate steps they are charged. A run timed while
// other work loaded the machine is left out and its file timed again. The
// layer floor is set on a chain whose answers are kept, since each reading
// and key set hashes a kept layer's data again to find its answer, and no
// charge by the byte prices the hash of a few bytes. The floors are set on
// the stream scan alone. Both scans are then timed at the budget, on files
// of a little more of each kind of stream than it lets through.
const STEPS_A_STREAM = 5800;
const STEPS_A_READING = 1600;
const STEPS_A_KEY_SET = 590;
const STEPS_A_LAYER = 2800;
const STEPS_A_CALL = { flate: 6000, brotli: 120000, lzw: 14000, asciiHex: 4000, ascii85: 4200, runLength: 4600, predictor: 30000 };
// The steps the pages' budget is charged for each sample of a DCT layer's
// frame that pdf.js decodes as content (build issue 134), as pdfjsFrames counts the
// samples charged. It is set in two parts. The first is set as the factors of
// STEPS_A_BYTE were (build issue 142): the slowest shape of a frame, timed in one read
// of a page for its text, a form that one page draws, less the same file
// with an empty form, over the samples it is charged and over the time of an
// empty dynamic Flate block step in the same process, rounded up to a whole
// number. A shape is timed in at least nine fresh processes, its figure is
// the median of them, and the part is the largest of the figures of three
// such runs. The second part is for the paths of the app that ask pdf.js for
// a page more than once: the check report of a bundle, whose check of the
// stamps and each of whose checks of the index pages reads a page's text,
// and the exhibit set's read of a body. Each is timed beside the one read on
// the largest frame, and on the most pages of the slowest shape, that the
// budget lets through at the first part, each less the same file with an
// empty form, in three runs of nine fresh processes each. The factor is the
// first part times the largest median ratio of a path's time to the one
// read's, rounded up to a whole number. The shapes timed for the first part
// were baseline and progressive frames of 1 to 255 components, with sampling
// factors of 1 to 15, a frame header alone and with scans: of each Huffman
// code length and value, of one component named many times, and many scans in
// one stream. The slowest is a baseline frame of one component with one scan
// whose data ends at once, which pdf.js reads on as zero bits, under a DC
// table and an AC table of one 16-bit code each, for the longest DC difference
// and for a coefficient of 15 bits with no run before it, so that each block
// reads the most bits a block can and holds no zero. A frame header alone is
// charged as that scan is, far more than it takes.
const STEPS_A_SAMPLE = 336;
// What the page cap counts for each parse of a function, and for each sample
// of a sampled function's table, that pdf.js makes beside decoding a stream
// (build issue 139), as parseOf counts them. pdf.js builds a function anew at each parse
// and holds every one it built under a stitching function, so functions that
// each name the next twice are parsed, and held, once for each way down.
// BYTES_A_FUNCTION is the floor each parse counts to its page's cap, a
// dictionary with no stream too, and STEPS_A_FUNCTION the floor of steps it
// is charged. A sampled function's table is an array of one number for each
// sample, sized by its /Size and /Range and not by its stream (getSampleArray,
// pdf.worker.mjs line 37779). BYTES_A_TABLE_SAMPLE is what a sample counts to
// the page's cap, the bytes V8 holds for a number of such an array, and
// STEPS_A_TABLE_SAMPLE the steps it is charged.
// The two charges of steps are set as the factors of STEPS_A_BYTE were
// (build issue 142). The shape is timed in one read of a page for its text, in a glyph
// procedure of a Type 3 font that the text sets, less the same file without
// the functions, over the parses or the samples it is charged and over the
// time of an empty dynamic Flate block step in the same process, rounded up
// to a whole number. A shape is timed in at least nine fresh processes, its
// figure is the median of them, and the charge is the largest of the figures
// of three such runs. The shapes timed for a parse were of an exponential
// function, a dictionary, since a stream's parse is charged its count as
// well: stitching functions that each name the next twice over it, as many
// parses as the cap lets through, and one stitching function that names it
// many times. The second is the slowest, since each parse there has its
// name read in one long dictionary too. The shapes timed for a sample were
// the largest table the cap lets through and a quarter of it, over a stream
// of no data, at 1, 8 and 32 bits a sample. The slowest is the largest at 32
// bits, for which pdf.js reads four bytes a sample. What a parse costs
// pdf.js beyond these is priced by the charges below.
const BYTES_A_FUNCTION = 2 ** 12;
const STEPS_A_FUNCTION = 3474;
const BYTES_A_TABLE_SAMPLE = 16;
const STEPS_A_TABLE_SAMPLE = 9;
// What the page cap counts for the costs of a parse that the four charges
// above do not price (build issue 139), each for one parse, as parseOf, colourOf,
// shadedOf and overCap's count add them.
//
// A stream. pdf.js decodes a function's stream and an Indexed colour space's
// lookup anew at each parse, and its decoder grows its buffer by doubling
// and copies the old one into the new (DecodeStream.ensureBuffer,
// pdf.worker.mjs lines 9334 to 9345), so it holds the old buffer beside the
// new one. BYTES_A_PARSED_BYTE is what each byte of the stream's counted
// length counts to the page's cap, set from the memory of a timed read as
// the charges below are, which was more than those two buffers, and
// STEPS_A_PARSED_BYTE the steps it is charged, beside the steps of the
// stream's count, since the count charges a step for each Flate match and
// pdf.js writes each byte. Not priced, and build issue 169's: what pdf.js holds for
// the layers of a stream of several filters beside its largest, since the
// stream's counted length is that of its largest layer alone
// (pageStreamLength).
//
// An array of numbers. pdf.js copies each array of a function's dictionary
// at each parse, an element by a reference fetched each time (Dict.getArray
// and toNumberArray, line 37760): /Domain, /Range, /Size, /Encode and
// /Decode of a sampled function (lines 37839 to 37859), /Domain, /C0 and /C1
// of an exponential one (lines 37934 to 37936), /Domain, /Bounds and /Encode
// of a stitching one (lines 37952 to 37972) and /Domain and /Range of a
// PostScript one (lines 37991 to 37992). BYTES_AN_ELEMENT and
// STEPS_AN_ELEMENT are what each element of those eight keys counts.
//
// A PostScript function. pdf.js compiles its code to a WebAssembly module
// and makes an instance of it at each parse (constructPostScript, lines
// 37990 to 38012, and buildPostScriptWasmFunction, lines 37446 to 37457).
// BYTES_A_PROGRAM is the memory of one instance, a WebAssembly page (line
// 36814), and STEPS_A_PROGRAM the steps of one compile and instance of the
// shortest code. Each byte of the code counts BYTES_A_CODE_BYTE and is
// charged STEPS_A_CODE_BYTE. The work of the compile is not bounded by the
// bytes of the code, so it is counted as pdf.js makes it, by the port
// ps-compile-count.js (compiledOf): each instruction the compile reads is
// charged STEPS_AN_INSTRUCTION, since pdf.js reads the rest of a block
// twice after an if that leaves the stack longer (lines 35487 to 35493),
// each pair of nodes it compares STEPS_A_COMPARE, since its compare goes
// down both values with no memory of what it compared (_nodesEqual, lines
// 35235 to 35256), each node it makes counts BYTES_A_NODE, and
// SEARCHED_BYTES_A_STEP bytes that the lexer's comment skip searches are
// charged a step, since it searches for both line ends from each comment
// to the end of the code (_skipComment, lines 34974 to 34979). Each visit
// pdf.js makes of the tree to mark the nodes named more than once is charged
// STEPS_A_VISIT (#markShared, lines 35406 to 35441). Each node its compiler
// to WebAssembly begins to compile, for as many outputs as /Range gives the
// function, counts BYTES_AN_EMITTED_NODE and is charged
// STEPS_AN_EMITTED_NODE, since that compiler compiles a condition again
// wherever it is named, past the local that keeps a node named more than
// once (_compileNodeAsBoolI32, lines 37254 to 37299, against _compileNode,
// lines 36880 to 36902), so its work is not bounded by the nodes of the
// tree. pdf.js runs the lexer, the parser and the compile once for
// WebAssembly and, where that gives no function, once more for its own code
// (lines 38003 to 38011, 36680 to 36681 and 36178), and the page cap does
// not work out for which codes it does, so each parse is charged the count
// COMPILES_A_PARSE times.
//
// An evaluation. pdf.js evaluates a tint transform at each of the entries of
// an Indexed colour space's palette when it parses the colour space
// (IndexedCS, lines 7777 to 7796, and AlternateCS.getRgbBuffer, lines 7736
// to 7766), and a shading's function at each sample or point when it parses
// the shading. PALETTE_ENTRIES is the most entries a palette has (line
// 9684), and each counts a byte for each name of the base (line 7784).
// STEPS_A_COMPONENT is the steps an entry is charged for each name of the
// base, and STEPS_A_RUN the steps for each unit of one evaluation, as
// parseOf keeps the units of a function in its runs.
//
// A shading. pdf.js evaluates the function of an axial or a radial shading
// at AXIAL_SAMPLES samples (RadialAxialShading, lines 11694 to 11712), and
// that of a function based shading at each point of a grid of at most
// MOST_GRID_STEPS steps a side, of which it keeps a mesh (FunctionBasedShading,
// lines 11890 to 11968). BYTES_A_POINT and STEPS_A_POINT are what each point
// of such a grid counts. STEPS_A_SHADING_SAMPLE and BYTES_A_SHADING_SAMPLE
// are what pdf.js does at each sample of an axial or a radial shading
// beside the evaluation, where it converts the sample's colour and keeps a
// colour stop for each sample whose colour leaves the line of those before
// it (lines 11713 to 11763). They are charged only for a shading that a
// glyph procedure paints, at each operator that paints it (repaintedBy),
// since pdf.js parses no shading for a page's own content on the app's
// path. They are set from reads by fresh processes of a file whose font
// has glyph procedures that each parse many axial shadings, over a
// function that makes a colour stop at each sample: the time and the peak
// memory over those of the same file's base, over the samples, at the
// costliest colour space of those timed.
//
// A mesh shading, of type 4 to 7. pdf.js reads its stream at each parse
// (MeshShading, lines 12082 to 12150): a vertex at a time for a free-form or
// a lattice mesh, keeping an array for its coordinates and one for its
// colour (lines 12151 to 12209), and a patch at a time for a Coons or a
// tensor mesh, each of which it then splits into a lattice of at most 21 by
// 21 points (_buildFigureFromPatch, lines 12452 to 12524). BYTES_A_VERTEX
// and STEPS_A_VERTEX are what each point of a mesh counts: a vertex, and for
// a patch PATCH_POINTS of them, the 16 points a patch has at most and the
// points of the largest lattice, since the split follows the patch's
// corners, which the page cap does not read (meshOf). pdf.js evaluates the
// mesh's /Function and converts a colour once for each vertex and at most
// four times for a patch (readComponents, lines 12050 to 12067), each
// charged STEPS_A_RUN for each of its units.
//
// What pdf.js keeps of a shading. While it parses the glyph procedures of a
// Type 3 font, pdf.js packs each function based or mesh shading that one of
// them paints into a buffer of its triangles and sends it to its other side
// (lines 40796 to 40799), which keeps it until the document is closed
// (pdf.mjs lines 23045 to 23047). BYTES_A_KEPT_POINT is what each point of
// such a shading counts to the sum of the document (overCap): a point of a
// function based shading's grid, and a point of a mesh as BYTES_A_VERTEX
// counts them.
//
// What pdf.js keeps of a colour space beside its functions. A colour space
// that pdf.js keeps for the document (colourOf) is an object of pdf.js's
// own, and an Indexed one holds the colours of its 256 entries at most
// (IndexedCS, lines 7783 to 7796). BYTES_A_KEPT_SPACE is what each kept
// colour space counts to the sum of the document beside the lasting bytes
// of its functions, of whatever kind it is, since counting more only
// refuses sooner.
//
// The charges are set as the four above were (build issue 142), but for the read that
// is timed: the first read a fresh process makes of the file, as the app
// reads a file once, where the four above took the least of three reads.
// Each is set from the slowest shape of its cost in a sweep of shapes, timed
// in that read of a page for its text, in a glyph procedure of a Type 3
// font that the text sets, less the same file without the cost, over the
// units it is charged and over the time of an empty dynamic Flate block step
// in the same process, rounded up to a whole number. A charge of bytes is
// the peak memory of that read over the same file's without the cost, over
// the units. A shape is timed in at least nine fresh processes, its figure
// is the median of them, and the charge is the largest of the figures of
// three such runs. The slowest shapes: for a stream, a sampled function of
// two samples over one Flate block of zeros, and for its bytes one that
// gives a little more than a power of two, where pdf.js's buffer has just
// doubled. For an element, a sampled function's /Domain with each element by
// a reference. For a program, stitching functions that each name the next
// twice over the code { 1 exch sub }. For a byte of code, its steps from
// code with no closing brace, which pdf.js's parser reads to its end and
// throws on, and its bytes from code of spaces alone, a little more than a
// power of two of them. The seven charges of the compile's count are set
// from the steps or the bytes of a read less what the charges above them
// here take of it, over the units the page is charged, the port's own run
// and each compile of the parse. For these seven and for a byte of code the
// read that is timed begins with the page cap's own count of the file, as
// the app counts a file before pdf.js reads it, since the port's run takes
// time of its own. Each is set from the slowest shape at the most code the
// budget of steps or the page's cap lets through at the charge, since a
// short code read by a fresh process pays once for code the engine has not
// run before. For an instruction, ifs in a row that each hold one ln of the
// one value on the stack. For a compare, ifs that each roll a stack of
// values that all differ, where pdf.js makes a ternary for each value and
// compares its two branches, in a function of more outputs than the compile
// gives, which pdf.js compiles twice. For a node, the shape of the compare
// with one output, which pdf.js compiles to WebAssembly, the memory of that
// compile over the nodes of both compiles charged. For the searched bytes,
// code of comments of one byte each that end at a line feed, the charge the
// whole bytes one step pays for at the slowest figure. For a visit, chains
// of unary operators left on the stack of a function of more outputs than
// the compile gives, less the same code with each chain popped at its end,
// which no output reaches, so the charge holds all that #markShared does
// for a node it reaches, its pass over its map at the end too. For a node
// emitted, the costliest operator to
// compile found in a sweep of them, sin, in a chain under a condition that
// pdf.js compiles again for each value of a stack an if rolls: its steps
// from a file of as many pages of it as the budget lets through, and its
// bytes from one page of it, whose memory rises in steps and not in a line
// with the nodes, so the charge is the largest figure of a sweep of the
// count of nodes up to the most the page's cap lets through at the charge.
// A node of another operator is charged the same, so it counts more than
// pdf.js takes for it.
// For a component, an Indexed colour space over a DeviceN of many
// names. For a run, one over a Separation whose tint transform is an
// exponential function of many elements under /C0, set by as many glyph
// procedures as the budget lets through at the charge. For a point, a
// sampled function over a grid of half the most steps a side, for its steps
// and its bytes. For a point of a mesh, its steps and its bytes from a
// lattice of as many vertices a row as it has rows, of 16 bits a coordinate
// and 1 bit a component, for each vertex of which pdf.js packs six, at the
// most vertices the page's cap lets through at the charge and at fewer,
// since its memory rises in steps, the read timed with the page cap's own
// count of the file, as the charges of the compile are. For a kept point,
// the memory still held when a collection is forced before each page is
// read, over the points of a page, from a function based shading of the
// most steps a side that two glyph procedures paint on each of five pages.
// For a kept colour space, the memory held the same way, over the colour
// spaces kept, from chains of Indexed colour spaces of 256 entries, each
// the base of the one before by a reference, on each of ten pages.
// BYTES_A_PROGRAM is not timed: it is the page pdf.js asks for.
const BYTES_A_PARSED_BYTE = 3;
const STEPS_A_PARSED_BYTE = 1;
const BYTES_AN_ELEMENT = 56;
const STEPS_AN_ELEMENT = 77;
const BYTES_A_PROGRAM = 2 ** 16;
const STEPS_A_PROGRAM = 35580;
const BYTES_A_CODE_BYTE = 10;
const STEPS_A_CODE_BYTE = 65;
const STEPS_AN_INSTRUCTION = 106;
const STEPS_A_COMPARE = 6;
const BYTES_A_NODE = 1209;
const SEARCHED_BYTES_A_STEP = 417;
const STEPS_A_VISIT = 40;
const STEPS_AN_EMITTED_NODE = 417;
const BYTES_AN_EMITTED_NODE = 3035;
const COMPILES_A_PARSE = 2;
const PALETTE_ENTRIES = 256;
const STEPS_A_COMPONENT = 3;
const STEPS_A_RUN = 3;
const AXIAL_SAMPLES = 840;
const STEPS_A_SHADING_SAMPLE = 182;
const BYTES_A_SHADING_SAMPLE = 159;
const MOST_GRID_STEPS = 512;
const BYTES_A_POINT = 119;
const STEPS_A_POINT = 106;
const PATCH_POINTS = 16 + 21 * 21;
const BYTES_A_VERTEX = 925;
const STEPS_A_VERTEX = 295;
const BYTES_A_KEPT_POINT = 71;
const BYTES_A_KEPT_SPACE = 1419;
// What the page cap counts for a page's fonts and images beyond the lengths
// of their streams (build issue 139).
// STEPS_A_LEXED_BYTE is charged for each byte of a content stream that the
// page cap reads the operators of, for its inline images and the names its
// Do operators draw (contentOf). STEPS_A_SOUGHT_BYTE is charged for each
// byte of a content stream for the search for BI in it (soughtIn), which
// every content stream is charged, read for its operators or not.
// STEPS_A_HELD_BYTE is charged for each byte that a Flate count holds of a
// content stream's last layer for that search (inflated) and did not copy
// from a match or a stored block. A byte it copied is charged a step by
// flate-count.js, which says how many there were, and no more here. The
// one count of the stream holds the bytes, so that the count for them
// decodes nothing again. The charge is set from the time of a count by a
// fresh process, of data that is all literals, which flate-count.js
// charges no more to hold than to count. What a held count of a few bytes
// costs beside them is within the call floor of a Flate count
// (STEPS_A_CALL).
// The next two are for what pdf.js's search for the end of an inline
// image's data costs beyond a pass over the data, as content.js's imageEnd
// counts it. STEPS_A_REREAD_BYTE is charged for each byte pdf.js reads in
// search of a filter's end marker that the data has none of: it reads to
// the end of the stream for each such image, and then seeks an EI from the
// start of the data. STEPS_A_JUDGED_EI is charged for each time pdf.js
// reads the bytes after an EI as content, with a lexer it makes for them,
// to judge whether the EI ends the image. Each is set from the time of one
// read of a file by a fresh process, on the slowest of the app's paths.
// BYTES_AN_IMAGE_BYTE is what a page counts for each byte of the decoded
// size of an image that a Type 3 font's glyph procedure draws, as imageSize
// gives it. pdf.js sizes the decoded image by its dictionary and not by its
// stream (PDFImage.createImageData, pdf.worker.mjs lines 39369 to 39515,
// and createMask, line 39111), and holds the stream's bytes and the image
// it makes of them at once. An image whose first filter is /JPXDecode it
// sizes by its stream, and decodes none of as the engine opens a document,
// as the comment of imageSize says.
// The others count to the sum of what pdf.js keeps for the document
// (overCap). BYTES_A_KEPT_IMAGE_BYTE is for each byte of that decoded size,
// since pdf.js sends the image a glyph procedure draws to its other side as
// a common object (_sendImgData, lines 40121 to 40127), which keeps it
// until the document is destroyed (pdf.mjs lines 23042 and 22852).
// BYTES_A_KEPT_FONT is the floor for each Type 3 font, which pdf.js keeps
// for the document (fontCache, lines 40571 to 40576) with the operator list
// of each glyph procedure (loadType3Data, lines 43169 to 43226), and sends
// to its other side (lines 43150 to 43160). BYTES_A_KEPT_PROC is for each
// entry of the font's /CharProcs, since pdf.js keeps an operator list for
// each name there, also where many names share one stream (line 43196).
// An operator list grows with what it holds, so BYTES_A_KEPT_OPERATOR is
// for each operator of each glyph procedure that builds no path, and
// BYTES_A_KEPT_OPERAND for each operand and for each operator that builds
// a path (PATH_OPERATORS), which pdf.js packs into the one operator that
// paints the path. A charge by the byte of a glyph procedure would count a
// font of long outlines at many times what pdf.js keeps of it.
// BYTES_A_KEPT_SHOWN_BYTE is for each byte of each string of a glyph
// procedure, as the string is written. A glyph procedure may set a font
// from its own font's /Resources and show text, and pdf.js keeps in the
// operator list the glyphs of each string shown, which it shares between
// strings that are the same alone (Font.charsToGlyphs, pdf.worker.mjs).
// The lexer gives a string with no length, so it counts their bytes apart
// (content.operators), a hex string's too, which holds half as many
// characters as bytes.
// BYTES_A_KEPT_OPERATOR is set from an operator that paints a path, the
// kind pdf.js keeps the most of, so a glyph procedure of other operators
// counts more than pdf.js keeps of it.
// Each is set as the charges after STEPS_A_TABLE_SAMPLE are, from one read
// of a file by a fresh process: from the peak memory of the read over that
// of a file of one page of plain text, with the most of the charge's own
// kind that the cap lets through, over the units the file holds. The peak
// is taken after pdf.js has done the work it left pending when the read
// returned, since it decodes a glyph procedure's image after the read of
// text resolves. A charge to the sum is set from that peak too, and not
// from the memory still held at the last page, which is less, since the
// peak is what the app's memory aim is held to. The page's charge is what
// that peak leaves over once the image's streams are counted, as the page
// counts them.
const STEPS_A_LEXED_BYTE = 19;
// The floor of steps for each parse beyond the first that pdf.js reads
// whole for text, of a form that shows text or draws a form (build issue 139,
// drawnBy): what pdf.js does for such a draw whatever the stream holds,
// the fetch of the stream, the set-up of its read and the hand-over of its
// text. It is set as the charges above were, from first reads by fresh
// processes on the slowest of the app's paths: a page that draws one small
// form of text as often as the budget lets through, over the same page
// that draws it once, for each draw more, less the other charges of a
// parse beyond the first. The same reads of a form that shows no text, and of a
// form of text drawn in a glyph procedure, each as often as the page cap
// lets through, cost less for each draw than those other charges, so such
// a parse takes no floor.
const STEPS_A_DRAW = 44000;
// What each load of a font beyond the first costs (build issue 139, drawnBy): a font
// that the own /Resources of a stream hold with no reference, which
// pdf.js translates anew for each parse of the stream, and for each later
// page that parses it, and keeps each time under a key of its own
// (loadFont, pdf.worker.mjs lines 40634 to 40641). STEPS_A_LOAD is the
// floor of steps for a load, what pdf.js does to translate a font whatever
// its streams hold (translateFont, line 42862), and STEPS_A_LOADED_BYTE is
// for each byte of the font's streams, which it reads at each load, as it
// does the /ToUnicode (readToUnicode, lines 42265 and 42506), beyond the
// steps that the count of each stream took. The others count to the sum of
// what pdf.js keeps for the document (overCap). BYTES_A_KEPT_LOAD is the
// floor for each such load of a font that is no Type 3 font,
// BYTES_A_KEPT_LOADED_FILE_BYTE is for each byte of its font files, the
// streams under /FontFile, /FontFile2 and /FontFile3 of its descriptor
// and of its first descendant's, from which pdf.js builds the font that
// it keeps for each load (the Font of line 43092), and
// BYTES_A_KEPT_LOADED_BYTE is for each byte of its other streams. A Type
// 3 font counts for each such load what the sum counts of its first load,
// times KEPT_A_RELOAD, since pdf.js keeps more of a font it loads from a
// form than the charges of a Type 3 font above count.
// Each is set as STEPS_A_DRAW is, from first reads by fresh processes on
// the slowest of the app's paths, of a page that draws as often as the
// page cap lets through a form whose own /Resources hold a font, over the
// same page that draws it once, for each draw more, less the other charges
// of such a parse and load: the steps from the time, and the kept bytes
// from the peak memory, taken after pdf.js has done the work it left
// pending. The floors and the rates are told apart by a font with a short
// /ToUnicode and one with a long, and the rate of a font file is the most
// that a font with a TrueType file and one with a CFF give, each at two
// lengths of the file. The floor of steps is set from the pages
// of many loads alone. A read of a file also takes a fixed cost that no
// load takes, which swells the cost of each load where the loads are few,
// and no floor of a load should take it. A file that the sum for the
// document stops at few loads is left to the sum, which holds it within
// the aims that the charges are set against. The factor is the most that
// the peak of a Type 3 font of one glyph procedure and of one of many
// gives over what the sum counted for the loads.
const STEPS_A_LOAD = 121000;
const STEPS_A_LOADED_BYTE = 18;
const BYTES_A_KEPT_LOAD = 160000;
const BYTES_A_KEPT_LOADED_BYTE = 2.3;
const BYTES_A_KEPT_LOADED_FILE_BYTE = 17;
const KEPT_A_RELOAD = 2.6;
// What the sum for the document counts more for each parse on the glyph
// path of a form that a Do draws and of a soft mask's group form that a
// gs sets (build issue 139, repaintedBy). pdf.js builds each between a begin and an
// end that it adds to the operator list it keeps for the font, each with
// operands of its own (buildFormXObject, lines 40096 and 40115), which the
// operators and operands of the stream do not count: BYTES_A_KEPT_DRAW.
// Where the form has a /Group it adds the begin and the end of a group
// too, with the options of the group (lines 40109 to 40113):
// BYTES_A_KEPT_GROUP. Each is set as the charges to the sum above are,
// from the peak memory of first reads by fresh processes over that of a
// file of one page of plain text: of a glyph procedure that draws a small
// form as often as the sum lets through, over what the sum counted of it,
// for each draw, and of the same with a /Group on the form, over the
// first, for each draw.
const BYTES_A_KEPT_DRAW = 1300;
const BYTES_A_KEPT_GROUP = 1200;
const STEPS_A_SOUGHT_BYTE = 1;
const STEPS_A_HELD_BYTE = 1.6;
const STEPS_A_REREAD_BYTE = 1.6;
const STEPS_A_JUDGED_EI = 3200;
const BYTES_AN_IMAGE_BYTE = 2;
const BYTES_A_KEPT_IMAGE_BYTE = 2;
const BYTES_A_KEPT_FONT = 2 ** 16;
const BYTES_A_KEPT_PROC = 5700;
const BYTES_A_KEPT_OPERATOR = 1200;
const BYTES_A_KEPT_OPERAND = 32;
const BYTES_A_KEPT_SHOWN_BYTE = 33;
// The operators of a content stream that build a path, which pdf.js keeps
// as numbers of the path that a later operator paints (build issue 139).
const PATH_OPERATORS = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're']);
// The most objects the scan reads for an /Encrypt once the floors of a file's
// streams have passed the budget of steps (build issue 136), as scan's encryptedFrom
// reads them.
const MOST_SOUGHT = 64;

// The cap each read takes, the most headers, the most read past "endstream",
// the most decoded in all and the most steps, held here so a test can stand in
// small ones. kept holds what the sum for the document counts of each Type 3
// font (build issue 139), its floor, each entry of its /CharProcs, each operator and
// operand of its glyph procedures, each byte of their strings and each
// byte of the decoded size of an image they draw, with what each draw and
// each group of a form on the glyph path counts, and each load beyond the
// first of a font written in a form, so a test of another kind
// that stands in a cap smaller than one font's floor can stand in its own.
const limits = { maxDecoded: MAX_DECODED, mostHeaders: MOST_HEADERS, readPast: READ_PAST, decodedMost: DECODED_MOST, stepsMost: STEPS_MOST, kept: { font: BYTES_A_KEPT_FONT, proc: BYTES_A_KEPT_PROC, operator: BYTES_A_KEPT_OPERATOR, operand: BYTES_A_KEPT_OPERAND, shownByte: BYTES_A_KEPT_SHOWN_BYTE, imageByte: BYTES_A_KEPT_IMAGE_BYTE, draw: BYTES_A_KEPT_DRAW, group: BYTES_A_KEPT_GROUP, load: BYTES_A_KEPT_LOAD, loadedByte: BYTES_A_KEPT_LOADED_BYTE, loadedFileByte: BYTES_A_KEPT_LOADED_FILE_BYTE, reload: KEPT_A_RELOAD } };

const RESOURCES = PDFName.of('Resources');
const PARENT = PDFName.of('Parent');
const CONTENTS = PDFName.of('Contents');
const SUBTYPE = PDFName.of('Subtype');
const SHADING = PDFName.of('Shading');
const TYPE3 = PDFName.of('Type3');
const TYPE0 = PDFName.of('Type0');
const CHAR_PROCS = PDFName.of('CharProcs');
const FONT = PDFName.of('Font');
const SOFT_MASK = PDFName.of('SMask');
const GROUP = PDFName.of('G');
const APPEARANCES = ['N', 'R', 'D'].map((k) => PDFName.of(k));
const IMAGE = PDFName.of('Image');
const PATTERN = PDFName.of('Pattern');
const EXT_G_STATE = PDFName.of('ExtGState');
const COLOUR_SPACE = PDFName.of('ColorSpace');
const CS = PDFName.of('CS');
const ALTERNATE = PDFName.of('Alternate');
const GROUP_OF = PDFName.of('Group');
const FUNCTION = PDFName.of('Function');
const FUNCTIONS = PDFName.of('Functions');
const SIZE = PDFName.of('Size');
const RANGE = PDFName.of('Range');
const DOMAIN = PDFName.of('Domain');
const MATRIX = PDFName.of('Matrix');
const FUNCTION_TYPE = PDFName.of('FunctionType');
const SHADING_TYPE = PDFName.of('ShadingType');
// The keys under which a mesh shading gives the bits of each value of its
// stream, and the most bits pdf.js's reader takes in one read (build issue 139,
// MeshStreamReader.readBits, pdf.worker.mjs lines 12004 to 12032).
const BITS_PER_FLAG = PDFName.of('BitsPerFlag');
const BITS_PER_COORDINATE = PDFName.of('BitsPerCoordinate');
const BITS_PER_COMPONENT = PDFName.of('BitsPerComponent');
const MOST_BITS = 32;
// The keys of a function's dictionary under which pdf.js reads an array of
// numbers at each parse (build issue 139), as the comment of BYTES_AN_ELEMENT names
// them by the type of function.
const NUMBERS = [DOMAIN, RANGE, SIZE, ...['C0', 'C1', 'Bounds', 'Encode', 'Decode'].map((k) => PDFName.of(k))];
const TRANSFER = PDFName.of('TR');
const TRANSFERS = [TRANSFER, PDFName.of('TR2')];
// The kinds of colour space that hold what the page cap counts (build issue 139), as
// pdf.js names them (ColorSpaceUtils.#parse, pdf.worker.mjs line 9568), and
// the names it reads as a colour space of their own, which it never looks up
// under /ColorSpace.
const ICC_BASED = PDFName.of('ICCBased');
const INDEXED = ['Indexed', 'I'].map((k) => PDFName.of(k));
const TINTED = ['Separation', 'DeviceN'].map((k) => PDFName.of(k));
const DEVICE = ['DeviceGray', 'G', 'DeviceRGB', 'RGB', 'DeviceRGBA', 'DeviceCMYK', 'CMYK', 'Pattern'].map((k) => PDFName.of(k));
// The keys under which a font names the streams pdf.js reads when it
// translates the font (build issue 139): on the font and on its first descendant, and
// the font file on the descriptor of either (fontStreams).
const FONT_KEYS = ['ToUnicode', 'Encoding', 'CIDToGIDMap'].map((k) => PDFName.of(k));
const FONT_DESCRIPTOR = PDFName.of('FontDescriptor');
const FONT_FILES = ['FontFile', 'FontFile2', 'FontFile3'].map((k) => PDFName.of(k));
const DESCENDANTS = PDFName.of('DescendantFonts');
// The keys of an image's dictionary the page cap reads (build issue 139). pdf.js reads
// the short key of each pair before the long one (Dict.get with two keys).
const XOBJECT = PDFName.of('XObject');
const MASK = PDFName.of('Mask');
const JBIG2_GLOBALS = PDFName.of('JBIG2Globals');
const WIDTHS = ['W', 'Width'].map((k) => PDFName.of(k));
const HEIGHTS = ['H', 'Height'].map((k) => PDFName.of(k));
const IMAGE_MASKS = ['IM', 'ImageMask'].map((k) => PDFName.of(k));
const RGBA = 4;
// A form field's annotation and the key of its default resources (build issue 139).
const WIDGET = PDFName.of('Widget');
const DR = PDFName.of('DR');

// The page cap's walk of one page (build issue 103). Its state, walk, holds the
// document's context, seen, the streams and Type 3 fonts it has reached on the
// page, drawn, those of the streams that it reached as a kind pdf.js reads as
// content (build issue 134), withPart, the streams it has yielded a part for as a
// pattern's /Shading (shadingPart), work, the budget of steps it is charged
// to, and nearestFirst, whether the walk goes nearest first. For what pdf.js
// parses beside streams (build issue 139) it holds fonts, what reachFont keeps of each
// Type 3 font, profiles, the ICC profiles the page's colour spaces name,
// parsed, the bytes parsedIn and paintedIn have counted to the page's cap,
// sent, the lasting bytes of the page's shadings as those two add them up,
// read, what parsedIn keeps of each /Resources dictionary for paintedIn,
// under, what each stream reach added names under /Resources, and six
// that overCap gives every walk of the document: most, the cap, count, what
// one parse of a stream counts, code, the bytes pdf.js reads from a stream,
// functions, the cost of one parse of each function (parseOf), meshes, the
// points of each mesh shading (meshOf), and lasting, the sum of what pdf.js
// keeps for the document (colourOf and overCap). Each part of the
// walk (streamsOf, reachAsPart, glyphProcedures and appearancesOf) is a
// generator that adds what is as deep as itself, a stream by reach and a
// Type 3 font by running reachFont inside itself, and yields each part that
// adds what is one level deeper, for its runner to run. So no part runs a
// deeper part, and the walk takes the same stack at any depth of nesting.
//
// The walk has two runners (build issue 140). runToEnd goes depth first: it runs each
// part a part yields to its end before that part goes on, and keeps the parts
// that have not ended in a stack of its own, so the streams enter seen in the
// order in which parts that called each other would add them. The depth a
// stream has in that walk is the length of the path the walk came by, which
// is as long as the route it happened to take. runNearestFirst runs every
// part of one depth before any part of the next, so the depth at which it
// first meets a stream is the least depth at which any route from the page
// reaches it. walked says when each is run.

// Runs the part given, and each part it yields, to its end, depth first.
function runToEnd(part) {
  const parts = [part];
  while (parts.length) {
    const { done, value } = parts[parts.length - 1].next();
    if (done) parts.pop();
    else parts.push(value);
  }
}

// Runs the parts given, which add what is 1 deep, and each part they yield,
// to their ends, nearest first: all the parts of one depth, in the order
// they were yielded in, and then all that those yielded, which are one level
// deeper.
function runNearestFirst(parts) {
  for (let level = parts; level.length; ) {
    const deeper = [];
    for (const part of level) for (const next of part) deeper.push(next);
    level = deeper;
  }
}

// What each of the values given names. They are charged to work as entries
// before any is looked up, so values whose charge passes the budget are
// refused before any of them is read.
function lookedUp(context, values, work) {
  spend(work, values.length * STEPS_AN_ENTRY);
  return values.map((v) => context.lookup(v));
}

// What each entry of a dictionary names, each charged as an entry, or nothing
// for what is not a dictionary.
const valuesOf = (context, d, work) => (d instanceof PDFDict ? lookedUp(context, d.values(), work) : []);

// What a dictionary names under key, the lookup charged to work as one entry.
function entryOf(d, key, work) {
  spend(work, STEPS_AN_ENTRY);
  return d.lookup(key);
}

// What a dictionary holds under key as it is written there, a reference not
// followed, the read charged to work as one entry.
function writtenOf(d, key, work) {
  spend(work, STEPS_AN_ENTRY);
  return d.get(key);
}

// What element i of an array names, the lookup charged to work as one entry,
// or nothing for what is not an array and for an array that has no such
// element.
function elementOf(context, a, i, work) {
  if (!(a instanceof PDFArray)) return undefined;
  spend(work, STEPS_AN_ENTRY);
  return context.lookup(a.get(i));
}

// What element i of an array holds as it is written there, a reference not
// followed, the read charged to work as one entry, or nothing for an array
// that has no such element.
function writtenAt(a, i, work) {
  spend(work, STEPS_AN_ENTRY);
  return a.get(i);
}

// What the dictionary that dict names under key names under name, or
// nothing where dict names no dictionary there. The two lookups are charged
// to work as entries.
function namedIn(dict, key, name, work) {
  const under = entryOf(dict, key, work);
  return under instanceof PDFDict ? entryOf(under, name, work) : undefined;
}

// The dictionary of a stream, and anything else as it is.
const dictOf = (v) => (v instanceof PDFStream ? v.dict : v);

// Whether an entry under /Font, or the first element of a graphics state's
// /Font, is a Type 3 font. The lookup of the /Subtype of a dictionary that is
// such a font is charged to work as one entry. A Type 0 font over a Type 3
// font, which pdf.js reads as a Type 3 font, is none here: fontStreams,
// which each place that asks this runs on the same font, refuses it.
const isType3 = (f, work) => f instanceof PDFDict && entryOf(f, SUBTYPE, work) === TYPE3;

// What enter throws in a walk that goes depth first, when the path it came by
// passes MOST_NESTED. It says nothing of the file yet, since a shorter route
// may reach the same stream, and walked answers it with the walk that goes
// nearest first.
const PATH_PAST_MOST_NESTED = new Error('a path of the walk past MOST_NESTED');

// Adds to walk.seen a stream or a Type 3 font that the walk reached depth
// deep: by a route of that many streams and Type 3 fonts, each reached
// through the one before, itself the last. One named by the page's own
// /Resources or by an annotation is 1 deep. In a walk that goes nearest first
// (walk.nearestFirst) the depth is the least over every route from the page
// (build issue 140), and one more than MOST_NESTED deep throws UNREADABLE, as a parse
// nested that deep does. In a walk that goes depth first the depth is the
// length of the path the walk came by, and past MOST_NESTED it throws
// PATH_PAST_MOST_NESTED. Between the two walks, as walked runs them, streams
// that share one /Resources are refused only where the nearest route to one
// of them is past MOST_NESTED, and a chain of streams each reached only
// through the one before it keeps its length.
//
// What this bounds is the routes by which /Resources dictionaries name
// streams. It does not bound how deep pdf.js nests the forms a content
// stream draws, since a form may draw any form the dictionary in force
// names, one that is no deeper here too. pdf.js nests those draws on its own
// stack, and this file has no bound on them (build issue 161).
function enter(walk, v, depth) {
  if (depth > MOST_NESTED) throw walk.nearestFirst ? UNREADABLE : PATH_PAST_MOST_NESTED;
  walk.seen.add(v);
}

// Adds to walk.seen a stream the page may decode, depth deep, and gives the
// part that adds what its /Resources reach, one deeper, for the part that
// called this to yield. It gives nothing for what is no stream, or was seen
// before. It is no part itself, so what a part names at its own depth is
// added by that part. The lookup of the stream's /Resources is charged as an
// entry. A stream reached as one of the kinds pdf.js reads as content, where
// drawn is set, is added to walk.drawn too, also when the page reached it
// before as another kind (build issue 134). What the stream names under /Resources is
// kept in walk.under, for paintedIn to find the dictionary by the stream
// (build issue 139).
function reach(walk, s, depth, drawn = false) {
  if (!(s instanceof PDFStream)) return null;
  if (drawn) walk.drawn.add(s);
  if (walk.seen.has(s)) return null;
  enter(walk, s, depth);
  const resources = entryOf(s.dict, RESOURCES, walk.work);
  walk.under.set(s, resources);
  return streamsOf(walk, resources, depth + 1);
}

// The part that adds one stream, depth deep, as reach adds it, for a part
// that names a stream one deeper than itself to yield.
function* reachAsPart(walk, s, depth) {
  const below = reach(walk, s, depth);
  if (below) yield below;
}

// The part that adds the /Shading of a pattern that is a stream, depth deep,
// for the part that names the pattern to yield, or nothing where no part is
// needed: for what is no stream, for a stream seen before, and for one in
// walk.withPart, for which this walk has yielded such a part before. In
// either walk that part runs before a second one would, at a depth no
// greater, so the second would find the stream seen. In the walk depth first
// it has run by then, so there the stream is seen already. So a /Pattern
// that names one pattern many times has one part for the pattern's
// /Shading, and the parts that a level of the walk nearest first holds grow
// with the streams it adds, not with the entries it reads (build issue 140).
function shadingPart(walk, s, depth) {
  if (!(s instanceof PDFStream) || walk.seen.has(s) || walk.withPart.has(s)) return null;
  walk.withPart.add(s);
  return reachAsPart(walk, s, depth);
}

// The part that adds the glyph procedures of one Type 3 font, procs, each
// depth deep and in turn, as reach adds a stream pdf.js reads as content,
// and yields what each one's /Resources reach. It is one part for the font,
// however many entries the font's /CharProcs holds (build issue 140).
function* glyphProcedures(walk, procs, depth) {
  let below;
  for (const g of procs) if ((below = reach(walk, g, depth, true))) yield below;
}

// Adds to walk.seen a Type 3 font, depth deep, and yields the parts that add
// what is one deeper: one for the glyph procedures under its /CharProcs
// (glyphProcedures), and then one for what the font's own /Resources reach.
// The glyph procedures are so added by a part of their own, and in a walk
// that goes nearest first each is as deep as its own nearest route, which
// may be shorter than the font's (build issue 140). The lookups of its /CharProcs and
// its /Resources, and each value under its /CharProcs, are charged as
// entries.
//
// pdf.js parses each glyph procedure of a font whose text a page sets as a
// whole content stream, once for each entry of /CharProcs, with the font's
// own /Resources or, where it has none, with the dictionary the font was
// set from (loadType3Data, pdf.worker.mjs lines 43190 to 43199). So what the
// font's own /Resources hold is parsed once for each entry of its /CharProcs
// that is a stream, and once at least, which this gives streamsOf as its
// times (build issue 139). A font with no /Resources that is a dictionary adds that
// count to held.times, the times of the dictionary that names it, named,
// once for each such dictionary on the page however often it names the font.
// walk.fonts keeps the count for each font the walk has reached, with
// own, its own /Resources where that is a dictionary, and lent, the
// dictionaries it has added its count to. It keeps the font before either
// part is yielded, with its
// /CharProcs and its /Resources read, since the walk depth first runs the
// glyph procedures' part to its end at once, and a glyph procedure's own
// /Resources may lead back to the font. The font met again so is walked no
// second time, and still adds its count to the dictionary that names it
// there.
function* reachFont(walk, f, depth, named, held) {
  const { context, work } = walk;
  let font = walk.fonts.get(f);
  if (!font) {
    enter(walk, f, depth);
    const procs = valuesOf(context, entryOf(f, CHAR_PROCS, work), work);
    const own = entryOf(f, RESOURCES, work);
    const streams = procs.filter((g) => g instanceof PDFStream);
    font = { times: Math.max(1, streams.length), own: own instanceof PDFDict ? own : null, lent: new Set(), procs: streams, entries: procs.length };
    walk.fonts.set(f, font);
    yield glyphProcedures(walk, procs, depth + 1);
    yield streamsOf(walk, own, depth + 1, font.times);
  }
  if (font.own || font.lent.has(named)) return;
  font.lent.add(named);
  held.times += font.times;
}

// Adds to walk.fontStreams the streams of one font, f (build issue 139), once a page
// for each font dictionary, so a stream that two font dictionaries name is
// added twice. pdf.js translates a font when text sets it, in a page's
// content, a form, a glyph procedure or an appearance (loadFont,
// pdf.worker.mjs lines 40554 to 40662), and reads then, whole: the font
// file its descriptor holds (translateFont, lines 42960 to 42971), its
// /ToUnicode (readToUnicode, line 42506), an /Encoding that is a stream, as
// a CMap (line 43082), and for a Type 0 font the descriptor and the
// /CIDToGIDMap of its first descendant (lines 42741 to 42753 and 42276).
// It keeps the translated font by the font's reference for the document
// (line 40575), so it reads each stream once a document for a font that is
// an object. Each still counts to each page that reaches the font, whether
// or not text sets it there, since counting more only refuses sooner.
//
// The streams are each of /ToUnicode, /Encoding and /CIDToGIDMap that is a
// stream, on the font and on its first descendant, the first element of
// /DescendantFonts or what that key names where it is no array, and each
// of /FontFile, /FontFile2 and /FontFile3 on the /FontDescriptor of either
// that is a stream. pdf.js reads only the first font file it finds, and
// the descendant of a Type 0 font alone. What is no stream is passed over.
// The lookups are charged as entries the first time the document's walks
// read the font, and walk.fontFiles keeps the streams for the pages after,
// with those that are font files told apart, since a later load of a font
// written in a form keeps more of them (BYTES_A_KEPT_LOADED_FILE_BYTE).
//
// A Type 0 font whose first descendant is a Type 3 font throws UNREADABLE
// (build issue 139). pdf.js takes a Type 0 font by the /Subtype of its first
// descendant (preEvaluateFont, lines 42741 to 42755), so it reads such a
// font as a Type 3 font, and parses the /CharProcs of the Type 0 dictionary
// with that dictionary's /Resources (loadType3Data, lines 43190 and 43191).
// The walk follows a font's glyph procedures only where the font's own
// /Subtype is /Type3 (isType3), so nothing those reach would count. A Type
// 0 font made to the standard has a CIDFont below it and no Type 3 font.
// The /Subtype of a first descendant that is a dictionary is charged as an
// entry, and the font's own where the descendant's is /Type3, that first
// time.
function fontStreams(walk, f) {
  if (!(f instanceof PDFDict) || walk.fontsRead.has(f)) return;
  walk.fontsRead.add(f);
  let found = walk.fontFiles.get(f);
  if (!found) {
    const { context, work } = walk;
    found = { streams: [], files: [] };
    const descendants = entryOf(f, DESCENDANTS, work);
    const first = descendants instanceof PDFArray ? elementOf(context, descendants, 0, work) : descendants;
    if (first instanceof PDFDict && entryOf(first, SUBTYPE, work) === TYPE3 && entryOf(f, SUBTYPE, work) === TYPE0) throw UNREADABLE;
    for (const dict of [f, first]) {
      if (!(dict instanceof PDFDict)) continue;
      const descriptor = entryOf(dict, FONT_DESCRIPTOR, work);
      const files = (descriptor instanceof PDFDict ? FONT_FILES.map((k) => entryOf(descriptor, k, work)) : []).filter((s) => s instanceof PDFStream);
      found.streams.push(...FONT_KEYS.map((k) => entryOf(dict, k, work)).filter((s) => s instanceof PDFStream), ...files);
      found.files.push(...files);
    }
    walk.fontFiles.set(f, found);
  }
  walk.fontStreams.push(...found.streams);
}

// The streams of one image, x (build issue 139): its own, its /SMask and its /Mask
// where each is a stream, and the /JBIG2Globals stream that the parameters
// of any of the three name, under /DecodeParms or /DP, a dictionary or an
// array of them. pdf.js fetches an image that a content stream draws to
// read its /Subtype (getTextContent, pdf.worker.mjs lines 42082 to 42121),
// and decodes the image, its mask and the globals only where a glyph
// procedure draws it (PDFImage.buildImage, called at line 40290, and
// Jbig2Stream, line 15730). Each still counts to each page whose walk reads
// a dictionary that names the image, by ruling 2 of build issue 139. The lookups are
// charged as entries the first time the document's walks read the image,
// and files keeps the streams for the pages after.
function imageStreams(context, x, work, files) {
  let streams = files.get(x);
  if (streams) return streams;
  const masks = [SOFT_MASK, MASK].map((k) => entryOf(x.dict, k, work)).filter((m) => m instanceof PDFStream);
  streams = [x, ...masks];
  for (const s of [x, ...masks]) {
    for (const key of [DECODE_PARMS, DP]) {
      const parms = entryOf(s.dict, key, work);
      for (const p of parms instanceof PDFArray ? lookedUp(context, parms.asArray(), work) : [parms]) {
        const globals = p instanceof PDFDict ? entryOf(p, JBIG2_GLOBALS, work) : null;
        if (globals instanceof PDFStream) streams.push(globals);
      }
    }
  }
  files.set(x, streams);
  return streams;
}

// The number an image's dictionary gives under the first of keys it holds,
// a null there too, as pdf.js's Dict.get reads a pair of keys, or 0 where
// that is no number. One that pdf.js reads as another number than pdf-lib
// throws UNREADABLE (build issue 71). The lookup is charged as an entry.
function sizeNumber(dict, keys, work) {
  const key = keys.find((k) => dict.get(k, true) !== undefined);
  const v = key ? entryOf(dict, key, work) : undefined;
  if (!(v instanceof PDFNumber)) return 0;
  if (readTwoWays(v)) throw UNREADABLE;
  return v.asNumber();
}

// The bytes pdf.js sizes the decoded data of an image by (build issue 139), from its
// dictionary alone, whatever its stream holds, but for the image under
// /JPXDecode that the end of this comment names: for an image mask, one bit a
// pixel in whole bytes a row (PDFImage.createMask, pdf.worker.mjs line
// 39111), and for any other image four bytes a pixel, the most that
// createImageData makes (lines 39369 to 39515), of the larger of its own
// width and height and those of its /SMask and its /Mask (drawWidth and
// drawHeight, lines 39195 to 39198). It is 0 where the width or the height
// is no number above 0, where pdf.js builds no image (lines 40144 to 40149).
// An image is a mask here only where /IM, or /ImageMask with no /IM, is
// true, so a mask that says so by any other value counts as four bytes a
// pixel, which is more.
// An image whose first filter is /JPXDecode pdf.js sizes by its stream: it
// takes the width and the height from the SIZ marker of the codestream
// (JpxImage.parseImageProperties, lines 16324 to 16347, called at line
// 38903) and uses them where they differ from the dictionary's (lines 38925
// to 38928). The dictionary's are counted here all the same, since pdf.js
// decodes no such image as the engine opens a document: openPdf
// (engine/check/pdf.js) gives it no wasmUrl, so its JPX decoder does not
// start (JpxImage.decode, lines 16293 to 16296) and it makes no image of
// the stream. A change that gives pdf.js that decoder must count such an
// image by its SIZ marker first.
function imageSize(image, work) {
  const [w, h] = [WIDTHS, HEIGHTS].map((keys) => sizeNumber(image.dict, keys, work));
  if (!(w > 0 && h > 0)) return 0;
  const key = IMAGE_MASKS.find((k) => image.dict.get(k, true) !== undefined);
  if (key && entryOf(image.dict, key, work) === PDFBool.True) return Math.ceil(w / 8) * Math.ceil(h);
  let [across, down] = [w, h];
  for (const m of [SOFT_MASK, MASK].map((k) => entryOf(image.dict, k, work))) {
    if (!(m instanceof PDFStream)) continue;
    across = Math.max(across, sizeNumber(m.dict, WIDTHS, work));
    down = Math.max(down, sizeNumber(m.dict, HEIGHTS, work));
  }
  return Math.ceil(across) * Math.ceil(down) * RGBA;
}

// A value that content.operators gives of a content stream, as pdf-lib's
// own (build issue 139): a number, a boolean, a null, a name, an array and a
// dictionary each as pdf-lib's, and a string and any other word as a null,
// since no key the page cap reads takes one.
function inlineValue(context, v) {
  if (typeof v === 'number') return PDFNumber.of(v);
  if (typeof v === 'boolean') return v ? PDFBool.True : PDFBool.False;
  if (Array.isArray(v)) return context.obj(v.map((e) => inlineValue(context, e)));
  if (v instanceof Map) return inlineDict(context, v);
  return v && v.name !== undefined ? PDFName.of(v.name) : PDFNull;
}

// The dictionary of an inline image as a pdf-lib dictionary, from the Map
// content.operators gives (build issue 139), each value as inlineValue makes it.
function inlineDict(context, map) {
  const dict = context.obj({});
  for (const [key, v] of map) dict.set(PDFName.of(key), inlineValue(context, v));
  return dict;
}

// What the operators of a content stream hold that the page cap counts
// (build issue 139), from bytes, the bytes pdf.js reads of the stream: length, the
// lengths of its inline images that have a filter, each counted through its
// own filters as an image's stream is (pageStreamLength), steps, the steps
// of their frames, sized, the decoded sizes of all its inline images
// (imageSize), draws, the names its Do operators draw, each with how many
// of them draw it, or null where they draw more than MOST_NAMED names,
// paints and sets, the same for the names its scn and SCN operators paint
// with and for those its gs operators set (NAMING), null past MOST_DRAWN
// names, named, how many
// operators of each of the three kinds name anything, and operators and
// operands, how many it holds of each, an operator that builds a path
// among the operands, for what pdf.js keeps of a glyph procedure
// (BYTES_A_KEPT_OPERATOR), read, how many bytes were read, for the
// charge of each later name of a glyph procedure (overCap), shown, the
// bytes of its strings as written (BYTES_A_KEPT_SHOWN_BYTE), and plain,
// whether none of its operators shows text (SHOWS_TEXT), for the floor of
// a draw (drawnBy). pdf.js builds
// each inline image of a content stream it reads, with its filters
// (Parser.makeInlineImage, pdf.worker.mjs lines 17110 to 17182), so a
// Flate layer over a DCT layer decodes the frame as it is built (build issue 134). An
// inline image with no filter adds no length, since its bytes are the
// content stream's own. The bytes are read by content.js's lexer, which
// the paint check reads a page's content with, and each byte given here is
// charged STEPS_A_LEXED_BYTE before any is read. overCap gives the bytes
// of a glyph procedure, and of another content stream where they hold BI
// (soughtIn), where the dictionary it is read with names a form, or where
// a glyph procedure reaches it (drawnBy). Each inline image is charged as an
// entry before its dictionary is made, each lookup of its size as one more
// (imageSize), and each with a filter a stream's floor, and its count takes
// its own steps. The sums are
// held at one past most. The lexer builds a bounded part of each operand
// and counts the values it passes over, which count as operands here. An
// inline image whose dictionary holds a value the lexer passed over throws
// UNREADABLE, since a filter there would not be counted. So does one whose
// dictionary holds a reference at any depth (referred), since pdf.js looks
// it up in the file (Parser.getObj, pdf.worker.mjs lines 16861 to 16869)
// and reads the image by a filter or a size that the content stream does
// not hold, which the page cap does not look up. So does one whose
// data pdf.js's search for its end never finishes reading (endless), and a
// stream with a BI inside an operand (nested): pdf.js makes an image of
// it, which no operator paints, and the lexer reads the bytes after it
// another way than pdf.js. What pdf.js's search for an image's end reads
// again is charged with the image's entry, as STEPS_A_REREAD_BYTE and
// STEPS_A_JUDGED_EI.
function contentOf(context, bytes, work, most) {
  spend(work, Math.ceil(bytes.length * STEPS_A_LEXED_BYTE));
  const found = { length: 0, steps: 0, sized: 0, draws: null, paints: null, sets: null, shades: null, named: { draws: 0, paints: 0, sets: 0, shades: 0 }, spaces: [], unread: false, operators: 0, operands: 0, read: bytes.length, shown: 0, plain: true };
  // The bytes of the strings the lexer passes, which it counts here, and
  // the arrays and dictionaries it built that it has not read whole.
  const counts = { shown: 0, nested: false, unread: null };
  // The names of each kind, as the lexer gives them, each with how many
  // operators name it, or null once there are more than MOST_DRAWN of the
  // kind, or than MOST_NAMED of those of Do. found.named counts the
  // operators of each kind that name anything.
  const named = { draws: new Map(), paints: new Map(), sets: new Map(), shades: new Map() };
  for (const { op, args, data, passed = 0 } of content.operators(bytes, counts)) {
    // An operand is each value that is no array or dictionary, those the
    // lexer built and those it passed over.
    found.operands += content.leavesOf(args) + passed;
    if (PATH_OPERATORS.has(op)) found.operands++;
    else found.operators++;
    if (SHOWS_TEXT.has(op)) found.plain = false;
    const kind = NAMING.get(op);
    const last = args[args.length - 1];
    if (kind && last && last.name !== undefined) {
      found.named[kind]++;
      if (named[kind] && named[kind].set(last.name, (named[kind].get(last.name) || 0) + 1).size > (kind === 'draws' ? MOST_NAMED : MOST_DRAWN)) named[kind] = null;
    }
    if (SETS_A_SPACE.has(op) && Array.isArray(last)) {
      if (counts.unread.has(last)) found.unread = true;
      else found.spaces.push(last);
    }
    if (op !== 'EI' || !data || !(args[0] instanceof Map)) continue;
    if (data.cut || data.endless || data.referred) throw UNREADABLE;
    spend(work, STEPS_AN_ENTRY + Math.ceil(data.reread * STEPS_A_REREAD_BYTE) + data.judged * STEPS_A_JUDGED_EI);
    const image = PDFRawStream.of(inlineDict(context, args[0]), bytes.subarray(data.start, data.end));
    found.sized = Math.min(most + 1, found.sized + imageSize(image, work));
    if (![F, FILTER].some((k) => image.dict.get(k, true) !== undefined)) continue;
    spend(work, STEPS_A_STREAM);
    const frames = { own: true, most, steps: 0 };
    found.length = Math.min(most + 1, found.length + pageStreamLength(context, image, most, work, frames));
    found.steps = Math.min(limits.stepsMost + 1, found.steps + frames.steps);
  }
  if (counts.nested) throw UNREADABLE;
  for (const [kind, names] of Object.entries(named)) found[kind] = names && new Map([...names].map(([name, times]) => [PDFName.of(name), times]));
  found.shown = counts.shown;
  return found;
}
// What contentOf gives of a stream that holds nothing, for a stream whose
// operators are not read. It is not plain, since no read has shown that it
// holds no operator that shows text.
const NOTHING_INSIDE = Object.freeze({ length: 0, steps: 0, sized: 0, draws: new Map(), paints: new Map(), sets: new Map(), shades: new Map(), named: Object.freeze({ draws: 0, paints: 0, sets: 0, shades: 0 }), spaces: Object.freeze([]), unread: false, operators: 0, operands: 0, read: 0, shown: 0, plain: false });
// The operators that show text, each of which makes pdf.js build an item of
// text where it reads a page for text (getTextContent, pdf.worker.mjs lines
// 42021 to 42081): Tj, TJ, ' and ".
const SHOWS_TEXT = new Set(['Tj', 'TJ', "'", '"']);
// The operators whose last operand names what a glyph procedure reaches
// (build issue 139, paintedBy), each with the kind of its names in what contentOf
// gives: Do draws the name under /XObject (pdf.worker.mjs lines 40919 to
// 40934), scn and SCN paint with the name under /Pattern where it is their
// last operand (handleColorN, lines 40805 to 40807), gs sets the name
// under /ExtGState (lines 41230 to 41252), and sh paints the shading of
// the name under /Shading (lines 41197 to 41222). Do, gs and sh take one
// operand.
const NAMING = new Map([['Do', 'draws'], ['scn', 'paints'], ['SCN', 'paints'], ['gs', 'sets'], ['sh', 'shades']]);
// The operators that set a colour space, which pdf.js parses from their
// operand where that is an array written in the content (lines 41061 to
// 41084).
const SETS_A_SPACE = new Set(['cs', 'CS']);
// The keys of a /Resources under which those names are looked up, each
// with where the walk records the streams that the dictionary names under
// it (parsedIn): the forms, the patterns that are streams and the group
// forms of its graphics states' soft masks.
const NAMED_UNDER = [
  [XOBJECT, 'drawn'],
  [PATTERN, 'tiles'],
  [EXT_G_STATE, 'groups'],
];

// Whether the bytes of a content stream hold BI, with their first and last
// byte, or with neither where there are no bytes (build issue 139). pdf.js's lexer
// makes the operator that starts an inline image only from a B and an I
// side by side, since an operator takes no escape (Lexer.getObj,
// pdf.worker.mjs lines 17704 to 17723), so a content stream without the
// two holds no inline image. Nor does one that holds the two only where
// that lexer could start no word (startsWord), as in the text EXHIBIT, so
// the search passes over such a place, and takes the stream to hold BI
// where it has passed over one for each SOUGHT_SPAN bytes and one more,
// which keeps the search to what its charge pays. It finds the two in a
// string or a comment too, which only reads the operators of more streams.
// Each byte is charged STEPS_A_SOUGHT_BYTE before the search.
//
// The answer is one frozen object for each of the answers there are, so
// two streams with the same answer are given the same object. The page cap
// keeps the answer with the count of each content stream of a document
// (countOf), and a file of many small streams would hold an object for
// each of them otherwise. ANSWERS keeps each answer given, under its three
// parts as one number, so it holds at most 2 * 256 * 256 objects whatever
// the files hold, and SOUGHT_NO_BYTES is the answer for no bytes.
const BI = Buffer.from('BI', 'latin1');
const SOUGHT_SPAN = 2 ** 8;
const ANSWERS = new Map();
const SOUGHT_NO_BYTES = Object.freeze({ holds: false });
function soughtIn(bytes, work) {
  spend(work, Math.ceil(bytes.length * STEPS_A_SOUGHT_BYTE));
  let left = 1 + Math.floor(bytes.length / SOUGHT_SPAN);
  let holds = false;
  // One pass over the bytes with one test for each, which fails at every
  // byte but the I of a BI, so the pass takes the same time whatever the
  // bytes hold.
  const [b, i] = BI;
  for (let at = 1, before = bytes[0]; at < bytes.length && !holds; at++) {
    const byte = bytes[at];
    if (((before ^ b) | (byte ^ i)) === 0) holds = startsWord(bytes, at - 1) || left-- === 0;
    before = byte;
  }
  if (!bytes.length) return SOUGHT_NO_BYTES;
  const first = bytes[0];
  const last = bytes[bytes.length - 1];
  const key = (holds ? 2 ** 16 : 0) + first * 2 ** 8 + last;
  let answer = ANSWERS.get(key);
  if (!answer) ANSWERS.set(key, (answer = Object.freeze({ holds, first, last })));
  return answer;
}

// Whether pdf.js's lexer could start a word at bytes[at] (build issue 139). It starts
// one at the start of the bytes, after a byte that ends any word, white
// space or a delimiter (specialChars, pdf.worker.mjs line 17374), after a
// number, which ends where the next byte is no part of one, after a byte
// that is no ASCII character, which it reads as a word of its own, and
// after a word it knows, which it ends where the next byte makes no known
// word (Lexer.getObj, lines 17704 to 17723). After any other byte the
// byte at at is part of a longer word. AFTER holds the bytes of the first
// four kinds but one, and WORDS each word content.js's lexer takes pdf.js's
// to know, as its length and its bytes in one number. The one is the %,
// a delimiter after which that lexer starts no word: it reads the % and
// the rest of its line as a comment (lines 17638 to 17654). A BI straight
// after a % that is no comment's, in a string or as the byte pdf.js passes
// after an inline image's EI, either is no operator or follows an inline
// image, whose own BI the search has found.
const AFTER = new Uint8Array(256);
for (let b = 0; b < 256; b++) if (b <= 0x20 || b > 0x7f) AFTER[b] = 1;
for (const b of Buffer.from('()<>[]{}/0123456789.+-', 'latin1')) AFTER[b] = 1;
const LONGEST = Math.max(...[...content.KNOWN].map((word) => word.length));
const WORD_SPAN = 256 ** LONGEST;
const WORDS = new Set([...content.KNOWN].map((word) => Buffer.from(word, 'latin1').reduce((value, b) => value * 256 + b, 0) + word.length * WORD_SPAN));
function startsWord(bytes, at) {
  if (at === 0 || AFTER[bytes[at - 1]]) return true;
  let value = 0;
  for (let n = 1, place = 1; n <= LONGEST && n <= at; n++, place *= 256) {
    value += bytes[at - n] * place;
    if (WORDS.has(value + n * WORD_SPAN)) return true;
  }
  return false;
}
// The most names of each kind the page cap keeps of one content stream
// (build issue 139, NAMING): those its Do operators draw, those its scn and SCN
// operators paint with and those its gs operators set. A real glyph
// procedure names a few. A stream that names more of a kind than this is
// read on the glyph path as one that names every stream of the kind
// (fewOf). A stream read for text keeps more of the names its Do
// operators draw (MOST_NAMED).
const MOST_DRAWN = 1024;
// The most names that the Do operators of one content stream draw that the
// page cap keeps (build issue 139), for a stream read for text: a page that draws a
// form for each symbol it shows names one form for each symbol, each once.
// Past this a stream read for text is taken to draw every form, and to
// fetch every image, of the dictionary in force (drawnBy). It was set from
// timed runs, above the most such forms that the budget of steps let one
// page draw. The names of scn, SCN and gs keep MOST_DRAWN, since the page
// cap reads them on the glyph path alone (drawnBy and repaintedBy), so
// more of them would count nothing more.
const MOST_NAMED = 65536;
// The names a count gives for a stream read on the glyph path: those
// given, or null where they are more than MOST_DRAWN, so that the glyph
// path keeps the limit of a glyph procedure for the names of Do too.
const fewOf = (names) => (names && names.size > MOST_DRAWN ? null : names);

// Adds cost to sum, times over: bytes to count to a page's cap and steps to
// charge the budget. The bytes are held at one past the page's cap and the
// steps at one past the budget. The clamps keep the sums small.
function addTo(walk, sum, cost, times = 1) {
  sum.bytes = Math.min(walk.most + 1, sum.bytes + times * cost.bytes);
  sum.steps = Math.min(limits.stepsMost + 1, sum.steps + times * cost.steps);
}

// What each element of the array a dictionary names under key names, or
// null where it names no array (build issue 139). A number among them that pdf.js reads
// as another number than pdf-lib throws UNREADABLE (build issue 71). The lookup of the
// key and each element are charged as entries.
function elementsOf(walk, dict, key) {
  const { context, work } = walk;
  const array = entryOf(dict, key, work);
  if (!(array instanceof PDFArray)) return null;
  const elements = lookedUp(context, array.asArray(), work);
  if (elements.some((n) => n instanceof PDFNumber && readTwoWays(n))) throw UNREADABLE;
  return elements;
}

// The numbers of the array a dictionary names under key, as elementsOf
// reads it, or null where it names no array (build issue 139). An element that is no
// number throws UNREADABLE, since the page cap cannot say what pdf.js makes
// of it.
function numbersOf(walk, dict, key) {
  const elements = elementsOf(walk, dict, key);
  if (!elements) return null;
  return elements.map((n) => {
    if (!(n instanceof PDFNumber)) throw UNREADABLE;
    return n.asNumber();
  });
}

// The lesser of n and one past the budget of steps, which keeps a count of
// units that only ever multiplies a charge of steps small.
const held = (n) => Math.min(limits.stepsMost + 1, n);

// How many samples the table of a sampled function holds, as pdf.js sizes
// it from the function's dictionary alone (constructSampled and
// getSampleArray, pdf.worker.mjs lines 37838 to 37860 and 37779 to 37784):
// half the elements of its /Range, times each element of its /Size in turn,
// each given as numbersOf read it. It is 0 where either is no array, as for
// a function of another type, and where the product is nought, less or no
// number, since pdf.js then throws before it makes a table. A table whose
// samples alone count past the page's cap throws UNREADABLE, as a DCT frame
// that alone is past it does (build issue 134). Every function is read so, whatever
// its /FunctionType, since counting more only refuses sooner. So a function
// of another type that asks for such a table is refused too, though pdf.js
// reads no /Size of it.
function tableSamples(walk, size, range) {
  if (!size || !range) return 0;
  let samples = range.length / 2;
  for (const n of size) samples *= n;
  if (!(samples > 0)) return 0;
  if (samples * BYTES_A_TABLE_SAMPLE > walk.most) throw UNREADABLE;
  return Math.ceil(samples);
}

// What one parse of a PostScript function counts beside what any function
// does (build issue 139), its code length bytes long: the instance pdf.js makes of it,
// and its code by the byte, as the comment of BYTES_A_PROGRAM says.
const programOf = (length) => ({ bytes: BYTES_A_PROGRAM + length * BYTES_A_CODE_BYTE, steps: STEPS_A_PROGRAM + length * STEPS_A_CODE_BYTE });

// What one run of pdf.js's lexer, parser and compile over the code of the
// PostScript function fn counts (build issue 139), as the port ps-compile-count.js
// counts it, for a function of inputs inputs and outputs outputs: the steps
// of its instructions read, pairs compared, bytes searched, visits made and
// nodes emitted, and the bytes of its nodes made and emitted, by the charges
// the comment of BYTES_A_PROGRAM names. The code is the
// stream's bytes as pdf.js reads them (walk.code, which counts the stream
// once more for them and takes that count's steps), a character for each
// byte, as pdf.js's lexer takes them (BaseStream.getString, pdf.worker.mjs
// line 37999). The port's own run is real work, so its steps are taken from
// the budget as soon as it ends, and a parse is charged them
// COMPILES_A_PARSE times more. So the port stops just past the steps at
// which its run and the compiles of one parse take all the budget has left,
// where the charges of the parse then pass the budget, or just past left,
// the bytes of nodes that one compile may make and emit before the page is
// over its cap. A number that
// pdf.js's lexer never moves on from takes more steps than any budget,
// since pdf.js's parser never ends on it. Code that the page cap cannot
// read as pdf.js reads it throws UNREADABLE, and so do blocks nested deeper
// than MOST_NESTED, by the braces of the code or by ifs that each leave the
// stack longer, since pdf.js's compile calls itself for each of those and
// the port, which goes the same way, stops there.
const COMPILE_CHARGES = { instruction: STEPS_AN_INSTRUCTION, compare: STEPS_A_COMPARE, node: BYTES_A_NODE, searchedAStep: SEARCHED_BYTES_A_STEP, visit: STEPS_A_VISIT, emitSteps: STEPS_AN_EMITTED_NODE, emitBytes: BYTES_AN_EMITTED_NODE };
function compiledOf(walk, fn, inputs, outputs, left) {
  const bytes = walk.code(fn);
  if (!bytes) throw UNREADABLE;
  const code = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1');
  const most = { steps: walk.work.left / (1 + COMPILES_A_PARSE), bytes: left };
  const counted = compileCount(code, inputs, outputs, { charges: COMPILE_CHARGES, most, nested: MOST_NESTED });
  if (counted.deep) throw UNREADABLE;
  spend(walk.work, counted.steps);
  return { bytes: counted.bytes, steps: counted.steps };
}

// The number a dictionary holds under key, or null where it holds none
// there (build issue 139). A number that pdf.js reads as another than pdf-lib throws
// UNREADABLE (build issue 71). The lookup is charged as an entry.
function numberOf(walk, dict, key) {
  const n = entryOf(dict, key, walk.work);
  if (!(n instanceof PDFNumber)) return null;
  if (readTwoWays(n)) throw UNREADABLE;
  return n.asNumber();
}

// Whether pdf.js reads a function's dictionary as a PostScript function: its
// /FunctionType is the number 4 (PDFFunction.parse, pdf.worker.mjs lines
// 37804 to 37813), read as numberOf reads it.
const isPostScript = (walk, dict) => numberOf(walk, dict, FUNCTION_TYPE) === 4;

// What one parse of a function that is a dictionary or a stream counts
// (build issue 139): bytes, steps, deep, the length of the longest chain of functions
// from it down, itself counted, and runs, the units of one evaluation of it.
// Anything else counts nothing, as a name such as /Identity, since pdf.js
// parses none (PDFFunction.parse, line 37802). A parse counts
// BYTES_A_FUNCTION and STEPS_A_FUNCTION, for a stream what one decode of it
// counts (walk.count), since pdf.js fetches and decodes the stream anew at
// each parse, for each element of the arrays of numbers under NUMBERS
// BYTES_AN_ELEMENT and STEPS_AN_ELEMENT, whatever the function's type,
// since counting more only refuses sooner, for a table each of its samples
// (tableSamples), for a PostScript function its instance and its code
// (programOf) and COMPILES_A_PARSE times the count of its compile
// (compiledOf), for a function of half as many inputs as /Domain has
// elements, rounded down, and half as many outputs as /Range has, as pdf.js
// takes them (PsWasmCompiler, lines 36826 and 36827), and of none where
// /Domain or /Range is no array, though pdf.js then throws before it reads
// the code (lines 37993 to 37998), and one parse of each function its /Functions names,
// each time it is named, since pdf.js parses each of those with no memory
// of the last (constructStitched, lines 37964 to 37965). The code of a
// PostScript function whose bytes alone put the page over its cap is not
// read, since the page is over it whatever the compile counts. A PostScript
// function that is a dictionary and no stream counts its instance and no
// compile, since pdf.js asks it for its code as a stream gives it (line
// 37999) and compiles nothing.
//
// The runs are what one evaluation of the function loops over, 1 at least:
// each element of its arrays, since an exponential function loops over its
// /C0 and a stitching one over its /Bounds (lines 37945 and 37978), for a
// sampled function each corner it reads, for each output (lines 37894 to
// 37926), 2 to the power of its inputs, or one more than its inputs past 8
// of them, where pdf.js reads a simplex, for a PostScript function each
// byte of its code, which pdf.js interprets where it cannot compile it, and
// for one with /Functions each of them and the runs of the one with the
// most, since an evaluation goes into one. The inputs are half the elements
// of /Domain and the outputs half those of /Range.
//
// walk.functions keeps the cost of each function for the whole document, so
// a function is read once, and one that many ways reach is added up in as
// many steps as it has entries, not as it has ways. A function met while its
// own cost is being added up is one of a ring, and throws UNREADABLE, since
// pdf.js parses round a ring until its stack overflows, and with it every
// function that the ring's functions name before the next of the ring. A
// chain of more than MOST_NESTED functions throws UNREADABLE too, by the
// length kept, so whichever function of the chain a page names first. depth
// is how deep fn is in the chain it was reached by, 1 for one a page names.
// The lookup of /Functions and each element of an array there are charged as
// entries, and so are the lookups of numbersOf and isPostScript.
//
// lasting is what pdf.js keeps of the parse for as long as it keeps the
// parsed function, which is for the document where a colour space it keeps
// holds the function (colourOf). It is the bytes of the parse, less what
// pdf.js drops when the parse ends: the decode of a stream that is no
// PostScript code, which it reads the samples from and lets go
// (getSampleArray, lines 37779 to 37797), and each compile of a PostScript
// function's code after the first, since it keeps what one compile made
// (lines 38002 to 38011). The lasting bytes of each function under
// /Functions are added, each time it is named, since a stitching function
// keeps each parse it made (line 37965). Which parts are taken off was
// checked in runs with a collection forced between pages, which the pull
// request gives.
const NO_PARSE = Object.freeze({ bytes: 0, steps: 0, deep: 0, runs: 0, lasting: 0 });
function parseOf(walk, fn, depth = 1) {
  const dict = dictOf(fn);
  if (!(dict instanceof PDFDict)) return NO_PARSE;
  const { context, work, functions } = walk;
  let cost = functions.get(fn);
  if (cost === null || depth > MOST_NESTED) throw UNREADABLE;
  if (!cost) {
    functions.set(fn, null);
    cost = { bytes: BYTES_A_FUNCTION, steps: STEPS_A_FUNCTION, deep: 1, runs: 1, lasting: 0 };
    const decoded = fn instanceof PDFStream ? walk.count(fn) : { bytes: 0, steps: 0, length: 0 };
    let dropped = decoded.bytes;
    addTo(walk, cost, decoded);
    const numbers = NUMBERS.map((key) => numbersOf(walk, dict, key));
    const [domain, range, size] = numbers;
    const elements = numbers.reduce((sum, of) => sum + (of ? of.length : 0), 0);
    addTo(walk, cost, { bytes: BYTES_AN_ELEMENT, steps: STEPS_AN_ELEMENT }, elements);
    addTo(walk, cost, { bytes: BYTES_A_TABLE_SAMPLE, steps: STEPS_A_TABLE_SAMPLE }, tableSamples(walk, size, range));
    const inputs = Math.ceil((domain ? domain.length : 0) / 2);
    cost.runs += elements + (inputs > 8 ? inputs + 1 : 2 ** inputs) * Math.ceil((range ? range.length : 0) / 2);
    if (isPostScript(walk, dict)) {
      addTo(walk, cost, programOf(decoded.length));
      cost.runs += decoded.length;
      dropped = 0;
      if (fn instanceof PDFStream && cost.bytes <= walk.most) {
        const compiled = compiledOf(walk, fn, domain ? domain.length >> 1 : 0, range ? range.length >> 1 : 0, (walk.most - cost.bytes) / COMPILES_A_PARSE);
        addTo(walk, cost, compiled, COMPILES_A_PARSE);
        dropped = (COMPILES_A_PARSE - 1) * compiled.bytes;
      }
    }
    cost.lasting = Math.max(0, cost.bytes - dropped);
    const under = entryOf(dict, FUNCTIONS, work);
    let most = 0;
    for (const f of under instanceof PDFArray ? lookedUp(context, under.asArray(), work) : []) {
      const below = parseOf(walk, f, depth + 1);
      addTo(walk, cost, below);
      cost.lasting = Math.min(walk.most + 1, cost.lasting + below.lasting);
      cost.deep = Math.max(cost.deep, below.deep + 1);
      most = Math.max(most, below.runs);
      cost.runs += 1;
    }
    cost.runs = held(cost.runs + most);
    functions.set(fn, cost);
  }
  if (depth + cost.deep - 1 > MOST_NESTED) throw UNREADABLE;
  return cost;
}

// Adds to sums what pdf.js parses for the function a place names (build issue 139),
// given as it is written there: a function, or an array of functions, each
// element of which is parsed each time it is named (parseArray, pdf.worker.mjs
// lines 37818 to 37824), the elements charged as entries. What is written as
// a reference is parsed once for each evaluator, however many places name
// it, since pdf.js keeps it by the reference (PDFFunctionFactory.create,
// lines 37727 to 37756), so it goes to sums.once. Anything else is parsed
// each time what holds it is, and goes to sums.each. It gives the cost of
// what the place names: its runs, those of one evaluation as parseOf keeps
// them, those of an array's functions added up, since pdf.js evaluates each
// of them (line 37834), and its lasting bytes, an array's added up too.
function parsesOf(walk, sums, written) {
  const { context, work } = walk;
  const fn = context.lookup(written);
  let cost;
  if (fn instanceof PDFArray) {
    cost = { bytes: 0, steps: 0, runs: 0, lasting: 0 };
    for (const f of lookedUp(context, fn.asArray(), work)) {
      const one = parseOf(walk, f);
      addTo(walk, cost, one);
      cost.runs = held(cost.runs + one.runs);
      cost.lasting = Math.min(walk.most + 1, cost.lasting + one.lasting);
    }
  } else {
    cost = parseOf(walk, fn);
  }
  if (written instanceof PDFRef) sums.once.set(fn, cost);
  else addTo(walk, sums.each, cost);
  return cost;
}

// Adds to sums what pdf.js parses for a colour space (build issue 139), as
// ColorSpaceUtils.#parse reads one (pdf.worker.mjs lines 9568 to 9690). spaces
// is the /ColorSpace of the dictionary in force, where pdf.js looks up a
// name that is no colour space of its own. Under an ICCBased colour space the
// profile stream is added to walk.profiles, which overCap counts as a stream
// the page reaches, and its /Alternate is read. pdf.js reads no byte of a
// profile on the app's path, since IccColorSpace.isUsable (line 8297) needs
// an option the app does not give. The base of a Pattern or an Indexed
// colour space is read, and the alternate of a Separation or a DeviceN one.
// An Indexed colour space's lookup that is a stream counts what one decode
// of it counts (walk.count) each time, since pdf.js fetches and decodes it
// anew for each (lines 9681 to 9686 and 7786), and a Separation's or a
// DeviceN's tint transform as parsesOf counts a function. A chain of more
// than MOST_NESTED colour spaces, each read under the one before, throws
// UNREADABLE, and so a name that leads back to itself does. Each element
// read and each lookup is charged as an entry.
//
// It gives what one conversion of a colour of the colour space takes, for
// what evaluates it at each entry of a palette or each point of a shading:
// names, how many components the colour has where the colour space is a
// Separation or a DeviceN, 1 or the length of the array of names (line
// 9690), and runs, the units of the evaluations one conversion makes, the
// tint transform's and then its alternate's (AlternateCS.getRgbBuffer). A
// name gives what the entry it names gives, and an ICCBased colour space
// what its /Alternate gives. Every other kind gives nought of both, since
// pdf.js converts its colours with no function. Each parse of an Indexed
// colour space counts, for each of PALETTE_ENTRIES entries, a byte for each
// name of its base, and is charged STEPS_A_COMPONENT for each name and
// STEPS_A_RUN for each run of its base. So one over a base with no names,
// as every base of pdf.js's own is, counts only its lookup.
//
// What pdf.js keeps for the document. It keeps a colour space that it is
// handed by a reference, by that reference, until the document is closed
// (GlobalColorSpaceCache, lines 37594 to 37610, made at line 46168): one
// given so to ColorSpaceUtils.parse (lines 9520 to 9547), which its callers
// give a shading's, an image's and a transparency group's colour space as
// it is written (lines 11679, 11895, 12094, 38963 and 40082), and a part
// given so to #subParse (lines 9551 to 9567), the base of a Pattern or an
// Indexed colour space, the alternate of a Separation or a DeviceN one and
// an ICC profile's /Alternate. An entry of /ColorSpace is not kept so, since
// pdf.js follows its reference before it parses it (line 9596). So the
// colour space is given as it is written, and keeps says whether it stands
// at such a place.
// A kept Separation or DeviceN holds its parsed tint transform
// (AlternateCS, lines 7709 to 7714) and its alternate, and a kept Pattern or
// Indexed one its base. So what is given back also holds lasting, the
// lasting bytes of the functions under the colour space (parseOf), those of
// its parts added, and leans, whether a name in it was looked up under
// spaces. A colour space at a keeping place by a reference adds its lasting
// bytes, and BYTES_A_KEPT_SPACE for the colour space itself, to
// walk.lasting, the sum of the document, and gives back none, since
// what holds it holds the one pdf.js keeps. It adds them once for the
// document, by its reference (walk.lasting.spaces), as pdf.js parses it no
// second time (lines 9522 and 9558). One that leans adds them each time it
// is met, since another dictionary may give its name another colour space,
// and pdf.js keeps whichever it parsed first.
const NO_EVALUATION = Object.freeze({ names: 0, runs: 0, lasting: 0, leans: false });
function colourOf(walk, sums, written, spaces, depth = 1, keeps = false) {
  const { context, work, lasting } = walk;
  const cs = context.lookup(written);
  // What holds nothing to read is no link of a chain: a colour space of
  // pdf.js's own, a name with no /ColorSpace to look it up in, and whatever
  // is neither a name nor an array.
  if (cs instanceof PDFName ? DEVICE.includes(cs) || !(spaces instanceof PDFDict) : !(cs instanceof PDFArray)) return NO_EVALUATION;
  if (depth > MOST_NESTED) throw UNREADABLE;
  // A part of the colour space, element i of its array, read as written.
  const part = (i) => colourOf(walk, sums, writtenAt(cs, i, work), spaces, depth + 1, true);
  let made = NO_EVALUATION;
  if (cs instanceof PDFName) {
    made = { ...colourOf(walk, sums, entryOf(spaces, cs, work), spaces, depth + 1), leans: true };
  } else {
    const mode = elementOf(context, cs, 0, work);
    if (mode === ICC_BASED) {
      const profile = elementOf(context, cs, 1, work);
      if (profile instanceof PDFStream) {
        walk.profiles.add(profile);
        made = colourOf(walk, sums, writtenOf(profile.dict, ALTERNATE, work), spaces, depth + 1, true);
      }
    } else if (mode === PATTERN) {
      const base = part(1);
      made = { ...NO_EVALUATION, lasting: base.lasting, leans: base.leans };
    } else if (INDEXED.includes(mode)) {
      const base = part(1);
      addTo(walk, sums.each, { bytes: base.names, steps: base.names * STEPS_A_COMPONENT + base.runs * STEPS_A_RUN }, PALETTE_ENTRIES);
      const lookup = elementOf(context, cs, 3, work);
      if (lookup instanceof PDFStream) addTo(walk, sums.each, walk.count(lookup));
      made = { ...NO_EVALUATION, lasting: base.lasting, leans: base.leans };
    } else if (TINTED.includes(mode)) {
      const names = elementOf(context, cs, 1, work);
      const alternate = part(2);
      const tint = parsesOf(walk, sums, writtenAt(cs, 3, work));
      made = { names: names instanceof PDFArray ? names.size() : 1, runs: held(tint.runs + alternate.names + alternate.runs), lasting: Math.min(walk.most + 1, tint.lasting + alternate.lasting), leans: alternate.leans };
    }
  }
  if (!keeps || !(written instanceof PDFRef)) return made;
  if (made.leans || !lasting.spaces.has(written)) {
    lasting.spaces.add(written);
    lasting.bytes = Math.min(walk.most + 1, lasting.bytes + BYTES_A_KEPT_SPACE + made.lasting);
  }
  return { ...made, lasting: 0 };
}

// Adds to sums the colour space a dictionary names under /CS and the one
// under /ColorSpace, as colourOf counts each, and gives the units of one
// conversion of a colour of either, the names and the runs of both added
// up. pdf.js reads /CS first and /ColorSpace where that is not there (lines
// 11679, 11896, 12093 and 38963), and both count here, since counting more
// only refuses sooner. Each is read as it is written, since pdf.js keeps
// one that is a reference for the document, as colourOf says.
function coloursOf(walk, sums, dict, spaces) {
  let units = 0;
  for (const key of [CS, COLOUR_SPACE]) {
    const { names, runs } = colourOf(walk, sums, writtenOf(dict, key, walk.work), spaces, 1, true);
    units = held(units + names + runs);
  }
  return units;
}

// How many points the grid of a function based shading has, as pdf.js sizes
// it from the shading's /Domain and /Matrix (FunctionBasedShading,
// pdf.worker.mjs lines 11909 to 11918, and Util.axialAlignedBoundingBox,
// lines 6035 to 6072): the box of the domain's rectangle under the matrix,
// its width and its height each rounded up and held between 1 and
// MOST_GRID_STEPS, and one more than each of those two multiplied. pdf.js
// takes [0 1 0 1] for a /Domain, and the identity for a /Matrix, that is
// not an array of 4 or of 6 numbers (lookupRect and lookupMatrix, lines
// 6969 to 6974). Here only what is no array is taken so. An array of
// another length, or with an element that is no number, counts the most
// points a grid has, and so does a grid whose sides are no number, since
// counting more only refuses sooner. An element that pdf.js reads as
// another number than pdf-lib throws UNREADABLE (build issue 71). The lookups of the
// two keys and each element of their arrays are charged as entries.
const MOST_POINTS = (MOST_GRID_STEPS + 1) ** 2;
function gridPoints(walk, dict) {
  const read = (key, length, fallback) => {
    const elements = elementsOf(walk, dict, key);
    if (!elements) return fallback;
    return elements.length === length && elements.every((n) => n instanceof PDFNumber) ? elements.map((n) => n.asNumber()) : null;
  };
  const domain = read(DOMAIN, 4, [0, 1, 0, 1]);
  const matrix = read(MATRIX, 6, [1, 0, 0, 1, 0, 0]);
  if (!domain || !matrix) return MOST_POINTS;
  const [x0, x1, y0, y1] = domain;
  const [m0, m1, m2, m3, m4, m5] = matrix;
  // The four corners of the rectangle under the matrix, as pdf.js adds
  // their terms up.
  let [a0, a1, b0, b1] = [m0 * x0 + m4, m0 * x1 + m4, m3 * y0 + m5, m3 * y1 + m5];
  let [a2, a3, b2, b3] = [a0, a1, b0, b1];
  if (m1 !== 0 || m2 !== 0) {
    a0 += m2 * y0;
    a3 += m2 * y0;
    a1 += m2 * y1;
    a2 += m2 * y1;
    b0 += m1 * x0;
    b3 += m1 * x0;
    b1 += m1 * x1;
    b2 += m1 * x1;
  }
  const side = (from, to) => Math.min(Math.max(Math.ceil(to - from), 1), MOST_GRID_STEPS);
  const points = (side(Math.min(a0, a1, a2, a3), Math.max(a0, a1, a2, a3)) + 1) * (side(Math.min(b0, b1, b2, b3), Math.max(b0, b1, b2, b3)) + 1);
  return points > 0 ? points : MOST_POINTS;
}

// What one parse of a shading counts beside its function's parse and its
// colour space's (build issue 139), by its /ShadingType as numberOf reads it, units
// being the units of one evaluation of its function and one conversion of
// its colour. An axial or a radial shading, type 2 or 3, is charged
// STEPS_A_RUN for each unit at each of AXIAL_SAMPLES samples, whatever its
// /Domain, though pdf.js makes no sample for one that runs backwards (line
// 11697), since counting more only refuses sooner. It counts no byte here,
// and gives axial, by which repaintedBy charges what a sample costs pdf.js
// beside its units where a glyph procedure paints the shading, as the
// charges' comment says. A function based shading, type 1, counts
// BYTES_A_POINT for each point of its grid (gridPoints) and is charged
// STEPS_A_POINT and STEPS_A_RUN for each unit at each point. A mesh shading,
// type 4 to 7, counts nothing here, and neither do any other type and a
// /ShadingType that is no number, which pdf.js makes no shading of (line
// 11648). For a mesh that is a stream it gives mesh, the type, since what a
// parse of one counts is counted only in the dictionaries that a Type 3
// font's own /Resources lead to, when the walk has ended
// (paintedIn and meshedOf). A mesh that is a dictionary and no stream is no
// such mesh, since pdf.js throws before it reads one (line 12089).
//
// It also gives lasting, what pdf.js keeps of the shading for the document
// where a glyph procedure of a Type 3 font paints it, as the comment of
// BYTES_A_KEPT_POINT says: that charge for each point of a function based
// shading's grid, and nothing for an axial or a radial shading, whose
// colour stops are build issue 139's still.
const NO_SHADE = Object.freeze({ bytes: 0, steps: 0, lasting: 0, mesh: 0, axial: false });
function shadedOf(walk, shading, units) {
  const dict = dictOf(shading);
  const kind = numberOf(walk, dict, SHADING_TYPE);
  if (kind === 2 || kind === 3) return { ...NO_SHADE, steps: AXIAL_SAMPLES * units * STEPS_A_RUN, axial: true };
  if (kind === 1) {
    const points = gridPoints(walk, dict);
    return { bytes: points * BYTES_A_POINT, steps: points * (STEPS_A_POINT + units * STEPS_A_RUN), lasting: points * BYTES_A_KEPT_POINT, mesh: 0, axial: false };
  }
  return MESH_TYPES.includes(kind) && shading instanceof PDFStream ? { ...NO_SHADE, mesh: kind } : NO_SHADE;
}

// What one parse of a mesh shading counts (build issue 139), the stream s of the
// /ShadingType kind, 4 to 7, units being the units of one evaluation of its
// function and one conversion of its colour: what one decode of its stream
// counts (walk.count), since pdf.js reads the stream anew at each parse, and
// BYTES_A_VERTEX for each of its points (meshOf), and the charges of
// STEPS_A_VERTEX for each point and STEPS_A_RUN for each unit at each of
// its colours. A mesh whose stream alone puts the page over its cap is not
// read for its points, since the page is over it whatever they count. It
// also gives lasting, what pdf.js keeps of the mesh for the document,
// BYTES_A_KEPT_POINT for each point.
function meshedOf(walk, s, kind, units) {
  const decoded = walk.count(s);
  if (decoded.bytes > walk.most) return { bytes: decoded.bytes, steps: decoded.steps, lasting: 0 };
  const { points, colours } = meshOf(walk, s, kind);
  return { bytes: decoded.bytes + points * BYTES_A_VERTEX, steps: decoded.steps + points * STEPS_A_VERTEX + colours * units * STEPS_A_RUN, lasting: points * BYTES_A_KEPT_POINT };
}

// How many points pdf.js makes of a mesh shading that is the stream s, of
// the /ShadingType kind, 4 to 7, at the most, and how many colours it reads
// for them (build issue 139). pdf.js reads the stream a unit at a time for as long as
// its reader has data (MeshStreamReader.hasData, pdf.worker.mjs lines 11989
// to 12003), each value of as many bits as the shading's dictionary gives
// (lines 12109 to 12111): a flag of /BitsPerFlag, two coordinates of
// /BitsPerCoordinate for each point, and for each colour a component of
// /BitsPerComponent for each component of the shading's colour space, or
// one where the shading has a /Function. The page cap does not work out how
// many components the colour space has, so it takes a colour to have no
// bits, which gives the most units a stream of that length can hold.
//
// Type 4, a free-form mesh: a unit is a vertex, a flag, a point and a
// colour, and pdf.js lets the rest of the vertex's last byte go (line
// 12184), so the vertices are the stream's length over the whole bytes of a
// flag and a point, rounded up. Type 5, a lattice: a vertex is a point and a
// colour, read with no byte let go, so the vertices are the stream's bits
// over those of a point, rounded up. Type 6, a Coons mesh, and type 7, a
// tensor mesh: a unit is a patch, at least a flag and 8 points, or 12 for
// type 7 (lines 12221 and 12338), and a patch counts PATCH_POINTS points
// and 4 colours. In types 5 to 7 a stream that ends within a unit is read on
// past its end, as bytes of ones, until a unit ends on a whole byte, which
// is within PAST_THE_END more units wherever it does end.
//
// It does not always end. pdf.js's reader has no check for a stream that
// has ended, so three kinds of mesh are read without end, and each is
// refused here as UNREADABLE. First, a mesh with a bits key that is no
// whole number from 1 to MOST_BITS, of the keys its type reads, since a
// unit of no bits takes nothing from the stream: the key is read as
// numberOf reads it, so one that is missing, a null or no number is refused
// too, though pdf.js makes other things of some of those. Second, a Coons
// or a tensor mesh whose /BitsPerFlag is 2 and whose /BitsPerComponent is
// odd, in which a patch read past the end can leave a part of a byte that
// later patches never use up: a flag of 2 bits read past the end is a
// flag pdf.js takes, where one of 3 bits or more is not, and it throws
// (lines 12217 and 12334).
// Third, a lattice mesh whose /BitsPerCoordinate is MOST_BITS, since a read
// of that many bits keeps the byte that hasData read ahead (lines 12012 to
// 12020), and a vertex read only so never uses it up. The second and third
// are refused whatever the colour space, since the page cap does not know
// its components. A mesh whose bytes the page cap cannot read as pdf.js
// reads them is refused too, as a PostScript function's code is
// (compiledOf): walk.code gives those bytes, and counts the stream once
// more for them.
//
// walk.meshes keeps the count of each mesh for the whole document, so its
// stream is read for it once.
const MESH_TYPES = [4, 5, 6, 7];
const PAST_THE_END = 7;
function meshOf(walk, s, kind) {
  let mesh = walk.meshes.get(s);
  if (mesh) return mesh;
  const bits = (key) => {
    const n = numberOf(walk, s.dict, key);
    if (!Number.isInteger(n) || n < 1 || n > MOST_BITS) throw UNREADABLE;
    return n;
  };
  const coordinate = bits(BITS_PER_COORDINATE);
  const component = bits(BITS_PER_COMPONENT);
  const flag = kind === 5 ? 0 : bits(BITS_PER_FLAG);
  if (kind === 5 ? coordinate === MOST_BITS : kind > 5 && flag === 2 && component % 2 === 1) throw UNREADABLE;
  const data = walk.code(s);
  if (!data) throw UNREADABLE;
  if (kind === 4) {
    const vertices = Math.ceil(data.length / Math.ceil((flag + 2 * coordinate) / 8));
    mesh = { points: vertices, colours: vertices };
  } else {
    const least = kind === 5 ? 2 * coordinate : flag + (kind === 6 ? 16 : 24) * coordinate;
    const units = data.length ? Math.ceil((8 * data.length) / least) + PAST_THE_END : 0;
    mesh = kind === 5 ? { points: units, colours: units } : { points: units * PATCH_POINTS, colours: units * 4 };
  }
  walk.meshes.set(s, mesh);
  return mesh;
}

// Empty sums for colourOf and parsesOf to add to: each, what one parse
// counts, once, what is counted once by its object, and sent, the lasting
// bytes.
const sumsOf = () => ({ each: { bytes: 0, steps: 0 }, once: new Map(), sent: 0 });

// Counts what pdf.js parses, beside streams, for one content stream that is
// read with the /Resources dictionary given (build issue 139), and charges it times
// over. held is what streamsOf read of the dictionary: forms, images,
// shadings, the graphics states and soft masks that are dictionaries, and
// times. The kinds, each read with the lookups named, which are charged as
// entries:
//   each colour space under /ColorSpace (colourOf).
//   the /CS of the /Group of each form under /XObject and of each soft mask's
//     group form, which pdf.js reads when it draws the form (line 40082).
//   the colour spaces of each image under /XObject and of its /SMask image
//     (PDFImage, lines 38963 and 39031).
//   the colour spaces and the /Function of each shading under /Shading and
//     of each pattern's /Shading, a dictionary or a stream (lines 11679 to
//     11692, 11896 to 11904 and 12093 to 12103), and the samples or the
//     grid at which pdf.js evaluates that function (shadedOf).
//   each graphics state's /TR and /TR2 and each soft mask's /TR. pdf.js
//     parses none of these three on the app's path: read for text it takes
//     only a graphics state's /Font (line 42161), and in a glyph procedure
//     its private #createTransferMap (line 40331) is called on the copy
//     that loadType3Data makes of the evaluator (line 43184), which throws.
//     They count as any function does, since counting more only refuses
//     sooner.
// On the app's path pdf.js parses these kinds only in a glyph procedure of a
// Type 3 font that text sets, which it parses as a whole content stream
// (line 43200), and for a colour space that a free text annotation's
// appearance sets (line 61435). They count for every dictionary the walk
// reads, as a form does (build issue 53). The one kind that does not is the stream of
// a mesh shading and its points: the dictionary's meshes are kept in
// walk.read, with its times and the streams it names whose content pdf.js
// reads with a /Resources of their own (forms, the group forms of soft
// masks and the patterns that are streams), and with its images, the forms
// under its /XObject (drawn), its patterns that are streams (tiles) and
// its group forms (groups), each apart, for paintedBy to take what a
// stream draws by one key of the dictionary, and with its forms and its
// images each by its name under /XObject (named, fetched), for drawnBy to
// find what a Do draws. When the walk has ended
// paintedIn counts the meshes for the dictionaries that a Type 3 font's own
// /Resources lead to, and reads them, without a count, for those that
// only lend themselves to a font with no /Resources of its own.
//
// What is no function by a reference is parsed again for each content
// stream read with the dictionary, so it is counted times over. A function
// by a reference is counted once for the dictionary, as parsesOf says. The
// steps are charged to the budget and the bytes added to walk.parsed, which
// overCap takes from the page's cap.
//
// What the operators of a content stream repeat is not counted here.
// pdf.js parses a shading that is a stream again for each operator that
// paints it, and a colour space array that the content itself holds for
// each operator that sets it. A form that a glyph procedure draws many
// times is parsed that often, with all its own /Resources hold. Here what
// a /Resources holds counts once for each content stream the walk knows is
// read with it. drawnBy counts each further parse of a stream, with a font
// written there with no reference, and repaintedBy counts for each further
// parse on the glyph path what this function worked out for the
// dictionary, which each record of walk.read keeps for it: each and sent,
// what one content stream read with the dictionary counts and sends, and
// shaded, for each shading its cost and its lasting bytes. Not counted:
// what the engine has not yet collected of one page's parses while pdf.js
// reads the next, which pdf.js itself has let go.
//
// What pdf.js keeps of the dictionary's shadings where a glyph procedure
// paints them, the lasting bytes shadedOf gives for each, is added up times
// over too, into walk.sent, which overCap adds to the sum of the document
// for a page whose fonts may send them.
function parsedIn(walk, resources, { forms, drawn, named, fetched, groups, tiles, images, shadings, states, masks, times }) {
  const { context, work } = walk;
  const sums = sumsOf();
  const meshes = [];
  const spaces = entryOf(resources, COLOUR_SPACE, work);
  for (const cs of valuesOf(context, spaces, work)) colourOf(walk, sums, cs, spaces);
  for (const form of forms) {
    const group = entryOf(form.dict, GROUP_OF, work);
    if (group instanceof PDFDict) colourOf(walk, sums, writtenOf(group, CS, work), spaces, 1, true);
  }
  for (const image of images) {
    coloursOf(walk, sums, image.dict, spaces);
    const mask = entryOf(image.dict, SOFT_MASK, work);
    if (mask instanceof PDFStream) coloursOf(walk, sums, mask.dict, spaces);
  }
  // What one parse of each shading added to sums.each, with its lasting
  // bytes, whether it is an axial or a radial one, and for a mesh its kind
  // and units, for repaintedBy to count a shading again by the operators
  // that paint it.
  const shaded = shadings.length ? new Map() : NOTHING_SHADED;
  for (const shading of shadings) {
    const dict = dictOf(shading);
    if (!(dict instanceof PDFDict)) continue;
    const before = { ...sums.each };
    const colour = coloursOf(walk, sums, dict, spaces);
    const { runs } = parsesOf(walk, sums, writtenOf(dict, FUNCTION, work));
    const units = held(colour + runs);
    const shade = shadedOf(walk, shading, units);
    addTo(walk, sums.each, shade);
    sums.sent = Math.min(walk.most + 1, sums.sent + shade.lasting);
    if (shade.mesh) meshes.push({ mesh: shading, kind: shade.mesh, units });
    shaded.set(shading, { bytes: sums.each.bytes - before.bytes, steps: sums.each.steps - before.steps, lasting: shade.lasting, axial: shade.axial, mesh: shade.mesh, units });
  }
  for (const state of states) for (const key of TRANSFERS) parsesOf(walk, sums, writtenOf(state, key, work));
  for (const mask of masks) parsesOf(walk, sums, writtenOf(mask, TRANSFER, work));
  const total = { bytes: 0, steps: 0 };
  addTo(walk, total, sums.each, times);
  for (const cost of sums.once.values()) addTo(walk, total, cost);
  spend(work, total.steps);
  walk.parsed = Math.min(walk.most + 1, walk.parsed + total.bytes);
  walk.sent = Math.min(walk.most + 1, walk.sent + times * sums.sent);
  const read = walk.read.get(resources) || [];
  walk.read.set(resources, read);
  read.push({ meshes, times, below: [...forms, ...tiles], images, drawn, named, fetched, tiles, groups, each: sums.each, sent: sums.sent, shaded });
}
const NOTHING_SHADED = new Map();

// Counts the mesh shadings of a page whose walk has ended (build issue 139), each
// where pdf.js parses a mesh on the app's path and nowhere else. pdf.js
// makes a shading only as it builds an operator list (parseShading,
// pdf.worker.mjs lines 40766 to 40803, called at lines 40826 and 41218).
// The app asks it for a page's text and annotations and never for a page's
// operator list, and the read of text makes no shading (getTextContent,
// from line 41419). So on the app's path pdf.js builds an operator list
// only of a glyph procedure of a Type 3 font that text sets, the text of a
// page, a form or an appearance (loadType3Data, line 43200), and of what
// that glyph procedure draws: a form (line 40953), a pattern that is a
// stream (handleTilingType, line 40394) and the group form of a soft mask
// (handleSMask, line 40352), each read with its own /Resources, or the
// dictionary in force where it has none (lines 40101 and 40390 to 40393).
// A free text annotation's appearance is read for its colours alone
// (AppearanceStreamEvaluator, from line 43965).
//
// So a mesh is counted in the dictionaries that a Type 3 font's own
// /Resources lead to: the own /Resources of each Type 3 font the walk
// reached, and the /Resources of each form, group form and pattern stream
// that such a dictionary names, and so on down. A stream that the walk
// reached first by another route is found by walk.under, so the order of
// the walk does not move the count. Each parse counts what meshedOf gives,
// times over as the dictionary is read (parsedIn), its bytes to walk.parsed
// and its steps to the budget, and its lasting bytes to walk.sent. The
// page cap does not read which shadings a glyph procedure paints, so this
// counts more than pdf.js parses wherever a glyph procedure paints fewer
// meshes than those dictionaries hold.
//
// A dictionary that names a font with no /Resources of its own, the page's
// own, a form's or an appearance's, lends itself to the font's glyph
// procedures (reachFont), and the content of the page, the form or the
// appearance is read with it too. The page cap does not read which of
// them paints a mesh there, nor one in the /Resources of what such a
// dictionary names, and so on down. So a mesh in one of these that the
// count above did not reach adds nothing to walk.parsed nor to walk.sent,
// and counts as any shading stream the walk reaches does. It is still read
// as meshOf reads one, so it is refused as UNREADABLE where meshOf refuses
// it, since pdf.js would read it without end if a glyph procedure painted
// it. A mesh whose stream alone puts the page over its cap is not read,
// since the page is over it whatever its bits. What that read takes is
// charged to the budget as it is done, and nothing more. The meshes a
// glyph procedure does paint there are build issue 139's still, with what the
// operators of a glyph procedure repeat, as parsedIn says.
//
// A mesh in any other dictionary, which only the content of a page, a form
// or an appearance can paint, counts as any shading stream the walk
// reaches does, and is not read for its bits, so it is never refused for
// them.
function paintedIn(walk) {
  const fonts = [...walk.fonts.values()];
  const painted = new Set();
  // Gives each mesh of the dictionaries given, and of those under them, to
  // count, with the times of its dictionary. A dictionary met before, from
  // these or from those of a call before, is passed over.
  const eachMesh = (doors, count) => {
    while (doors.length) {
      const door = doors.pop();
      if (painted.has(door)) continue;
      painted.add(door);
      for (const { meshes, times, below } of walk.read.get(door) || []) {
        for (const mesh of meshes) count(mesh, times);
        for (const s of below) doors.push(walk.under.get(s));
      }
    }
  };
  const total = { bytes: 0, steps: 0 };
  eachMesh(fonts.map(({ own }) => own), ({ mesh, kind, units }, times) => {
    const cost = meshedOf(walk, mesh, kind, units);
    addTo(walk, total, cost, times);
    walk.sent = Math.min(walk.most + 1, walk.sent + times * cost.lasting);
  });
  // The dictionaries whose meshes are counted so, for repaintedBy to count
  // only what the operators paint beyond that.
  walk.meshed = new Set(painted);
  eachMesh(fonts.flatMap(({ lent }) => [...lent]), ({ mesh, kind }) => {
    if (walk.count(mesh).length <= walk.most) meshOf(walk, mesh, kind);
  });
  spend(walk.work, total.steps);
  walk.parsed = Math.min(walk.most + 1, walk.parsed + total.bytes);
}

// Adds to walk.seen each stream a resources dictionary reaches, each once a
// page (R1 and R2 of build issue 53): a form under /XObject, a pattern under /Pattern
// that is a stream (a tiling pattern), and the /Shading of a pattern there,
// written as a dictionary or a stream as pdf.js reads both, when it is a
// stream, a shading under /Shading that is a stream, each glyph procedure
// under /CharProcs of a Type 3 font, and a soft mask's group form (build issue 104): the
// stream that a graphics state under /ExtGState names as the /G of its
// /SMask, whatever its /Subtype, since pdf.js draws it and reads none
// (handleSMask, pdf.worker.mjs line 40342). A Type 3 font is one under /Font,
// or the first element of the array that a graphics state under /ExtGState
// names as its /Font, a reference to the font or the font written there
// (build issue 104), since pdf.js loads that element as a font and no other (setGState
// and loadFont, lines 40494 to 40500 and 40561 to 40584). What each of them
// names under /Resources is walked the same way, and so is a Type 3 font's
// own /Resources, which pdf.js draws its glyph procedures with. They count
// whether or not pdf.js on the app's path decodes them, since counting more
// only refuses sooner. An entry that is none of these, missing, null, a
// reference to nothing or a dictionary where a stream is meant, is passed
// over, and so are a graphics state and a soft mask that are no dictionary,
// which pdf.js does not take (lines 41252 and 40509), and a graphics state's
// /Font that is no array or whose first element is no Type 3 font. A Type 3
// font is added to walk.seen too, so a cycle through one ends, and overCap
// counts only the streams there.
//
// A form under /XObject and a glyph procedure are added to walk.drawn too
// (build issue 134), since pdf.js reads each as content when it reads a page's text: a
// form the content draws (getTextContent, pdf.worker.mjs line 42082), and the
// glyph procedures of a Type 3 font the text sets (loadType3Data, line 40649).
// A tiling pattern, a shading stream and a soft mask's group form are not,
// since pdf.js reads them only to draw a page, which the app never asks of
// it. One run of each kind, with a DCT layer of a large frame, showed which
// of them pdf.js decodes on the app's path. The one place where it does
// read a pattern or a group form there is the operator list of a glyph
// procedure that paints with the pattern or sets the mask's graphics
// state, which the walk does not read. overCap counts those as content
// when it has read the glyph procedures' operators (paintedBy).
//
// What pdf.js parses beside those streams counts too (build issue 139): a function, a
// shading's /Function, one under a stitching function's /Functions, a
// graphics state's /TR and /TR2, a soft mask's /TR and the tint transform of
// a Separation or DeviceN colour space, with its stream and the table of a
// sampled one, an Indexed colour space's lookup stream and an ICC profile.
// pdf.js 6.4.299 keeps a parsed function by its reference only in the
// evaluator that parsed it (PDFFunctionFactory, pdf.worker.mjs lines 37727
// to 37758, made by the evaluator's own getter at line 39887), and makes an
// evaluator for each operator list of a page (line 65253). So it decodes a
// function stream again for each page that uses it, and one under a
// stitching function or in an array of functions again for each function
// that holds it (lines 37965 and 37823). The stream scan holds each of them
// to the cap once, and to limits.decodedMost with the file's other streams,
// and counts no page's use of it. So this part gathers, as it reads the
// dictionary,
// the forms, images, shadings, graphics states and soft masks that may hold
// one, and when it has added the dictionary's streams it gives them to
// parsedIn, which counts what each holds for each content stream pdf.js
// reads with the dictionary: times, 1 or what reachFont gives for a Type 3
// font's own /Resources, and once more for each glyph procedure of a Type 3
// font that has no /Resources of its own and is named here.
//
// The fonts and the images count too (build issue 139): the walk adds a font's
// streams (fontStreams) and an image's own (imageStreams), and overCap
// counts an inline image where it reads the operators of a content stream
// (contentOf). Each holds a way to a DCT layer's frame, which is sized as
// build issue 134 sizes one in content: pdf.js decodes a DCT layer of a font's file
// when the text sets the font, one under a Flate layer of an image the
// content draws, when it fetches the image to read its /Subtype, and one
// under a decoded layer of an inline image. A function's stream and a
// lookup stream are counted as any stream is, so a DCT layer in one is not
// sized as a frame.
//
// The walk is charged for each entry it reads, every time it reads it (build issue 103):
// each value of the dictionaries under /XObject, /Pattern, /Shading, /Font
// and /ExtGState and of a Type 3 font's /CharProcs, and each lookup it makes
// on a dictionary, of each of those five keys on the resources dictionary, of
// the /Subtype of a stream under /XObject and of a dictionary under /Font
// (isType3), of a pattern's /Shading, of a Type 3 font's /CharProcs and
// /Resources (reachFont), of the /SMask and the /Font of a dictionary under
// /ExtGState, of the /G of a soft mask that is a dictionary, of the first
// element of a graphics state's /Font that is an array (elementOf) and of
// the /Subtype of a dictionary that element names (build issue 104), as reach is for a
// stream's /Resources. parsedIn makes its own lookups after all of these,
// the sixth key, /ColorSpace, the first of them, so the order of the charges
// above is as it was before build issue 139.
//
// What the dictionary names is depth deep, as enter counts it. A Type 3 font
// counts as a stream does, its glyph procedures and what its /Resources name
// one deeper. The /Shading of a pattern that is a stream is one deeper than
// the pattern, and that of a pattern that is a dictionary is as deep as the
// pattern would be. A soft mask's group form is as deep as a form under
// /XObject of the same dictionary would be, and a Type 3 font that a graphics
// state names as deep as one under /Font of that dictionary would be, since a
// graphics state, a soft mask and the array under /Font are no streams. So
// this part adds each of them but one itself, by reach, or for a font inside
// itself by reachFont, and yields what each gives. The one is the /Shading
// of a pattern that is a stream, which is one deeper, and whose part it
// yields where shadingPart gives one (build issue 140).
function* streamsOf(walk, resources, depth, times = 1) {
  if (!(resources instanceof PDFDict)) return;
  const { context, work } = walk;
  // What parsedIn reads when the streams are added (build issue 139).
  const held = { forms: [], drawn: [], named: new Map(), fetched: new Map(), groups: [], tiles: [], images: [], shadings: [], states: [], masks: [], times };
  let below;
  // The values under /XObject, each with its name there, which pdf-lib
  // gives in the order of the values. named keeps each form by its name
  // and fetched each image, for drawnBy to find what a Do draws without
  // one more lookup.
  const xobjects = entryOf(resources, XOBJECT, work);
  const names = xobjects instanceof PDFDict ? xobjects.keys() : [];
  const kinds = valuesOf(context, xobjects, work)
    .map((x, k) => [x, names[k]])
    .filter(([x]) => x instanceof PDFStream)
    .map(([x, name]) => [x, entryOf(x.dict, SUBTYPE, work), name]);
  for (const [x, kind, name] of kinds) {
    if (kind === IMAGE) {
      held.images.push(x);
      held.fetched.set(name, x);
      for (const s of imageStreams(context, x, work, walk.imageFiles)) walk.images.add(s);
    }
    if (kind !== FORM) continue;
    held.forms.push(x);
    held.drawn.push(x);
    held.named.set(name, x);
    if ((below = reach(walk, x, depth, true))) yield below;
  }
  for (const p of valuesOf(context, entryOf(resources, PATTERN, work), work)) {
    if ((below = reach(walk, p, depth))) yield below;
    const dict = dictOf(p);
    if (!(dict instanceof PDFDict)) continue;
    const shading = entryOf(dict, SHADING, work);
    held.shadings.push(shading);
    if (p instanceof PDFStream) {
      held.tiles.push(p);
      if ((below = shadingPart(walk, shading, depth + 1))) yield below;
    } else if ((below = reach(walk, shading, depth))) yield below;
  }
  for (const s of valuesOf(context, entryOf(resources, SHADING, work), work)) {
    held.shadings.push(s);
    if ((below = reach(walk, s, depth))) yield below;
  }
  const fonts = valuesOf(context, entryOf(resources, FONT, work), work);
  for (const f of fonts.filter((v) => isType3(v, work))) yield* reachFont(walk, f, depth, resources, held);
  for (const f of fonts) fontStreams(walk, f);
  for (const g of valuesOf(context, entryOf(resources, EXT_G_STATE, work), work)) {
    if (!(g instanceof PDFDict)) continue;
    held.states.push(g);
    const mask = entryOf(g, SOFT_MASK, work);
    if (mask instanceof PDFDict) {
      held.masks.push(mask);
      const group = entryOf(mask, GROUP, work);
      if (group instanceof PDFStream) held.forms.push(group);
      if (group instanceof PDFStream) held.groups.push(group);
      if ((below = reach(walk, group, depth))) yield below;
    }
    const font = elementOf(context, entryOf(g, FONT, work), 0, work);
    if (isType3(font, work)) yield* reachFont(walk, font, depth, resources, held);
    fontStreams(walk, font);
  }
  parsedIn(walk, resources, held);
}

// What a form field's annotation names as its default resources (build issue 139): its
// own /DR, or the first that a field above it holds, climbed by /Parent as
// pdf.js climbs (getInheritableProperty, called at pdf.worker.mjs line
// 59868). Each lookup is charged as an entry, and a field met a second time
// ends the climb with none.
function fieldResources(walk, field) {
  const climbed = new Set();
  for (let at = field; at instanceof PDFDict && !climbed.has(at); at = entryOf(at, PARENT, walk.work)) {
    climbed.add(at);
    const own = entryOf(at, DR, walk.work);
    if (own !== undefined) return own;
  }
  return undefined;
}

// Adds what the fonts under /Font of a form field's default resources, dr,
// reach (build issue 139): each font's streams (fontStreams), and a Type 3 font with
// its glyph procedures and what its /Resources name, depth deep, as
// streamsOf adds one under /Font of a /Resources. pdf.js loads the font a
// field's /DA names from the field's /DR and the AcroForm's when it builds
// the field's appearance (WidgetAnnotation, pdf.worker.mjs lines 59866 to
// 59880, and _getFontData, lines 60258 to 60270). It never does on the
// app's path, since _getAppearance, which alone calls for it (line 60113),
// runs only for an operator list, and the app asks for none. The fonts
// count all the same, by ruling 2 of build issue 139, every one under /Font, since the
// page cap does not read which one /DA names. The lookup of /Font and each
// value under it are charged as entries.
function* fieldFonts(walk, dr, depth) {
  if (!(dr instanceof PDFDict)) return;
  const { context, work } = walk;
  const held = { times: 1 };
  for (const f of valuesOf(context, entryOf(dr, FONT, work), work)) {
    if (isType3(f, work)) yield* reachFont(walk, f, depth, dr, held);
    fontStreams(walk, f);
  }
}

// Adds to walk.seen each stream of a page's annotations' appearances, each
// once a page (R1 of build issue 53): of each annotation's /AP, its /N, /R and /D, each a
// stream or a dictionary of state streams, with what each one's /Resources
// reach. They count whether or not pdf.js on the app's path decodes them. An
// entry that is none of these is passed over, as streamsOf passes one over.
// The walk is charged for the lookup of the page's /Annots, for each element
// of /Annots, for the lookup of each annotation's /AP, for the lookups of the
// /N, /R and /D of each /AP, and for each value of a dictionary of state
// streams (build issue 103). Each appearance stream is 1 deep, so this part adds each
// itself, by reach. Each is added to walk.drawn too (build issue 134), since
// pdf.js reads the appearance of an annotation that holds text, a free text
// annotation's or a text field's, as content when the app asks it for a
// page's annotations (getAnnotationsData, pdf.worker.mjs line 65428). The
// others count as those do, since counting more only refuses sooner.
function* appearancesOf(walk, page) {
  const { context, work } = walk;
  const annots = entryOf(page, PDFName.of('Annots'), work);
  if (!(annots instanceof PDFArray)) return;
  for (const a of lookedUp(context, annots.asArray(), work)) {
    if (!(a instanceof PDFDict)) continue;
    const ap = entryOf(a, PDFName.of('AP'), work);
    for (const v of ap instanceof PDFDict ? APPEARANCES.map((k) => entryOf(ap, k, work)) : []) {
      for (const s of v instanceof PDFDict ? valuesOf(context, v, work) : [v]) {
        const below = reach(walk, s, 1, true);
        if (below) yield below;
      }
    }
    // A form field's fonts (build issue 139), from its own default resources and the
    // AcroForm's, which overCap gives every walk as walk.formResources.
    if (entryOf(a, SUBTYPE, work) !== WIDGET) continue;
    for (const dr of [fieldResources(walk, a), walk.formResources]) yield* fieldFonts(walk, dr, 1);
  }
}

// The walk of one page whose /Resources is resources, ended: its seen and
// its drawn. The page is walked depth first, as before build issue 140, and a page
// whose path stays within MOST_NESTED is done, since no stream is deeper
// than the path that reached it. Where the path passes MOST_NESTED the page
// is walked once more from its start, nearest first, with a seen, a drawn
// and a withPart of its own, and that walk throws UNREADABLE where a stream
// or a Type 3 font is more than MOST_NESTED deep by its nearest route (enter).
// Each walk reads what a stream names once, so the second reads it once
// more, and each entry either reads is charged to work (build issue 103). The streams
// of a page that needed the second walk are in seen nearest first. The walk
// that ends counts the page's mesh shadings last (paintedIn, build issue 139).
function walked(context, page, resources, work, shared) {
  const start = (nearestFirst) => ({ context, seen: new Set(), drawn: new Set(), withPart: new Set(), fonts: new Map(), profiles: new Set(), read: new Map(), under: new Map(), fontsRead: new Set(), fontStreams: [], images: new Set(), parsed: 0, sent: 0, work, nearestFirst, ...shared });
  const first = start(false);
  try {
    runToEnd(streamsOf(first, resources, 1));
    runToEnd(appearancesOf(first, page));
    paintedIn(first);
    return first;
  } catch (error) {
    if (error !== PATH_PAST_MOST_NESTED) throw error;
  }
  const second = start(true);
  runNearestFirst([streamsOf(second, resources, 1), appearancesOf(second, page)]);
  paintedIn(second);
  return second;
}

// What a page's /Resources names, its own or the first a node above it holds,
// as pdf-lib finds the one a page inherits: the page is read, then what its
// /Parent names, then what that one's /Parent names, up to the first that
// holds a /Resources. Each of them is charged to work as one entry before it
// is looked up, the page too (build issue 103), so a page deep in a page tree is charged
// for each node it climbs, and pages whose /Parent entries lead round in a
// ring take the budget of steps. What a /Parent names that is no dictionary
// ends the climb with no /Resources, and a /Resources that is no dictionary
// is passed on as it is, for streamsOf to pass over.
function resourcesOf(context, page, work) {
  let at = page;
  while (at !== undefined) {
    spend(work, STEPS_AN_ENTRY);
    const node = context.lookup(at);
    if (!(node instanceof PDFDict)) break;
    const own = node.get(RESOURCES);
    if (own !== undefined) return context.lookup(own);
    at = node.get(PARENT);
  }
  return undefined;
}

// The bytes a page's stream counts for, up to just past cap: the most it holds
// at any layer of its filters, its data the first, every layer counted as the
// scan counts a stream's (R3 of build issue 34), a reference followed as pdf-lib follows
// it, and one it cannot follow read as decodedSteps reads it. Its count takes
// its steps from work, and the floors of its key sets, layers and decode calls
// (build issue 136). A /Length that pdf.js reads as another number than pdf-lib throws
// UNREADABLE (build issue 71). Where frames is given, a DCT layer that pdf.js decodes
// counts the size of its frame as a layer's length, as decodedSteps counts it
// (build issue 134). Where last is given, it is given the bytes pdf.js reads from the
// stream, as last.bytes, through every layer of its filters under pdf.js's
// keys, and none where the count cannot give them, as keyedLength and
// layersLength say (build issue 139). Where kept is given, the count keeps its layers'
// answers there, as keptLayers keeps them, so a second count of the stream
// that is given the same one decodes again only the layers whose bytes it
// needs and the first did not hold. Where offer is set, the count holds the
// bytes of the last layer that decodes under pdf.js's keys, which it gives
// to no filter, and keeps them there too, and each Flate layer's answer
// that holds its bytes in the store kept.flates (keptInflates), so that a
// count for the stream's bytes that is given the same kept makes no Flate
// count (build issue 139). What the count gives is the same with offer as without.
function pageStreamLength(context, s, cap, work, frames = null, last = null, kept = keptLayers(cap, work), offer = false) {
  if (readTwoWays(context.lookup(s.dict.get(LENGTH)))) throw UNREADABLE;
  if (!(s instanceof PDFRawStream)) {
    const bytes = s.getUnencodedContents();
    if (last) last.bytes = bytes;
    return bytes.length;
  }
  const view = { dict: s.dict, resolve: (v) => context.lookup(v) };
  const inflate = keptInflates(kept.flates, cap, work, { keep: offer, take: Boolean(last) });
  const first = (options) => inflate('the first FlateDecode', s.contents, options);
  const later = (i, data, options) => inflate(`FlateDecode ${i}`, data, options);
  return Math.max(s.contents.length, settledNow(decodedSteps(view, s.contents, cap, { every: true, work, first, later, frames, last, kept, offer })));
}

// The ways a page reaches a stream, by which overCap keeps its count: as a
// kind pdf.js reads as content (walk.drawn, and a pattern or a group form
// that a glyph procedure reaches, paintedBy), as the page's own content, as
// any other kind the walk reaches, an ICC profile among them, or as a
// function's stream or an Indexed colour space's lookup, which pdf.js decodes
// at each parse of what holds it (build issue 139).
// Two more are the fonts' and the images' (build issue 139): as a stream whose bytes
// pdf.js reads whole, a font's stream or the stream of an image that a
// glyph procedure draws, or as an image that pdf.js fetches for a content
// stream that draws it, and does not read.
const DRAWN = 'drawn';
const OWN = 'own';
const OTHER = 'other';
const PARSED = 'parsed';
const READ = 'read';
const FETCHED = 'fetched';
// The ways in which a DCT layer's frame counts (build issue 134), each with what
// framedLayer takes as frames.own: whether the frame counts only where the
// layers over it make pdf.js decode it without a read of the stream.
const FRAMED = { [DRAWN]: false, [READ]: false, [OWN]: true, [FETCHED]: true };
// When a count reads the operators of a content stream (build issue 139, countOf in
// overCap): where its bytes hold BI, always, or not in that count, since
// the stream is read joined to others.
const SOUGHT = 'sought';
const ALWAYS = 'always';
const JOINED = 'joined';

// The images that the glyph procedures of one Type 3 font draw on a page
// (build issue 139): streams, the streams of each (imageStreams), and sized, their
// decoded sizes (imageSize) with those of the procedures' inline images,
// held at one past most, and content, the forms, patterns and group forms
// that pdf.js reads as content for them. counted gives the count of a glyph
// procedure, with the names its Do operators draw, those its scn and SCN
// operators paint with and those its gs operators set. A procedure that draws more names
// than a glyph procedure keeps (MOST_DRAWN, fewOf) is taken to draw every value under
// /XObject, since counting more only refuses sooner. Each name is looked up under
// /XObject of each dictionary pdf.js may read the procedure with, the
// font's own /Resources or, where it has none, each dictionary that lends
// itself to the font (reachFont). An image so named counts once for the
// font, however many of its glyph procedures draw it, since pdf.js keeps
// an image it built by its reference for the evaluator of the font's
// procedures (_regionalImageCache, pdf.worker.mjs line 40936). A form so
// named counts every image that its own /Resources name, and those of the
// forms and patterns under it, as paintedIn finds the meshes there, since
// the page cap does not read which of them the form's content draws.
//
// A glyph procedure reaches more than it draws (build issue 139). pdf.js builds its
// whole operator list, so it reads as content the tiling pattern that scn
// or SCN paints with (handleColorN and handleTilingType, pdf.worker.mjs
// lines 40804 to 40823 and 40388 to 40399) and the group form of the soft
// mask of a graphics state that gs sets (setGState and handleSMask, lines
// 40504 to 40511 and 40342 to 40352), and builds each image drawn there as
// it builds one the glyph procedure draws. So the names that paint
// (paints) are looked up under /Pattern, and the names that set (sets)
// under /ExtGState, of the same dictionaries, and a pattern that is a
// stream, and the stream under /G of a state's /SMask where both are
// dictionaries, is followed as a form is: every image its own /Resources
// name counts, and those of the forms, group forms and patterns under it.
// A procedure with more names of a kind than a glyph procedure keeps is
// taken to name every value under the kind's key. content gives each pattern and
// group form so reached, each form the procedure draws, and each form,
// pattern and group form under any of those, for overCap to count as
// content that pdf.js reads. A pattern or a graphics state that sh, or a
// page's own content, names is not followed here.
//
// An inline image of a stream so reached is built as one of the glyph
// procedure itself is, so its decoded size counts as theirs do. sized
// does not hold it, since overCap counts a pattern or a group form as
// content only once content has named it here. So overCap adds to sized
// the decoded sizes of the inline images of each stream of content, once
// for the font, when it has counted the stream so.
//
// The resources in force (build issue 139). pdf.js reads a form and a group form
// with its own /Resources where that is a dictionary, and else with the
// dictionary it reads the content that draws it with (buildFormXObject,
// pdf.worker.mjs line 40101). It reads a tiling pattern with its own
// /Resources and that dictionary merged key by key, the pattern's own
// first (handleTilingType, lines 40390 to 40393, and Dict.merge, lines
// 6421 to 6457). So a stream that a glyph procedure reaches may draw an
// image that only the font's /Resources name. The page cap reads no
// operator of such a stream, so it is taken to draw every image, and to
// reach every form, pattern and graphics state, that the dictionary it is
// read with names under each key (follow). This counts more than pdf.js
// keeps wherever such a stream draws fewer images than that dictionary
// names. A key of a pattern's own /Resources that is no dictionary is
// taken as lacking, which counts more too. The lookups are charged as
// entries.
function paintedBy(walk, font, counted, most, files) {
  const { context, work } = walk;
  const dicts = font.own ? [font.own] : [...font.lent];
  const drawn = new Set();
  const content = new Set();
  let sized = 0;
  // Takes every image that the /Resources given name, and those of the
  // forms, the group forms and the patterns under them, each of which
  // pdf.js may read as content there.
  const passed = new Set();
  const through = (doors) => {
    while (doors.length) {
      const door = doors.pop();
      if (passed.has(door)) continue;
      passed.add(door);
      for (const { images, below } of walk.read.get(door) || []) {
        for (const image of images) drawn.add(image);
        for (const under of below) {
          content.add(under);
          doors.push(walk.under.get(under));
        }
      }
    }
  };
  // Follows a stream that a name of dict, a dictionary the glyph procedure
  // is read with, led to: what its own /Resources name, and for each key of
  // NAMED_UNDER by which pdf.js reads it with dict, what dict names under
  // that key, as the walk recorded it (parsedIn). That is every key for a
  // form or a group form whose /Resources is no dictionary, and for a
  // pattern (merged) each key that its own /Resources do not hold as a
  // dictionary. What dict names under a key is taken once. A stream under
  // this one needs no dictionary carried down to it: by any key pdf.js
  // reads it with its own /Resources or with a dictionary that a stream
  // above it is read with by that key, and each of those is taken here.
  const taken = new Map();
  const follow = (s, merged, dict) => {
    const own = walk.under.get(s);
    const has = own instanceof PDFDict;
    through([own]);
    for (const [key, part] of NAMED_UNDER) {
      if (merged ? has && entryOf(own, key, work) instanceof PDFDict : has) continue;
      const keys = taken.get(dict) || new Set();
      taken.set(dict, keys);
      if (keys.has(key)) continue;
      keys.add(key);
      for (const record of walk.read.get(dict) || []) {
        if (key === XOBJECT) for (const image of record.images) drawn.add(image);
        for (const reached of record[part]) {
          content.add(reached);
          through([walk.under.get(reached)]);
        }
      }
    }
  };
  for (const proc of font.procs) {
    const { sized: inline, draws: all, paints, sets } = counted(proc);
    const draws = fewOf(all);
    sized = Math.min(most + 1, sized + inline);
    // What the names of one kind lead to under key, each with the
    // dictionary it was found in, or every value there where the
    // procedure holds more names of the kind than a glyph procedure keeps.
    const led = (names, key) => (names ? [...names.keys()].flatMap((name) => dicts.map((dict) => [namedIn(dict, key, name, work), dict])) : dicts.flatMap((dict) => valuesOf(context, entryOf(dict, key, work), work).map((value) => [value, dict])));
    for (const [x, dict] of led(draws, XOBJECT)) {
      if (!(x instanceof PDFStream)) continue;
      const kind = entryOf(x.dict, SUBTYPE, work);
      if (kind === IMAGE) drawn.add(x);
      if (kind !== FORM) continue;
      content.add(x);
      follow(x, false, dict);
    }
    for (const [pattern, dict] of led(paints, PATTERN)) {
      if (!(pattern instanceof PDFStream)) continue;
      content.add(pattern);
      follow(pattern, true, dict);
    }
    for (const [state, dict] of led(sets, EXT_G_STATE)) {
      const mask = state instanceof PDFDict ? entryOf(state, SOFT_MASK, work) : undefined;
      const group = mask instanceof PDFDict ? entryOf(mask, GROUP, work) : undefined;
      if (!(group instanceof PDFStream)) continue;
      content.add(group);
      follow(group, false, dict);
    }
  }
  const streams = new Set();
  for (const image of drawn) {
    sized = Math.min(most + 1, sized + imageSize(image, work));
    for (const s of imageStreams(context, image, work, files)) streams.add(s);
  }
  return { streams, sized, content };
}

// How many times pdf.js parses each stream of a page as content, by what
// the operators of the page's content streams repeat (build issue 139), and what
// those parses repeat with them: parses, a map from each stream that an
// operator leads to, to its parses, named, from each glyph procedure to
// how many of those parses the names of /CharProcs make, fetched, from an
// image to how many times a content stream fetches it beyond the first,
// and loaded, from a font to how many times pdf.js loads it beyond the
// first. It also gives runs, the parses that each run of the rounds gave
// each node of the glyph path, one run for the page's own content and one
// for each Type 3 font, with the roots of the run and their parses and
// with reloaded, the parses among them that a later load of a font makes,
// and built, those that pdf.js builds a form for,
// and under, which looks a key up in a force, all for repaintedBy. A node
// holds rooted, how many names of /CharProcs make a parse of it.
// own is what contentOf gives of the page's own content, or null
// where it was not read, and resources the dictionary that content is
// read with. counted gives the count of a stream with its operators read.
//
// pdf.js parses a form again at each Do that draws it. Read for text, it
// fetches the form and reads it as content at each draw (getTextContent,
// pdf.worker.mjs lines 42105 to 42144), but for a form that gave no text,
// which it keeps as empty for that one parse of the content that draws it
// (emptyXObjectCache, lines 41504, 42087 and 42146). In a glyph procedure
// it builds the form at each draw and keeps nothing between two
// (buildFormXObject, lines 40952 to 40955 and 40103, with caches of its
// own for each parse, lines 40876 to 40880). Every draw counts here, since
// counting more only refuses sooner. A glyph procedure is parsed once for
// each entry of /CharProcs that names it (loadType3Data, lines 43194 to
// 43205). In a glyph procedure pdf.js also parses the group form of a soft
// mask at each gs that sets its graphics state, which it does not keep
// (setGState, lines 40504 to 40511 and 40550), and a tiling pattern once
// for each parse of the content that paints with it, however often, since
// it keeps the pattern by its reference for that parse (lines 40808 and
// 40409).
//
// The count works on nodes: a stream on one of the two paths, read for
// text or in a glyph procedure, with the dictionary in force, which
// pdf.js reads it with. That is the stream's own /Resources where it is a
// dictionary, and else the one its drawer is read with (lines 40101 and
// 42131). A tiling pattern is read with its own and its drawer's merged
// key by key, its own first (lines 40390 to 40393). A dictionary in force
// is kept here as force: dicts, the dictionaries a name is looked up in,
// more than one only for a font with no /Resources, which is read with
// whichever dictionary lends itself to it (reachFont), or merged, a
// pattern's own /Resources, with outer, the force of its drawer. A name
// that the dictionaries of a force lead to several streams by counts for
// each of them.
//
// The roots are the page's own content, with one parse, and each glyph
// procedure of each Type 3 font the walk reached, with one parse for each
// entry of /CharProcs that names it. The page's own content has a run of
// the rounds of its own, and so do the glyph procedures of each font. The
// parses are added up in rounds:
// round r holds the parses that come by r operators from a root, and each
// node keeps one sum, so forms that many ways lead to cost what their
// draws are, not what the ways are. A sum is held at one past the budget
// of steps. Each draw read in a round is charged as an entry, and so are
// the lookups of a name under /Pattern and /ExtGState. A form is found by
// its name in what the walk kept of the dictionary (streamsOf), with no
// lookup.
//
// The rounds end when no node gains a parse, and after as many rounds as
// there are nodes. pdf.js gives up a draw of a stream that it is already
// inside (lines 40864 and 41444), so each parse it makes comes by a way
// that holds no node twice, and such a way has fewer operators than there
// are nodes. A ring of draws so counts no fewer parses than pdf.js makes,
// and ends. How deep pdf.js nests the draws of a long chain of forms is
// not bounded here (build issue 161): the nodes are kept in maps and the rounds in a
// loop, so a chain of any length takes no stack here, and is not refused
// for its length.
//
// A stream read for text has its operators read only where the
// dictionary in force names a form, since only a Do of a form leads on
// from it. A stream that names more of a kind than the page cap keeps is
// taken to name every stream of the kind that the dictionary in force
// holds, as often as it has operators of the kind. A stream read for text
// keeps MOST_NAMED of the names its Do operators draw, since a real page
// draws thousands of forms, each by a name of its own. A stream on the
// glyph path keeps MOST_DRAWN of each kind (fewOf). An
// annotation's appearance is no root, since pdf.js draws no form from one
// on the app's path, and what its /Resources name stays counted once
// (build issue 53).
//
// An image (fetched). Read for text, pdf.js fetches an image that a Do
// names to read its /Subtype, and keeps for that one parse of the content
// that it is no form, by its name and by its reference (lines 42087 to
// 42121). So a stream read for text fetches each image its Do operators
// name once for each of its parses, however often it draws the image. The
// walk counted each image once a page, so a stream with two parses or
// more gives each image it draws one fetch for each parse beyond the
// first. Its operators are read for that where the dictionary in force
// names an image, and one with more names than contentOf keeps of its Do
// operators (MOST_NAMED) is taken to fetch every image there. In a glyph procedure pdf.js keeps an image it
// built by its reference (paintedBy), so none repeats there.
//
// A font (loaded). pdf.js keeps a font by its reference (lines 40572 to
// 40576), and one written with no reference under a key that it sets on
// the font's dictionary (lines 40592 to 40593 and 40634 to 40639). It
// keeps what a reference names that is no stream (XRef.fetchUncompressed,
// lines 64837 to 64838), and reads a stream, with its dictionary, anew at
// each fetch. So a font that the own /Resources of a form, a pattern or a
// group form hold with no reference between the stream and the font is a
// new dictionary at each parse of the stream, and pdf.js loads it once
// for each: one under /Font, and the first element of a graphics state's
// /Font, where the /Resources, the dictionary under the key, the graphics
// state, its array and the font are each written where they are named
// (writtenIn). The walk counted such a font once a page. Each parse of the
// stream beyond the first loads it once more, and where it is a Type 3
// font, parses each of its glyph procedures once more for each name. The
// page cap does not read which font the content sets, so every such font
// counts. pdf.js fetches the stream anew on each page too, so on a page
// after the first in the document that parsed the stream with its own
// /Resources (lasting.loaded), every parse of it loads the font once more,
// the first too, beside the one count the walk makes of the font on each
// page.
//
// The floor of a draw (floored). Read for text, pdf.js reads a form whole
// at each draw only where the form gave text: one that gave none it keeps
// as empty for the parse that draws it (lines 42145 to 42147), and a later
// draw there ends at that record (lines 42087 to 42099). A form gives text
// where one of its operators shows text, or where a form it draws does,
// since the form drawn hands its text on through its drawer (lines 42130
// to 42137 and 38033 to 38038). The app asks pdf.js for no marked content
// (engine/check/pdf.js), so nothing else gives any. So each parse read for
// text beyond the first of a stream takes STEPS_A_DRAW where the stream
// draws a form, under any dictionary it is read with, or where its
// operators are not known to show no text: those that show text, and
// those of a stream whose bytes no count gave, which are not read. The
// operators of a stream with such a parse are read for this, as contentOf
// charges them, where they were not read for a form or an image. Every
// other parse beyond the first, and each on the glyph path, where pdf.js
// builds an operator list and no text, takes no floor.
function drawnBy(walk, own, resources, counted) {
  const { context, work, fonts, lasting } = walk;
  const most = limits.stepsMost + 1;
  const bases = new Map();
  const baseOf = (key, dicts) => {
    let force = bases.get(key);
    if (!force) bases.set(key, (force = { dicts, merged: null, outer: null, keys: null, tiles: new Map() }));
    return force;
  };
  const mergedOf = (outer, merged) => {
    let force = outer.tiles.get(merged);
    if (!force) outer.tiles.set(merged, (force = { dicts: null, merged, outer, keys: new Map(), tiles: new Map() }));
    return force;
  };
  // The dictionaries in which a force looks a name up under key: those of
  // the nearest pattern's own /Resources that holds a dictionary there, or
  // those of the force that no pattern merged.
  const under = (force, key) => {
    const passed = [];
    let at = force;
    let dicts;
    while (!dicts) {
      if (!at.merged) dicts = at.dicts;
      else if (at.keys.has(key)) dicts = at.keys.get(key);
      else if (entryOf(at.merged, key, work) instanceof PDFDict) dicts = [at.merged];
      else {
        passed.push(at);
        at = at.outer;
      }
    }
    if (at.merged) at.keys.set(key, dicts);
    for (const each of passed) each.keys.set(key, dicts);
    return dicts;
  };
  // The forms a dictionary names under /XObject, by name, and the images.
  const NONE = new Map();
  const formsOf = (dict) => (walk.read.get(dict) || [{ named: NONE }])[0].named;
  const imagesOf = (dict) => (walk.read.get(dict) || [{ fetched: NONE }])[0].fetched;
  // The force a form or a group form is read with under a drawer's force,
  // and a tiling pattern.
  const within = (s, force, tile) => {
    const its = walk.under.get(s);
    if (!(its instanceof PDFDict)) return force;
    return tile ? mergedOf(force, its) : baseOf(its, [its]);
  };
  const nodes = [new Map(), new Map()];
  let made = 1;
  const nodeOf = (s, force, glyph) => {
    const paths = nodes[glyph ? 1 : 0];
    let forces = paths.get(s);
    if (!forces) paths.set(s, (forces = new Map()));
    let node = forces.get(force);
    if (!node) {
      forces.set(force, (node = { stream: s, force, glyph, parses: 0, rooted: 0, edges: null, tiled: null, loads: null, written: null }));
      made++;
    }
    return node;
  };
  // What one parse of a node leads to: each node with how many times.
  const edgesOf = (node, inside) => {
    const edges = new Map();
    const add = (to, times) => edges.set(to, Math.min(most, (edges.get(to) || 0) + times));
    // Each stream that the names of one kind lead to, given once for each
    // name with the times of that name, however many of the dictionaries
    // lead to it by that name.
    const led = (names, all, dicts, find, every, give) => {
      if (!names) {
        for (const s of new Set(dicts.flatMap(every))) give(s, all);
        return;
      }
      for (const [name, times] of names) for (const s of new Set(dicts.map((dict) => find(dict, name)))) give(s, times);
    };
    const forms = under(node.force, XOBJECT);
    if (!node.glyph && !forms.some((dict) => formsOf(dict).size)) return edges;
    const { draws, paints, sets, named } = inside || counted(node.stream);
    led(node.glyph ? fewOf(draws) : draws, named.draws, forms, (dict, name) => formsOf(dict).get(name), (dict) => [...formsOf(dict).values()], (form, times) => form && add(nodeOf(form, within(form, node.force, false), node.glyph), times));
    if (!node.glyph) return edges;
    const groupOf = (state) => {
      const mask = state instanceof PDFDict ? entryOf(state, SOFT_MASK, work) : undefined;
      return mask instanceof PDFDict ? entryOf(mask, GROUP, work) : undefined;
    };
    // A pattern that two names lead to is one parse, since pdf.js keeps it
    // by its reference.
    const tiles = new Set();
    led(paints, 1, under(node.force, PATTERN), (dict, name) => namedIn(dict, PATTERN, name, work), (dict) => valuesOf(context, entryOf(dict, PATTERN, work), work), (tile) => tile instanceof PDFStream && tiles.add(tile));
    // node.tiled keeps the nodes that one of its parses is a pattern's,
    // since pdf.js builds no form for that one (built, below).
    for (const tile of tiles) {
      const to = nodeOf(tile, within(tile, node.force, true), true);
      add(to, 1);
      (node.tiled ||= new Set()).add(to);
    }
    led(sets, named.sets, under(node.force, EXT_G_STATE), (dict, name) => groupOf(namedIn(dict, EXT_G_STATE, name, work)), (dict) => valuesOf(context, entryOf(dict, EXT_G_STATE, work), work).map(groupOf), (group, times) => group instanceof PDFStream && add(nodeOf(group, within(group, node.force, false), true), times));
    return edges;
  };
  // The fonts that the own /Resources of a stream hold with no reference
  // between the stream and the font, with the parses of the stream that
  // are read with those /Resources. Each read is charged as an entry.
  const written = new Map();
  const writtenIn = (s) => {
    let held = written.get(s);
    if (held) return held;
    written.set(s, (held = { fonts: [], parses: 0 }));
    const its = writtenOf(s.dict, RESOURCES, work);
    if (!(its instanceof PDFDict)) return held;
    const under = writtenOf(its, FONT, work);
    const fonts = under instanceof PDFDict ? under.values() : [];
    const states = writtenOf(its, EXT_G_STATE, work);
    const set = states instanceof PDFDict ? states.values() : [];
    spend(work, (fonts.length + set.length) * STEPS_AN_ENTRY);
    for (const state of set) {
      const first = state instanceof PDFDict ? writtenOf(state, FONT, work) : undefined;
      if (first instanceof PDFArray) fonts.push(writtenAt(first, 0, work));
    }
    held.fonts = fonts.filter((font) => font instanceof PDFDict);
    // A page before this one parsed the stream, so pdf.js loaded its fonts
    // there, and each parse here is a load beyond the first.
    if (lasting.loaded.has(s)) held.parses = 1;
    return held;
  };
  const gain = (gains, node, times) => gains.set(node, Math.min(most, (gains.get(node) || 0) + times));
  // The glyph procedures that one more load of the fonts written in a
  // node's stream parses, each with how many names. A node that is not
  // read with its stream's own /Resources has none, and node.written
  // stays null for it.
  const forceOf = (font) => (font.own ? baseOf(font.own, [font.own]) : baseOf(font, [...font.lent]));
  const loadsOf = (node) => {
    const loads = new Map();
    const its = node.stream && walk.under.get(node.stream);
    if (!(its instanceof PDFDict) || (node.force.merged || node.force.dicts[0]) !== its) return loads;
    node.written = writtenIn(node.stream);
    for (const font of node.written.fonts.map((f) => fonts.get(f)).filter(Boolean)) {
      for (const proc of font.procs) gain(loads, nodeOf(proc, forceOf(font), true), 1);
    }
    return loads;
  };
  const root = own && resources instanceof PDFDict ? { stream: null, force: baseOf(resources, [resources]), glyph: false, parses: 0, rooted: 0, edges: null, tiled: null, loads: null, written: null } : null;
  // One run of the rounds from the roots given, each with its parses. It
  // keeps the parses that the run gives each node of the glyph path, apart
  // from those of the other runs, since what pdf.js keeps of a stream that
  // a glyph procedure reaches is kept for the font of that procedure. It
  // keeps apart, in reloaded, the parses among them that come by a later
  // load of a font written in a form: those of the font's glyph procedures
  // and of each stream they lead to. pdf.js keeps those for the font
  // loaded, not for the font of the run. And it keeps, in built, the
  // parses of each node that a Do or a gs makes, by no later load: on the
  // glyph path pdf.js builds a form for each of those (buildFormXObject)
  // and none for a pattern. repaintedBy reads those of the glyph path.
  const runs = [];
  const run = (font, roots) => {
    const glyph = new Map();
    const reloaded = new Map();
    const built = new Map();
    let round = roots;
    let through = new Map();
    for (let rounds = 0; round.size && rounds < made; rounds++) {
      const next = new Map();
      const later = new Map();
      for (const [node, times] of round) {
        const loaded = through.get(node) || 0;
        node.parses = Math.min(most, node.parses + times);
        if (node.glyph) gain(glyph, node, times);
        if (node.glyph && loaded) gain(reloaded, node, loaded);
        node.edges ||= edgesOf(node, node === root ? own : null);
        node.loads ||= loadsOf(node);
        spend(work, (node.edges.size + node.loads.size) * STEPS_AN_ENTRY);
        for (const [to, each] of node.edges) {
          gain(next, to, times * each);
          if (loaded) gain(later, to, loaded * each);
          const builds = (times - loaded) * (each - (node.tiled && node.tiled.has(to) ? 1 : 0));
          if (builds) gain(built, to, builds);
        }
        // The walk counted one load of each font, so the first parse of
        // the stream that holds it makes none here.
        const held = node.written;
        if (!held) continue;
        const loads = held.parses ? times : times - 1;
        held.parses = Math.min(most, held.parses + times);
        if (!loads) continue;
        for (const [to, each] of node.loads) {
          gain(next, to, loads * each);
          gain(later, to, loads * each);
        }
      }
      round = next;
      through = later;
    }
    runs.push({ font, glyph, reloaded, built, roots });
  };
  if (root) run(null, new Map([[root, 1]]));
  const named = new Map();
  for (const [f, font] of fonts) {
    const roots = new Map();
    for (const proc of font.procs) {
      const node = nodeOf(proc, forceOf(font), true);
      gain(roots, node, 1);
      node.rooted++;
      named.set(proc, (named.get(proc) || 0) + 1);
    }
    run(f, roots);
  }
  const parses = new Map();
  for (const paths of nodes) for (const [s, forces] of paths) for (const node of forces.values()) if (node.parses) parses.set(s, Math.min(most, (parses.get(s) || 0) + node.parses));
  const fetched = new Map();
  for (const [s, forces] of nodes[0]) {
    for (const node of forces.values()) {
      const dicts = under(node.force, XOBJECT);
      if (node.parses < 2 || !dicts.some((dict) => imagesOf(dict).size)) continue;
      const { draws } = counted(s);
      const images = new Set(draws ? [...draws.keys()].flatMap((name) => dicts.map((dict) => imagesOf(dict).get(name))) : dicts.flatMap((dict) => [...imagesOf(dict).values()]));
      images.delete(undefined);
      spend(work, images.size * STEPS_AN_ENTRY);
      for (const image of images) fetched.set(image, Math.min(most, (fetched.get(image) || 0) + node.parses - 1));
    }
  }
  const loaded = new Map();
  for (const [s, held] of written) {
    if (held.parses > 1) for (const font of held.fonts) loaded.set(font, held.parses - 1);
    // Each stream here was parsed on this page with its own /Resources.
    lasting.loaded.add(s);
  }
  // The parses that take the floor of a draw: those read for text beyond
  // the first of a stream, under every dictionary it is read with, where
  // one of its nodes draws a form or its operators, read here for that,
  // are not known to show no text.
  const floored = new Map();
  for (const [s, forces] of nodes[0]) {
    let read = 0;
    let leads = false;
    for (const node of forces.values()) {
      read = Math.min(most, read + node.parses);
      if (node.parses && node.edges.size) leads = true;
    }
    if (read > 1 && (leads || !counted(s).plain)) floored.set(s, read - 1);
  }
  return { parses, named, fetched, loaded, floored, runs, under };
}

// The keys of a /Resources under which parsedIn finds what it counts for a
// content stream read with the dictionary.
const PARSED_UNDER = [COLOUR_SPACE, XOBJECT, SHADING, PATTERN, EXT_G_STATE];
// What one sample of an axial or a radial shading counts and is charged.
const A_SHADING = Object.freeze({ bytes: AXIAL_SAMPLES * BYTES_A_SHADING_SAMPLE, steps: AXIAL_SAMPLES * STEPS_A_SHADING_SAMPLE });

// What the parses of the streams on the glyph path make pdf.js parse and
// keep beside the streams themselves (build issue 139), by the runs that drawnBy
// gives: bytes, to count to the page, sent, the lasting bytes of the
// shadings they paint, for the sum of the document, and kept, for each
// Type 3 font what pdf.js keeps of it more. The steps are charged here.
// counted gives the count of a stream with its operators read.
//
// pdf.js builds an operator list for each parse of a glyph procedure and of
// each form, tiling pattern and group form it reaches, with the dictionary
// in force and with caches made for that one parse (getOperatorList,
// pdf.worker.mjs lines 40876 to 40880). The walk counted what each
// /Resources holds once for each content stream it knows is read with the
// dictionary (parsedIn): the stream whose own /Resources it is, and each
// name of each glyph procedure of a font it is the /Resources of or lends
// itself to. Here each parse beyond those counts it once more, for each
// dictionary that the force of the node looks a name up in: all but one of
// the parses of a stream read with its own /Resources, all but those the
// names make of a glyph procedure, and every parse of a stream that is
// read with the dictionary of its drawer, which the walk counted none of.
//
// Within one parse the operators repeat four kinds.
//   A shading that is a stream, and one written in a pattern that is a
//     stream, is a new object at each fetch, so pdf.js, which keeps a
//     parsed shading by its object for the parse (parseShading, lines
//     40766 to 40803), parses it at each sh that paints it and at each scn
//     of a pattern that holds it. Each operator after the first of one
//     name counts what parsedIn worked out for the shading, and its
//     lasting bytes.
//   A mesh is such a stream, and each parse of one counts what meshedOf
//     gives. In a dictionary whose meshes paintedIn counted, each operator
//     counts it but the one of each parse the walk knew. In a dictionary
//     that only lends itself to a font, where paintedIn counted none,
//     every operator counts it.
//   An axial or a radial shading is charged its samples (A_SHADING) at each
//     operator that paints it, the first too, since nothing else counts
//     them. One that is a dictionary pdf.js keeps for the parse, so a
//     second operator of its name counts more than pdf.js does.
//   A colour space array written in the content has no name and no
//     reference to keep it by, so pdf.js parses it at each cs and CS that
//     sets it (lines 41061 to 41084). Each counts what colourOf gives of
//     the array, with a name inside it looked up under the /ColorSpace in
//     force. A stream with such an array that holds a reference, which
//     pdf.js would look up in the file, or a value the lexer passed over,
//     throws UNREADABLE, since the page cap has not read all pdf.js parses
//     there.
//   pdf.js builds a form at each Do that draws it, and the group form of
//     a soft mask at each gs that sets it, since it keeps no graphics
//     state with a soft mask (lines 40508 to 40512 and 40550). At each
//     build it parses the /CS of the form's /Group where that is an array
//     written in the group (line 40082), which has no name and no
//     reference to keep it by (ColorSpaceUtils.parse, lines 9502 to 9547),
//     and at each gs it goes to make the mask's transfer map from its /TR
//     (handleSMask, lines 40348 to 40350), which in a glyph procedure
//     throws, as parsedIn says. So each Do of the stream counts what
//     colourOf gives of such an array, with a name inside it looked up
//     under the /ColorSpace in force, whose dictionary pdf.js hands the
//     build, and each gs counts that of its mask's group form and what
//     parsesOf gives of one parse of the /TR, however it is written, since
//     counting more only refuses sooner, beside what parsedIn counted of
//     each for the dictionary. The count goes by the operators of each
//     parse, those that a later load of a font makes too, since pdf.js
//     builds a form there as well, and a Do that closes a ring of forms,
//     which pdf.js gives up, counts too.
// A name is looked up in each dictionary of the force, and the lookups are
// charged as entries. A stream with more names of a kind than contentOf
// keeps is taken to paint every shading the dictionaries hold under the
// kind's key, as often as it has operators of the kind.
//
// What pdf.js keeps. It keeps the operator list of each parse for the
// font whose glyph procedure led to it, and builds each inline image of
// the stream again. The loop over the fonts in overCap counted, for each
// font, each operator of each name of its glyph procedures, and the
// decoded sizes of the inline images of each stream the font reaches,
// once. So each parse of a run counts the operators, the operands and the
// bytes of the strings of its stream to the run's font, but for the
// parses of a glyph procedure that the font's own names make, and each
// parse beyond those that loop counted counts the decoded sizes of the
// stream's inline images to the page and to the font. The parses that a
// later load of a font written in a form makes, of its glyph procedures
// and of what they lead to (reloaded), pdf.js keeps for the font loaded.
// overCap counts all that font keeps once more for each such load, so
// those parses count the decoded sizes of their inline images to the page
// and nothing to kept. The run of a page's own content reaches the glyph
// path only by such loads, so that run adds nothing to kept.
//
// pdf.js builds a form that a Do draws, and the group form of a soft mask
// that a gs sets, between a begin and an end that it adds to the list
// (buildFormXObject, lines 40096 and 40115), and where the form's /Group
// is a dictionary, between the begin and the end of a group too (lines
// 40109 to 40113). So each parse that the operators of the run's own font
// lead to by a Do or a gs (built) counts limits.kept.draw to the run's
// font, and limits.kept.group more where the stream holds a /Group that
// is a dictionary, the lookup charged as an entry.
function repaintedBy(walk, { runs, under }, counted) {
  const { context, work } = walk;
  const most = limits.stepsMost + 1;
  const total = { bytes: 0, steps: 0 };
  let sent = 0;
  const lasts = (bytes, times) => {
    sent = Math.min(walk.most + 1, sent + times * bytes);
  };
  const first = (dict) => (walk.read.get(dict) || [])[0];
  // The /Group of each stream, looked up once.
  const groups = new Map();
  const groupIn = (s) => {
    if (!groups.has(s)) groups.set(s, entryOf(s.dict, GROUP_OF, work));
    return groups.get(s);
  };
  // The parses of each node of the glyph path over all the runs.
  const nodes = new Map();
  for (const { glyph } of runs) for (const [node, parses] of glyph) nodes.set(node, Math.min(most, (nodes.get(node) || 0) + parses));
  // The streams read with their own /Resources that a node has been taken
  // as the one content stream the walk counted for.
  const claimed = new Set();
  for (const [node, parses] of nodes) {
    const inside = counted(node.stream);
    if (inside.unread) throw UNREADABLE;
    const own = walk.under.get(node.stream);
    // The parses of the node that the walk counted for each dictionary.
    const known = new Map();
    for (const dict of new Set(PARSED_UNDER.flatMap((key) => under(node.force, key)))) {
      let counts = node.rooted;
      if (dict === own && !claimed.has(node.stream)) {
        claimed.add(node.stream);
        counts = Math.max(1, counts);
      }
      known.set(dict, counts);
      const record = first(dict);
      if (!record) continue;
      const more = Math.max(0, parses - counts);
      addTo(walk, total, record.each, more);
      lasts(record.sent, more);
    }
    // Each value that the names of one kind lead to under key, with how
    // many operators name it and the dictionary it was found in.
    const led = (names, all, key, give) => {
      for (const dict of under(node.force, key)) {
        if (names) for (const [name, times] of names) give(namedIn(dict, key, name, work), times, dict);
        else for (const value of valuesOf(context, entryOf(dict, key, work), work)) give(value, all, dict);
      }
    };
    const painted = (shading, fresh, times, dict) => {
      const record = first(dict);
      const cost = record && record.shaded.get(shading);
      if (!cost) return;
      if (cost.axial) addTo(walk, total, A_SHADING, times * parses);
      if (!fresh && !(shading instanceof PDFStream)) return;
      addTo(walk, total, cost, (times - 1) * parses);
      lasts(cost.lasting, (times - 1) * parses);
      if (!cost.mesh) return;
      const mesh = meshedOf(walk, shading, cost.mesh, cost.units);
      const parsed = Math.max(0, times * parses - (walk.meshed.has(dict) ? known.get(dict) || 0 : 0));
      addTo(walk, total, mesh, parsed);
      lasts(mesh.lasting, parsed);
    };
    led(inside.shades, inside.named.shades, SHADING, (shading, times, dict) => painted(shading, false, times, dict));
    led(inside.paints, inside.named.paints, PATTERN, (pattern, times, dict) => {
      const held = dictOf(pattern);
      if (held instanceof PDFDict) painted(entryOf(held, SHADING, work), pattern instanceof PDFStream, times, dict);
    });
    // The /ColorSpace of each dictionary in force, where pdf.js looks up a
    // name that a colour space array holds.
    let places;
    // Counts each colour space array given under each such /ColorSpace,
    // once for each of times operators in each parse.
    const spaced = (arrays, times) => {
      places ||= under(node.force, COLOUR_SPACE).map((dict) => entryOf(dict, COLOUR_SPACE, work));
      const sums = sumsOf();
      for (const spaces of places.length ? places : [undefined]) for (const array of arrays) colourOf(walk, sums, array, spaces);
      addTo(walk, total, sums.each, times * parses);
    };
    // Counts the /CS of a form's /Group where it is an array written in
    // the group, once for each of times builds in each parse.
    const grouped = (form, times) => {
      const group = form instanceof PDFStream ? groupIn(form) : undefined;
      const cs = group instanceof PDFDict ? writtenOf(group, CS, work) : undefined;
      if (cs instanceof PDFArray) spaced([cs], times);
    };
    led(fewOf(inside.draws), inside.named.draws, XOBJECT, grouped);
    led(inside.sets, inside.named.sets, EXT_G_STATE, (state, times) => {
      const mask = state instanceof PDFDict ? entryOf(state, SOFT_MASK, work) : undefined;
      if (!(mask instanceof PDFDict)) return;
      grouped(entryOf(mask, GROUP, work), times);
      addTo(walk, total, parsesOf(walk, sumsOf(), writtenOf(mask, TRANSFER, work)), times * parses);
    });
    if (inside.spaces.length) spaced(inside.spaces.map((array) => inlineValue(context, array)), 1);
  }
  const { operator, operand, shownByte, imageByte, draw, group } = limits.kept;
  const kept = new Map();
  let sized = 0;
  for (const { font, glyph, reloaded, built, roots } of runs) {
    let more = 0;
    for (const [node, parses] of glyph) {
      const inside = counted(node.stream);
      const names = roots.get(node) || 0;
      // The parses that a later load of a font written in a form makes,
      // and those that the operators of the run's own font lead to.
      const loaded = reloaded.get(node) || 0;
      const led = parses - loaded;
      // Of the parses that the operators lead to, the loop over the fonts
      // counted the inline images of one for each name of the font's own
      // glyph procedure, and of one for a stream the font reaches. It
      // counted none of the parses that a later load makes.
      const again = Math.max(0, led - (names || 1));
      sized = Math.min(walk.most + 1, sized + (again + loaded) * inside.sized);
      const lists = inside.operators * operator + inside.operands * operand + inside.shown * shownByte;
      const builds = built.get(node) || 0;
      const each = builds && draw + (groupIn(node.stream) instanceof PDFDict ? group : 0);
      more = Math.min(walk.most + 1, more + (led - names) * lists + again * inside.sized * imageByte + builds * each);
    }
    if (more) kept.set(font, more);
  }
  spend(work, total.steps);
  return { bytes: Math.min(walk.most + 1, total.bytes + sized * BYTES_AN_IMAGE_BYTE), sent, kept };
}

// The first page, counted from 1, whose content decodes past the cap, or 0. A
// page's content counts its content streams, each as often as /Contents lists
// it, then each form under /XObject, tiling pattern, shading stream, Type 3
// glyph procedure, of a font under /Font or one a graphics state names, and
// soft mask group form (build issue 104) its resources reach, those inside them
// included (streamsOf), then each stream of its annotations'
// appearances under /N, /R and /D (appearancesOf), these last each once a
// page, whether or not pdf.js on the app's path decodes them (build issue 53). What
// pdf.js parses beside those streams counts to the page too (build issue 139). The
// walk adds it up as it goes (parsedIn): the bytes of each parse of a
// function, of each sample of a table, of each parse of an Indexed colour
// space's lookup and palette, of each point of a function based shading's
// grid and, when the walk has ended (paintedIn), of each parse of a mesh
// shading's stream and each of its points where a Type 3 font's own
// /Resources lead to the mesh, in walk.parsed, which is taken from the page's cap
// before any stream is counted, so a page whose parses alone pass the cap
// is over it. The ICC profiles its colour spaces name (walk.profiles) are
// counted after the streams the walk reached, each once a page, and one that
// the walk also reached as a stream is counted as that stream alone. A
// font's streams, an image's own and an inline image count too (build issue 139), as
// the comments in the loop of the pages say. So does each parse of a
// stream beyond the first that the operators of the page's content
// streams make, each fetch of an image beyond the first and each load of
// a font beyond the first (drawnBy), and what each parse of a stream on
// the glyph path makes pdf.js parse beside the stream itself
// (repaintedBy).
// A stream shared by pages, or listed twice, is decoded once for each of the
// ways DRAWN, OWN, OTHER and PARSED name by which pages reach it, and its
// length counted each time. So it is charged STEPS_A_STREAM before each of
// those decodes, one for a stream reached in one way, and not where its
// length is counted again (build issue 136). A stream reached as PARSED, a function's
// or a lookup, is charged the steps its one count took again for each parse
// of it, the first too, and STEPS_A_PARSED_BYTE for each byte of its length,
// and counts BYTES_A_PARSED_BYTE for each byte, since pdf.js decodes it anew
// at each parse (build issue 139, count), as a frame's samples are charged on each page
// (build issue 134). Each stream is read
// as each reader reads its filters.
//
// A DCT layer's frame (build issue 134). pdf.js decodes a DCT layer when it reads the
// stream as content, and allocates the whole frame its header declares before
// it decodes anything. So in a stream reached as DRAWN, the first image
// filter of the chain pdf.js reads, where it is a DCT layer, counts the size
// of its frame as a layer's length counts: the bytes pdf.js allocates for it,
// as pdfjsFrames works them out from the bytes that layer is given. In a
// page's own content it counts so only where a layer that pdf.js decodes is
// the outermost over it, since pdf.js passes over a content stream whose
// outermost filter is an image's (framedLayer). In a stream reached as OTHER
// it does not count. A frame whose size alone is past maxDecoded throws
// UNREADABLE, and so does a frame header that pdf.js reaches and
// frameHeaderOf cannot size. A counted DCT layer in which pdf.js ends its
// walk before any frame header, and so allocates nothing, counts a size of 0
// and is charged no sample. The pages' budget of steps is charged the frame's samples, as
// pdfjsFrames charges them, times STEPS_A_SAMPLE, on each page whose count
// reaches the stream, also where its length is kept, since pdf.js decodes the
// frame again for each page.
//
// A
// page whose content's decoded length cannot be worked out throws UNCOUNTED's
// code, with the page, and pages whose counts, and whose walks by streamsOf
// and appearancesOf, charged for each entry they read (build issue 103), in the second
// walk of a page too where the function walked makes one (build issue 140), take more
// than limits.stepsMost steps between them throw TOO_MUCH_WORK. What this function
// itself reads of a page is charged as entries to the same budget: each page
// tree node it reads to find the page's /Resources (resourcesOf), the lookup
// of the page's /Contents, and each element of an array there, charged
// before any of them is looked up, whether or not its stream was counted
// already. A document in which pdf-lib read a numeral that pdf.js reads to
// another byte, or a reference or an object header with a number pdf.js reads
// as another, and a stream whose /Length or parameters it takes a number from
// that pdf.js reads as another, throw UNREADABLE (build issue 71), and so does a page
// that reaches a stream or a Type 3 font more than MOST_NESTED deep by its
// nearest route, as enter counts it in the walk that goes nearest first
// (build issues 103, 140), or that names a ring of functions, a chain of more than
// MOST_NESTED functions or colour spaces, a sampled function whose table
// alone is past maxDecoded or has a /Size the page cap cannot size, a
// function with an element that is no number in one of its arrays of
// numbers, or a PostScript function whose code the page cap cannot read as
// pdf.js reads it or whose blocks nest more than MOST_NESTED deep, as
// parseOf, colourOf, tableSamples, numbersOf and compiledOf say, or a mesh
// shading that a glyph procedure may paint (paintedIn) and that pdf.js
// would read without end or whose bytes the page cap cannot read as pdf.js
// reads them (meshOf, build issue 139), or an inline image whose dictionary holds a
// value the lexer passed over or a reference, an inline image under DCT
// whose data pdf.js would read without end, or a BI inside an operand
// (contentOf, build issue 139), or a Type 0 font whose first descendant is a Type 3
// font (fontStreams, build issue 139).
//
// What pdf.js keeps for the document (build issue 139). A document whose pages are
// each within the cap throws UNREADABLE too where what pdf.js keeps across
// its pages is more than maxDecoded, by the page at which the sum passes
// it, and where what it kept of the pages before a page is more than that
// page's own count leaves of maxDecoded, since pdf.js holds both while it
// reads the page. What a page itself adds to the sum is not counted to
// that page a second time. The sum holds the colour spaces pdf.js is handed by a reference
// (colourOf), the shadings that the glyph procedures of Type 3 fonts
// send to pdf.js's other side (the comment of BYTES_A_KEPT_POINT), and
// what pdf.js keeps of each Type 3 font a page reaches, as the loop over
// the page's fonts below counts it: the font's floor, each entry of its
// /CharProcs, each operator, operand and byte of a string of its glyph
// procedures, and the decoded size of each image and each inline image
// that paintedBy and that loop find for the font. pdf.js
// parses a font's glyph procedures once for the document, when text first
// sets the font (TranslatedFont.loadType3Data, pdf.worker.mjs lines 43169
// to 43172, the font kept at lines 40574 to 40576 and 40634 to 40639), with
// the font's own /Resources or, where it has none, with the dictionary it
// was set from (line 43193). The page cap does not read which shadings a
// glyph procedure paints, nor which page sets a font first. So every
// function based shading a page's walk reads and every mesh it counts
// (paintedIn) goes to the sum, by walk.sent, where the walk
// reached a Type 3 font with a /Resources of its own for the first time in
// the document, or one with none, on each page that reaches it. This counts
// more than pdf.js keeps wherever a glyph procedure paints fewer shadings
// than the page holds.
function overCap(pdf, { maxDecoded = limits.maxDecoded } = {}) {
  const { context } = pdf;
  if (documentsReadTwoWays.has(context)) throw UNREADABLE;
  // Each stream counted, by the way it was reached: its length and the steps
  // of its frame.
  const kept = { [DRAWN]: new Map(), [OWN]: new Map(), [OTHER]: new Map(), [PARSED]: new Map(), [READ]: new Map(), [FETCHED]: new Map() };
  // The cost of one parse of each function, as parseOf keeps it.
  const functions = new Map();
  // What pdf.js keeps for the document (build issue 139): the references of the colour
  // spaces counted, the Type 3 fonts the pages before reached, and the sum
  // of the lasting bytes, as colourOf adds a colour space's and the end of
  // each page's count its shadings'. named holds the Type 3 fonts whose
  // glyph procedures have been charged once for each name after the first,
  // and loaded the streams that a page has parsed with their own
  // /Resources, and so has loaded the fonts written there (drawnBy).
  const lasting = { spaces: new Set(), fonts: new Set(), bytes: 0, kept: new Map(), painted: new Map(), named: new Set(), loaded: new Set() };
  // The streams of each font and of each image the walks have read, as
  // fontStreams and imageStreams keep them, and the AcroForm's default
  // resources, whose fonts count to each page that holds a form field
  // (appearancesOf).
  const fontFiles = new Map();
  const imageFiles = new Map();
  const form = context.lookup(pdf.catalog.get(PDFName.of('AcroForm')));
  const formResources = form instanceof PDFDict ? form.lookup(DR) : undefined;
  // The points and colours of each mesh shading, as meshOf keeps them.
  const meshes = new Map();
  const work = { left: limits.stepsMost };
  const pages = pdf.getPages();
  for (let i = 0; i < pages.length; i++) {
    const { node } = pages[i];
    // The count of a stream that page i reached in the way given, made up to
    // just past cap where none is kept: its length, the steps of its frame,
    // and took, the steps the count took, its floor among them. For a
    // stream read as content the length holds its inline images' and the
    // steps their frames' (build issue 139), with sized, draws, operators and operands,
    // as contentOf gives them, where its operators are read. alone and
    // framed are the length and the steps without them, and sought is what
    // soughtIn gives of its bytes, or null where no count gave them.
    // A stream pdf.js reads as content has its bytes sought for BI (build issue 139),
    // which a count of their own gives, as code takes a PostScript
    // function's. That count takes its steps too, and is given what the
    // first kept of the layers, the bytes of the last one among them, which
    // the first holds for it (pageStreamLength), so it decodes nothing the
    // first kept. Where it gives no bytes, as layersLength
    // says, or cannot be made (UNCOUNTED), as where the two readings of a
    // Flate layer give other bytes, nothing is sought and no operators are
    // read, and the stream counts as its one count has it.
    // read says when the operators are read (contentOf): SOUGHT, where the
    // bytes hold BI, ALWAYS, for a glyph procedure, each operator of which
    // the sum for the document counts, and for a stream whose draws are
    // counted (drawnBy), or JOINED, not here, for one of the
    // several streams of a page's /Contents, which are read joined
    // (below). A count kept without its operators, which a later call
    // must read, takes the stream's bytes from one more count.
    const countOf = (s, way, cap, read = SOUGHT) => {
      let counted = kept[way].get(s);
      let bytes = null;
      if (!counted) {
        const before = work.left;
        spend(work, STEPS_A_STREAM);
        const frames = way in FRAMED ? { own: FRAMED[way], most: maxDecoded, steps: 0 } : null;
        const layers = keptLayers(cap, work);
        const sought = way === DRAWN || way === OWN;
        let length;
        try {
          length = pageStreamLength(context, s, cap, work, frames, null, layers, sought);
        } catch (error) {
          if (error === UNCOUNTED) throw Object.assign(new Error(`page ${i + 1} cannot be counted`), { code: UNCOUNTED.code, page: i + 1 });
          throw error;
        }
        if (sought && length <= cap) bytes = bytesOf(s, cap, layers);
        // Till its operators are read the count gives what contentOf would
        // of a stream that holds nothing, from NOTHING_INSIDE as its
        // prototype, and holds only the fields that are its own, since a
        // file of many small streams keeps a count for each of them.
        counted = { __proto__: NOTHING_INSIDE, length, steps: frames ? frames.steps : 0, took: 0, alone: length, framed: frames ? frames.steps : 0, sought: bytes && soughtIn(bytes, work), lexed: false };
        counted.took = before - work.left;
        // A length past what the page has left is counted only up to there.
        // It is kept too, since the count ends at this stream.
        kept[way].set(s, counted);
      }
      if (!counted.sought || counted.lexed || read === JOINED || (read === SOUGHT && !counted.sought.holds)) return counted;
      // The kept count is of a length within the cap it was made at, so
      // the whole cap gives the same bytes.
      bytes ||= bytesOf(s, maxDecoded);
      const inside = bytes ? contentOf(context, bytes, work, maxDecoded) : NOTHING_INSIDE;
      // NOTHING_INSIDE is frozen, so a count cannot be given over it a field
      // that it holds. The count with its operators read is a new one that
      // holds every field itself, kept in place of the first.
      kept[way].set(s, (counted = { ...counted, ...inside, lexed: true, length: Math.min(maxDecoded + 1, counted.alone + inside.length), steps: Math.min(limits.stepsMost + 1, counted.framed + inside.steps) }));
      return counted;
    };
    // The bytes pdf.js reads from a content stream, from one more count of
    // it at cap, which takes its steps too, or null where that count gives
    // none or cannot be made (UNCOUNTED).
    const bytesOf = (s, cap, layers = undefined) => {
      const last = { bytes: null };
      try {
        pageStreamLength(context, s, cap, work, null, last, layers);
      } catch (error) {
        if (error !== UNCOUNTED) throw error;
        return null;
      }
      return last.bytes;
    };
    // What one decode of a stream at a parse by pdf.js counts (build issue 139): for
    // each byte of its length BYTES_A_PARSED_BYTE, and the steps its one
    // count took and STEPS_A_PARSED_BYTE for each byte. length is the
    // length alone.
    const count = (s) => {
      const { length, took } = countOf(s, PARSED, maxDecoded);
      return { bytes: length * BYTES_A_PARSED_BYTE, steps: took + length * STEPS_A_PARSED_BYTE, length };
    };
    // The bytes pdf.js reads from a stream as a PostScript function's code
    // (build issue 139), or null where the count of its layers cannot give them. The
    // stream is counted once more for them, with its last layer held, and
    // that count takes its steps too.
    const code = (s) => {
      const last = { bytes: null };
      pageStreamLength(context, s, maxDecoded, work, null, last);
      return last.bytes;
    };
    // What pdf.js keeps for the document of the pages before this one.
    const before = lasting.bytes;
    const resources = resourcesOf(context, node, work);
    const walk = walked(context, node, resources, work, { most: maxDecoded, count, code, functions, meshes, lasting, fontFiles, imageFiles, formResources });
    const { seen: reached, drawn, profiles, parsed, fonts, sent } = walk;
    let left = maxDecoded - parsed;
    if (left < 0) return i + 1;
    const contents = entryOf(node, CONTENTS, work);
    const own = contents instanceof PDFArray ? lookedUp(context, contents.asArray(), work) : [contents];
    // Counts one stream to the page in the way given, and says whether the
    // page is then over its cap.
    // A glyph procedure of the page's fonts has its operators read, and one
    // of several streams of the page's /Contents that is counted as the
    // page's own content has not, and counts without them.
    const procs = new Set([...fonts.values()].flatMap((held) => held.procs));
    const several = own.filter((s) => s instanceof PDFStream);
    const over = (s, way) => {
      if (!(s instanceof PDFStream)) return false;
      const joined = way === OWN && several.length > 1;
      const counted = countOf(s, way, left, procs.has(s) ? ALWAYS : joined ? JOINED : SOUGHT);
      spend(work, joined ? counted.framed : counted.steps);
      left -= joined ? counted.alone : counted.length;
      return left < 0;
    };
    for (const [k, s] of [...own, ...reached, ...[...profiles].filter((p) => !reached.has(p))].entries()) {
      if (over(s, drawn.has(s) ? DRAWN : k < own.length ? OWN : OTHER)) return i + 1;
    }
    // The several streams of a page's /Contents are read for their
    // operators as pdf.js reads them, joined byte for byte with nothing
    // between (StreamsSequenceStream, pdf.worker.mjs lines 9449 to 9482),
    // since an inline image may start in one and end in another, and a
    // string or a comment that one leaves open hides or shows what the
    // next holds. They are read where one of them holds BI or where a B
    // ends one and an I starts the next that has a byte, from the bytes of
    // each, which one more count of each gives. A stream no count gave the
    // bytes of adds none, as pdf.js passes over one that ends in an image's
    // filter or that its decoder throws on. What the joined bytes hold is
    // counted to this page and kept for no other, since another page may
    // join the stream to others.
    //
    // The page's own content is read for its operators too where the
    // page's /Resources name a form, for the forms its Do operators draw
    // (build issue 139, drawnBy): one stream by its count, and several joined. drawing
    // is what contentOf gave of it, or null where it was not read.
    const drawsForms = resources instanceof PDFDict && (walk.read.get(resources) || []).some((record) => record.named.size > 0);
    let drawing = several.length === 1 && drawsForms ? countOf(several[0], drawn.has(several[0]) ? DRAWN : OWN, left, ALWAYS) : null;
    if (several.length > 1) {
      const counts = several.map((s) => countOf(s, drawn.has(s) ? DRAWN : OWN, left, JOINED));
      let last;
      let holds = false;
      for (const { sought } of counts) {
        if (!sought || sought.first === undefined) continue;
        if (sought.holds || (last === BI[0] && sought.first === BI[1])) holds = true;
        ({ last } = sought);
      }
      if (holds || drawsForms) {
        const parts = new Map();
        for (const [k, s] of several.entries()) if (counts[k].sought && !parts.has(s)) parts.set(s, bytesOf(s, maxDecoded));
        const inside = contentOf(context, Buffer.concat(several.map((s) => parts.get(s)).filter(Boolean)), work, maxDecoded);
        spend(work, inside.steps);
        left -= inside.length;
        if (left < 0) return i + 1;
        drawing = inside;
      }
    }
    // The fonts' streams, each as often as the walk added it, and the
    // images' (build issue 139).
    for (const s of walk.fontStreams) if (over(s, READ)) return i + 1;
    for (const s of walk.images) if (over(s, FETCHED)) return i + 1;
    // What the glyph procedures of each Type 3 font draw, themselves and
    // by what they reach (build issue 139, paintedBy):
    // the streams of each image, which pdf.js reads whole there, and the
    // decoded sizes, each byte of which counts BYTES_AN_IMAGE_BYTE to the
    // page. kept is what pdf.js keeps of each font for the document: its
    // floor, BYTES_A_KEPT_PROC for each entry of its /CharProcs,
    // BYTES_A_KEPT_OPERATOR and BYTES_A_KEPT_OPERAND for each operator and
    // operand of each glyph procedure, BYTES_A_KEPT_SHOWN_BYTE for each
    // byte of its strings, and BYTES_A_KEPT_IMAGE_BYTE for
    // each byte of those decoded sizes.
    // A font with a /Resources of its own draws the same on every page, so
    // what paintedBy gives for it is kept for the pages after. The loop
    // above has counted each glyph procedure, with its operators read, so
    // the counts taken here are the kept ones.
    const keeps = new Map();
    const recounted = new Set();
    for (const [font, held] of fonts) {
      const painted = (held.own && lasting.painted.get(font)) || paintedBy(walk, held, (proc) => countOf(proc, DRAWN, left), maxDecoded, imageFiles);
      if (held.own) lasting.painted.set(font, painted);
      for (const s of painted.streams) if (over(s, READ)) return i + 1;
      // Each stream that the font's glyph procedures reach is content
      // that pdf.js reads (paintedBy). A form among them the loop above
      // counted as content already. A pattern or a group form the walk
      // reached as another kind, and the loop above counted it so, since
      // no operator was read yet. So the page is given back what that
      // count took, and the stream counts once more, as content, once a
      // page.
      // pdf.js builds each inline image of a stream so reached as it
      // builds one of the glyph procedure itself, so the decoded sizes of
      // the inline images of each, as its count as content gives them,
      // count with what paintedBy sized, once for the font. A stream
      // whose count gave no bytes adds none.
      let sized = painted.sized;
      for (const s of painted.content) {
        if (!drawn.has(s) && !recounted.has(s)) {
          recounted.add(s);
          left += kept[OTHER].get(s).length;
          if (over(s, DRAWN)) return i + 1;
        }
        sized += countOf(s, DRAWN, left).sized;
      }
      left -= sized * BYTES_AN_IMAGE_BYTE;
      if (left < 0) return i + 1;
      const { font: floor, proc, operator, operand, shownByte, imageByte } = limits.kept;
      let lists = held.entries * proc;
      // pdf.js reads a glyph procedure once for each entry of /CharProcs
      // that names it (loadType3Data, pdf.worker.mjs lines 43190 to 43199),
      // and the loop above charged one read of each stream. So each entry
      // after the first that names a stream this font has counted is
      // charged the read of its bytes once more, as contentOf charges the
      // first. pdf.js loads a font once for the document, so a font that
      // an earlier page charged so is not charged again.
      const again = !lasting.named.has(font);
      lasting.named.add(font);
      const names = new Set();
      for (const proc of held.procs) {
        const { operators, operands, read, shown } = countOf(proc, DRAWN, left);
        if (again && names.has(proc)) spend(work, Math.ceil(read * STEPS_A_LEXED_BYTE));
        names.add(proc);
        lists = Math.min(maxDecoded + 1, lists + operators * operator + operands * operand + shown * shownByte);
      }
      keeps.set(font, Math.min(maxDecoded + 1, floor + lists + sized * imageByte));
    }
    // What the operators repeat (build issue 139, drawnBy). The loops above counted
    // each stream once, so each parse of a stream beyond the first counts
    // its length again, with its inline images', and is charged the steps
    // its count took and its frames' again, since pdf.js decodes the
    // stream anew for each parse. A form, a pattern or a group form is
    // charged STEPS_A_LEXED_BYTE too for each byte pdf.js reads of it
    // again. A glyph procedure is charged that only for a parse that a
    // later load of its font makes: the loop above charged the read of
    // each parse that a name of /CharProcs makes, once for the document.
    // Each parse that pdf.js reads whole for text is charged STEPS_A_DRAW
    // (floored).
    //
    // What a parse repeats with it (drawnBy). Each fetch of an image
    // beyond the first counts each stream of the image again, as the page
    // counted it, with the steps of its frame. Each load of a font beyond
    // the first counts each of the font's streams again, and is charged
    // the steps its count took and its frame's, since pdf.js reads the
    // stream anew for each load, with STEPS_A_LOAD and STEPS_A_LOADED_BYTE
    // for each byte of those streams.
    const repeats = drawnBy(walk, drawing, resources, (s) => countOf(s, DRAWN, left, ALWAYS));
    // Counts one stream to the page times over, in the way given, with the
    // steps of its frame, and of its count where took is set, and says
    // whether the page is then over its cap.
    const again = (s, way, times, took = false) => {
      const counted = countOf(s, way, left);
      spend(work, times * (counted.steps + (took ? counted.took : 0)));
      left -= times * counted.length;
      return left < 0;
    };
    for (const [s, parses] of repeats.parses) {
      if (parses < 2) continue;
      const counted = countOf(s, DRAWN, left);
      const reads = parses - Math.max(1, repeats.named.get(s) || 0);
      spend(work, (repeats.floored.get(s) || 0) * STEPS_A_DRAW + reads * Math.ceil(counted.alone * STEPS_A_LEXED_BYTE));
      if (again(s, DRAWN, parses - 1, true)) return i + 1;
    }
    for (const [image, times] of repeats.fetched) {
      for (const s of imageStreams(context, image, work, imageFiles)) if (again(s, FETCHED, times)) return i + 1;
    }
    // loadedBytes keeps the bytes of each such font's streams between
    // them, for the sum below: filed, those of its font files, and
    // others, those of the rest.
    const loadedBytes = new Map();
    for (const [font, times] of repeats.loaded) {
      const { streams = [], files = [] } = fontFiles.get(font) || {};
      let length = 0;
      for (const s of streams) {
        if (again(s, READ, times, true)) return i + 1;
        length += countOf(s, READ, left).length;
      }
      const filed = files.reduce((sum, s) => sum + countOf(s, READ, left).length, 0);
      loadedBytes.set(font, { filed, others: length - filed });
      spend(work, times * (STEPS_A_LOAD + Math.ceil(length * STEPS_A_LOADED_BYTE)));
    }
    // What the parses of the glyph path make pdf.js parse and keep beside
    // the streams (repaintedBy): its bytes count to the page, and what it
    // keeps more of each font counts with the font below.
    const repainted = repaintedBy(walk, repeats, (s) => countOf(s, DRAWN, left, ALWAYS));
    left -= repainted.bytes;
    if (left < 0) return i + 1;
    for (const [font, bytes] of repainted.kept) keeps.set(font, Math.min(maxDecoded + 1, (keeps.get(font) || 0) + bytes));
    // The page is within its cap. pdf.js holds what it kept of the pages
    // before while it reads this one, so the two may be at most the cap
    // between them.
    if (before > left) throw UNREADABLE;
    // Its shadings count to the sum of the
    // document where a Type 3 font may send them: a font with a /Resources
    // of its own that no page before reached, whose glyph procedures pdf.js
    // has not parsed yet, or a font with none, whose glyph procedures pdf.js
    // parses with the dictionary of whichever page sets it first.
    let sends = false;
    for (const [font, { own }] of fonts) {
      if (!own || !lasting.fonts.has(font)) sends = true;
      lasting.fonts.add(font);
    }
    if (sends) lasting.bytes = Math.min(maxDecoded + 1, lasting.bytes + sent + repainted.sent);
    // Each Type 3 font the page reached counts what pdf.js keeps of it
    // (build issue 139), once for the document: lasting.kept holds what the pages
    // before counted for the font, and only what this page counts above
    // that is added. A font with a /Resources of its own counts the same on
    // every page, so it adds at the first alone. One with none draws its
    // images from the dictionary of whichever page sets it first, which
    // the page cap does not read, so it counts the most any page gives.
    for (const [font, bytes] of keeps) {
      const counted = lasting.kept.get(font) || 0;
      if (bytes <= counted) continue;
      lasting.bytes = Math.min(maxDecoded + 1, lasting.bytes + bytes - counted);
      lasting.kept.set(font, bytes);
    }
    // A font that the operators of this page make pdf.js load again
    // (drawnBy) is kept once more for each such load, since pdf.js keeps
    // each load of a font written with no reference under a key of its
    // own (pdf.worker.mjs lines 40634 to 40639). A Type 3 font counts
    // what the page keeps of it, times the factor of a later load, and
    // any other font the floor of a kept load, the charge for each byte
    // of its font files and the charge for each byte of its other
    // streams (the comment of STEPS_A_LOAD).
    const { load, loadedByte, loadedFileByte, reload } = limits.kept;
    for (const [font, times] of repeats.loaded) {
      const { filed, others } = loadedBytes.get(font);
      const each = keeps.has(font) ? reload * keeps.get(font) : load + filed * loadedFileByte + others * loadedByte;
      lasting.bytes = Math.min(maxDecoded + 1, lasting.bytes + Math.ceil(times * each));
    }
    // What pdf.js keeps for the document of this page and those before it
    // is past the cap.
    if (lasting.bytes > maxDecoded) throw UNREADABLE;
  }
  return 0;
}

// Throws a Refusal naming the file and the page when a page is over the cap, or
// when its content's decoded length cannot be worked out, and naming the file
// when its pages take more work to walk and count than the budget of steps,
// or when it holds a numeral that pdf.js reads two ways, a stream or a
// Type 3 font too deep by its nearest route, a DCT layer that pdf.js
// reads as content
// whose frame alone is past the cap or whose frame header cannot be sized
// (build issue 134), or a ring of functions, a chain of functions or of colour spaces
// too long, a sampled function's table that alone is past the cap or
// cannot be sized, a function with an element that is no number in one of
// its arrays of numbers, or a PostScript function whose code the page cap
// cannot read as pdf.js reads it or whose blocks nest too deep, a mesh
// shading that a glyph procedure may paint and that pdf.js would read
// without end or whose bytes the page cap cannot read as pdf.js reads
// them, an inline image whose dictionary holds more values, or a value
// nested deeper, than the page cap reads, or a reference, an inline image
// under DCT whose data pdf.js would read without end, a content stream
// with a BI inside an operand, a Type 0 font whose first descendant is a
// Type 3 font, or colour spaces, shadings, Type 3 fonts and the images
// their glyph procedures draw that
// pdf.js keeps for the document past the cap between them (build issue 139),
// where overCap throws UNREADABLE, as one that cannot be read, in the words
// of the scan's.
function refuseOverCap(pdf, file, options = {}) {
  const name = path.basename(file);
  let page;
  try {
    page = overCap(pdf, options);
  } catch (error) {
    if (error.code === UNCOUNTED.code) throw new Refusal('unreadable', uncountedWords(`the content on page ${error.page}`, name), { file, page: error.page });
    if (error === TOO_MUCH_WORK) throw new Refusal('too-large', tooMuchWork(name), { file });
    if (error === UNREADABLE) throw cannotBeRead(name, file);
    throw error;
  }
  if (!page) return;
  const cap = options.maxDecoded || limits.maxDecoded;
  throw new Refusal('too-large', `${name} has content on page ${page} that decodes to more than ${count(cap)} bytes. Court Bundler stopped rather than read it.`, { file, page });
}

const isWhite = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDigit = (c) => c >= 0x30 && c <= 0x39;

// The number pdf.js 6.4.299 reads from a numeral that starts at offset at, and
// the offset of the first byte it does not take, a port of Lexer.getNumber
// (pdf.worker.mjs, line 11738), byteAt giving the byte at an offset, or -1 past
// the end. It takes a sign, a second minus after a minus, and any line ends
// after them, then digits with at most one point, passing over a minus among
// them. It builds the number a digit at a time and divides it by ten for each
// digit after the point. Where no digit follows the sign, the line ends and
// the point, pdf.js reads 0 if the byte there is white space to pdf.js, (, <
// or the end, and throws otherwise, where this gives null.
function pdfjsNumber(byteAt, at) {
  let i = at;
  let ch = byteAt(i);
  let divideBy = 0;
  let sign = 1;
  if (ch === 0x2d) {
    sign = -1;
    ch = byteAt(++i);
    if (ch === 0x2d) ch = byteAt(++i);
  } else if (ch === 0x2b) {
    ch = byteAt(++i);
  }
  while (ch === 0x0a || ch === 0x0d) ch = byteAt(++i);
  if (ch === 0x2e) {
    divideBy = 10;
    ch = byteAt(++i);
  }
  if (!isDigit(ch)) return ch === 0x20 || ch === 0x09 || ch === 0x0d || ch === 0x0a || ch === 0x28 || ch === 0x3c || ch === -1 ? { number: 0, end: i } : null;
  let value = ch - 0x30;
  while ((ch = byteAt(++i)) >= 0) {
    if (isDigit(ch)) {
      if (divideBy !== 0) divideBy *= 10;
      value = value * 10 + (ch - 0x30);
    } else if (ch === 0x2e) {
      if (divideBy !== 0) break;
      divideBy = 1;
    } else if (ch !== 0x2d) {
      break;
    }
  }
  if (divideBy !== 0) value /= divideBy;
  return { number: sign * value, end: i };
}

// How pdf.js reads a numeral that a parser of pdf-lib's has just read from
// start to end as value, byteAt giving the bytes pdf.js reads: ALIKE, as ENDS
// where pdf.js ends it at another byte, so that every later token may be read
// otherwise, or as DIFFERS where it reads another number (by !==, so NaN on
// either side differs, and 0 is -0).
const ALIKE = 'alike';
const ENDS = 'ends';
const DIFFERS = 'differs';
function numeralWay(byteAt, start, end, value) {
  const read = pdfjsNumber(byteAt, start);
  if (read === null || read.end !== end) return ENDS;
  return read.number !== value ? DIFFERS : ALIKE;
}
// A byte stream of pdf-lib's as numeralWay reads it.
const byteReader = (stream) => (k) => (k < stream.length ? stream.peekAt(k) : -1);

// Whether pdf.js reads the digits from start to end, which a reader read as
// value, as another number.
const digitsDiffer = (byteAt, start, end, value) => pdfjsNumber((k) => (k < end ? byteAt(k) : -1), start).number !== value;

// Deflate gives at most 1,032 bytes for each byte it reads, read as pdf.js
// reads it too, since each code takes a bit at least and gives at most 258
// bytes, and a stored block cut short at the end of the data gives at most
// STORED_MOST more, its stated length. So a stream whose one filter is Flate,
// and whose raw bytes times that and STORED_MOST fit the cap, is never inflated.
const FLATE_MOST = 1032;
const STORED_MOST = 0xffff;
// The filters pdf-lib decodes, by their full names, and the short names a reader
// also takes for them, and Brotli, which pdf.js decodes (R3 of the gate of
// build issue 23). The image filters, by their full and short names, decode an image,
// which no reader here decodes. pdf.js passes the data of any other filter on
// as it is (makeFilter, pdf.js 6.4.299): Crypt in a file with no /Encrypt, and
// a name it does not support, as one in another case (B3 of the review of
// build issue 23).
const FULL = { Fl: 'FlateDecode', LZW: 'LZWDecode', AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', RL: 'RunLengthDecode' };
const DECODED = [...Object.values(FULL), 'BrotliDecode'];
const IMAGE_FILTERS = ['DCTDecode', 'DCT', 'JPXDecode', 'JPX', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode'];
// The longest object number read from the digits before a header. A generation
// is read whole, since a reader takes it padded with any number of zeros.
const MOST_DIGITS = 10;

// The key of a run of digits for the header index: its digits from the last,
// each plus one, as a number in base 11, so the runs that end in the same
// digits have keys in one range.
const KEY_BASE = 11;
const digitKey = (digits) => {
  let key = 0;
  for (let i = 0; i < MOST_DIGITS; i++) key = key * KEY_BASE + (i < digits.length ? digits[digits.length - 1 - i] - 0x30 + 1 : 0);
  return key;
};

// Each object header in the bytes, held in typed arrays so they take a few
// bytes for each header and none of the heap (H3 of the second re-check of
// build issue 19): total, at[i], the offset just past the "obj" of header i, number(i),
// the longest number it is read as, or null, and find(n, g), the headers that
// may be read as object n of generation g, which throws UNREADABLE where one
// that may be read as object n has a generation pdf.js reads as another number
// (build issue 71). The index find reads is built when it is first called.
//
// Every "obj" is taken, whatever byte comes before it (G2 of the re-check of
// build issue 19): a reader that follows the cross-reference table starts at the offset it
// states, and pdf-lib reads the file in order and skips what it cannot read, so
// the bytes before "obj" decide only the object's number. When they end in
// "n g", each tail of n's digits, up to MOST_DIGITS, is a number the object may
// be read as, so a header is found for n when its digits end in n's. Headers
// inside a stream's bytes are found too, since a reader can find an object
// there. A file with more than limits.mostHeaders throws UNREADABLE before any
// array is made.
function headers(bytes) {
  let total = 0;
  for (let at = bytes.indexOf('obj'); at !== -1; at = bytes.indexOf('obj', at + 3)) {
    if (++total > limits.mostHeaders) throw UNREADABLE;
  }
  const at = new Float64Array(total);
  for (let o = bytes.indexOf('obj'), i = 0; o !== -1; o = bytes.indexOf('obj', o + 3), i++) at[i] = o + 3;
  // The digits of header i's number and its generation, or null.
  const digitsOf = (i) => {
    let k = at[i] - 4;
    while (k >= 0 && isWhite(bytes[k])) k--;
    const genEnd = k + 1;
    while (k >= 0 && isDigit(bytes[k])) k--;
    const genStart = k + 1;
    if (genStart === genEnd || k < 0 || !isWhite(bytes[k])) return null;
    while (k >= 0 && isWhite(bytes[k])) k--;
    const numEnd = k + 1;
    while (k >= 0 && numEnd - k <= MOST_DIGITS && isDigit(bytes[k])) k--;
    if (k + 1 === numEnd) return null;
    // A generation pdf.js reads as another number is kept as NaN.
    const generation = Number(bytes.toString('latin1', genStart, genEnd));
    return { digits: bytes.subarray(k + 1, numEnd), generation: digitsDiffer((j) => bytes[j], genStart, genEnd, generation) ? NaN : generation };
  };
  const number = (i) => {
    const got = digitsOf(i);
    return got && Number(got.digits.toString('latin1'));
  };
  let key = null;
  let generation = null;
  let order = null;
  const index = () => {
    key = new Float64Array(total).fill(-1);
    generation = new Float64Array(total);
    let numbered = 0;
    for (let i = 0; i < total; i++) {
      const got = digitsOf(i);
      if (!got) continue;
      key[i] = digitKey(got.digits);
      generation[i] = got.generation;
      numbered++;
    }
    order = new Uint32Array(numbered);
    for (let i = 0, n = 0; i < total; i++) if (key[i] >= 0) order[n++] = i;
    order.sort((a, b) => key[a] - key[b] || a - b);
  };
  const find = (n, g) => {
    const digits = Buffer.from(String(n), 'latin1');
    if (digits.length > MOST_DIGITS || !digits.every(isDigit)) return [];
    if (!order) index();
    const low = digitKey(digits);
    const high = low + KEY_BASE ** (MOST_DIGITS - digits.length);
    let lo = 0;
    let hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (key[order[mid]] < low) lo = mid + 1;
      else hi = mid;
    }
    const out = [];
    for (let j = lo; j < order.length && key[order[j]] < high; j++) {
      if (Number.isNaN(generation[order[j]])) throw UNREADABLE;
      if (generation[order[j]] === g) out.push(order[j]);
    }
    return out;
  };
  return { total, at, number, find };
}

const ENCRYPT = PDFName.of('Encrypt');
// The most one parse reads, from where it starts (H3 of the second re-check of
// build issue 19), so that no parse takes memory in proportion to the rest of the file.
const WINDOW = 2 ** 20;
// What the scan throws when its parses read past PARSED_MOST, a dictionary it
// must read runs past WINDOW or cannot be parsed, an object it parses nests
// past MOST_NESTED or holds a name or a numeral the two readers read
// differently, a number it takes is one the two read as two numbers, or its
// decoders read past limits.readPast, and what the page cap throws for those
// numbers and numerals (build issue 71), when its walk reaches a stream or a Type 3
// font more than MOST_NESTED deep (build issue 103) by its nearest route (build issue 140), and
// for a ring of functions, a chain of more than MOST_NESTED functions or
// colour spaces, a sampled function's table that alone is past the cap or
// that it cannot size, a function with an element that is no number in one
// of its arrays of numbers, and a PostScript function whose code it cannot
// read as pdf.js reads it or whose blocks nest more than MOST_NESTED deep
// (build issue 139).
const UNREADABLE = Object.assign(new Error('objects that cannot be read'), { code: 'UNREADABLE' });
// What a count throws for a stream whose decoded length the scan cannot work
// out (F2 of review-34): a chain with a filter, or the parameters of one before
// the last, by a reference the scan cannot follow, a Flate layer whose two
// readings give a later layer other bytes, a predictor that cannot be known
// (parameters the port of pdf.js's predictor refuses, or one by a reference the
// scan cannot follow on any layer), a chain of more than MOST_LAYERS filters,
// whose layers are not decoded, or a stream with more than MOST_READINGS
// readings of its references, none of the first MOST_READINGS past the cap,
// since the readings left are not read (build issue 54). None says how much the stream
// decodes to, so its refusal says only that it cannot be worked out.
const UNCOUNTED = Object.assign(new Error('a decoded length that cannot be worked out'), { code: 'UNCOUNTED' });
// The words of the refusal for what UNCOUNTED is thrown for, a stream or a
// page's content, in the file named.
const uncountedWords = (what, name) => `Court Bundler cannot work out what ${what} of ${name} decodes to, so it stopped rather than read it. Save the file again from the program that made it, or print it to a new PDF, and try again.`;
// The refusal of the file named, at file, for what UNREADABLE is thrown for.
const cannotBeRead = (name, file) => new Refusal('unreadable', `${name} cannot be read as a PDF`, { file });
// What a count throws when the steps of one scan pass limits.stepsMost (F1 of
// review-34), and the words of the refusal for the file named.
const TOO_MUCH_WORK = Object.assign(new Error('more work than the scan does for one file'), { code: 'TOO_MUCH_WORK' });
const tooMuchWork = (name) => `${name} takes more work to read than the ${count(limits.stepsMost)} steps Court Bundler does for one file. Court Bundler stopped rather than read it.`;
// Takes n steps from work.left, and throws TOO_MUCH_WORK when they pass it.
const spend = (work, n) => {
  if ((work.left -= n) < 0) throw TOO_MUCH_WORK;
};
// The most arrays and dictionaries the scan parses one inside another, the
// outermost counted (R4 of build issue 33). pdf-lib's parser recurses once for each, and
// pdf-lib 1.17.1 overflows Node's default stack at some 3,800 to 4,700 levels
// and pdf.js 6.4.299 at some 6,200 to 8,900, varying by run, so the scan stops
// before it recurses past this and the file is refused as one that cannot be
// read. A real file nests a few levels, as a page's annotation holds its
// appearance dictionaries, and the fixtures at most 3, so this is enough for any.
// It is also the most a stream or a Type 3 font may be deep in the page cap's
// walk: the streams and Type 3 fonts on the shortest route to it from the
// page, each reached through the one before, itself counted, as enter counts
// them (build issues 103, 140). The walk takes the same stack at any depth, so this
// bound is not there to spare it: no court document names forms one inside
// another that deep, and a file that does is refused as a parse nested that
// deep is. It bounds the routes by which /Resources dictionaries name
// streams. It does not bound how deep pdf.js nests the forms that content
// streams draw, and this file has no bound on that (build issue 161).
// It is also the longest chain the page cap reads of functions, each under
// the /Functions of the one before, and of colour spaces, each read under
// the one before, as parseOf and colourOf count them (build issue 139). pdf.js parses
// each of those inside the one before on its own stack, and the page cap
// reads them the same way, so a longer chain is refused as one that cannot
// be read.
const MOST_NESTED = 256;
// What DepthBoundParser throws past MOST_NESTED.
const TOO_DEEP = new Error('nested too deep');
// What DepthBoundParser throws for a name that pdf-lib and pdf.js read as two
// names (F1 of review-33).
const NAME_READ_TWO_WAYS = new Error('name read two ways');
// What DepthBoundParser throws for a numeral that pdf.js ends at another byte
// than pdf-lib, and for a reference with a number that pdf.js reads as another
// than pdf-lib (build issue 71), since pdf.js then reads another reference, or none.
const NUMERAL_READ_TWO_WAYS = new Error('numeral read two ways');
// A number that pdf-lib reads as one number and pdf.js as another, as
// DepthBoundParser gives it (build issue 71). Its text says so, so that the scan's
// readings of a reference keep it apart from the same number read alike.
class NumberReadTwoWays extends PDFNumber {
  toString() {
    return `${super.toString()} read two ways`;
  }
}
// The numbers that pdf-lib's own parsers, of a document and of an object
// stream, read as pdf.js reads another, and the documents, by their contexts,
// in which they read a numeral that pdf.js ends at another byte, a reference
// with a number that pdf.js reads as another, or an object header with one,
// wherever it is (build issue 71). The page cap is given a document pdf-lib has loaded,
// in which the numerals' text is gone, so these parsers are made to keep them
// as they parse. This wraps methods internal to pdf-lib 1.17.1, which it does
// not document: parseNumberOrRef and parseRawNumber of both parsers, and
// parseIndirectObjectHeader and parseRawInt of the document's. Each wrap
// returns what the method it wraps returns, unchanged. They are installed once
// for each copy of pdf-lib, the first time this module is loaded, and kept on
// PDFParser's prototype with the marks, so that a second load of this module,
// as a test that clears require's cache makes, wraps nothing again and reads
// the same marks. A document loaded before the first load is not marked.
const WRAPPED = Symbol.for('court-bundler decode-cap: numerals read two ways');
function wrapParsers() {
  const marks = { numbers: new WeakSet(), documents: new WeakSet() };
  for (const Parser of [PDFParser, PDFObjectStreamParser]) {
    const { parseRawNumber, parseNumberOrRef } = Parser.prototype;
    Object.assign(Parser.prototype, {
      parseRawNumber() {
        const start = this.bytes.offset();
        const value = parseRawNumber.call(this);
        const way = numeralWay(byteReader(this.bytes), start, this.bytes.offset(), value);
        if (way === ENDS) marks.documents.add(this.context);
        if (this.numeralWays) this.numeralWays.push(way);
        return value;
      },
      parseNumberOrRef() {
        this.numeralWays = [];
        try {
          const got = parseNumberOrRef.call(this);
          if (got instanceof PDFRef) {
            if (this.numeralWays.includes(DIFFERS)) marks.documents.add(this.context);
          } else if (this.numeralWays[0] === DIFFERS) {
            marks.numbers.add(got);
          }
          return got;
        } finally {
          this.numeralWays = null;
        }
      },
    });
  }
  // An object header's numbers, read by parseRawInt within it.
  const { parseIndirectObjectHeader, parseRawInt } = PDFParser.prototype;
  Object.assign(PDFParser.prototype, {
    parseIndirectObjectHeader() {
      this.inHeader = true;
      try {
        return parseIndirectObjectHeader.call(this);
      } finally {
        this.inHeader = false;
      }
    },
    parseRawInt() {
      const start = this.bytes.offset();
      const value = parseRawInt.call(this);
      if (this.inHeader && digitsDiffer(byteReader(this.bytes), start, this.bytes.offset(), value)) marks.documents.add(this.context);
      return value;
    },
  });
  return marks;
}
if (!Object.hasOwn(PDFParser.prototype, WRAPPED)) PDFParser.prototype[WRAPPED] = wrapParsers();
const { numbers: numbersReadTwoWays, documents: documentsReadTwoWays } = PDFParser.prototype[WRAPPED];
// Whether v is a number that pdf.js reads as another than pdf-lib, as the
// scan's parser or pdf-lib's own parsers read it.
const readTwoWays = (v) => v instanceof NumberReadTwoWays || numbersReadTwoWays.has(v);
// A # escape with a hex digit in lower case. pdf-lib decodes one only in upper
// case and pdf.js in both, so /E#6ecrypt is no /Encrypt to pdf-lib.
const LOWER_CASE_ESCAPE = /#(?![0-9A-F]{2})[0-9A-Fa-f]{2}/;
const XREF = PDFName.of('XRef');
const OBJECT_STREAM = PDFName.of('ObjStm');
const TYPE = PDFName.of('Type');
const FIRST = PDFName.of('First');
const W = PDFName.of('W');
// Bytes in each block of the line-end index.
const LINE_BLOCK = 256;
// The most the scan keeps at once of the definitions it reads (J4 of build issue 23),
// counted as one for each number, one for each reading, and one for each entry
// of an array or dictionary a reading keeps, a dictionary inside an array too.
const MEMO_MOST = 2 ** 18;
// What a reading kept counts towards MEMO_MOST.
const units = (v) => 1 + (v instanceof PDFArray ? v.asArray().reduce((n, e) => n + units(e), 0) : v instanceof PDFDict ? v.keys().length : 0);
// The most filters in a chain, written there or by a reference, past which its
// layers are not decoded and its count throws UNCOUNTED (build issue 54). No reader needs
// more.
const MOST_LAYERS = 32;
// What the line-end index keeps for a block not yet read.
const UNKNOWN = -2;
// The key of a reference.
const refKey = (ref) => `${ref.objectNumber} ${ref.generationNumber}`;

// pdf-lib's object parser, which throws TOO_DEEP before it parses an array or
// a dictionary past MOST_NESTED, and reads each numeral as pdf.js reads it too
// (build issue 71). pdf-lib does not export its byte stream, so one is taken from a
// parser it makes. It parses bytes, a window of the file's bytes that starts
// at offset at, and pdf.js reads each numeral on past the window's end.
class DepthBoundParser extends PDFObjectParser {
  constructor(bytes, context, file = bytes, at = 0) {
    super(PDFObjectParser.forBytes(bytes, context).bytes, context);
    this.depth = 0;
    this.numeralWays = [];
    this.fileByte = (k) => (at + k < file.length ? file[at + k] : -1);
  }

  // A numeral, with how pdf.js reads it kept in numeralWays, which throws
  // NUMERAL_READ_TWO_WAYS where pdf.js ends it at another byte.
  parseRawNumber() {
    const start = this.bytes.offset();
    const value = super.parseRawNumber();
    const way = numeralWay(this.fileByte, start, this.bytes.offset(), value);
    if (way === ENDS) throw NUMERAL_READ_TWO_WAYS;
    this.numeralWays.push(way);
    return value;
  }

  // A number or a reference. A number that pdf.js reads as another is given
  // as a NumberReadTwoWays, and a reference with a number that pdf.js reads as
  // another throws NUMERAL_READ_TWO_WAYS.
  parseNumberOrRef() {
    this.numeralWays = [];
    const got = super.parseNumberOrRef();
    if (got instanceof PDFRef) {
      if (this.numeralWays.includes(DIFFERS)) throw NUMERAL_READ_TWO_WAYS;
      return got;
    }
    return this.numeralWays[0] === DIFFERS ? new NumberReadTwoWays(got.asNumber()) : got;
  }

  // What parse gives, one level deeper.
  deeper(parse) {
    if (this.depth >= MOST_NESTED) throw TOO_DEEP;
    this.depth++;
    try {
      return parse();
    } finally {
      this.depth--;
    }
  }

  parseName() {
    const start = this.bytes.offset();
    const name = super.parseName();
    const written = Buffer.from(this.bytes.slice(start, this.bytes.offset())).toString('latin1');
    if (LOWER_CASE_ESCAPE.test(written)) throw NAME_READ_TWO_WAYS;
    return name;
  }

  parseArray() {
    return this.deeper(() => super.parseArray());
  }

  parseDict() {
    return this.deeper(() => super.parseDict());
  }
}

// A function giving the offset of the first CR or LF at or after an offset, or
// -1, for any offset in any order (H2 of the second re-check of build issue 19). The
// answer from the start of each block of LINE_BLOCK bytes is found once and
// kept, so each call reads at most to the end of its own block, and the file
// is read once between all the calls.
function lineEnds(bytes) {
  const blocks = Math.ceil(bytes.length / LINE_BLOCK);
  const known = new Float64Array(blocks + 2).fill(UNKNOWN);
  known[blocks] = known[blocks + 1] = -1;
  const within = (from, to) => {
    for (let i = from; i < to; i++) if (bytes[i] === 13 || bytes[i] === 10) return i;
    return -1;
  };
  const fromBlock = (b) => {
    let k = b;
    while (known[k] === UNKNOWN) {
      const got = within(k * LINE_BLOCK, Math.min(bytes.length, (k + 1) * LINE_BLOCK));
      if (got !== -1) known[k] = got;
      else k++;
    }
    known.fill(known[k], b, k);
    return known[k];
  };
  return (from) => {
    const b = Math.floor(from / LINE_BLOCK);
    const got = within(from, Math.min(bytes.length, (b + 1) * LINE_BLOCK));
    return got !== -1 ? got : fromBlock(b + 1);
  };
}

// The streams in the bytes. streams: yields each stream object, with its
// number (or null), its dictionary, datas, each run of raw bytes a reader may
// take as its data, with free, how much of it comes before the first
// "endstream" after its start (0 when none does), and definitions, which gives
// a direct object as itself
// and, for a reference, what each object of that number defines, undefined
// where none is found or it cannot be parsed, and undefined as well in a file
// that holds an object stream or a cross-reference stream, since a reader may
// take the number from an object stream. encrypted: whether a trailer, or
// a cross-reference stream, names an /Encrypt dictionary.
//
// A number may be defined more than once, as a later object of that number
// defines it again, and each definition is kept (H1 of the second re-check of
// build issue 19): a reader that follows the cross-reference table may take any one, and
// pdf-lib takes the last. Two definitions that say the same are one.
//
// A stream's data starts just after its keyword and one line end, where pdf-lib
// starts it, or after the first line end that follows the keyword, where pdf.js
// starts it, past any white space before it, and each is counted. It runs to
// the longest of the ends each /Length (direct, or each number its reference
// names) and its "endstream" give, so it is never counted short: a Flate
// stream ends where its own data says, whatever follows. The first "endstream"
// is sought from each start, the pdf-lib one and the pdf.js one alike, since
// one can sit between them (J1 of build issue 23). The one found is kept for every start
// before it, and its absence is kept too, so the scan never runs to the end of
// the file once for each header (G3 of the re-check of build issue 19). A start inside an
// earlier object, as one held in its string, may then run to a later
// "endstream", which counts more and never less.
//
// Each parse reads at most WINDOW bytes from where it starts. A dictionary
// after a header or a trailer that runs past it throws UNREADABLE, since
// whether a stream follows it cannot be known. So does one that pdf-lib's
// parser cannot parse, as one with a key that is not a name or a bare word as a
// value, since pdf.js reads past what it cannot read and finds the stream, or
// the trailer's /Encrypt, after it (build issue 33). A dictionary after a header that
// fails at the end of the file gives null, since no stream can follow it, but a
// trailer's throws, since pdf.js takes a trailer cut short there and reads its
// /Encrypt. Any parse that nests past MOST_NESTED, or reads a name with a
// lower-case hex digit in a # escape, a numeral pdf.js ends at another byte
// than pdf-lib, or a reference with a number pdf.js reads as another, throws
// UNREADABLE, and so does a /Length that pdf.js reads as another number than
// pdf-lib, direct or under any definition (build issue 71). An object a reference
// names that runs past the window, or cannot be parsed, is read as a reference
// that cannot be followed. In a file whose objects overlap, as an
// unclosed string in each of many dictionaries makes them, each parse can run
// on to the end of its window. The parses may read at most PARSED_MOST times
// the file's length between them, plus 1 MiB, and past that the scan throws
// UNREADABLE. A PDF's objects do not overlap, so its parses read its
// dictionaries and the objects they name, and each stream's dictionary twice,
// once to find it and once to count it. Each stream found takes
// STEPS_A_STREAM from work, the scan's budget of steps, before the next is
// sought (build issue 136). Where a stream's floor would pass the budget, a file found
// to be encrypted, by what was read before it or by encryptedFrom, gives
// encrypted and no streams, and any other throws TOO_MUCH_WORK.
function scan(bytes, work) {
  const context = PDFContext.create();
  const found = headers(bytes);
  const most = PARSED_MOST * bytes.length + 2 ** 20;
  let parsed = 0;
  // What read(parser) parses from offset, after any white space and comments,
  // or null when it cannot be parsed. The bytes it reads count against most. A
  // parse that nests past MOST_NESTED, or reads a name that pdf-lib and pdf.js
  // read as two, a numeral pdf.js ends at another byte, or a reference with a
  // number pdf.js reads as another, throws UNREADABLE. When whole is set, a
  // parse that reaches the end of its window, short of the end of the file,
  // throws UNREADABLE, and so does one that fails, unless nullAtEnd is set and
  // it fails at the end of the file.
  const parseAt = (offset, read, { whole = false, nullAtEnd = false } = {}) => {
    const end = Math.min(bytes.length, offset + WINDOW);
    const parser = new DepthBoundParser(bytes.subarray(offset, end), context, bytes, offset);
    let value;
    let failed = null;
    try {
      parser.skipWhitespaceAndComments();
      value = read(parser);
    } catch (error) {
      failed = error;
      value = null;
    }
    const used = Math.min(parser.bytes.offset(), end - offset);
    parsed += used;
    if (parsed > most || failed === TOO_DEEP || failed === NAME_READ_TWO_WAYS || failed === NUMERAL_READ_TWO_WAYS) throw UNREADABLE;
    if (whole && used === end - offset && end < bytes.length) throw UNREADABLE;
    if (whole && failed && !(nullAtEnd && offset + used === bytes.length)) throw UNREADABLE;
    return value;
  };
  // The dictionary that starts at offset, with the offset just past it and any
  // white space and comments after it, or null when none starts there, or when
  // nullAtEnd is set and it fails at the end of the file.
  const dictAt = (offset, { nullAtEnd = false } = {}) =>
    parseAt(
      offset,
      (parser) => {
        const at = offset + parser.bytes.offset();
        if (bytes[at] !== 0x3c || bytes[at + 1] !== 0x3c) return null;
        const dict = parser.parseDict();
        parser.skipWhitespaceAndComments();
        return { dict, end: offset + parser.bytes.offset() };
      },
      { whole: true, nullAtEnd },
    );
  // What the scan reads of a definition, so that one of any size is kept small:
  // a name or a reference as it is, of a dictionary its predictor parameters,
  // each read so, a number as it is, and of an array its first MOST_LAYERS + 1
  // entries, each read so. Anything else reads as null where pdf.js's `||
  // default` reads it as the default (null, false and an empty string), as it
  // does in each place the scan follows a reference to, and as true otherwise,
  // so that a predictor parameter that is there but is not a number stays one.
  // Where a number is read, defs keeps the number itself.
  const reading = (v, inner = false) => {
    if (v instanceof PDFName || v instanceof PDFRef) return v;
    if (v instanceof PDFDict) {
      const parms = {};
      for (const key of PARMS) {
        const x = v.get(PDFName.of(key), true);
        if (x instanceof PDFNumber) parms[key] = x;
        else if (x !== undefined) parms[key] = reading(x, true);
      }
      return context.obj(parms);
    }
    if (v instanceof PDFArray && !inner) return context.obj(v.asArray().slice(0, MOST_LAYERS + 1).map((e) => reading(e, true)));
    return v instanceof PDFNumber || predictor.parameterOf(v) === null ? PDFNull : PDFBool.True;
  };
  // For each number followed, the definitions as each place reads them, up to
  // MOST_READINGS + 1 that differ, with more set when others were left out, and
  // the longest /Length any gives. Those of the numbers most lately followed
  // are kept, up to MEMO_MOST, so a reference that many streams share is read
  // once. A reading that is no number is the same object in both lists.
  const defined = new Map();
  let memo = 0;
  // Whether the file may keep objects where the scan cannot see them, in an
  // object stream that a cross-reference stream points into (J2 of build issue 23). Then
  // each reference is also read as one that cannot be followed, and a /Length
  // so read may run to the end of the file. It is set before any number is
  // followed.
  let hidden = false;
  const defs = (ref) => {
    const key = refKey(ref);
    if (!defined.has(key)) {
      const got = { objects: new Map(), numbers: new Map(), longest: null, twoWays: false, more: false };
      const at = found.find(ref.objectNumber, ref.generationNumber);
      for (const i of hidden || !at.length ? [...at, null] : at) {
        const value = (i !== null && parseAt(found.at[i], (parser) => parser.parseObject())) || undefined;
        if (i === null && hidden) got.longest = Infinity;
        if (value instanceof PDFNumber && value.asNumber() >= 0) got.longest = Math.max(got.longest || 0, value.asNumber());
        got.twoWays = got.twoWays || readTwoWays(value);
        const read = value && reading(value);
        for (const [map, r] of [[got.objects, read], [got.numbers, value instanceof PDFNumber ? value : read]]) {
          const text = r ? r.toString() : '';
          if (map.has(text)) continue;
          if (map.size > MOST_READINGS) got.more = true;
          else map.set(text, r);
        }
      }
      const entry = { ...got, objects: [...got.objects.values()], numbers: [...got.numbers.values()] };
      const size = 1 + [...entry.objects, ...entry.numbers].reduce((n, v) => n + units(v), 0);
      if (memo + size > MEMO_MOST) {
        defined.clear();
        memo = 0;
      }
      memo += size;
      defined.set(key, entry);
    }
    return defined.get(key);
  };
  // A direct object as itself, or what each definition of the number a
  // reference names gives where a number is read (numbers set) or where
  // anything else is, undefined where none is found or it cannot be parsed,
  // and more set when some were left out.
  const definitions = (v, numbers = false) => {
    if (!(v instanceof PDFRef)) return [v];
    const got = defs(v);
    return Object.assign(numbers ? got.numbers : got.objects, { more: got.more });
  };
  // The longest a stream's /Length gives, direct or under any definition, or
  // null. A number there that pdf.js reads as another, direct or under any
  // definition, throws UNREADABLE (build issue 71).
  const longest = (v) => {
    const got = v instanceof PDFRef ? defs(v) : null;
    if (got ? got.twoWays : readTwoWays(v)) throw UNREADABLE;
    if (got) return got.longest;
    return v instanceof PDFNumber && v.asNumber() >= 0 ? v.asNumber() : null;
  };
  let encrypted = false;
  for (let at = bytes.indexOf('trailer'); at !== -1 && !encrypted; at = bytes.indexOf('trailer', at + 7)) {
    const got = dictAt(at + 7);
    encrypted = Boolean(got && got.dict.has(ENCRYPT));
  }
  // The stream dictionary after header i, with the offset just past its
  // keyword, or null.
  const streamAt = (i) => {
    const got = dictAt(found.at[i], { nullAtEnd: true });
    if (!got || bytes.toString('latin1', got.end, got.end + 6) !== 'stream') return null;
    return { dict: got.dict, start: got.end + 6 };
  };
  // Whether a stream's dictionary is a cross-reference stream's that names an
  // /Encrypt. It sets hidden on the way.
  const encrypts = (dict) => {
    // An object stream or a cross-reference stream, by the key no reader reads
    // one without, /First or /W, whatever its /Type, or a stream whose /Type
    // must be followed to know.
    const type = dict.get(TYPE);
    if (type instanceof PDFRef || dict.has(FIRST) || dict.has(W)) hidden = true;
    const types = definitions(type);
    // pdf.js reads a stream at the cross-reference offset by its /W, whatever
    // its /Type (K1 of build issue 23).
    return (types.includes(XREF) || types.more || dict.has(W)) && dict.has(ENCRYPT);
  };
  // Whether a cross-reference stream at or after offset from names an
  // /Encrypt, for a file whose streams' floors pass the budget of steps before
  // the first pass has read them all (build issue 136). It reads no object but one with
  // the bytes "/Encrypt" between its header and the next: for each place
  // those bytes stand at, the object of the last header before it, read as
  // the first pass reads a stream, and at most MOST_SOUGHT such objects.
  // That bounds how many objects it parses, not the bytes they hold: each
  // parse reads up to WINDOW bytes, as a parse of the first pass does, and
  // the parse of long objects is to be charged by the byte under build issue 147. So it
  // finds no /Encrypt written with a # escape, none in a dictionary that
  // holds the bytes of an object header before it, and none past MOST_SOUGHT
  // objects with the bytes "/Encrypt" that name none.
  const encryptedFrom = (from) => {
    let sought = 0;
    let hit = bytes.indexOf('/Encrypt', from);
    while (hit !== -1 && sought++ < MOST_SOUGHT) {
      // The first header past the bytes found, by halving.
      let next = 0;
      for (let hi = found.total; next < hi; ) {
        const mid = (next + hi) >>> 1;
        if (found.at[mid] <= hit) next = mid + 1;
        else hi = mid;
      }
      const got = streamAt(next - 1);
      if (got && encrypts(got.dict)) return true;
      hit = next < found.total ? bytes.indexOf('/Encrypt', found.at[next]) : -1;
    }
    return false;
  };
  // The headers whose objects are streams, a cross-reference stream's
  // /Encrypt read on the way. Only their places are kept, so the streams are
  // read again one at a time, and none is held after it is counted.
  const places = new Uint32Array(found.total);
  let kept = 0;
  for (let i = 0; i < found.total; i++) {
    const got = streamAt(i);
    if (!got) continue;
    // A file whose streams' floors pass the budget is refused as encrypted
    // where it is found to be, and as too much work where it is not.
    if (work.left < STEPS_A_STREAM && (encrypted || encryptedFrom(found.at[i]))) return { streams: [], encrypted: true };
    spend(work, STEPS_A_STREAM);
    places[kept++] = i;
    if (encrypts(got.dict)) encrypted = true;
  }
  const lineEnd = lineEnds(bytes);
  // The first "endstream" at or after an offset, or -1, for rising offsets: the
  // last one found is kept, and sought again only from past it. For an offset
  // lower than one asked before, it may give a later one, or -1, so the data
  // runs on and counts more, never less.
  let endstream = -2;
  const endstreamFrom = (at) => {
    if (endstream !== -1 && endstream < at) endstream = bytes.indexOf('endstream', at);
    return endstream;
  };
  function* streams() {
    for (const i of places.subarray(0, kept)) {
      const { dict, start: raw } = streamAt(i);
      let start = raw;
      const eol = lineEnd(raw);
      if (bytes[start] === 13) start++;
      if (bytes[start] === 10) start++;
      const starts = [start];
      if (eol !== -1) starts.push(eol + (bytes[eol] === 13 && bytes[eol + 1] === 10 ? 2 : 1));
      const length = longest(dict.get(PDFName.of('Length')));
      const datas = [...new Set(starts)].map((at) => {
        const end = endstreamFrom(at);
        const ends = [end === -1 ? bytes.length : end];
        if (length !== null) ends.push(Math.min(bytes.length, at + length));
        return { data: bytes.subarray(at, Math.max(at, ...ends)), free: end === -1 ? 0 : end - at };
      });
      yield { number: found.number(i), dict, datas, definitions };
    }
  }
  return { streams: streams(), encrypted };
}

// The most readings of a stream's references counted (H1 of the second
// re-check of build issue 19).
const MOST_READINGS = 16;

// The most measure(view) gives over each reading of the references s names,
// view being s with a resolve(v, numbers) that reads each reference under one
// definition of its number, as definitions gives them. Where a number has more
// than one, each is taken in turn. A reading changes only its last choice from
// the one before, so it meets every choice the one before it met. The first
// reading past limit ends the count (J3 of build issue 23), and gives what it measured.
// Where MOST_READINGS readings are read, none past limit, and more are left,
// it throws UNCOUNTED, since what the readings left decode to is not known
// (build issue 54). Each reading takes STEPS_A_READING from work before it is read
// (build issue 136).
async function mostReading(s, measure, limit, work) {
  const chosen = [];
  let most = 0;
  for (let reading = 0; reading < MOST_READINGS; reading++) {
    spend(work, STEPS_A_READING);
    const picked = new Map();
    let depth = 0;
    const resolve = (v, numbers = false) => {
      if (!(v instanceof PDFRef)) return v;
      const key = `${refKey(v)}${numbers ? ' number' : ''}`;
      if (!picked.has(key)) {
        const all = s.definitions(v, numbers);
        if (all.length > 1 && depth === chosen.length) chosen.push({ at: 0, of: all.length });
        picked.set(key, all.length > 1 ? all[chosen[depth++].at] : all[0]);
      }
      return picked.get(key);
    };
    most = Math.max(most, await measure({ ...s, resolve }));
    if (most > limit) return most;
    chosen.length = depth;
    while (chosen.length) {
      const last = chosen[chosen.length - 1];
      if (++last.at < last.of) break;
      chosen.pop();
    }
    if (!chosen.length) return most;
  }
  throw UNCOUNTED;
}

// The bytes a Flate stream decodes to as pdf.js decodes it (B4 of the review of
// build issue 23, R1 of build issue 34), counted by flate-count.js up to just past the cap, and held
// when hold is set, for a filter after it. A stream that ends early or is
// damaged counts what it gave. read: how many bytes of data it read, which
// stops at the end of the Flate data. Where pdf.js's own loop and zlib read the
// bits before a stored block two ways, each is counted and the most taken, and
// held bytes that differ between them throw UNCOUNTED, since which a filter
// after it is given cannot be known. Each count takes its steps from work.left,
// and throws TOO_MUCH_WORK when they pass it (F1 of review-34), and before
// it is made it takes STEPS_A_CALL.flate (build issue 136).
// Where offer is set and hold is not, the bytes are held for no filter but
// for a later count of the same stream (build issue 139, pageStreamLength), and each
// byte a count holds so that it did not copy from a match or a stored
// block takes STEPS_A_HELD_BYTE from work, since flate-count.js charges
// a copied byte a step itself (copied). Held bytes that
// differ between the two readings then throw nothing: the answer is the
// one a count that holds nothing gives, with no bytes, and differ set, so
// the count keeps its verdict and the later one is told that it cannot be
// given the bytes.
function inflated(data, cap, { hold = false, offer = false, work = { left: Infinity } } = {}) {
  const counted = (zlibBits) => {
    spend(work, STEPS_A_CALL.flate);
    const got = flate.flateCount(data, cap, { hold: hold || offer, zlibBits, stepsLeft: work.left });
    spend(work, got.steps);
    if (offer && !hold) spend(work, Math.ceil(Math.max(0, got.bytes.length - got.copied) * STEPS_A_HELD_BYTE));
    return got;
  };
  const got = counted(false);
  if (!got.split) return got;
  const other = counted(true);
  const most = got.length >= other.length ? got : other;
  if (!(hold || offer) || most.length > cap || Buffer.from(got.bytes).equals(Buffer.from(other.bytes))) return most;
  if (hold) throw UNCOUNTED;
  return { ...most, bytes: null, differ: true };
}

// The bytes a Brotli stream decodes to, which pdf.js decodes too (R3 of the
// gate of build issue 23), counted, held and read as inflated counts them.
const unbrotlied = (data, cap, { hold = false } = {}) => drained(zlib.createBrotliDecompress({ finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH }), data, cap, hold);

// unbrotlied at once, for the page cap, which reads a page while pdf-lib holds
// it. A damaged stream gives nothing, as pdf.js's own decoder throws on one
// (BrotliStream), and what passes the cap is not held past it.
function unbrotliedNow(data, cap, { hold = false } = {}) {
  try {
    const bytes = zlib.brotliDecompressSync(data, { finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH, maxOutputLength: cap + 1 });
    return { length: bytes.length, bytes: hold ? bytes : null, read: data.length };
  } catch (error) {
    return { length: error.code === 'ERR_BUFFER_TOO_LARGE' ? cap + 1 : 0, bytes: hold ? Buffer.alloc(0) : null, read: data.length };
  }
}

// What a count's steps give, run to their end, each Brotli layer they ask for
// decoded by unbrotlied, and by unbrotliedNow in settledNow.
async function settled(steps) {
  for (let r = steps.next(); ; r = steps.next(await unbrotlied(r.value.data, r.value.cap, r.value))) if (r.done) return r.value;
}
function settledNow(steps) {
  for (let r = steps.next(); ; r = steps.next(unbrotliedNow(r.value.data, r.value.cap, r.value))) if (r.done) return r.value;
}

// What zlib's decoder gives of data, counted up to just past the cap, held when
// hold is set, with what it read. A decode that fails is taken to have read
// all of data, as unbrotliedNow takes it, since zlib counts no input of the
// round that fails (build issue 89).
function drained(decoder, data, cap, hold) {
  return new Promise((resolve) => {
    const chunks = [];
    let n = 0;
    const done = (read = decoder.bytesWritten) => {
      decoder.destroy();
      resolve({ length: n, bytes: hold ? Buffer.concat(chunks) : null, read });
    };
    decoder.on('data', (chunk) => {
      n += chunk.length;
      if (hold) chunks.push(chunk);
      if (n > cap) done();
    });
    decoder.on('end', () => done());
    decoder.on('error', () => done(data.length));
    decoder.end(data);
  });
}

// inflated(data, cap, { hold }) for one run of a stream's data, its answer
// kept, so the readings of the run, which differ only in what its references
// give, inflate its first layer once between them (J3 of build issue 23). An answer that
// did not hold the bytes is not kept for one that must. Each inflate gives
// charge what it read, and produce what it gave, and takes its steps from work.
function sharedInflate(data, cap, charge, produce, work) {
  let got = null;
  return ({ hold = false } = {}) => {
    if (!got || (hold && !got.bytes)) {
      got = inflated(data, cap, { hold, work });
      charge(got.read);
      produce(got.length);
    }
    return got;
  };
}

// The answers of the layers of one run of data that read what a layer before
// them gave, kept so the readings of the run, and the keys of each reader, that
// give a layer the same bytes do its work once (R2 of the gate of build issue 23): a Flate
// layer after the first, a Brotli layer or a layer pdf-lib decodes, the first
// too, since its data is the same under every reading (build issues 55, 89), and a
// predictor. The last answer of
// each is kept, under where, with the SHA-256 of its data, or for a first
// layer with words that name the run's data, and with its
// parameters, and readings that give it other bytes do the work again, at most
// MOST_READINGS times for each reader's keys. An answer is kept with its bytes
// only while all the kept answers hold at most cap bytes between them, and one
// kept without them is not given where they are needed. Each SHA-256 takes its
// steps from work.
// flates is a second store with room for cap bytes of its own, for the Flate
// layers' answers that the page cap keeps for a count of a stream's bytes
// (build issue 139, keptInflates), so that those take no room from the others, and a
// predictor's answer of cap bytes is still kept beside the layer it undoes.
function keptLayers(cap, work) {
  return {
    // The key of the work under where on data with the parameters given.
    key: (where, data, parms = '') => {
      spend(work, Math.ceil(data.length * STEPS_A_BYTE.hash));
      return { where, sum: `${parms} ${crypto.createHash('sha256').update(data).digest('hex')}` };
    },
    ...keptAnswers(cap),
    flates: keptAnswers(cap),
  };
}

// One store of keptLayers: the last answer kept under each where, with what
// names its data, sum, and with its bytes only while all the answers of the
// store hold at most cap bytes between them.
function keptAnswers(cap) {
  const kept = new Map();
  return {
    get: ({ where, sum }, hold) => {
      const was = kept.get(where);
      return was && was.sum === sum && (!hold || was.got.bytes) ? was.got : null;
    },
    set: ({ where, sum }, got) => {
      kept.delete(where);
      const held = [...kept.values()].reduce((n, k) => n + (k.got.bytes ? k.got.bytes.length : 0), 0);
      if (!got.bytes || held + got.bytes.length <= cap) kept.set(where, { sum, got });
    },
  };
}

// inflated(data, cap, { hold }) for layer i after the first of one run of data,
// its answer kept in kept. Each inflate gives produce what it gave, and takes
// its steps from work.
function laterInflates(kept, cap, produce, work) {
  return (i, data, { hold = false } = {}) => {
    const key = kept.key(`FlateDecode ${i}`, data);
    const was = kept.get(key, hold);
    if (was) return was;
    const got = inflated(data, cap, { hold, work });
    produce(got.length);
    kept.set(key, got);
    return got;
  };
}

// inflated(data, cap, options) for a Flate layer of a stream that the page
// cap counts and then counts once more for its bytes (build issue 139,
// pageStreamLength), under where, which names the layer. Where keep is set,
// an answer that holds its bytes, or one whose two readings gave other
// bytes (differ), is kept in kept, under the data themselves and no hash of
// them, since the second count is given the same data: the stream's own
// for a first layer, and for a later one the bytes that the layer before it
// kept. Where take is set, a kept answer for the same data is given with no
// Flate count: one with its bytes, or any where they are not to be held.
// One whose two readings gave other bytes throws UNCOUNTED where they are
// to be held, as inflated throws it. Each inflate takes its steps from work.
function keptInflates(kept, cap, work, { keep, take }) {
  return (where, data, { hold = false, offer = false } = {}) => {
    const key = { where, sum: data };
    const was = take ? kept.get(key, false) : null;
    if (was && hold && was.differ) throw UNCOUNTED;
    if (was && (!hold || was.bytes)) return was;
    const got = inflated(data, cap, { hold, offer, work });
    if (keep && (got.bytes || got.differ)) kept.set(key, got);
    return got;
  };
}

// What the predictor of layer i, its shape set, gives of what the layer gave,
// got: its length, and its bytes where hold is set. Its length is worked out
// before anything is allocated, and one past cap is given without its bytes.
// Without hold it is worked out from got's length alone, which counts every PNG
// row whatever its type. A PNG row of a type pdf.js does not know ends the
// bytes at the rows before it. The answer is kept in kept. Each predictor
// undone takes its steps from work, charged on the larger of what it reads and
// what it gives, before it is undone. Where the bytes are held, an answer
// that is not kept takes STEPS_A_CALL.predictor from work first (build issue 136),
// before their rows are read for the length, also where that length is past
// cap and the predictor is not undone.
// Each answer worked out gives produce what it gives past got's length, up to
// just past cap, since the layer gave produce got's length already, so the
// bytes the predictor undoes are counted once.
function predicted(kept, work, i, got, hold, { dict, parms, shape }, cap, produce) {
  const bytes = hold ? got.bytes : null;
  const key = bytes ? kept.key(`predictor ${i}`, bytes, JSON.stringify(parms)) : { where: `predictor ${i}`, sum: `${JSON.stringify(parms)} ${got.length} bytes` };
  const was = kept.get(key, hold);
  if (was) return was;
  if (bytes) spend(work, STEPS_A_CALL.predictor);
  const length = predictor.predictedLength(shape, bytes || got.length);
  const out = { length, bytes: null };
  if (bytes && length <= cap) {
    spend(work, Math.ceil(Math.max(bytes.length, length) * STEPS_A_BYTE.predictor));
    try {
      out.bytes = content.unpredict(bytes, dict, cap);
    } catch (error) {
      if (error.code !== predictor.ROW_TYPE) throw error;
      out.bytes = error.bytes;
    }
  }
  produce(Math.max(0, Math.min(length, cap + 1) - got.length));
  kept.set(key, out);
  return out;
}

// The names of the DCT filter, the one image filter pdf.js decodes when it
// reads a stream as content (build issue 134): its JpegStream decodes at the first byte
// asked of it (readBlock, pdf.worker.mjs line 10860), where the streams of the
// other image filters throw.
const DCT = ['DCTDecode', 'DCT'];
// The two bytes of the markers pdfjsFrames seeks in a DCT layer's data.
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const SOS = Buffer.from([0xff, 0xda]);
const DNL = Buffer.from([0xff, 0xdc]);
// Thrown by frameHeaderOf where pdf.js ends its walk before any frame header.
const NO_FRAME = new Error('no frame header');

// Each offset in data at which the two bytes of mark start.
function* marksOf(data, mark) {
  for (let at = data.indexOf(mark); at !== -1; at = data.indexOf(mark, at + 1)) yield at;
}

// The frame header pdf.js 6.4.299 reads of a DCT layer's data from its SOI:
// its lines, its width and its components' sampling factors. A port of the
// walk JpegImage.parse makes from the SOI to the first frame header
// (pdf.worker.mjs lines 10436 to 10564), with findNextFileMarker (line 10292)
// and readDataBlock (line 10335), which pdf.js reads a segment's end with
// where its length is wrong. It throws NO_FRAME wherever pdf.js would end
// that walk before any frame header, where its parse throws and it has
// allocated nothing: with no SOI, at a read past the end of the data, at an
// EOI, at a scan, at a marker or a quantisation table it does not know, and
// where the data ends. A Huffman table that pdf.js cannot build throws there
// and is passed over here, so a frame after one is sized though pdf.js sizes
// none, which only refuses sooner.
//
// A frame header that pdf.js reaches and this cannot size throws UNREADABLE:
// one with no component, or with a component sampled 0 across or down, from
// which pdf.js works out a count of blocks that is no number, and with a scan
// after it never ends, and one that the end of the data cuts short. pdf.js
// reads a count of components or a sampling factor past the end as none, and
// throws at lines or a width past it. Each is refused, since refusing more
// only refuses sooner.
//
// The walk ends. A marker handled leaves the offset past it. Bytes that are
// no marker send pdf.js back, by at most three bytes, to seek a marker from
// there, and a marker it finds behind them is one of a segment, which leaves
// the offset past the bytes it stepped back from, or one it throws at.
function frameHeaderOf(data) {
  const maxPos = data.length - 1;
  // pdf.js's getUint16, which throws past either end of the data.
  const u16 = (at) => {
    if (at < 0 || at + 2 > data.length) throw NO_FRAME;
    return data.readUInt16BE(at);
  };
  const isMarker = (m) => m >= 0xffc0 && m <= 0xfffe;
  // findNextFileMarker: where the next marker is, from currentPos if one is
  // there, and otherwise sought from the lesser of the two, with whether it
  // was sought, or null where none is found.
  const nextMarker = (currentPos, startPos) => {
    if (currentPos >= maxPos) return null;
    if (isMarker(u16(currentPos))) return { sought: false, offset: currentPos };
    let newPos = Math.min(startPos, currentPos);
    while (!isMarker(u16(newPos))) if (++newPos >= maxPos) return null;
    return { sought: true, offset: newPos };
  };
  if (u16(0) !== 0xffd8) throw NO_FRAME;
  let marker = u16(2);
  let offset = 4;
  while (marker !== 0xffd9) {
    if ((marker >= 0xffe0 && marker <= 0xffef) || marker === 0xfffe) {
      // An application segment or a comment, by readDataBlock.
      const length = u16(offset);
      offset += 2;
      const found = nextMarker(offset + length - 2, offset);
      const end = found && found.sought ? found.offset : offset + length - 2;
      offset += Math.max(0, Math.min(end, data.length) - offset);
    } else if (marker === 0xffdb) {
      // Quantisation tables, each read whole, also past the segment's length.
      // One that the end of the data cuts short leaves the offset past the
      // end, where the walk ends below as pdf.js's does.
      const end = u16(offset) + offset;
      offset += 2;
      while (offset < end) {
        const spec = offset < data.length ? data[offset] : 0;
        offset++;
        if (spec >> 4 === 0) offset += 64;
        else if (spec >> 4 === 1) offset += 128;
        else throw NO_FRAME;
      }
    } else if (marker === 0xffc0 || marker === 0xffc1 || marker === 0xffc2) {
      // The frame header: two bytes of length, which pdf.js does not read,
      // one of precision, the lines, the width and the count of components,
      // then three bytes for each. A header cut short before its count has no
      // component, and a sampling factor past the end reads as 0.
      if (offset + 8 > data.length) throw UNREADABLE;
      const lines = data.readUInt16BE(offset + 3);
      const width = data.readUInt16BE(offset + 5);
      const count = data[offset + 7];
      const components = Array.from({ length: count }, (_, i) => {
        const at = offset + 9 + 3 * i;
        const sampling = at < data.length ? data[at] : 0;
        return { h: sampling >> 4, v: sampling & 15 };
      });
      if (!count || components.some(({ h, v }) => !h || !v)) throw UNREADABLE;
      return { lines, width, components };
    } else if (marker === 0xffc4) {
      // Huffman tables: for each, a byte, 16 counts and as many values as
      // the counts add up to. A table that the end of the data cuts short
      // leaves the offset past the end, where the walk ends below as
      // pdf.js's does.
      const length = u16(offset);
      offset += 2;
      for (let i = 2; i < length; ) {
        const values = data.subarray(offset + 1, offset + 17).reduce((n, c) => n + c, 0);
        offset += 17 + values;
        i += 17 + values;
      }
    } else if (marker === 0xffdd) {
      // A restart interval.
      offset += 4;
    } else if (marker === 0xffdc) {
      // A DNL marker, which pdf.js passes over before a frame header.
      offset += 4;
    } else if (marker === 0xffff) {
      // A fill byte: the next byte starts a marker unless it is a fill byte too.
      if (!(offset < data.length && data[offset] === 0xff)) offset--;
    } else {
      // A scan, which pdf.js cannot decode with no frame, or a marker it does
      // not know, where it throws: nextMarker finds either where it is, not
      // sought. Or bytes that are no marker, where pdf.js seeks the next
      // marker from the byte before them.
      const found = nextMarker(offset - 2, offset - 3);
      if (!found || !found.sought) throw NO_FRAME;
      offset = found.offset;
    }
    // At the end of the data pdf.js goes on with a marker of 0, which is no
    // marker, and the offset where it was.
    marker = 0;
    if (offset < maxPos) {
      marker = u16(offset);
      offset += 2;
    }
  }
  throw NO_FRAME;
}

// The Int16Array elements pdf.js allocates for a frame of the lines given
// (prepareComponents, pdf.worker.mjs line 10319): all, over its components,
// and most, the largest component's. A component takes 64 for each block, in
// whole units of the largest sampling factors, of its block rows by its block
// columns and one column more.
function frameSamples({ width, components }, lines) {
  const maxH = Math.max(...components.map((c) => c.h));
  const maxV = Math.max(...components.map((c) => c.v));
  const mcusPerLine = Math.ceil(width / 8 / maxH);
  const mcusPerColumn = Math.ceil(lines / 8 / maxV);
  const each = components.map(({ h, v }) => 64 * (mcusPerColumn * v) * (mcusPerLine * h + 1));
  return { all: each.reduce((n, e) => n + e, 0), most: Math.max(...each) };
}

// What pdf.js 6.4.299 makes of a DCT layer given bytes, when it decodes it as
// content (build issue 134): size, the bytes it allocates for the layer's frame, 2 for
// each sample, and charged, the samples its work is charged as. Both are 0
// where pdf.js ends its walk before any frame header, as frameHeaderOf walks
// it, since pdf.js allocates nothing there. It throws UNREADABLE where
// frameHeaderOf does, at a frame header it cannot size.
//
// pdf.js starts at the first SOI in the bytes (JpegStream's skip, line 10875)
// and reads one frame header, since a second one throws (line 10524). As
// content the layer gives no bytes: its output is sized by a width and a
// height that only the image path sets (lines 10894 and 10683), so nothing
// but the frame's own arrays is sized by the frame, and no layer after it is
// given anything to decode.
//
// The frame may be sized a second time, with the first still held: pdf.js
// parses the data again with another count of lines where its first scan
// meets a DNL marker that states one, and where it meets an EOI at a block
// row of no more than a 36th of the frame's (lines 9827 to 9841 and 10610).
// The scan decoder is not ported. Where the data holds a scan marker, the
// frame is sized again at the most lines any DNL marker in the data states,
// read where pdf.js would read them, or at the frame's lines over 36, in
// whole block rows, where that is more and the data holds an EOI. This is
// meant as a bound from above on what pdf.js allocates, and the differential
// test of the frame compares the two on hand-made and seeded data.
//
// The work is the inverse DCT of every block, once, and each scan's decode of
// the blocks of the components its header names. pdf.js does not check that
// a scan names a component once, so one scan can decode the same blocks 255
// times. So each sizing is charged its samples once for each scan marker in
// the data, or where it is more, its largest component's samples once for
// each component that scan's header names, and once where there is no scan.
function pdfjsFrames(bytes) {
  const whole = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const soi = whole.indexOf(SOI);
  const data = soi > 0 ? whole.subarray(soi) : whole;
  let frame;
  try {
    frame = frameHeaderOf(data);
  } catch (error) {
    if (error !== NO_FRAME) throw error;
    return { size: 0, charged: 0 };
  }
  // How many components each scan marker's header names.
  const named = [...marksOf(data, SOS)].map((at) => (at + 4 < data.length ? data[at + 4] : 0));
  let again = 0;
  if (named.length) {
    for (const at of marksOf(data, DNL)) {
      const lines = at + 6 <= data.length ? data.readUInt16BE(at + 4) : 0;
      if (lines !== frame.lines) again = Math.max(again, lines);
    }
    if (data.includes(EOI)) again = Math.max(again, 8 * Math.floor(frame.lines / 36));
  }
  let size = 0;
  let charged = 0;
  for (const lines of again ? [frame.lines, again] : [frame.lines]) {
    const { all, most } = frameSamples(frame, lines);
    size += 2 * all;
    charged += named.reduce((n, count) => n + Math.max(all, count * most), 0) || all;
  }
  return { size, charged };
}

// Which of the filters named is a DCT layer whose frame the page cap counts
// (build issue 134), or -1: the chain's first image filter, where it is a DCT layer. In
// a page's own content, where frames.own is set, it counts only where the
// outermost of the layers pdf.js makes a stream of, those that decode and the
// image filters, is one that decodes, since pdf.js passes over a content
// stream that is an image's (getContentStream and StreamsSequenceStream,
// pdf.worker.mjs lines 65110 and 9451), or where a Flate layer comes after
// the DCT layer, since pdf.js reads two bytes of what a Flate layer is
// given as it builds the layer (the FlateStream constructor, from line
// 15431), and so decodes the frame when it fetches the stream, whatever
// the outermost layer (build issue 139). The same holds an image pdf.js fetches and
// an inline image it builds. It counts also where a later image
// filter of another kind stops pdf.js before it reads the DCT layer, since
// counting more only refuses sooner.
function framedLayer(names, frames) {
  const at = names.findIndex((name) => IMAGE_FILTERS.includes(name));
  if (at === -1 || !DCT.includes(names[at])) return -1;
  if (!frames.own) return at;
  const made = names.filter((name) => DECODED.includes(name) || IMAGE_FILTERS.includes(name));
  return DECODED.includes(made[made.length - 1]) || names.includes('FlateDecode', at + 1) ? at : -1;
}

// The size of the frame of a DCT layer given bytes, for the count of a page's
// stream (build issue 134). A size past frames.most throws UNREADABLE before its steps
// are added to frames.steps, which overCap charges.
function frameCounted(bytes, frames) {
  const { size, charged } = pdfjsFrames(bytes);
  if (size > frames.most) throw UNREADABLE;
  frames.steps += charged * STEPS_A_SAMPLE;
  return size;
}

// The keys of /DecodeParms the scan reads, as a reader reads them: the
// predictor's, /BPC among them, since pdf.js reads it before
// /BitsPerComponent, and /EarlyChange, which an LZW layer reads.
const PARMS = [...predictor.KEYS, 'EarlyChange'];

// Whether v is a reference read, under the reading taken, as one the scan
// cannot follow: to an object it did not find, as one kept in an object
// stream, or one it cannot parse, or any reference in a file that holds an
// object stream or a cross-reference stream, read where a number is read when
// numbers is set.
const lost = (s, v, numbers = false) => v instanceof PDFRef && s.resolve(v, numbers) === undefined;

const FILTER = PDFName.of('Filter');
const DECODE_PARMS = PDFName.of('DecodeParms');
const F = PDFName.of('F');
const DP = PDFName.of('DP');

// The keys each reader takes a stream's filters and their parameters from:
// pdf-lib's, /Filter and /DecodeParms, and pdf.js's, which takes /F before
// /Filter and /DP before /DecodeParms where the key is there. A /F or /DP of
// null counts as there, as pdf.js reads it, so pdf-lib's get is asked to keep
// the null. They are one when the stream has neither /F nor /DP.
function filterKeys(dict) {
  const pdfjs = { filter: dict.get(F, true) === undefined ? FILTER : F, parms: dict.get(DP, true) === undefined ? DECODE_PARMS : DP };
  return pdfjs.filter === FILTER && pdfjs.parms === DECODE_PARMS ? [pdfjs] : [{ filter: FILTER, parms: DECODE_PARMS }, pdfjs];
}

// For filter i, the dictionary pdf-lib decodes it with: its name and its own
// /DecodeParms, each value a reference followed, the filters and parameters
// read from the keys given, and parms, those parameters as numbers, and of the
// predictor's own keys one that is there but is not a number as the port takes
// it (predictor.parameterOf), a null one kept. A chain takes its parameters
// from an array, one for each filter, as a reader takes them. lost: whether a
// reference on the way to them cannot be followed. shape: the predictor they
// set on a filter pdf.js undoes one after, as the port reads it, null on any
// other, or UNCOUNTED where it cannot be known, for parameters the port
// refuses, parameters by a reference the scan cannot follow, or a predictor
// that is set, or may be, with one of its keys by such a reference. On an LZW
// layer it is UNCOUNTED too where /EarlyChange is there and is neither a
// number nor true (pdf.js adds it to a code as it is, so it reads codes of
// another width, or of none), where it is by a reference the scan cannot
// follow (pdf.js may read there a value of that kind), and where a true is
// behind a reference the scan follows (the scan reads there any value that is
// not a number or null as true). A key of PARMS whose number pdf.js reads as
// another than pdf-lib throws UNREADABLE, on any filter (build issue 71). decoder: the
// dictionary pdf-lib decodes the filter with, its predictor left out, since
// predicted undoes it. It takes STEPS_A_LAYER from work before it reads
// anything (build issue 136).
function layerDict(s, keys, name, i, work) {
  spend(work, STEPS_A_LAYER);
  const top = s.dict.get(keys.parms);
  const given = s.resolve(top);
  const array = s.resolve(s.dict.get(keys.filter)) instanceof PDFArray;
  const entry = array && given instanceof PDFArray && i < given.size() ? given.get(i) : undefined;
  const own = array ? s.resolve(entry) : given;
  // Whether the parameters themselves are by a reference the scan cannot follow.
  const away = lost(s, top) || lost(s, entry);
  // Whether the parameters are behind a reference the scan follows, where the
  // scan reads a value that is not a number or null as true.
  const behind = top instanceof PDFRef || entry instanceof PDFRef;
  let gone = away;
  const parms = {};
  const unknown = [];
  // Whether /EarlyChange is there and pdf.js may read it as other than a number.
  let early = false;
  if (own instanceof PDFDict) {
    for (const key of PARMS) {
      const v = own.get(PDFName.of(key), true);
      const keyLost = lost(s, v, true);
      gone = gone || keyLost;
      if (keyLost && predictor.KEYS.includes(key)) unknown.push(key);
      const n = s.resolve(v, true);
      if (readTwoWays(n)) throw UNREADABLE;
      if (n instanceof PDFNumber) parms[key] = n.asNumber();
      else if (n !== undefined && predictor.KEYS.includes(key)) parms[key] = predictor.parameterOf(n);
      if (key === 'EarlyChange') early = keyLost || (n !== undefined && !(n instanceof PDFNumber) && (n !== PDFBool.True || behind || v instanceof PDFRef));
    }
  }
  let shape = null;
  if (predictor.FILTERS.includes(name)) {
    try {
      shape = predictor.predictorOf(parms);
    } catch (error) {
      if (error.code !== predictor.UNREADABLE_PARMS) throw error;
      shape = UNCOUNTED;
    }
    if (away || unknown.includes('Predictor') || (unknown.length && shape && !shape.empty) || (early && name === 'LZWDecode')) shape = UNCOUNTED;
  }
  const context = PDFContext.create();
  const decoder = context.obj({ Filter: name, DecodeParms: parms.EarlyChange === undefined ? {} : { EarlyChange: parms.EarlyChange } });
  return { dict: context.obj({ Filter: name, DecodeParms: parms }), decoder, parms, lost: gone, shape };
}

// The most bytes a stream's data decodes to at any layer of its filters,
// counted up to just past cap, or 0 for a stream that is not counted. Its
// filters are read as a reader reads them, a reference followed, and one that
// is not a name is tried as Flate, which fails at once on data that is not. A
// reference the scan cannot follow is read the way that counts the most: a
// lone filter is tried as each filter in DECODED. In a chain, a filter that
// cannot be followed, or the parameters of one before the last, throws
// UNCOUNTED, and so does a chain of more than MOST_LAYERS filters, before any
// layer is decoded (build issue 54). A stream whose one filter is Flate and is too short
// to pass the cap, its predictor too, is not counted, unless the option every
// is set, as it is for an object stream. Each layer is decoded in turn and its
// predictor undone, what the predictor gives counted as the layer's own, a
// layer that a later one decodes held within the cap, so a Flate layer inside
// a Flate layer is counted too (G1 of the re-check of build issue 19). Flate is counted
// as pdf.js decodes it (inflated), Brotli through Node's zlib, the other
// filters pdf-lib decodes through its decoders, Crypt and a name pdf.js does
// not support pass their data on, and an image's filter ends the count, after
// the size of its frame where it is a DCT layer the option frames counts. The
// option first, given { hold }, inflates data as the first layer that decodes,
// as sharedInflate does, and the option charge is given how many bytes of data
// each other first layer that decodes read. The option later, given the layer,
// its data and { hold }, inflates a Flate layer after it, as laterInflates
// does. Where first and later are not given, each Flate count takes its steps
// from the option work, and each Brotli layer, layer pdf-lib decodes and
// predictor take theirs from it always. The option kept keeps the answers of
// each Brotli layer, layer pdf-lib decodes and predictor, as keptLayers does,
// one for the count where it is not given. The option free is how much of data
// comes before the first "endstream" after it, as scan gives it, all of it
// where it is not given. The option produce is given the bytes each Brotli
// layer and each layer pdf-lib decodes gave. The filters are read from the
// keys of each reader, as filterKeys gives them, and the most is taken. Each
// key set takes STEPS_A_KEY_SET from work before it is read (build issue 136). The
// option frames, which the page cap gives for a stream pdf.js may read as
// content, counts a DCT layer's frame under pdf.js's keys, as layersLength
// counts it (build issue 134): own, whether the stream is a page's own content, most,
// the size a frame alone may not pass, and steps, to which each frame's
// charge is added. The option offer, which the page cap gives for a stream
// it counts once more for its bytes, holds the bytes of the last layer that
// decodes under pdf.js's keys, as layersLength says (build issue 139).
// decodedSteps gives the steps of the count, which ask for each Brotli layer
// by yielding { data, cap, hold }, and settled or settledNow runs them.
function* decodedSteps(s, data, cap, { every = false, work = { left: Infinity }, first = (options) => inflated(data, cap, { ...options, work }), later = (i, bytes, options) => inflated(bytes, cap, { ...options, work }), kept = keptLayers(cap, work), charge = () => {}, free = Infinity, produce = () => {}, frames = null, last = null, offer = false } = {}) {
  const options = { every, work, first, later, kept, charge, free, produce, frames: null, last: null, offer: false };
  let most = 0;
  const sets = filterKeys(s.dict);
  for (const [k, keys] of sets.entries()) {
    spend(work, STEPS_A_KEY_SET);
    // A DCT layer's frame is counted under pdf.js's keys alone, the last
    // set, since pdf-lib decodes no DCT layer, and the stream's last bytes
    // are those pdf.js reads, which are held or offered under that set alone.
    most = Math.max(most, yield* keyedLength(s, keys, data, cap, k === sets.length - 1 ? { ...options, frames, last, offer } : options));
    if (most > cap) return most;
  }
  return most;
}

const decodedLength = (s, data, cap, options) => settled(decodedSteps(s, data, cap, options));

// decodedLength for the filters and parameters read from the keys given. A
// chain of more than MOST_LAYERS filters throws UNCOUNTED (build issue 54). The option
// last, where it is given, is given the bytes the reader of these keys reads
// from the stream, as last.bytes: what layersLength gives where each filter
// is a name, which is the data as it is where the stream has no filter.
// Where a filter is no name, or a reference that cannot be followed, the
// count reads it as the filter that counts the most, which says nothing of
// the bytes the reader is given, so last is given none.
function* keyedLength(s, keys, data, cap, { last, ...options }) {
  const given = s.dict.get(keys.filter);
  const top = given === undefined ? undefined : s.resolve(given);
  const entries = given === undefined ? [] : top instanceof PDFArray ? top.asArray() : [given];
  if (entries.length > MOST_LAYERS) throw UNCOUNTED;
  const filters = entries.map((e) => s.resolve(e));
  const names = filters.map((f) => {
    if (!(f instanceof PDFName)) return 'FlateDecode';
    const text = f.decodeText();
    return Object.hasOwn(FULL, text) ? FULL[text] : text;
  });
  const layers = names.map((name, i) => layerDict(s, keys, name, i, options.work));
  if (entries.length === 1 && (lost(s, given) || lost(s, entries[0]))) {
    let most = 0;
    for (const name of DECODED) most = Math.max(most, yield* layersLength([name], [layerDict(s, keys, name, 0, options.work)], data, cap, options));
    return most;
  }
  if (entries.length > 1 && (lost(s, given) || entries.some((e) => lost(s, e)) || layers.slice(0, -1).some((l) => l.lost))) throw UNCOUNTED;
  return yield* layersLength(names, layers, data, cap, { ...options, last: filters.every((f) => f instanceof PDFName) ? last : null });
}

// The most bytes data decodes to at any layer of the filters named, each with
// its layer's dictionary, as decodedLength counts them, the first layer that
// decodes inflated by first when it is Flate and a later Flate layer by later,
// and what any other first layer that decodes read of data given charge. A
// layer that passes its data on leaves the next one the first to read it (B1 of
// the review of build issue 23). A Brotli layer, a layer pdf-lib decodes and a predictor
// keep their answers in kept, and take their steps from work, a Brotli layer
// and a layer pdf-lib decodes the call floor of their kind (STEPS_A_CALL,
// build issue 136) and their input's before it is decoded, a first one
// only its data up to the first "endstream" and what it read past there after
// (build issues 55, 89), and what each gave after (build issues 55, 89). An
// answer past the cap, or of a decoder that threw, is not kept. A predictor is undone after a Flate or
// an LZW layer only, as pdf.js undoes one, its length counted in the most, and
// what it gives past its layer's length given produce. One that cannot be
// known throws UNCOUNTED. ASCIIHex reads its data in blocks, so what it read is
// taken to its first ">", where it stops. The option last, where it is
// given, is given the bytes the last layer gives, as last.bytes, its
// predictor undone, or the data as it is where no layer decodes (build issue 139). It
// is given none where the count ends before the last layer has given its
// bytes: at a layer past the cap, at a decoder that threw, at a predictor
// pdf.js refuses, and at an image's filter, since pdf.js gives the reader
// of such a stream the image decoded, which the count does not decode.
// The option offer, where it is set, makes that last layer hold its bytes
// too, for no layer after it and not for last: a Flate layer by the offer
// it gives first or later, and a Brotli layer or a layer pdf-lib decodes
// in kept, where a count that last is given finds them (build issue 139). The layer
// is counted as it is without the option, and its predictor is not undone.
function* layersLength(names, layers, data, cap, { every, work, first, later, kept, charge, free, produce, frames, last, offer }) {
  if (names.length === 1 && names[0] === 'FlateDecode' && !every) {
    // The most a lone Flate layer can give, and its predictor of that.
    const largest = data.length * FLATE_MOST + STORED_MOST;
    const { shape } = layers[0];
    if (shape !== UNCOUNTED && Math.max(largest, shape ? predictor.predictedLength(shape, largest) : 0) <= cap) return 0;
  }
  // The DCT layer whose frame is counted, where frames is given (build issue 134), or -1.
  const framed = frames ? framedLayer(names, frames) : -1;
  // The last layer that decodes, which holds its bytes where last asks for
  // the stream's last bytes, or keeps them where offer is set (build issue 139), or -1.
  const final = last || offer ? names.findLastIndex((n) => DECODED.includes(n)) : -1;
  // Whether a layer after layer i decodes what it gives, a filter in DECODED
  // before any image's filter, so that layer i holds its bytes (F2 of
  // review-34), or reads its frame header from them, the DCT layer whose
  // frame is counted.
  const readOn = (i) => {
    for (let j = i + 1; j < names.length; j++) {
      if (IMAGE_FILTERS.includes(names[j])) return j === framed;
      if (DECODED.includes(names[j])) return true;
    }
    return false;
  };
  let most = 0;
  // What layer i gives a later layer of what it decoded, got, its predictor
  // undone and counted in the most, or null where no later layer reads it:
  // where none is held, the predictor gives past cap, or pdf.js refuses the
  // predictor and gives an empty stream. A DCT layer whose frame is counted
  // is then given no bytes by pdf.js either, or the page is past cap, so the
  // count ends there as it does before any other layer (build issue 134).
  const undone = (i, got, hold) => {
    const { shape } = layers[i];
    if (!shape) return hold ? got.bytes : null;
    if (shape.empty) return null;
    const p = predicted(kept, work, i, got, hold, layers[i], cap, produce);
    most = Math.max(most, p.length);
    return hold ? p.bytes : null;
  };
  // Whether no layer before this one has decoded, so this one reads the raw data.
  let raw = true;
  for (const [i, name] of names.entries()) {
    if (IMAGE_FILTERS.includes(name)) {
      // The DCT layer's frame, read from the bytes the layer is given: the
      // data, or what the layer before it gave. It gives no layer after it
      // anything, as pdfjsFrames says.
      if (i === framed) most = Math.max(most, frameCounted(data, frames));
      return most;
    }
    if (!DECODED.includes(name)) {
      // Crypt in a file with no /Encrypt, and a name pdf.js does not support,
      // pass the data on as it is in pdf.js.
      continue;
    }
    const firstRead = raw;
    raw = false;
    const hold = readOn(i) || (Boolean(last) && i === final);
    // Whether the layer keeps its bytes for a later count and gives them to
    // nothing in this one.
    const offered = Boolean(offer) && i === final && !hold;
    // A predictor that cannot be known is not taken for a decoder that stopped.
    if (layers[i].shape === UNCOUNTED) throw UNCOUNTED;
    if (name === 'FlateDecode') {
      const got = firstRead ? first({ hold, offer: offered }) : later(i, data, { hold, offer: offered });
      most = Math.max(most, got.length);
      if (got.length > cap) return most;
      data = undone(i, got, hold);
      if (!data) return most;
    } else if (name === 'BrotliDecode') {
      // A first layer is keyed and charged as a first layer pdf-lib decodes
      // is, below (build issue 89).
      const where = `BrotliDecode ${i}`;
      const key = firstRead ? { where, sum: "the run's data" } : kept.key(where, data);
      let got = kept.get(key, hold);
      if (!got) {
        const before = firstRead ? Math.min(data.length, free) : data.length;
        spend(work, STEPS_A_CALL.brotli + Math.ceil(before * STEPS_A_BYTE.brotli));
        got = yield { data, cap, hold: hold || offered };
        if (firstRead) {
          charge(got.read);
          spend(work, Math.ceil(Math.max(0, got.read - before) * STEPS_A_BYTE.brotli));
        }
        spend(work, Math.ceil(got.length * STEPS_A_BYTE.output));
        produce(got.length);
        kept.set(key, got);
      }
      most = Math.max(most, got.length);
      if (!hold || got.length > cap) return most;
      data = got.bytes;
    } else {
      const given = data;
      // A first layer reads the run's own data, the same under every reading,
      // so its key needs no SHA-256 of it.
      const where = `${name} ${i}`;
      const parms = name === 'LZWDecode' ? JSON.stringify({ EarlyChange: layers[i].parms.EarlyChange }) : '';
      const key = firstRead ? { where, sum: `${parms} the run's data` } : kept.key(where, given, parms);
      let decoded = kept.get(key, hold);
      if (!decoded) {
        // A first layer's data may run past its first "endstream", where its
        // decoder reads only if its own data does not end before. What it may
        // read up to there is charged before the decode, and what it read past
        // there after, as a Flate count charges what it reads.
        const factor = STEPS_A_BYTE[STEPS_OF[name]];
        const before = firstRead ? Math.min(given.length, free) : given.length;
        spend(work, STEPS_A_CALL[STEPS_OF[name]] + Math.ceil(before * factor));
        const budget = { cap, left: cap };
        let bytes;
        try {
          bytes = streamBytes(PDFRawStream.of(layers[i].decoder, given), budget);
        } catch (error) {
          return error.code === OVER_CAP ? cap + 1 : most;
        } finally {
          if (firstRead) {
            const read = name === 'ASCIIHexDecode' ? given.indexOf(0x3e) + 1 || given.length : budget.read;
            charge(read);
            spend(work, Math.ceil(Math.max(0, read - before) * factor));
          }
        }
        spend(work, Math.ceil(bytes.length * STEPS_A_BYTE.output));
        produce(bytes.length);
        decoded = { length: bytes.length, bytes: hold || offered ? bytes : null };
        kept.set(key, decoded);
      }
      most = Math.max(most, decoded.length);
      data = undone(i, decoded, hold);
      if (!data) return most;
    }
  }
  if (last) last.bytes = data;
  return most;
}

// Throws a Refusal naming the file when a stream in the file's bytes decodes
// past the cap, naming the stream's object and saying when it is an image, or
// when its object streams do between them, since pdf-lib decodes every one as
// it loads and keeps what each holds. An encrypted file is refused first as
// password-protected, whatever its password: its streams are ciphertext here,
// so their count means nothing, and pdf.js would decrypt and decode them when
// the user password is empty. A file whose objects overlap past what the scan
// parses, whose dictionary runs past what one parse reads, whose dictionary
// after a header or a trailer cannot be parsed, whose objects nest past
// MOST_NESTED or hold a name with a lower-case hex digit in a # escape, whose
// streams have a number the scan takes that pdf.js reads as another than
// pdf-lib, or a numeral pdf.js ends at another byte (build issue 71), or whose streams'
// first layers that decode read past their first "endstream" more than
// limits.readPast allows between them, is refused as one that cannot be read.
// A first layer that stops at its own end of data reads nothing past it. Each
// stream is counted under each reading of the references it names, up to
// MOST_READINGS of them, and the most is taken, the first reading past the cap
// ending the count. A stream whose decoded length cannot be worked out
// (UNCOUNTED) is refused as unreadable, naming its object, with words that say
// so and claim no length: among them a stream with a chain of more than
// MOST_LAYERS filters, and one with more than MOST_READINGS readings, none of
// the first MOST_READINGS past the cap (build issue 54). A file whose streams' layers
// decode past limits.decodedMost between them, as the decoders give them, is
// refused as one that decodes to more than the scan reads, as soon as they
// pass it, and one whose counts, with the floors of its streams and of their
// readings, key sets, layers and decode calls (build issue 136), take more than
// limits.stepsMost steps between them as one that takes more work to read
// than the scan does, before a stream, a reading, a key set, a layer or a
// decode call whose floor would pass it, within a Flate
// code or block of passing it, before any Brotli layer, layer pdf-lib decodes,
// predictor or hash whose input would pass it, a first Brotli layer or first
// layer pdf-lib decodes its data up to the first "endstream", and after the
// decode of such a first layer whose read past there does, or of a Brotli
// layer or layer pdf-lib decodes whose output does.
async function refuseStreamsOverCap(bytes, file, { maxDecoded = limits.maxDecoded } = {}) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const name = path.basename(file);
  const too = (what, extra = '', after = '') => new Refusal('too-large', `${name} has ${what} more than ${count(maxDecoded)} bytes${extra}. Court Bundler stopped rather than read it.${after}`, { file });
  try {
    // What the counts may still take, over every layer of every stream, and
    // the floors of the streams, their readings and their key sets.
    const work = { left: limits.stepsMost };
    const { streams, encrypted } = scan(buffer, work);
    if (encrypted) throw new Refusal('unreadable', `${name} is password-protected`, { file, encrypted: true });
    let held = 0;
    // What the decoders may still read past the streams' first "endstream".
    let readable = limits.readPast.times * buffer.length + limits.readPast.more;
    // What the decoders may still give, over every layer of every stream.
    let decodable = limits.decodedMost;
    const produce = (n) => {
      if ((decodable -= n) < 0) throw new Refusal('too-large', `${name} decodes to more than the ${count(limits.decodedMost)} bytes Court Bundler reads of one file. Court Bundler stopped rather than read it.`, { file });
    };
    for (const s of streams) {
      // A /Type that names an object stream under any definition, or under one
      // that cannot be followed, is taken as an object stream's.
      const types = s.definitions(s.dict.get(TYPE));
      const loaded = types.includes(OBJECT_STREAM) || (s.dict.get(TYPE) instanceof PDFRef && (types.includes(undefined) || types.more));
      const left = loaded ? maxDecoded - held : maxDecoded;
      const object = s.number === null ? '' : ` (object ${s.number})`;
      // Each run of data under each reading, the first past left ending the count.
      let n = 0;
      try {
        for (const { data, free } of s.datas) {
          const charge = (read) => {
            if (read > free && (readable -= read - free) < 0) throw UNREADABLE;
          };
          const first = sharedInflate(data, left, charge, produce, work);
          const kept = keptLayers(left, work);
          const later = laterInflates(kept, left, produce, work);
          n = Math.max(n, await mostReading(s, (view) => decodedLength(view, data, left, { every: loaded, work, first, later, kept, charge, free, produce }), left, work));
          if (n > left) break;
        }
      } catch (error) {
        if (error === UNCOUNTED) throw new Refusal('unreadable', uncountedWords(`a stream${object}`, name), { file, object: s.number });
        throw error;
      }
      if (n <= left) {
        if (loaded) held += n;
        continue;
      }
      if (loaded && held > 0) throw too('object streams that decode to', ' between them');
      const image = s.definitions(s.dict.get(PDFName.of('Subtype'))).includes(IMAGE);
      const refusal = image ? too(`an image${object} that decodes to`, '', ' Save the image at a lower resolution and try again.') : too(`a stream${object} that decodes to`);
      throw Object.assign(refusal, { object: s.number });
    }
  } catch (error) {
    if (error === UNREADABLE) throw cannotBeRead(name, file);
    if (error === TOO_MUCH_WORK) throw new Refusal('too-large', tooMuchWork(name), { file });
    throw error;
  }
}

module.exports = { overCap, refuseOverCap, refuseStreamsOverCap, soughtIn, pdfjsNumber, pdfjsFrames, limits, MAX_DECODED, MOST_NESTED, STEPS_A_BYTE, STEPS_AN_ENTRY, STEPS_A_STREAM, STEPS_A_READING, STEPS_A_KEY_SET, STEPS_A_LAYER, STEPS_A_CALL, STEPS_A_SAMPLE, BYTES_A_FUNCTION, STEPS_A_FUNCTION, BYTES_A_TABLE_SAMPLE, STEPS_A_TABLE_SAMPLE, BYTES_A_PARSED_BYTE, STEPS_A_PARSED_BYTE, BYTES_AN_ELEMENT, STEPS_AN_ELEMENT, BYTES_A_PROGRAM, STEPS_A_PROGRAM, BYTES_A_CODE_BYTE, STEPS_A_CODE_BYTE, STEPS_AN_INSTRUCTION, STEPS_A_COMPARE, BYTES_A_NODE, SEARCHED_BYTES_A_STEP, STEPS_A_VISIT, STEPS_AN_EMITTED_NODE, BYTES_AN_EMITTED_NODE, COMPILES_A_PARSE, PALETTE_ENTRIES, STEPS_A_COMPONENT, STEPS_A_RUN, AXIAL_SAMPLES, STEPS_A_SHADING_SAMPLE, BYTES_A_SHADING_SAMPLE, MOST_GRID_STEPS, BYTES_A_POINT, STEPS_A_POINT, PATCH_POINTS, BYTES_A_VERTEX, STEPS_A_VERTEX, BYTES_A_KEPT_POINT, BYTES_A_KEPT_SPACE, STEPS_A_LEXED_BYTE, STEPS_A_DRAW, STEPS_A_LOAD, STEPS_A_LOADED_BYTE, BYTES_A_KEPT_LOAD, BYTES_A_KEPT_LOADED_BYTE, BYTES_A_KEPT_LOADED_FILE_BYTE, KEPT_A_RELOAD, BYTES_A_KEPT_DRAW, BYTES_A_KEPT_GROUP, MOST_DRAWN, MOST_NAMED, STEPS_A_SOUGHT_BYTE, STEPS_A_HELD_BYTE, STEPS_A_REREAD_BYTE, STEPS_A_JUDGED_EI, BYTES_AN_IMAGE_BYTE, BYTES_A_KEPT_IMAGE_BYTE, BYTES_A_KEPT_FONT, BYTES_A_KEPT_PROC, BYTES_A_KEPT_OPERATOR, BYTES_A_KEPT_OPERAND, BYTES_A_KEPT_SHOWN_BYTE, MOST_SOUGHT };
